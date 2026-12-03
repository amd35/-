import { Router } from 'express';
import { one, q } from '../db';
import { reqAdmin, requireAdmin, type AuthedAdmin } from '../auth';
import { getSettings, updateSettings } from '../settings';
import {
  AUDIENCE_SEGMENTS,
  CampaignRow,
  PUSH_CATEGORIES,
  PUSH_CATEGORY_LABELS,
  fcmConfig,
  pushToUsers,
  resolveAudience,
  runCampaign,
} from '../push';
import { asyncHandler, HttpError } from '../utils';
import { imageUpload } from './uploads';

const router = Router();
router.use(requireAdmin());

const KINDS = new Set([
  'admin',
  'urgent',
  'update',
  'maintenance',
  'return',
  'warning',
  'event',
  'reward',
  'promo',
]);

function serializeCampaign(row: CampaignRow) {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    imageUrl: row.image_url,
    route: row.route,
    kind: row.kind,
    priority: row.priority,
    audience: row.audience,
    status: row.status,
    scheduledAt: row.scheduled_at,
    sentAt: row.sent_at,
    createdByName: row.created_by_name,
    targetCount: Number(row.target_count || 0),
    successCount: Number(row.success_count || 0),
    failureCount: Number(row.failure_count || 0),
    lastError: row.last_error,
    createdAt: row.created_at,
  };
}

/** The general admin always may send; staff need the explicit grant. */
async function assertPushAccess(admin: AuthedAdmin): Promise<void> {
  if (admin.role === 'superadmin') return;
  const row = await one<{ can_send_push: boolean }>(
    'SELECT can_send_push FROM admin_users WHERE id = $1',
    [admin.id]
  );
  if (!row?.can_send_push) {
    throw new HttpError(403, 'You do not have permission to send notifications', 'push_forbidden');
  }
}

function readAudience(value: unknown): Record<string, unknown> {
  const source = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const type = String(source.type || 'all');
  if (type === 'users') {
    const ids = Array.isArray(source.userIds)
      ? source.userIds.map(String).filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 500)
      : [];
    if (!ids.length) throw new HttpError(400, 'Choose at least one user', 'missing_audience');
    return { type: 'users', userIds: [...new Set(ids)] };
  }
  if (type === 'segment') {
    const segment = String(source.segment || '');
    if (!AUDIENCE_SEGMENTS.some((item) => item.key === segment)) {
      throw new HttpError(400, 'Unknown segment', 'invalid_segment');
    }
    return { type: 'segment', segment };
  }
  if (type === 'offline') return { type: 'offline' };
  return { type: 'all' };
}

function readImageUrl(value: unknown): string | null {
  const text = String(value || '').trim();
  if (!text) return null;
  if (!/^(https?:\/\/|\/uploads\/)/i.test(text)) {
    throw new HttpError(400, 'Image must be an https URL or an uploaded file', 'invalid_image');
  }
  return text.slice(0, 1000);
}

function readRoute(value: unknown): string | null {
  const text = String(value || '').trim();
  if (!text) return null;
  if (!text.startsWith('/')) throw new HttpError(400, 'Route must start with /', 'invalid_route');
  return text.slice(0, 300);
}

router.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const settings = await getSettings(true);
    const [devices, deviceUsers, campaigns, deliveries] = await Promise.all([
      one<{ total: string }>('SELECT count(*)::text AS total FROM device_tokens WHERE is_active'),
      one<{ total: string }>('SELECT count(DISTINCT user_id)::text AS total FROM device_tokens WHERE is_active'),
      q<CampaignRow>('SELECT * FROM push_campaigns ORDER BY created_at DESC LIMIT 60'),
      one<{ sent: string; failed: string; pending: string }>(
        `SELECT
           count(*) FILTER (WHERE status = 'sent')::text AS sent,
           count(*) FILTER (WHERE status = 'failed')::text AS failed,
           count(*) FILTER (WHERE status = 'pending')::text AS pending
         FROM push_deliveries WHERE created_at > now() - interval '24 hours'`
      ),
    ]);
    const staff =
      admin.role === 'superadmin'
        ? await q<{ id: string; username: string; display_name: string; role: string; can_send_push: boolean }>(
            `SELECT id, username, display_name, role, can_send_push
               FROM admin_users ORDER BY created_at ASC`
          )
        : [];
    res.json({
      configured: Boolean(fcmConfig()),
      enabled: settings.push_enabled,
      devices: { total: Number(devices?.total || 0), users: Number(deviceUsers?.total || 0) },
      deliveries24h: {
        sent: Number(deliveries?.sent || 0),
        failed: Number(deliveries?.failed || 0),
        pending: Number(deliveries?.pending || 0),
      },
      campaigns: campaigns.map(serializeCampaign),
      staff: staff.map((row) => ({
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        role: row.role,
        canSendPush: row.can_send_push,
      })),
      segments: AUDIENCE_SEGMENTS,
      categories: PUSH_CATEGORIES.map((key) => ({ key, label: PUSH_CATEGORY_LABELS[key] })),
    });
  })
);

/** Pause / resume the whole delivery engine. */
router.post(
  '/toggle',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    if (admin.role !== 'superadmin') {
      throw new HttpError(403, 'Only the general admin can change this switch', 'forbidden_role');
    }
    const settings = await updateSettings({ push_enabled: Boolean(req.body?.enabled) });
    res.json({ enabled: settings.push_enabled });
  })
);

router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const term = String(req.query.q || '').trim();
    if (term.length < 2) {
      res.json({ users: [] });
      return;
    }
    const rows = await q<{
      id: string;
      username: string;
      display_name: string;
      avatar_url: string | null;
      last_seen_at: string | null;
    }>(
      `SELECT id, username, display_name, avatar_url, last_seen_at
         FROM users
        WHERE is_bot = false AND is_banned = false
          AND (username ILIKE $1 OR display_name ILIKE $1 OR id::text = $2)
        ORDER BY last_seen_at DESC NULLS LAST
        LIMIT 20`,
      [`%${term}%`, term]
    );
    res.json({
      users: rows.map((row) => ({
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_url,
        lastSeenAt: row.last_seen_at,
      })),
    });
  })
);

router.post(
  '/upload',
  imageUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'No image uploaded', 'missing_file');
    res.status(201).json({ url: `/uploads/${req.file.filename}` });
  })
);

router.post(
  '/send',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    await assertPushAccess(admin);
    const settings = await getSettings(true);
    if (!settings.push_enabled) {
      throw new HttpError(409, 'Notification delivery is paused', 'push_paused');
    }

    const title = String(req.body?.title || '').trim().slice(0, 120);
    const body = String(req.body?.body || '').trim().slice(0, 800);
    if (!title) throw new HttpError(400, 'Notification title is required', 'missing_title');
    const kind = KINDS.has(String(req.body?.kind)) ? String(req.body.kind) : 'admin';
    const priority = req.body?.priority === 'normal' ? 'normal' : 'high';
    const audience = readAudience(req.body?.audience);
    const imageUrl = readImageUrl(req.body?.imageUrl);
    const route = readRoute(req.body?.route);

    let scheduledAt: string | null = null;
    if (req.body?.scheduledAt) {
      const when = new Date(String(req.body.scheduledAt));
      if (Number.isNaN(when.getTime())) throw new HttpError(400, 'Invalid schedule time', 'invalid_schedule');
      scheduledAt = when.toISOString();
    }

    const campaign = await one<CampaignRow>(
      `INSERT INTO push_campaigns
         (title, body, image_url, route, kind, priority, audience, status, scheduled_at, created_by, created_by_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11)
       RETURNING *`,
      [
        title,
        body,
        imageUrl,
        route,
        kind,
        priority,
        JSON.stringify(audience),
        scheduledAt ? 'scheduled' : 'draft',
        scheduledAt,
        admin.id,
        admin.display_name || admin.username,
      ]
    );
    if (!campaign) throw new HttpError(500, 'Could not create the notification', 'campaign_create_failed');

    if (!scheduledAt) {
      const result = await runCampaign(campaign.id);
      const fresh = await one<CampaignRow>('SELECT * FROM push_campaigns WHERE id = $1', [campaign.id]);
      res.status(201).json({ campaign: fresh ? serializeCampaign(fresh) : serializeCampaign(campaign), result });
      return;
    }
    res.status(201).json({ campaign: serializeCampaign(campaign) });
  })
);

router.patch(
  '/campaigns/:id',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    await assertPushAccess(admin);
    const existing = await one<CampaignRow>('SELECT * FROM push_campaigns WHERE id = $1', [req.params.id]);
    if (!existing) throw new HttpError(404, 'Notification not found', 'campaign_not_found');
    if (!['scheduled', 'paused'].includes(existing.status)) {
      throw new HttpError(400, 'Only a scheduled notification can be edited', 'campaign_locked');
    }

    const title = req.body?.title !== undefined ? String(req.body.title).trim().slice(0, 120) : existing.title;
    const body = req.body?.body !== undefined ? String(req.body.body).trim().slice(0, 800) : existing.body;
    if (!title) throw new HttpError(400, 'Notification title is required', 'missing_title');
    const kind = KINDS.has(String(req.body?.kind)) ? String(req.body.kind) : existing.kind;
    const priority =
      req.body?.priority === 'normal' ? 'normal' : req.body?.priority === 'high' ? 'high' : existing.priority;
    const audience = req.body?.audience !== undefined ? readAudience(req.body.audience) : existing.audience;
    const imageUrl =
      req.body?.imageUrl !== undefined ? readImageUrl(req.body.imageUrl) : existing.image_url;
    const route = req.body?.route !== undefined ? readRoute(req.body.route) : existing.route;

    let scheduledAt = existing.scheduled_at;
    if (req.body?.scheduledAt !== undefined) {
      if (!req.body.scheduledAt) throw new HttpError(400, 'Schedule time is required', 'invalid_schedule');
      const when = new Date(String(req.body.scheduledAt));
      if (Number.isNaN(when.getTime())) throw new HttpError(400, 'Invalid schedule time', 'invalid_schedule');
      scheduledAt = when.toISOString();
    }
    const status = req.body?.status === 'paused' ? 'paused' : req.body?.status === 'scheduled' ? 'scheduled' : existing.status;

    const updated = await one<CampaignRow>(
      `UPDATE push_campaigns
          SET title = $2, body = $3, image_url = $4, route = $5, kind = $6, priority = $7,
              audience = $8::jsonb, scheduled_at = $9, status = $10, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [existing.id, title, body, imageUrl, route, kind, priority, JSON.stringify(audience), scheduledAt, status]
    );
    res.json({ campaign: updated ? serializeCampaign(updated) : null });
  })
);

router.delete(
  '/campaigns/:id',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    await assertPushAccess(admin);
    const cancelled = await one<CampaignRow>(
      `UPDATE push_campaigns SET status = 'cancelled', updated_at = now()
        WHERE id = $1 AND status IN ('scheduled', 'paused') RETURNING *`,
      [req.params.id]
    );
    if (!cancelled) {
      throw new HttpError(400, 'Only a scheduled notification can be cancelled', 'campaign_locked');
    }
    res.json({ campaign: serializeCampaign(cancelled) });
  })
);

router.post(
  '/campaigns/:id/send',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    await assertPushAccess(admin);
    const result = await runCampaign(req.params.id);
    const fresh = await one<CampaignRow>('SELECT * FROM push_campaigns WHERE id = $1', [req.params.id]);
    res.json({ campaign: fresh ? serializeCampaign(fresh) : null, result });
  })
);

/** Test send to one real account (the admin picks a member). */
router.post(
  '/test',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    await assertPushAccess(admin);
    if (!fcmConfig()) {
      throw new HttpError(503, 'FCM is not configured on the server', 'push_unconfigured');
    }
    const userId = String(req.body?.userId || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new HttpError(400, 'Choose a user', 'missing_user');
    const result = await pushToUsers([userId], {
      title: String(req.body?.title || 'يلا فون').slice(0, 120),
      body: String(req.body?.body || 'إشعار تجريبي من الإدارة').slice(0, 500),
      category: 'admin',
      kind: 'test',
      priority: 'high',
      route: '/notifications',
    });
    res.json(result);
  })
);

/** General admin grants/revokes the send permission for a staff account. */
router.patch(
  '/staff/:id',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    if (admin.role !== 'superadmin') {
      throw new HttpError(403, 'Only the general admin can grant this permission', 'forbidden_role');
    }
    const updated = await one<{ id: string; can_send_push: boolean }>(
      `UPDATE admin_users SET can_send_push = $2 WHERE id = $1 RETURNING id, can_send_push`,
      [req.params.id, Boolean(req.body?.canSendPush)]
    );
    if (!updated) throw new HttpError(404, 'Staff account not found', 'staff_not_found');
    res.json({ id: updated.id, canSendPush: updated.can_send_push });
  })
);

/** Preview the exact audience size before sending. */
router.post(
  '/audience',
  asyncHandler(async (req, res) => {
    const audience = readAudience(req.body?.audience);
    const users = await resolveAudience(audience);
    res.json({ users: users.length });
  })
);

export default router;
