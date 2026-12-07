import type { Request } from 'express';
import { one, q } from './db';

/**
 * «حساب واحد · جلسة نشطة واحدة».
 *
 * Every successful sign-in opens one `user_sessions` row and the JWT carries its id
 * (`sid`). The account's generation (`users.token_version`) is bumped at the same
 * time, so every older token — including the ones issued before this system existed —
 * stops working at once. The previous active row is marked `replaced`, which is what
 * lets the old device show the security notice instead of a generic expiry.
 */

export type SessionEndReason = 'replaced' | 'logout' | 'logout_all' | 'admin';

export interface SessionMeta {
  device: string;
  ip: string | null;
  userAgent: string | null;
}

/** A short human label for the device, shown in the admin sessions panel. */
export function deviceLabel(userAgent: string): string {
  const ua = userAgent.toLowerCase();
  if (!ua) return 'جهاز غير معروف';
  if (/ipad|tablet/.test(ua)) return 'تابلت';
  if (/android/.test(ua)) return /wv\)/.test(ua) ? 'تطبيق أندرويد' : 'متصفح أندرويد';
  if (/iphone|ipod/.test(ua)) return 'آيفون';
  if (/windows/.test(ua)) return 'ويندوز';
  if (/macintosh|mac os x/.test(ua)) return 'ماك';
  if (/linux/.test(ua)) return 'لينكس';
  return 'جهاز غير معروف';
}

export function sessionMeta(req: Request): SessionMeta {
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 300) || null;
  return {
    device: deviceLabel(userAgent || ''),
    ip: (req.ip || '').slice(0, 80) || null,
    userAgent,
  };
}

/**
 * Opens the account's single active session. Runs only after the credentials are
 * proven valid, so a failed sign-in never ends the session already in use.
 */
export async function createSession(
  userId: string,
  req: Request,
  reason: SessionEndReason = 'replaced'
): Promise<{ sessionId: string; version: number }> {
  const bumped = await one<{ token_version: number }>(
    'UPDATE users SET token_version = token_version + 1 WHERE id = $1 RETURNING token_version',
    [userId]
  );
  const version = Number(bumped?.token_version ?? 1);
  await q(
    `UPDATE user_sessions SET revoked_at = now(), revoke_reason = $2
      WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId, reason]
  );
  const { device, ip, userAgent } = sessionMeta(req);
  const row = await one<{ id: string }>(
    `INSERT INTO user_sessions (user_id, token_version, device, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [userId, version, device, ip, userAgent]
  );
  return { sessionId: String(row!.id), version };
}

export type SessionState = 'active' | 'replaced' | 'ended' | 'missing';

/** Whether the token's session may still act; `replaced` gets its own message. */
export async function sessionState(sessionId: string, userId: string): Promise<SessionState> {
  const row = await one<{ revoked_at: string | null; revoke_reason: string | null }>(
    'SELECT revoked_at, revoke_reason FROM user_sessions WHERE id = $1 AND user_id = $2',
    [sessionId, userId]
  );
  if (!row) return 'missing';
  if (!row.revoked_at) return 'active';
  return row.revoke_reason === 'replaced' ? 'replaced' : 'ended';
}

/** Refreshes «آخر نشاط» without a write on every request. */
export async function touchSession(sessionId: string): Promise<void> {
  await q(
    `UPDATE user_sessions SET last_seen_at = now()
      WHERE id = $1 AND last_seen_at < now() - interval '60 seconds'`,
    [sessionId]
  );
}

export async function revokeSession(
  sessionId: string,
  reason: SessionEndReason
): Promise<boolean> {
  const row = await one<{ id: string }>(
    `UPDATE user_sessions SET revoked_at = now(), revoke_reason = $2
      WHERE id = $1 AND revoked_at IS NULL RETURNING id`,
    [sessionId, reason]
  );
  return Boolean(row);
}

export async function revokeUserSessions(
  userId: string,
  reason: SessionEndReason,
  exceptSessionId?: string
): Promise<void> {
  await q(
    `UPDATE user_sessions SET revoked_at = now(), revoke_reason = $2
      WHERE user_id = $1 AND revoked_at IS NULL AND ($3::uuid IS NULL OR id <> $3::uuid)`,
    [userId, reason, exceptSessionId ?? null]
  );
}
