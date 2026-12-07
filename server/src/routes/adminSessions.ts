import { Router } from 'express';
import { one, q } from '../db';
import { requireAdmin, requireRole } from '../auth';
import { isOnline } from '../realtime';
import { revokeSession } from '../sessions';
import { HttpError, asyncHandler, isUuid } from '../utils';

/**
 * «إدارة جلسات المستخدمين»: every live account, its device and last sign-in, the
 * ended-session log, and the admin's own «إنهاء الجلسة» action. Reading and revoking
 * both re-check the admin role on the server; the panel is only a view over these routes.
 */
const router = Router();

router.use(requireAdmin());

router.get(
  '/stats',
  requireRole('superadmin', 'moderator'),
  asyncHandler(async (_req, res) => {
    const row = await one<Record<string, number>>(
      `SELECT (SELECT count(*) FROM user_sessions WHERE revoked_at IS NULL)::int AS active_sessions,
              (SELECT count(DISTINCT user_id) FROM user_sessions WHERE revoked_at IS NULL)::int AS active_accounts,
              (SELECT count(*) FROM user_sessions WHERE created_at > now() - interval '1 day')::int AS logins_today,
              (SELECT count(*) FROM user_sessions WHERE revoked_at IS NOT NULL)::int AS ended_sessions`
    );
    res.json(row);
  })
);

router.get(
  '/',
  requireRole('superadmin', 'moderator'),
  asyncHandler(async (req, res) => {
    const ended = String(req.query.status || 'active') === 'ended';
    const search = String(req.query.q || '').trim();
    const where = ['u.is_bot = false', ended ? 's.revoked_at IS NOT NULL' : 's.revoked_at IS NULL'];
    const params: unknown[] = [];
    if (search) {
      params.push(`%${search}%`);
      where.push(`(u.username ILIKE $${params.length} OR u.display_name ILIKE $${params.length})`);
    }
    const rows = await q(
      `SELECT s.id, s.user_id, u.username, u.display_name, u.avatar_url,
              s.method, s.device, s.ip, s.created_at, s.last_seen_at,
              s.revoked_at, s.revoked_reason
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE ${where.join(' AND ')}
       ORDER BY ${ended ? 's.revoked_at DESC' : 's.last_seen_at DESC'}
       LIMIT 100`,
      params
    );
    res.json({
      sessions: rows.map((row) => ({
        ...row,
        online: !row.revoked_at && isOnline(String(row.user_id)),
      })),
    });
  })
);

router.post(
  '/:id/revoke',
  requireRole('superadmin', 'moderator'),
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'Session not found', 'session_not_found');
    const done = await revokeSession(req.params.id, 'admin');
    if (!done) throw new HttpError(404, 'This session is already ended', 'session_not_found');
    res.json({ revoked: true });
  })
);

export default router;
