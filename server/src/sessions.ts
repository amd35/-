import type { Request } from 'express';
import { one, tx } from './db';
import { closeSessions } from './realtime';

/**
 * One active session per account.
 *
 * Every successful sign-in opens a row in `user_sessions` and revokes the account's
 * previous rows in the same transaction — so the new device is signed in first, and
 * the old one is cut off only once that sign-in has really succeeded. The partial
 * unique index `user_sessions_one_active_idx` keeps a second live session impossible
 * even if two sign-ins race each other.
 */

/** A readable device label built from the user agent (never a secret). */
export function deviceLabel(req: Request): string {
  const ua = String(req.headers['user-agent'] || '');
  if (!ua) return 'جهاز غير معروف';
  const os = /android/i.test(ua)
    ? 'Android'
    : /iphone|ipad|ipod/i.test(ua)
      ? 'iOS'
      : /windows/i.test(ua)
        ? 'Windows'
        : /macintosh|mac os/i.test(ua)
          ? 'macOS'
          : /linux/i.test(ua)
            ? 'Linux'
            : 'جهاز';
  const app = /yalla|capacitor/i.test(ua)
    ? 'تطبيق يلا فون'
    : /edg\//i.test(ua)
      ? 'Edge'
      : /firefox|fxios/i.test(ua)
        ? 'Firefox'
        : /chrome|crios/i.test(ua)
          ? 'Chrome'
          : /safari/i.test(ua)
            ? 'Safari'
            : 'متصفح';
  return `${os} · ${app}`;
}

/**
 * Opens the new session and revokes every older one of the same account.
 * Returns the new session id — the JWT carries it as `sid`.
 */
export async function openSession(
  userId: string,
  method: string,
  req: Request
): Promise<string> {
  const device = deviceLabel(req);
  const ip = req.ip || null;
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 300) || null;

  const { sessionId, revoked } = await tx(async (c) => {
    // Serializes two sign-ins of the same account so they cannot both stay active.
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [userId]);
    const previous = await c.query<{ id: string }>(
      `UPDATE user_sessions SET revoked_at = now(), revoked_reason = 'new_login'
       WHERE user_id = $1 AND revoked_at IS NULL RETURNING id`,
      [userId]
    );
    const created = await c.query<{ id: string }>(
      `INSERT INTO user_sessions (user_id, method, device, ip, user_agent)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [userId, method, device, ip, userAgent]
    );
    return { sessionId: created.rows[0].id, revoked: previous.rows.map((row) => row.id) };
  });

  // The old device is told why and disconnected right after the commit.
  if (revoked.length) closeSessions(revoked, 'new_login');
  return sessionId;
}

/** Ends one session (sign-out, or the admin «إنهاء الجلسة» action). */
export async function revokeSession(sessionId: string, reason: string): Promise<boolean> {
  const row = await one<{ id: string }>(
    `UPDATE user_sessions SET revoked_at = now(), revoked_reason = $2
     WHERE id::text = $1 AND revoked_at IS NULL RETURNING id`,
    [sessionId, reason]
  );
  if (!row) return false;
  closeSessions([row.id], reason);
  return true;
}

/** Ends every live session of an account. */
export async function revokeAllSessions(userId: string, reason: string): Promise<number> {
  const rows = await tx(async (c) => {
    const result = await c.query<{ id: string }>(
      `UPDATE user_sessions SET revoked_at = now(), revoked_reason = $2
       WHERE user_id = $1 AND revoked_at IS NULL RETURNING id`,
      [userId, reason]
    );
    return result.rows.map((row) => row.id);
  });
  if (rows.length) closeSessions(rows, reason);
  return rows.length;
}

/** A live session lookup used by the API and the WebSocket gateway. */
export async function sessionActive(sessionId: string, userId?: string): Promise<boolean> {
  const row = await one<{ id: string }>(
    `SELECT id FROM user_sessions
     WHERE id::text = $1 AND revoked_at IS NULL ${userId ? 'AND user_id = $2' : ''} LIMIT 1`,
    userId ? [sessionId, userId] : [sessionId]
  );
  return Boolean(row);
}
