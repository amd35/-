import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { one, q } from './db';
import { HttpError } from './utils';

export const JWT_SECRET = process.env.SECRET_KEY || 'connect-plus-dev-secret';

export interface TokenPayload {
  sub: string;
  kind: 'user' | 'admin';
  /** Session generation; a mismatch with `users.token_version` means «خروج من كل الأجهزة». */
  ver?: number;
  /** The one active device session (`user_sessions.id`). One account, one live session. */
  sid?: string;
}

export function signUserToken(userId: string, version = 0, sessionId?: string): string {
  return jwt.sign(
    { sub: userId, kind: 'user', ver: version, ...(sessionId ? { sid: sessionId } : {}) } satisfies TokenPayload,
    JWT_SECRET,
    { expiresIn: '30d' }
  );
}

export function signAdminToken(adminId: string): string {
  return jwt.sign({ sub: adminId, kind: 'admin' } satisfies TokenPayload, JWT_SECRET, {
    expiresIn: '12h',
  });
}

export function verifyToken(token: string): TokenPayload {
  let payload: string | jwt.JwtPayload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch {
    // Expired/malformed tokens are an auth failure, not a server error.
    throw new HttpError(401, 'Invalid or expired token', 'invalid_token');
  }
  if (typeof payload === 'string' || !payload.sub || !payload.kind) {
    throw new HttpError(401, 'Invalid token', 'invalid_token');
  }
  return {
    sub: String(payload.sub),
    kind: payload.kind as 'user' | 'admin',
    ver: typeof payload.ver === 'number' ? payload.ver : undefined,
    sid: typeof payload.sid === 'string' ? payload.sid : undefined,
  };
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

export async function currentUser(req: Request) {
  const token = bearerToken(req);
  if (!token) throw new HttpError(401, 'Authentication required', 'unauthenticated');
  let payload: TokenPayload;
  try {
    payload = verifyToken(token);
  } catch {
    throw new HttpError(401, 'Session expired, please sign in again', 'invalid_token');
  }
  if (payload.kind !== 'user') throw new HttpError(403, 'Not a user session', 'forbidden');
  const user = await one<{
    id: string;
    username: string;
    display_name: string;
    is_banned: boolean;
    ban_reason: string | null;
    avatar_url: string | null;
    suspended_until: string | null;
    token_version: number;
    session_id: string | null;
    session_revoked_at: string | null;
    session_revoked_reason: string | null;
  }>(
    `SELECT u.id, u.username, u.display_name, u.avatar_url, u.is_banned, u.ban_reason,
            u.suspended_until, u.token_version,
            s.id AS session_id, s.revoked_at AS session_revoked_at,
            s.revoked_reason AS session_revoked_reason
     FROM users u
     LEFT JOIN user_sessions s ON s.id::text = $2 AND s.user_id = u.id
     WHERE u.id = $1`,
    [payload.sub, payload.sid ?? null]
  );
  if (!user) throw new HttpError(401, 'Account not found', 'account_missing');
  // «الخروج من جميع الأجهزة» bumps the stored generation, so every older token dies here.
  if (Number(payload.ver ?? 0) !== Number(user.token_version ?? 0)) {
    throw new HttpError(401, 'Session ended, please sign in again', 'session_revoked');
  }
  // One account, one live session: the token must carry the session row that is still open.
  // A token without `sid` predates the session system and is signed out once.
  if (!payload.sid || !user.session_id) {
    throw new HttpError(401, 'Session ended, please sign in again', 'session_revoked');
  }
  if (user.session_revoked_at) {
    // `new_login` = another device signed in; anything else was ended on purpose.
    const code = user.session_revoked_reason === 'new_login' ? 'session_replaced' : 'session_ended';
    throw new HttpError(401, 'Session ended, please sign in again', code);
  }
  // A banned account can still sign in to read the penalty and file an appeal;
  // every write path calls assertCapability(), which blocks it server-side.
  return user;
}

export interface AuthedUser {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  is_banned: boolean;
  ban_reason: string | null;
  /** The live session this request arrived on (`user_sessions.id`). */
  session_id?: string;
}

export type AdminRole = 'superadmin' | 'moderator' | 'accountant';

export interface AuthedAdmin {
  id: string;
  username: string;
  display_name: string;
  role: AdminRole;
}

export function reqUser(req: Request): AuthedUser {
  return (req as Request & { user: AuthedUser }).user;
}

export function reqAdmin(req: Request): AuthedAdmin {
  return (req as Request & { admin: AuthedAdmin }).admin;
}

export function requireAuth() {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const user = await currentUser(req);
      // A banned or suspended account is read-only everywhere except filing an
      // appeal, so a new login/session can never bypass the penalty.
      const restricted =
        user.is_banned ||
        Boolean(user.suspended_until && new Date(user.suspended_until).getTime() > Date.now());
      const mayWriteWhileRestricted = req.originalUrl.startsWith('/api/security/appeals');
      if (restricted && req.method !== 'GET' && req.method !== 'HEAD' && !mayWriteWhileRestricted) {
        throw new HttpError(
          403,
          user.is_banned ? user.ban_reason || 'This account is banned' : 'Your account is temporarily suspended',
          user.is_banned ? 'banned' : 'account_suspended',
          { until: user.suspended_until, permanent: user.is_banned }
        );
      }
      (req as Request & { user: typeof user }).user = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export async function currentAdmin(req: Request) {
  const token = bearerToken(req);
  if (!token) throw new HttpError(401, 'Authentication required', 'unauthenticated');
  let payload: TokenPayload;
  try {
    payload = verifyToken(token);
  } catch {
    throw new HttpError(401, 'Session expired, please sign in again', 'invalid_token');
  }
  if (payload.kind === 'admin') {
    const admin = await one<{
      id: string;
      username: string;
      display_name: string;
      role: AdminRole;
      is_active: boolean;
    }>('SELECT id, username, display_name, role, is_active FROM admin_users WHERE id = $1', [
      payload.sub,
    ]);
    if (!admin) throw new HttpError(401, 'Admin account not found', 'account_missing');
    if (!admin.is_active) throw new HttpError(403, 'This staff account is disabled', 'admin_disabled');
    return admin;
  }
  if (payload.kind !== 'user') throw new HttpError(403, 'Admin access required', 'forbidden');
  // The app session must still be the account's live one: a device signed out by a
  // newer sign-in can never keep managing the platform with an old token.
  const live = payload.sid
    ? await one(
        `SELECT 1 FROM user_sessions
         WHERE id::text = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [payload.sid, payload.sub]
      )
    : null;
  if (!live) throw new HttpError(401, 'Session ended, please sign in again', 'session_ended');
  // An app account flagged as admin (users.is_admin) manages everything from inside
  // the app with its own session, using the general admin account as its identity so
  // every audit column that references admin_users stays valid.
  const flagged = await one<{ is_admin: boolean }>('SELECT is_admin FROM users WHERE id = $1', [
    payload.sub,
  ]);
  if (!flagged?.is_admin) throw new HttpError(403, 'Admin access required', 'forbidden');
  const general = await one<{
    id: string;
    username: string;
    display_name: string;
    role: AdminRole;
  }>('SELECT id, username, display_name, role FROM admin_users ORDER BY created_at LIMIT 1');
  if (!general) throw new HttpError(403, 'Admin access required', 'forbidden');
  return general;
}

export function requireAdmin() {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      (req as Request & { admin: Awaited<ReturnType<typeof currentAdmin>> }).admin =
        await currentAdmin(req);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Role guard for routes behind `requireAdmin()`. The general manager
 * (`superadmin`) can do everything; `accountant` handles money and payouts;
 * `moderator` handles operations but never money.
 */
export function requireRole(...roles: AdminRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      const admin = reqAdmin(req);
      if (!roles.includes(admin.role)) {
        throw new HttpError(403, 'You do not have permission for this action', 'forbidden_role', {
          role: admin.role,
          allowed: roles,
        });
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** Simple server-side brute-force guard, keyed by identifier + action. */
export async function assertNotThrottled(identifier: string, kind: string): Promise<void> {
  const row = await one<{ count: string }>(
    `SELECT count(*)::text AS count FROM auth_attempts
     WHERE identifier = $1 AND kind = $2 AND created_at > now() - interval '15 minutes'`,
    [identifier, kind]
  );
  if (Number(row?.count || 0) >= 12) {
    throw new HttpError(429, 'Too many attempts. Please try again later.', 'too_many_attempts');
  }
}

export async function recordAttempt(identifier: string, kind: string): Promise<void> {
  await q('INSERT INTO auth_attempts (identifier, kind) VALUES ($1, $2)', [identifier, kind]);
}

export async function clearAttempts(identifier: string, kind: string): Promise<void> {
  await q('DELETE FROM auth_attempts WHERE identifier = $1 AND kind = $2', [identifier, kind]);
}
