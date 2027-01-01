import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { one, q } from './db';
import { effectivePermissions, permissionsForAdminPath, satisfiesAny } from './permissions';
import { sessionState, touchSession } from './sessions';
import { HttpError } from './utils';

export const JWT_SECRET = process.env.SECRET_KEY || 'connect-plus-dev-secret';

export interface TokenPayload {
  sub: string;
  kind: 'user' | 'admin';
  /** Session generation; a mismatch with `users.token_version` means «خروج من كل الأجهزة». */
  ver?: number;
  /** The one active session row of this account (`user_sessions.id`). */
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
    is_guest: boolean;
    guest_expires_at: string | null;
    must_change_password: boolean;
  }>(
    `SELECT id, username, display_name, avatar_url, is_banned, ban_reason, suspended_until, token_version,
            is_guest, guest_expires_at, must_change_password
     FROM users WHERE id = $1`,
    [payload.sub]
  );
  if (!user) throw new HttpError(401, 'Account not found', 'account_missing');
  // «حساب واحد · جلسة نشطة واحدة»: the token names its session. A session replaced by
  // a newer sign-in — or ended by the member / the admin — may not act at all, so a
  // stale device can never send a message, start a call or move a balance. This check
  // comes first so a replaced device gets its own message instead of a generic expiry.
  if (payload.sid) {
    const state = await sessionState(payload.sid, user.id);
    if (state === 'replaced') {
      throw new HttpError(
        401,
        'تم تسجيل الدخول إلى حسابك من جهاز آخر — تم إنهاء جلستك الحالية حفاظاً على أمان حسابك',
        'session_replaced'
      );
    }
    if (state !== 'active') {
      throw new HttpError(401, 'Session ended, please sign in again', 'session_revoked');
    }
    void touchSession(payload.sid);
  }
  // «الخروج من جميع الأجهزة» bumps the stored generation, so every older token dies here.
  if (Number(payload.ver ?? 0) !== Number(user.token_version ?? 0)) {
    throw new HttpError(401, 'Session ended, please sign in again', 'session_revoked');
  }
  // «دخول زائر»: a temporary read-only account. The token is real (so the interface
  // renders), but every write and the room stage are refused here — the client cannot
  // grant itself anything by skipping a button.
  if (user.is_guest) {
    if (user.guest_expires_at && new Date(user.guest_expires_at).getTime() < Date.now()) {
      throw new HttpError(401, 'انتهت جلسة الزائر — أنشئ حساباً للمتابعة', 'guest_expired');
    }
    const path = req.originalUrl.split('?')[0];
    const method = req.method.toUpperCase();
    const readOnly = method === 'GET' || method === 'HEAD';
    // Entering a room stage (detail, music, notes, watch, games…) is members-only.
    const roomStage = /^\/api\/rooms\/[^/]+/.test(path) || /^\/api\/room-games\/[^/]+/.test(path);
    // A guest may also turn itself into a permanent account («ترقية الحساب»).
    const guestWriteAllowed =
      path === '/api/auth/logout' || path === '/api/auth/guest/upgrade';
    if (roomStage || (!readOnly && !guestWriteAllowed)) {
      throw new HttpError(
        403,
        'وضع الزائر: يمكنك التصفح فقط — أنشئ حساباً للدردشة والهدايا والغرف الصوتية',
        'guest_read_only'
      );
    }
  }
  // «كلمة مرور مؤقتة»: until the member replaces it, the account is read-only, so
  // a temporary password handed out by the administration cannot be used to act.
  if (user.must_change_password) {
    const path = req.originalUrl.split('?')[0];
    const method = req.method.toUpperCase();
    const allowed = path === '/api/auth/change-password' || path === '/api/auth/logout';
    if (method !== 'GET' && method !== 'HEAD' && !allowed) {
      throw new HttpError(
        403,
        'غيّر كلمة المرور المؤقتة أولاً',
        'password_change_required'
      );
    }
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
    return { ...admin, fullAccess: true, memberId: null as string | null };
  }
  if (payload.kind !== 'user') throw new HttpError(403, 'Admin access required', 'forbidden');
  // An app account flagged as admin (users.is_admin) manages everything from inside
  // the app with its own session, using the general admin account as its identity so
  // every audit column that references admin_users stays valid. `currentUser()` also
  // re-checks the session, so a replaced device loses the panel too.
  //
  // An app account holding granted permissions (موظفون رسميون / وكلاء / أدمن) opens
  // only the sections its own permissions cover: `requireAdmin()` re-checks the
  // requested path against them, and an unlisted path stays administration-only.
  const member = await currentUser(req);
  const flagged = await one<{ is_admin: boolean }>('SELECT is_admin FROM users WHERE id = $1', [
    member.id,
  ]);
  const granted = flagged?.is_admin ? ['*'] : await effectivePermissions(member.id);
  if (!granted.length) throw new HttpError(403, 'Admin access required', 'forbidden');
  const general = await one<{
    id: string;
    username: string;
    display_name: string;
    role: AdminRole;
  }>('SELECT id, username, display_name, role FROM admin_users ORDER BY created_at LIMIT 1');
  if (!general) throw new HttpError(403, 'Admin access required', 'forbidden');
  return { ...general, fullAccess: granted.includes('*'), memberId: member.id as string | null };
}

/**
 * `requireAdmin()` accepts the official administration (admin session or an
 * `is_admin` account) and, for everything else, an app member whose granted
 * permissions cover the requested section — the map lives in
 * `permissionCatalog.ts` (`ADMIN_PATH_PERMISSIONS`). A path that is not in the
 * map stays reserved for the official administration.
 */
export function requireAdmin() {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const admin = await currentAdmin(req);
      (req as Request & { admin: Awaited<ReturnType<typeof currentAdmin>> }).admin = admin;
      if (!admin.fullAccess) {
        const required = permissionsForAdminPath(req.originalUrl);
        if (!required || !admin.memberId) {
          throw new HttpError(
            403,
            'This section is reserved for the official administration',
            'forbidden_section'
          );
        }
        const held = await effectivePermissions(admin.memberId);
        if (!satisfiesAny(held, required)) {
          throw new HttpError(403, 'Your permissions do not include this section', 'forbidden_permission', {
            permission: required.join(','),
          });
        }
      }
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
