import { one, q, tx } from './db';
import { notify } from './notify';
import { revokeUserSessions } from './sessions';
import { HttpError } from './utils';
import {
  ALL_STAFF_PERMISSIONS,
  STAFF_ROLES,
  STAFF_SECTIONS,
  normalizeGrants,
  staffPermissionLabel,
  type StaffAction,
} from './staffCatalog';
import {
  BADGE_CATEGORIES,
  BADGE_RARITIES,
  buildBadgeCatalog,
  type BadgeConditionKind,
} from './badgeCatalog';

/**
 * نظام الموظفين والصلاحيات والأوسمة — the executable half of the staff system.
 *
 * Everything here is server-authoritative:
 *  - `ensureStaffSystem()` seeds the catalog (roles, 360 permissions, 1060 badges)
 *    once at boot with `ON CONFLICT DO NOTHING`, so an admin edit survives.
 *  - `staffContext()` resolves an account's position and **effective**
 *    permissions (position grants + individual grants − individual revokes).
 *  - `requireStaffPermission()` is the guard every staff route calls; hiding a
 *    button on the client is never the boundary.
 *  - The badge engine reads real counters (`badgeCounters`) and grants a badge
 *    only when its own condition is met. A badge never grants a permission.
 */

export interface StaffRoleRow {
  key: string;
  name_ar: string;
  name_en: string;
  level: number;
  tier: string;
  color: string;
  badge_key: string | null;
  summary: string | null;
  permissions: string[];
  is_active: boolean;
  sort_order: number;
}

export interface StaffMemberRow {
  id: string;
  user_id: string;
  role_key: string;
  department: string | null;
  status: 'active' | 'suspended' | 'ended';
  notes: string | null;
  hired_at: string;
  ended_at: string | null;
  last_login_at: string | null;
}

export interface StaffContext {
  userId: string;
  staff: StaffMemberRow | null;
  role: StaffRoleRow | null;
  /** The official administration (users.is_admin or a `*` position). */
  full: boolean;
  permissions: string[];
  /** Position permissions before individual grants/revokes. */
  base: string[];
  granted: string[];
  revoked: string[];
}

/* ----------------------------------------------------------------- seeding */

let seeded = false;

export async function ensureStaffSystem(): Promise<void> {
  if (seeded) return;
  // الأقسام
  const departments = STAFF_SECTIONS.map((section, index) => [section.key, section.label, section.icon, index]);
  await q(
    `INSERT INTO staff_departments (key, name_ar, icon, sort_order)
     SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::int[])
     ON CONFLICT (key) DO NOTHING`,
    [
      departments.map((row) => row[0]),
      departments.map((row) => row[1]),
      departments.map((row) => row[2]),
      departments.map((row) => row[3]),
    ]
  );

  // الصلاحيات (30 × 12)
  const perms = ALL_STAFF_PERMISSIONS;
  await q(
    `INSERT INTO permissions (key, section, action, label_ar, sort_order)
     SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::int[])
     ON CONFLICT (key) DO NOTHING`,
    [
      perms.map((item) => item.key),
      perms.map((item) => item.section),
      perms.map((item) => item.action),
      perms.map((item) => staffPermissionLabel(item.key)),
      perms.map((_item, index) => index),
    ]
  );

  // المناصب الثلاثون
  await q(
    `INSERT INTO staff_roles (key, name_ar, name_en, level, tier, color, badge_key, summary, permissions, sort_order)
     SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::int[], $5::text[], $6::text[], $7::text[], $8::text[], $9::jsonb[], $10::int[])
     ON CONFLICT (key) DO NOTHING`,
    [
      STAFF_ROLES.map((role) => role.key),
      STAFF_ROLES.map((role) => role.nameAr),
      STAFF_ROLES.map((role) => role.nameEn),
      STAFF_ROLES.map((role) => role.level),
      STAFF_ROLES.map((role) => role.tier),
      STAFF_ROLES.map((role) => role.color),
      STAFF_ROLES.map((role) => `badge-staff-${role.key}`),
      STAFF_ROLES.map((role) => role.summary),
      STAFF_ROLES.map((role) => JSON.stringify(normalizeGrants(role.grants))),
      STAFF_ROLES.map((role) => role.level),
    ]
  );

  // صلاحيات المناصب (لا تكتب فوق تعديل إداري)
  const roleGrants: { role: string; key: string }[] = [];
  for (const role of STAFF_ROLES) {
    for (const key of normalizeGrants(role.grants)) {
      if (key === '*') {
        for (const item of ALL_STAFF_PERMISSIONS) roleGrants.push({ role: role.key, key: item.key });
      } else {
        roleGrants.push({ role: role.key, key });
      }
    }
  }
  await q(
    `INSERT INTO role_permissions (role_key, permission_key)
     SELECT * FROM unnest($1::text[], $2::text[])
     ON CONFLICT DO NOTHING`,
    [roleGrants.map((row) => row.role), roleGrants.map((row) => row.key)]
  );

  // تصنيفات الأوسمة
  await q(
    `INSERT INTO badge_categories (key, name_ar, icon, accent, sort_order)
     SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::int[])
     ON CONFLICT (key) DO NOTHING`,
    [
      BADGE_CATEGORIES.map((item) => item.key),
      BADGE_CATEGORIES.map((item) => item.nameAr),
      BADGE_CATEGORIES.map((item) => item.icon),
      BADGE_CATEGORIES.map((item) => item.accent),
      BADGE_CATEGORIES.map((_item, index) => index),
    ]
  );

  // الأوسمة (1060)
  const badges = buildBadgeCatalog();
  for (let start = 0; start < badges.length; start += 200) {
    const chunk = badges.slice(start, start + 200);
    await q(
      `INSERT INTO badges
         (key, name_ar, name_en, category_key, rarity, design, condition_kind, condition_text,
          condition_target, is_staff, sort_order)
       SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::jsonb[],
                            $7::text[], $8::text[], $9::int[], $10::boolean[], $11::int[])
       ON CONFLICT (key) DO NOTHING`,
      [
        chunk.map((badge) => badge.key),
        chunk.map((badge) => badge.nameAr),
        chunk.map((badge) => badge.nameEn),
        chunk.map((badge) => badge.category),
        chunk.map((badge) => badge.rarity),
        chunk.map((badge) => JSON.stringify(badge.design)),
        chunk.map((badge) => badge.conditionKind),
        chunk.map((badge) => badge.conditionText),
        chunk.map((badge) => badge.conditionTarget),
        chunk.map((badge) => badge.isStaff),
        chunk.map((badge) => badge.sortOrder),
      ]
    );
    await q(
      `INSERT INTO badge_conditions (badge_key, kind, target)
       SELECT * FROM unnest($1::text[], $2::text[], $3::int[])
       ON CONFLICT (badge_key, kind) DO NOTHING`,
      [
        chunk.map((badge) => badge.key),
        chunk.map((badge) => badge.conditionKind),
        chunk.map((badge) => badge.conditionTarget),
      ]
    );
  }

  // الوسام الرئيسي الافتراضي: أعلى وسام مكتسب (مرة واحدة لكل حساب).
  await q(
    `UPDATE users u SET primary_badge_key = picked.key
       FROM (
         SELECT DISTINCT ON (ub.user_id) ub.user_id, ub.badge_key AS key
           FROM user_badges ub
           JOIN badges b ON b.key = ub.badge_key
          WHERE ub.revoked_at IS NULL
          ORDER BY ub.user_id, b.sort_order DESC
       ) picked
      WHERE u.id = picked.user_id AND u.primary_badge_key IS NULL`
  );

  seeded = true;
  console.log(`[staff] catalog ready — ${STAFF_ROLES.length} منصب, ${ALL_STAFF_PERMISSIONS.length} صلاحية, ${badges.length} وسام`);
}

/* --------------------------------------------------------------- context */

function expand(list: string[]): string[] {
  if (list.includes('*')) return ['*'];
  return [...new Set(list)];
}

export async function staffContext(userId: string): Promise<StaffContext> {
  const staff = await one<StaffMemberRow>(
    `SELECT id, user_id, role_key, department, status, notes, hired_at, ended_at, last_login_at
       FROM staff_members WHERE user_id = $1`,
    [userId]
  );
  const [user, role, custom] = await Promise.all([
    one<{ is_admin: boolean }>('SELECT is_admin FROM users WHERE id = $1', [userId]),
    staff
      ? one<StaffRoleRow>(
          `SELECT key, name_ar, name_en, level, tier, color, badge_key, summary, permissions, is_active, sort_order
             FROM staff_roles WHERE key = $1`,
          [staff.role_key]
        )
      : Promise.resolve(undefined),
    staff
      ? q<{ permission_key: string; effect: string }>(
          'SELECT permission_key, effect FROM staff_custom_permissions WHERE staff_id = $1',
          [staff.id]
        )
      : Promise.resolve([]),
  ]);

  const base = staff && staff.status === 'active' && role?.is_active ? (role.permissions ?? []) : [];
  const granted = custom.filter((row) => row.effect === 'grant').map((row) => row.permission_key);
  const revoked = new Set(custom.filter((row) => row.effect === 'revoke').map((row) => row.permission_key));
  const full = Boolean(user?.is_admin) || base.includes('*');
  const permissions = full
    ? ['*']
    : expand([...base, ...granted]).filter((key) => !revoked.has(key));

  return {
    userId,
    staff: staff ?? null,
    role: role ?? null,
    full,
    permissions,
    base: expand(base),
    granted,
    revoked: [...revoked],
  };
}

export function staffHas(ctx: StaffContext, permission: string): boolean {
  if (ctx.full || ctx.permissions.includes('*')) return true;
  return ctx.permissions.includes(permission);
}

export function staffCan(ctx: StaffContext, section: string, action: StaffAction): boolean {
  return staffHas(ctx, `${section}.${action}`);
}

/** Guard: throws 403 unless the account really holds the permission. */
export async function requireStaffPermission(
  userId: string,
  permission: string
): Promise<StaffContext> {
  const ctx = await staffContext(userId);
  if (!staffHas(ctx, permission)) {
    throw new HttpError(403, 'هذه الصلاحية غير ممنوحة لحسابك', 'staff_permission_required', {
      permission,
    });
  }
  return ctx;
}

export async function staffSectionsFor(ctx: StaffContext) {
  return STAFF_SECTIONS.map((section) => ({
    key: section.key,
    label: section.label,
    icon: section.icon,
    hint: section.hint,
    actions: ctx.full
      ? ['view', 'create', 'edit', 'delete', 'approve', 'reject', 'export', 'manage', 'assign', 'suspend', 'restore', 'review']
      : (['view', 'create', 'edit', 'delete', 'approve', 'reject', 'export', 'manage', 'assign', 'suspend', 'restore', 'review'] as StaffAction[]).filter(
          (action) => staffCan(ctx, section.key, action)
        ),
  })).filter((section) => section.actions.length > 0);
}

/* ------------------------------------------------------------------ audit */

export interface AuditEntry {
  actorUserId: string | null;
  actorName?: string | null;
  staffId?: string | null;
  action: string;
  entity?: string | null;
  targetUserId?: string | null;
  targetLabel?: string | null;
  department?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  result?: string;
  ip?: string | null;
  sessionId?: string | null;
}

/** Append-only. There is deliberately no route that edits or deletes a row. */
export async function logStaffAction(entry: AuditEntry): Promise<void> {
  await q(
    `INSERT INTO staff_activity_logs
       (staff_id, actor_user_id, actor_name, action, entity, target_user_id, target_label,
        department, before_value, after_value, reason, result, ip, session_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14)`,
    [
      entry.staffId ?? null,
      entry.actorUserId,
      entry.actorName ?? null,
      entry.action,
      entry.entity ?? null,
      entry.targetUserId ?? null,
      entry.targetLabel ?? null,
      entry.department ?? null,
      entry.before === undefined ? null : JSON.stringify(entry.before),
      entry.after === undefined ? null : JSON.stringify(entry.after),
      entry.reason ?? null,
      entry.result ?? 'ok',
      entry.ip ?? null,
      entry.sessionId ?? null,
    ]
  );
}

/* ----------------------------------------------------------- badges core */

export interface BadgeCounters {
  messages: number;
  calls: number;
  gifts_sent: number;
  rooms_created: number;
  ludo_wins: number;
  jackaroo_wins: number;
  carrom_wins: number;
  royal_level: number;
  staff_role: number;
  account_days: number;
}

/** Every counter a badge can be earned from — read from the real tables only. */
export async function badgeCounters(userId: string): Promise<BadgeCounters> {
  const row = await one<Record<string, number>>(
    `SELECT
       (SELECT count(*) FROM messages WHERE sender_id = $1) AS messages,
       (SELECT count(*) FROM calls WHERE caller_id = $1 OR callee_id = $1) AS calls,
       (SELECT count(*) FROM gift_sends WHERE sender_id = $1) AS gifts_sent,
       (SELECT count(*) FROM rooms WHERE owner_id = $1) AS rooms_created,
       (SELECT count(*) FROM ludo_players WHERE user_id = $1 AND result = 'win') AS ludo_wins,
       (SELECT count(*) FROM jackaroo_players WHERE user_id = $1 AND result = 'win') AS jackaroo_wins,
       (SELECT count(*) FROM game_matches WHERE winner_id = $1) AS carrom_wins,
       COALESCE((SELECT level FROM user_royal_state WHERE user_id = $1), 0) AS royal_level,
       COALESCE((SELECT level FROM staff_members sm
                   JOIN staff_roles sr ON sr.key = sm.role_key
                  WHERE sm.user_id = $1 AND sm.status = 'active'), 0) AS staff_role,
       (SELECT GREATEST(0, floor(extract(epoch FROM (now() - created_at)) / 86400))::int
          FROM users WHERE id = $1) AS account_days`,
    [userId]
  );
  const n = (key: string) => Number(row?.[key] ?? 0);
  return {
    messages: n('messages'),
    calls: n('calls'),
    gifts_sent: n('gifts_sent'),
    rooms_created: n('rooms_created'),
    ludo_wins: n('ludo_wins'),
    jackaroo_wins: n('jackaroo_wins'),
    carrom_wins: n('carrom_wins'),
    royal_level: n('royal_level'),
    staff_role: n('staff_role'),
    account_days: n('account_days'),
  };
}

export interface BadgeRow {
  key: string;
  name_ar: string;
  name_en: string | null;
  category_key: string;
  rarity: string;
  design: Record<string, unknown>;
  image_url: string | null;
  condition_kind: BadgeConditionKind;
  condition_text: string | null;
  condition_target: number;
  is_staff: boolean;
  is_active: boolean;
  is_temporary: boolean;
  sort_order: number;
}

export interface UserBadgeRow {
  badge_key: string;
  source: string;
  is_primary: boolean;
  reason: string | null;
  expires_at: string | null;
  created_at: string;
}

export function serializeBadge(row: BadgeRow) {
  return {
    key: row.key,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    category: row.category_key,
    rarity: row.rarity,
    design: row.design ?? {},
    imageUrl: row.image_url,
    condition: row.condition_kind,
    conditionText: row.condition_text,
    conditionTarget: row.condition_target,
    isStaff: row.is_staff,
    isActive: row.is_active,
    isTemporary: row.is_temporary,
  };
}

export async function badgesOf(userId: string): Promise<UserBadgeRow[]> {
  return q<UserBadgeRow>(
    `SELECT badge_key, source, is_primary, reason, expires_at, created_at
       FROM user_badges
      WHERE user_id = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())
      ORDER BY is_primary DESC, created_at DESC`,
    [userId]
  );
}

/** The badge shown beside the name — never trusted from the client. */
export async function primaryBadgeOf(userId: string): Promise<{ key: string; nameAr: string; rarity: string; design: Record<string, unknown> } | null> {
  const row = await one<{ key: string; name_ar: string; rarity: string; design: Record<string, unknown> }>(
    `SELECT b.key, b.name_ar, b.rarity, b.design
       FROM users u
       JOIN user_badges ub ON ub.user_id = u.id AND ub.badge_key = u.primary_badge_key
       JOIN badges b ON b.key = ub.badge_key
      WHERE u.id = $1 AND ub.revoked_at IS NULL
        AND (ub.expires_at IS NULL OR ub.expires_at > now())
      LIMIT 1`,
    [userId]
  );
  return row ? { key: row.key, nameAr: row.name_ar, rarity: row.rarity, design: row.design ?? {} } : null;
}

export interface GrantOptions {
  userId: string;
  badgeKey: string;
  actorUserId?: string | null;
  actorName?: string | null;
  source?: 'auto' | 'admin' | 'staff' | 'event' | 'position';
  reason?: string | null;
  expiresAt?: Date | null;
}

/**
 * Grants one badge. `ON CONFLICT` on the live partial index means a repeated
 * grant is a no-op, so a retry can never duplicate a badge.
 */
export async function grantBadge(options: GrantOptions): Promise<boolean> {
  const badge = await one<BadgeRow>('SELECT * FROM badges WHERE key = $1', [options.badgeKey]);
  if (!badge) throw new HttpError(404, 'الوسام غير موجود', 'badge_not_found');
  if (!badge.is_active) throw new HttpError(409, 'هذا الوسام موقوف', 'badge_inactive');

  const inserted = await one<{ id: string }>(
    `INSERT INTO user_badges (user_id, badge_key, source, granted_by, reason, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id, badge_key) WHERE revoked_at IS NULL DO NOTHING
     RETURNING id`,
    [options.userId, badge.key, options.source ?? 'auto', options.actorUserId ?? null, options.reason ?? null, options.expiresAt ?? null]
  );
  if (!inserted) return false;

  await q(
    `INSERT INTO badge_grant_logs (badge_key, user_id, action, actor_user_id, actor_name, reason)
     VALUES ($1, $2, 'grant', $3, $4, $5)`,
    [badge.key, options.userId, options.actorUserId ?? null, options.actorName ?? null, options.reason ?? null]
  );

  // أول وسام مكتسب يصبح الوسام الرئيسي؛ الاختيار بعدها للمستخدم.
  await q('UPDATE users SET primary_badge_key = $2 WHERE id = $1 AND primary_badge_key IS NULL', [
    options.userId,
    badge.key,
  ]);

  if (options.source !== 'auto') {
    await notify(
      options.userId,
      'badge_granted',
      'وسام جديد 🏅',
      `حصلت على «${badge.name_ar}»`,
      { badgeKey: badge.key, link: '/badges' }
    ).catch(() => undefined);
  }
  return true;
}

export async function revokeBadge(options: {
  userId: string;
  badgeKey: string;
  actorUserId?: string | null;
  actorName?: string | null;
  reason?: string | null;
}): Promise<boolean> {
  const row = await one<{ id: string }>(
    `UPDATE user_badges SET revoked_at = now(), revoked_by = $3, is_primary = false
      WHERE user_id = $1 AND badge_key = $2 AND revoked_at IS NULL
      RETURNING id`,
    [options.userId, options.badgeKey, options.actorUserId ?? null]
  );
  if (!row) return false;
  await q(
    `INSERT INTO badge_grant_logs (badge_key, user_id, action, actor_user_id, actor_name, reason)
     VALUES ($1, $2, 'revoke', $3, $4, $5)`,
    [options.badgeKey, options.userId, options.actorUserId ?? null, options.actorName ?? null, options.reason ?? null]
  );
  await q(
    `UPDATE users SET primary_badge_key = NULL WHERE id = $1 AND primary_badge_key = $2`,
    [options.userId, options.badgeKey]
  );
  return true;
}

/**
 * Grants every badge whose own condition the account really meets. The client
 * can call it (opening the badge center) but it can never claim a badge whose
 * counter is below its target — the numbers come from the real tables.
 */
export async function syncEarnedBadges(userId: string): Promise<string[]> {
  const counters = await badgeCounters(userId);
  const candidates = await q<{ key: string; condition_kind: BadgeConditionKind; condition_target: number }>(
    `SELECT key, condition_kind, condition_target FROM badges
      WHERE is_active AND condition_kind <> 'manual' AND condition_target > 0`
  );
  const earned = candidates.filter(
    (badge) =>
      badge.condition_kind !== 'manual' &&
      Number(counters[badge.condition_kind as keyof BadgeCounters] ?? 0) >= badge.condition_target
  );
  if (!earned.length) return [];
  const owned = new Set((await badgesOf(userId)).map((row) => row.badge_key));
  const fresh: string[] = [];
  for (const badge of earned) {
    if (owned.has(badge.key)) continue;
    const granted = await grantBadge({ userId, badgeKey: badge.key, source: 'auto' });
    if (granted) fresh.push(badge.key);
  }
  return fresh;
}

/** Sets the worn badge; only an owned, live badge of this account may be worn. */
export async function setPrimaryBadge(userId: string, badgeKey: string | null): Promise<void> {
  if (!badgeKey) {
    await q('UPDATE users SET primary_badge_key = NULL WHERE id = $1', [userId]);
    await q('UPDATE user_badges SET is_primary = false WHERE user_id = $1', [userId]);
    return;
  }
  const owned = await one<{ id: string }>(
    `SELECT id FROM user_badges
      WHERE user_id = $1 AND badge_key = $2 AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > now())`,
    [userId, badgeKey]
  );
  if (!owned) throw new HttpError(403, 'لا تملك هذا الوسام', 'badge_not_owned');
  await tx(async (c) => {
    await c.query('UPDATE user_badges SET is_primary = false WHERE user_id = $1', [userId]);
    await c.query('UPDATE user_badges SET is_primary = true WHERE id = $1', [owned.id]);
    await c.query('UPDATE users SET primary_badge_key = $2 WHERE id = $1', [userId, badgeKey]);
  });
}

/* --------------------------------------------------------------- sessions */

/**
 * سحب الصلاحية ينهي الجلسات: the generation is bumped so every live token of
 * that account is refused on its next request, and the session rows are ended.
 */
export async function endStaffSessions(userId: string, reason: string): Promise<void> {
  await q('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [userId]);
  await revokeUserSessions(userId, 'admin');
  await q(
    `UPDATE staff_sessions SET revoked_at = now(), revoked_reason = $2
      WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId, reason]
  );
}

export const BADGE_RARITY_LIST = BADGE_RARITIES;
