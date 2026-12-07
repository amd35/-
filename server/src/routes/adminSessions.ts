import { Router } from 'express';
import { one, q } from '../db';
import { requireAdmin } from '../auth';
import { revokeSession } from '../sessions';
import { closeSessionSockets } from '../realtime';
import { HttpError, asyncHandler } from '../utils';

const router = Router();
router.use(requireAdmin());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface SessionRow {
  id: string;
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  device: string | null;
  ip: string | null;
  user_agent: string | null;
  created_at: string;
  last_seen_at: string;
  revoked_at: string | null;
  revoke_reason: string | null;
}

function serialize(row: SessionRow) {
  return {
    id: row.id,
    userId: row.user_id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    device: row.device || 'جهاز غير معروف',
    ip: row.ip,
    userAgent: row.user_agent,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    revokedAt: row.revoked_at,
    revokeReason: row.revoke_reason,
  };
}

/**
 * «إدارة جلسات المستخدمين»: the one active session of every account, the devices
 * connected right now, the sign-in log and the sessions that already ended.
 */
router.get(
  '/sessions',
  asyncHandler(async (req, res) => {
    const status = String(req.query.status || 'active') === 'ended' ? 'ended' : 'active';
    const search = String(req.query.q || '').trim().slice(0, 60);
    const where = [status === 'active' ? 's.revoked_at IS NULL' : 's.revoked_at IS NOT NULL'];
    const params: unknown[] = [];
    if (search) {
      params.push(`%${search}%`);
      where.push(
        `(u.username ILIKE $${params.length} OR u.display_name ILIKE $${params.length} OR u.email ILIKE $${params.length})`
      );
    }
    const order = status === 'active' ? 's.last_seen_at DESC' : 's.revoked_at DESC';
    const [rows, stats] = await Promise.all([
      q<SessionRow>(
        `SELECT s.id, s.user_id, u.username, u.display_name, u.avatar_url,
                s.device, s.ip, s.user_agent, s.created_at, s.last_seen_at,
                s.revoked_at, s.revoke_reason
           FROM user_sessions s
           JOIN users u ON u.id = s.user_id
          WHERE ${where.join(' AND ')}
          ORDER BY ${order}
          LIMIT 200`,
        params
      ),
      one<{ active: string; accounts: string; ended: string; logins: string }>(
        `SELECT
           (SELECT count(*) FROM user_sessions WHERE revoked_at IS NULL)::text AS active,
           (SELECT count(DISTINCT user_id) FROM user_sessions WHERE revoked_at IS NULL)::text AS accounts,
           (SELECT count(*) FROM user_sessions WHERE revoked_at >= now() - interval '24 hours')::text AS ended,
           (SELECT count(*) FROM login_events WHERE created_at >= now() - interval '24 hours')::text AS logins`
      ),
    ]);
    res.json({
      status,
      sessions: rows.map(serialize),
      stats: {
        active: Number(stats?.active ?? 0),
        accounts: Number(stats?.accounts ?? 0),
        ended24h: Number(stats?.ended ?? 0),
        logins24h: Number(stats?.logins ?? 0),
      },
    });
  })
);

/** Ends one session at once: its device is signed out on the next call and socket. */
router.delete(
  '/sessions/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || '');
    if (!UUID.test(id)) throw new HttpError(400, 'جلسة غير صالحة', 'invalid_session');
    const row = await one<{ id: string; user_id: string }>(
      'SELECT id, user_id FROM user_sessions WHERE id = $1',
      [id]
    );
    if (!row) throw new HttpError(404, 'الجلسة غير موجودة', 'session_missing');
    await revokeSession(id, 'admin');
    closeSessionSockets(id);
    res.json({ ended: true, sessionId: id, userId: row.user_id });
  })
);

export default router;
