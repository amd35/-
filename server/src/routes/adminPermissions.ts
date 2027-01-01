import { Router } from 'express';
import { one, q } from '../db';
import { reqAdmin, requireAdmin, requireRole } from '../auth';
import {
  MEMBER_PERMISSIONS,
  PERMISSION_GROUPS,
  PERMISSION_PRESETS,
  PROFILE_PERMISSION_CATALOG,
  directPermissions,
  effectivePermissions,
  expandPermissions,
  isValidPermission,
  permissionLabel,
  presetByKey,
} from '../permissions';
import { activeRankFor, serializeRankInfo } from '../ranks';
import { HttpError, asyncHandler } from '../utils';

const router = Router();
router.use(requireAdmin());

/** The target may be addressed by uuid or by the member's numeric account ID. */
async function targetUser(value: unknown): Promise<{ id: string; username: string; displayName: string }> {
  const target = String(value ?? '').trim();
  if (!target) throw new HttpError(400, 'Enter a user ID', 'invalid_user');
  const user = await one<{ id: string; username: string; display_name: string }>(
    `SELECT id, username, display_name FROM users
     WHERE is_bot = false AND is_support = false AND (id::text = $1 OR username = $1)
     LIMIT 1`,
    [target]
  );
  if (!user) throw new HttpError(404, 'User not found', 'user_not_found');
  return { id: user.id, username: user.username, displayName: user.display_name };
}

async function logGrant(
  action: 'grant' | 'revoke',
  targetUserId: string,
  permission: string,
  actorName: string,
  actorId: string | null
): Promise<void> {
  await q(
    `INSERT INTO permission_grants_log (actor_kind, actor_id, actor_name, target_user_id, permission, action)
     VALUES ('admin', $1, $2, $3, $4, $5)`,
    [actorId, actorName, targetUserId, permission, action]
  );
}

router.get(
  '/permissions/catalog',
  asyncHandler(async (_req, res) => {
    res.json({
      permissions: PROFILE_PERMISSION_CATALOG,
      groups: PERMISSION_GROUPS,
      memberPermissions: MEMBER_PERMISSIONS,
      presets: PERMISSION_PRESETS,
    });
  })
);

router.get(
  '/users/:id/permissions',
  asyncHandler(async (req, res) => {
    const user = await targetUser(req.params.id);
    const [direct, effective, rank] = await Promise.all([
      directPermissions(user.id),
      effectivePermissions(user.id),
      activeRankFor(user.id),
    ]);
    res.json({
      user,
      direct,
      effective,
      expanded: expandPermissions(effective),
      rank: rank ? serializeRankInfo(rank) : null,
    });
  })
);

router.post(
  '/users/:id/permissions',
  requireRole('superadmin'),
  asyncHandler(async (req, res) => {
    const user = await targetUser(req.params.id);
    const raw = req.body?.permissions;
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const keys = [...new Set(list.map((item) => String(item)).filter((item) => isValidPermission(item)))];
    if (!keys.length) throw new HttpError(400, 'Choose at least one permission', 'invalid_permission');
    const admin = reqAdmin(req);
    for (const key of keys) {
      const inserted = await one<{ permission: string }>(
        `INSERT INTO user_permissions (user_id, permission, granted_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, permission) DO NOTHING
         RETURNING permission`,
        [user.id, key, admin.id]
      );
      if (inserted) await logGrant('grant', user.id, key, admin.display_name || admin.username, admin.id);
    }
    res.json({ direct: await directPermissions(user.id), effective: await effectivePermissions(user.id) });
  })
);

/** One tap: the whole bundle a job needs (وكيل شحن، وكيل مضيفين، موظف رسمي…). */
router.post(
  '/users/:id/permissions/preset/:preset',
  requireRole('superadmin'),
  asyncHandler(async (req, res) => {
    const user = await targetUser(req.params.id);
    const preset = presetByKey(String(req.params.preset));
    if (!preset) throw new HttpError(404, 'Unknown preset', 'unknown_preset');
    const keys = preset.permissions.filter((key) => isValidPermission(key));
    if (!keys.length) throw new HttpError(400, 'This preset has no permissions', 'invalid_permission');
    const admin = reqAdmin(req);
    const actorName = admin.display_name || admin.username;
    for (const key of keys) {
      const inserted = await one<{ permission: string }>(
        `INSERT INTO user_permissions (user_id, permission, granted_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, permission) DO NOTHING
         RETURNING permission`,
        [user.id, key, admin.id]
      );
      if (inserted) await logGrant('grant', user.id, key, actorName, admin.id);
    }
    res.json({
      preset: preset.key,
      label: preset.label,
      granted: keys,
      direct: await directPermissions(user.id),
      effective: await effectivePermissions(user.id),
    });
  })
);

router.delete(
  '/users/:id/permissions/:permission',
  requireRole('superadmin'),
  asyncHandler(async (req, res) => {
    const user = await targetUser(req.params.id);
    const key = String(req.params.permission);
    const removed = await one<{ permission: string }>(
      'DELETE FROM user_permissions WHERE user_id = $1 AND permission = $2 RETURNING permission',
      [user.id, key]
    );
    const admin = reqAdmin(req);
    if (removed) await logGrant('revoke', user.id, key, admin.display_name || admin.username, admin.id);
    res.json({ direct: await directPermissions(user.id), effective: await effectivePermissions(user.id) });
  })
);

router.get(
  '/permission-grants',
  asyncHandler(async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 300);
    const rows = await q<{
      id: string;
      actor_name: string;
      permission: string;
      action: string;
      created_at: string;
      target_name: string | null;
      target_display: string | null;
    }>(
      `SELECT l.id::text, l.actor_name, l.permission, l.action, l.created_at,
              u.username AS target_name, u.display_name AS target_display
       FROM permission_grants_log l
       LEFT JOIN users u ON u.id = l.target_user_id
       ORDER BY l.created_at DESC
       LIMIT $1`,
      [limit]
    );
    res.json({
      grants: rows.map((row) => ({
        id: row.id,
        actorName: row.actor_name,
        permission: row.permission,
        action: row.action,
        createdAt: row.created_at,
        targetName: row.target_name,
        targetDisplay: row.target_display,
      })),
    });
  })
);

/* ------------------------------------------------- profile function tiles */

router.get(
  '/profile-functions',
  asyncHandler(async (_req, res) => {
    const rows = await q(
      `SELECT id, key, name_ar, name_en, icon, url, permission, kind, sort_order, is_active
       FROM profile_functions ORDER BY sort_order, key`
    );
    res.json({
      functions: rows.map((row) => ({
        id: row.id,
        key: row.key,
        nameAr: row.name_ar,
        nameEn: row.name_en,
        icon: row.icon,
        url: row.url,
        permission: row.permission,
        kind: row.kind,
        sortOrder: row.sort_order,
        isActive: row.is_active,
      })),
    });
  })
);

router.post(
  '/profile-functions',
  requireRole('superadmin'),
  asyncHandler(async (req, res) => {
    const nameAr = String(req.body?.nameAr ?? '').trim().slice(0, 60);
    if (!nameAr) throw new HttpError(400, 'Enter a function name', 'invalid_name');
    const url = String(req.body?.url ?? '').trim().slice(0, 300) || '/';
    const icon = String(req.body?.icon ?? 'sparkle').trim().slice(0, 40) || 'sparkle';
    const permission = req.body?.permission ? String(req.body.permission) : null;
    if (permission && !isValidPermission(permission)) {
      throw new HttpError(400, 'Unknown permission', 'invalid_permission');
    }
    const key =
      String(req.body?.key ?? '').trim().replace(/[^a-z0-9_]/gi, '_').toLowerCase().slice(0, 40) ||
      `custom_${Date.now().toString(36)}`;
    const exists = await one('SELECT 1 FROM profile_functions WHERE key = $1', [key]);
    if (exists) throw new HttpError(409, 'This function key already exists', 'key_taken');
    const sortOrder = Number(req.body?.sortOrder);
    const row = await one<{ id: string }>(
      `INSERT INTO profile_functions (key, name_ar, name_en, icon, url, permission, kind, sort_order, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, 'admin', $7, $8)
       RETURNING id`,
      [
        key,
        nameAr,
        String(req.body?.nameEn ?? '').trim().slice(0, 60),
        icon,
        url,
        permission,
        Number.isFinite(sortOrder) ? Math.trunc(sortOrder) : 400,
        req.body?.isActive === undefined ? true : Boolean(req.body.isActive),
      ]
    );
    if (!row) throw new HttpError(500, 'Could not create the function', 'create_failed');
    res.status(201).json({ id: row.id });
  })
);

router.patch(
  '/profile-functions/:id',
  requireRole('superadmin'),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const existing = await one<{ id: string }>('SELECT id FROM profile_functions WHERE id = $1', [id]);
    if (!existing) throw new HttpError(404, 'Function not found', 'function_not_found');
    const sets: string[] = [];
    const values: unknown[] = [];
    const push = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };
    if (req.body?.nameAr !== undefined) push('name_ar', String(req.body.nameAr).trim().slice(0, 60));
    if (req.body?.nameEn !== undefined) push('name_en', String(req.body.nameEn).trim().slice(0, 60));
    if (req.body?.icon !== undefined) push('icon', String(req.body.icon).trim().slice(0, 40));
    if (req.body?.url !== undefined) push('url', String(req.body.url).trim().slice(0, 300) || '/');
    if (req.body?.permission !== undefined) {
      const permission = req.body.permission ? String(req.body.permission) : null;
      if (permission && !isValidPermission(permission)) {
        throw new HttpError(400, 'Unknown permission', 'invalid_permission');
      }
      push('permission', permission);
    }
    if (req.body?.sortOrder !== undefined && Number.isFinite(Number(req.body.sortOrder))) {
      push('sort_order', Math.trunc(Number(req.body.sortOrder)));
    }
    if (req.body?.isActive !== undefined) push('is_active', Boolean(req.body.isActive));
    if (!sets.length) throw new HttpError(400, 'Nothing to update', 'empty_update');
    sets.push('updated_at = now()');
    values.push(id);
    await q(`UPDATE profile_functions SET ${sets.join(', ')} WHERE id = $${values.length}`, values);
    res.json({ ok: true });
  })
);

router.delete(
  '/profile-functions/:id',
  requireRole('superadmin'),
  asyncHandler(async (req, res) => {
    const row = await one<{ id: string; kind: string }>(
      'SELECT id, kind FROM profile_functions WHERE id = $1',
      [req.params.id]
    );
    if (!row) throw new HttpError(404, 'Function not found', 'function_not_found');
    if (row.kind === 'builtin') {
      // Built-in tiles are part of the reference design; hide them instead.
      await q('UPDATE profile_functions SET is_active = false, updated_at = now() WHERE id = $1', [row.id]);
      res.json({ ok: true, hidden: true });
      return;
    }
    await q('DELETE FROM profile_functions WHERE id = $1', [row.id]);
    res.json({ ok: true });
  })
);

export default router;
