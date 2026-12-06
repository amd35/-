import { Router } from 'express';
import { one, q } from '../db';
import { reqUser, requireAuth } from '../auth';
import {
  PUSH_CATEGORIES,
  PUSH_CATEGORY_LABELS,
  pushConfigured,
  pushToUsers,
} from '../push';
import { asyncHandler, HttpError } from '../utils';

const router = Router();

/** Everything the app needs to register its device and show the user's choices. */
router.get(
  '/config',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const row = await one<{ notify_prefs: Record<string, boolean> | null }>(
      'SELECT notify_prefs FROM users WHERE id = $1',
      [me]
    );
    const prefs: Record<string, boolean> = {};
    for (const key of PUSH_CATEGORIES) prefs[key] = row?.notify_prefs?.[key] !== false;
    res.json({
      configured: pushConfigured(),
      categories: PUSH_CATEGORIES.map((key) => ({ key, label: PUSH_CATEGORY_LABELS[key] })),
      prefs,
    });
  })
);

/** Registers (or refreshes) one device token for the signed-in account. */
router.post(
  '/register',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const token = String(req.body?.token || '').trim();
    if (!token || token.length > 4096) throw new HttpError(400, 'Invalid device token', 'invalid_token');
    const platform = String(req.body?.platform || 'android').slice(0, 20);
    const deviceLabel = req.body?.deviceLabel ? String(req.body.deviceLabel).slice(0, 120) : null;
    const appVersion = req.body?.appVersion ? String(req.body.appVersion).slice(0, 40) : null;
    // A token always belongs to the account that registered it last (a shared
    // phone must never keep receiving the previous member's notifications).
    await q(
      `INSERT INTO device_tokens (user_id, token, platform, device_label, app_version)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (token) DO UPDATE SET
         user_id = EXCLUDED.user_id,
         platform = EXCLUDED.platform,
         device_label = EXCLUDED.device_label,
         app_version = EXCLUDED.app_version,
         is_active = true,
         updated_at = now(),
         last_seen_at = now()`,
      [me, token, platform, deviceLabel, appVersion]
    );
    res.status(201).json({ ok: true });
  })
);

router.post(
  '/unregister',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const token = String(req.body?.token || '').trim();
    if (token) {
      await q('DELETE FROM device_tokens WHERE token = $1 AND user_id = $2', [token, me]);
    }
    res.json({ ok: true });
  })
);

/** The member's own notification choices — respected by every push. */
router.patch(
  '/prefs',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const incoming = (req.body?.prefs ?? {}) as Record<string, unknown>;
    const current = await one<{ notify_prefs: Record<string, boolean> | null }>(
      'SELECT notify_prefs FROM users WHERE id = $1',
      [me]
    );
    const next: Record<string, boolean> = { ...(current?.notify_prefs || {}) };
    for (const key of PUSH_CATEGORIES) {
      if (key in incoming) next[key] = Boolean(incoming[key]);
    }
    await q('UPDATE users SET notify_prefs = $2::jsonb WHERE id = $1', [me, JSON.stringify(next)]);
    res.json({ prefs: next });
  })
);

/** Sends one test notification to the caller's own devices. */
router.post(
  '/test',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    if (!pushConfigured()) {
      throw new HttpError(503, 'Push is not configured on the server', 'push_unconfigured');
    }
    const result = await pushToUsers([me], {
      title: String(req.body?.title || 'يلا فون').slice(0, 80),
      body: String(req.body?.body || 'إشعار تجريبي من يلا فون').slice(0, 300),
      category: 'admin',
      kind: 'test',
      route: '/notifications',
      priority: 'high',
    });
    res.json(result);
  })
);

export default router;
