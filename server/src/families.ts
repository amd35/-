import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { notify, notifyWith } from './notify';
import { emitToUser, emitToUsers } from './realtime';
import { VIP_FIELDS, vipFromRow } from './serializers';
import { periodStart } from './leaderboards';
import { moderateTextForUser } from './security/service';
import { HttpError } from './utils';

/**
 * «العائلات» — player families inside Yalla Phone.
 *
 * A family has one leader, optional deputies and supervisors whose powers the
 * leader grants, members, an independent chat, join requests and a public page.
 * Membership is unique per player (one active family). Every number on the
 * family (level, points, contributions) is derived from the real ledgers — the
 * diamonds its members spent on gifts and the XP they earned in voice rooms.
 */

export const FAMILY_PERMISSIONS = ['manage_members', 'approve_requests', 'manage_chat', 'edit_family'] as const;
export type FamilyPermission = (typeof FAMILY_PERMISSIONS)[number];

export const FAMILY_PERMISSION_LABELS: Record<FamilyPermission, string> = {
  manage_members: 'إدارة الأعضاء (طرد وحظر)',
  approve_requests: 'قبول ورفض طلبات الانضمام',
  manage_chat: 'إدارة الدردشة العائلية',
  edit_family: 'تعديل اسم العائلة وشعارها',
};

export const FAMILY_MAX_MEMBERS = 50;
const NAME_MIN = 3;
const NAME_MAX = 24;

export type FamilyRole = 'leader' | 'deputy' | 'supervisor' | 'member';

export interface FamilyRow {
  id: string;
  name: string;
  name_key: string;
  description: string;
  logo_url: string | null;
  badge_url: string | null;
  leader_id: string;
  level: number;
  is_active: boolean;
  suspended_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface FamilyMemberContext {
  family_id: string;
  role: FamilyRole;
  permissions: FamilyPermission[];
}

/** Level 1..100, a pure function of the family's real activity points. */
export function familyLevel(points: number): number {
  const value = Math.max(0, Number(points) || 0);
  return Math.min(100, 1 + Math.floor(Math.sqrt(value / 500)));
}

export function pointsForFamilyLevel(level: number): number {
  return Math.max(0, level - 1) ** 2 * 500;
}

export async function familyMembership(userId: string): Promise<FamilyMemberContext | null> {
  const row = await one<{ family_id: string; role: FamilyRole; permissions: string[] | null }>(
    'SELECT family_id, role, permissions FROM family_members WHERE user_id = $1',
    [userId]
  );
  if (!row) return null;
  return {
    family_id: row.family_id,
    role: row.role,
    permissions: Array.isArray(row.permissions) ? (row.permissions as FamilyPermission[]) : [],
  };
}

export function canFamily(actor: FamilyMemberContext | null, permission: FamilyPermission): boolean {
  if (!actor) return false;
  if (actor.role === 'leader') return true;
  return actor.permissions.includes(permission);
}

export function normalizeFamilyName(name: string): string {
  return String(name || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('ar');
}

export function assertFamilyName(raw: string): string {
  const name = String(raw || '').replace(/\s+/g, ' ').trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) {
    throw new HttpError(400, `اسم العائلة يجب أن يكون بين ${NAME_MIN} و ${NAME_MAX} حرفاً`, 'invalid_family_name');
  }
  return name;
}

interface FamilyStats {
  members: number;
  diamonds: number;
  xp: number;
  points: number;
}

const STATS_SQL = `
  (SELECT count(*)::int FROM family_members fm WHERE fm.family_id = f.id) AS members,
  COALESCE((
    SELECT sum(gs.coins)::bigint FROM gift_sends gs
      JOIN family_members fm ON fm.user_id = gs.sender_id
     WHERE fm.family_id = f.id AND gs.currency = 'diamond'
       AND gs.created_at >= fm.joined_at
       AND ($1::timestamptz IS NULL OR gs.created_at >= $1)
  ), 0) AS diamonds,
  COALESCE((
    SELECT sum(e.xp)::bigint FROM room_xp_events e
      JOIN family_members fm ON fm.user_id = e.user_id
     WHERE fm.family_id = f.id
       AND e.created_at >= fm.joined_at
       AND ($1::timestamptz IS NULL OR e.created_at >= $1)
  ), 0) AS xp`;

interface FamilyBoardRow extends FamilyRow {
  leader_name: string | null;
  leader_avatar_url: string | null;
  members: number;
  diamonds: number;
  xp: number;
}

export function serializeFamily(row: FamilyBoardRow, rank?: number) {
  const diamonds = Number(row.diamonds) || 0;
  const xp = Number(row.xp) || 0;
  const points = diamonds + xp;
  const level = familyLevel(points);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    logoUrl: row.logo_url,
    badgeUrl: row.badge_url,
    leaderId: row.leader_id,
    leaderName: row.leader_name || '',
    leaderAvatarUrl: row.leader_avatar_url,
    members: Number(row.members) || 0,
    diamonds,
    xp,
    points,
    level,
    nextLevelPoints: pointsForFamilyLevel(level + 1),
    isActive: row.is_active,
    createdAt: row.created_at,
    rank: rank ?? null,
  };
}

/** Public family rankings. `sort`: power | activity | interaction | members. */
export async function familyLeaderboard(period: string, sort: string, limit = 100) {
  const start = periodStart(period);
  const order =
    sort === 'members'
      ? 'members DESC, points DESC'
      : sort === 'activity'
        ? 'xp DESC, points DESC'
        : sort === 'interaction'
          ? 'diamonds DESC, points DESC'
          : 'points DESC, members DESC';
  const rows = await q<FamilyBoardRow>(
    `SELECT * FROM (
       SELECT f.*, u.display_name AS leader_name, u.avatar_url AS leader_avatar_url,
              ${STATS_SQL}
         FROM families f
         LEFT JOIN users u ON u.id = f.leader_id
        WHERE f.is_active = true
     ) board
     CROSS JOIN LATERAL (SELECT (board.diamonds + board.xp) AS points) p
     ORDER BY ${order}
     LIMIT ${Math.min(100, Math.max(1, limit))}`,
    [start]
  );
  return rows.map((row, index) => serializeFamily(row, index + 1));
}

export async function familyList(period: string, query = '', limit = 100) {
  const start = periodStart(period);
  const search = String(query || '').trim();
  const rows = await q<FamilyBoardRow>(
    `SELECT * FROM (
       SELECT f.*, u.display_name AS leader_name, u.avatar_url AS leader_avatar_url,
              ${STATS_SQL}
         FROM families f
         LEFT JOIN users u ON u.id = f.leader_id
        WHERE f.is_active = true
          AND ($2 = '' OR f.name ILIKE '%' || $2 || '%')
     ) board
     ORDER BY (board.diamonds + board.xp) DESC, board.members DESC
     LIMIT ${Math.min(100, Math.max(1, limit))}`,
    [start, search]
  );
  return rows.map((row) => serializeFamily(row));
}

interface MemberRow {
  user_id: string;
  role: FamilyRole;
  permissions: string[] | null;
  contributions: number;
  joined_at: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  level: number | null;
  spent: number;
  vip_tier?: number | null;
  vip_name_ar?: string | null;
  vip_name_en?: string | null;
  vip_color?: string | null;
  vip_title_ar?: string | null;
  vip_title_en?: string | null;
  vip_badge_url?: string | null;
  vip_frame_url?: string | null;
  vip_bubble_url?: string | null;
  vip_source?: string | null;
  vip_expires_at?: string | Date | null;
}

export async function familyMembers(familyId: string, period = 'all') {
  const start = periodStart(period);
  const rows = await q<MemberRow>(
    `SELECT fm.user_id, fm.role, fm.permissions, fm.contributions, fm.joined_at,
            u.display_name, u.username, u.avatar_url, u.level, ${VIP_FIELDS},
            COALESCE((
              SELECT sum(gs.coins)::bigint FROM gift_sends gs
               WHERE gs.sender_id = u.id AND gs.currency = 'diamond'
                 AND gs.created_at >= fm.joined_at
                 AND ($2::timestamptz IS NULL OR gs.created_at >= $2)
            ), 0) AS spent
       FROM family_members fm
       JOIN users u ON u.id = fm.user_id
       LEFT JOIN user_vips uv ON uv.user_id = u.id AND uv.is_active
         AND (uv.expires_at IS NULL OR uv.expires_at > now())
       LEFT JOIN vip_tiers vt ON vt.tier = uv.tier AND vt.is_active = true
      WHERE fm.family_id = $1
      ORDER BY CASE fm.role WHEN 'leader' THEN 0 WHEN 'deputy' THEN 1 WHEN 'supervisor' THEN 2 ELSE 3 END,
               spent DESC, fm.joined_at ASC`,
    [familyId, start]
  );
  return rows.map((row) => ({
    id: row.user_id,
    displayName: row.display_name || row.username || '',
    username: row.username || '',
    avatarUrl: row.avatar_url,
    level: Number(row.level ?? 1) || 1,
    vip: vipFromRow(row),
    role: row.role,
    permissions: Array.isArray(row.permissions) ? row.permissions : [],
    contributions: Number(row.contributions) || 0,
    spent: Number(row.spent) || 0,
    joinedAt: row.joined_at,
  }));
}

async function familyStats(familyId: string, period = 'all'): Promise<FamilyStats> {
  const start = periodStart(period);
  const row = await one<{ members: number; diamonds: number; xp: number }>(
    `SELECT ${STATS_SQL} FROM families f WHERE f.id = $2`,
    [start, familyId]
  );
  const diamonds = Number(row?.diamonds ?? 0);
  const xp = Number(row?.xp ?? 0);
  return { members: Number(row?.members ?? 0), diamonds, xp, points: diamonds + xp };
}

async function familyRank(familyId: string, points: number): Promise<number> {
  const row = await one<{ rank: number }>(
    `SELECT count(*)::int + 1 AS rank FROM (
       SELECT f.id,
              COALESCE((SELECT sum(gs.coins)::bigint FROM gift_sends gs
                          JOIN family_members fm ON fm.user_id = gs.sender_id
                         WHERE fm.family_id = f.id AND gs.currency = 'diamond'
                           AND gs.created_at >= fm.joined_at), 0)
            + COALESCE((SELECT sum(e.xp)::bigint FROM room_xp_events e
                          JOIN family_members fm ON fm.user_id = e.user_id
                         WHERE fm.family_id = f.id AND e.created_at >= fm.joined_at), 0) AS points
         FROM families f
        WHERE f.is_active = true
     ) board
     WHERE board.points > $1`,
    [points]
  );
  return Number(row?.rank ?? 1);
}

async function familyRow(familyId: string): Promise<FamilyBoardRow | null> {
  return one<FamilyBoardRow>(
    `SELECT f.*, u.display_name AS leader_name, u.avatar_url AS leader_avatar_url,
            (SELECT count(*)::int FROM family_members fm WHERE fm.family_id = f.id) AS members,
            0::bigint AS diamonds, 0::bigint AS xp
       FROM families f
       LEFT JOIN users u ON u.id = f.leader_id
      WHERE f.id = $1`,
    [familyId]
  );
}

export interface FamilyDetailOptions {
  period?: string;
  viewerId: string;
}

/** Everything a family page shows. */
export async function familyDetail(familyId: string, options: FamilyDetailOptions) {
  const row = await familyRow(familyId);
  if (!row) throw new HttpError(404, 'Family not found', 'family_not_found');
  const period = options.period && ['day', 'week', 'month'].includes(options.period) ? options.period : 'all';
  const [stats, members, viewer, requests, events] = await Promise.all([
    familyStats(familyId, period),
    familyMembers(familyId, period),
    familyMembership(options.viewerId),
    familyPendingRequests(familyId),
    q<{ id: string; kind: string; user_id: string | null; meta: Record<string, unknown>; created_at: string }>(
      'SELECT id, kind, user_id, meta, created_at FROM family_events WHERE family_id = $1 ORDER BY created_at DESC LIMIT 20',
      [familyId]
    ),
  ]);
  const rank = await familyRank(familyId, stats.points);
  const family = serializeFamily(
    { ...row, members: stats.members, diamonds: stats.diamonds, xp: stats.xp },
    rank
  );
  const mine = viewer?.family_id === familyId ? viewer : null;
  const staff = canFamily(mine, 'approve_requests') || canFamily(mine, 'manage_members');
  const pending = await one<{ id: string; status: string }>(
    "SELECT id, status FROM family_requests WHERE family_id = $1 AND user_id = $2 AND status = 'pending'",
    [familyId, options.viewerId]
  );
  const banned = await one('SELECT 1 AS banned FROM family_bans WHERE family_id = $1 AND user_id = $2', [
    familyId,
    options.viewerId,
  ]);
  return {
    family,
    period,
    members,
    me: mine
      ? {
          role: mine.role,
          permissions: mine.role === 'leader' ? [...FAMILY_PERMISSIONS] : mine.permissions,
          canManageMembers: canFamily(mine, 'manage_members'),
          canApprove: canFamily(mine, 'approve_requests'),
          canEdit: canFamily(mine, 'edit_family'),
          canChat: true,
        }
      : null,
    requests: staff ? requests : [],
    myRequest: pending ? pending.status : null,
    banned: Boolean(banned),
    events: events.map((event) => ({
      id: event.id,
      kind: event.kind,
      userId: event.user_id,
      meta: event.meta,
      createdAt: event.created_at,
    })),
  };
}

export async function familyPendingRequests(familyId: string) {
  const rows = await q<{
    id: string;
    user_id: string;
    message: string;
    created_at: string;
    display_name: string | null;
    username: string | null;
    avatar_url: string | null;
    level: number | null;
  }>(
    `SELECT r.id, r.user_id, r.message, r.created_at,
            u.display_name, u.username, u.avatar_url, u.level
       FROM family_requests r
       JOIN users u ON u.id = r.user_id
      WHERE r.family_id = $1 AND r.status = 'pending'
      ORDER BY r.created_at ASC
      LIMIT 60`,
    [familyId]
  );
  return rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    displayName: row.display_name || row.username || '',
    avatarUrl: row.avatar_url,
    level: Number(row.level ?? 1) || 1,
    message: row.message,
    createdAt: row.created_at,
  }));
}

async function familyMemberIds(familyId: string): Promise<string[]> {
  const rows = await q<{ user_id: string }>('SELECT user_id FROM family_members WHERE family_id = $1', [
    familyId,
  ]);
  return rows.map((row) => row.user_id);
}

async function logEvent(
  c: PoolClient,
  familyId: string,
  userId: string | null,
  kind: string,
  meta: Record<string, unknown> = {}
): Promise<void> {
  await c.query(
    'INSERT INTO family_events (family_id, user_id, kind, meta) VALUES ($1, $2, $3, $4::jsonb)',
    [familyId, userId, kind, JSON.stringify(meta)]
  );
}

async function staffIds(familyId: string): Promise<string[]> {
  const rows = await q<{ user_id: string }>(
    `SELECT user_id FROM family_members
      WHERE family_id = $1 AND (role = 'leader' OR permissions ? 'approve_requests')`,
    [familyId]
  );
  return rows.map((row) => row.user_id);
}

export async function createFamily(
  userId: string,
  input: { name: string; description?: string; logoUrl?: string | null }
) {
  const name = assertFamilyName(input.name);
  const description = String(input.description ?? '').trim().slice(0, 300);
  const logoUrl = input.logoUrl ? String(input.logoUrl).slice(0, 500) : null;
  const existing = await familyMembership(userId);
  if (existing) throw new HttpError(409, 'أنت عضو في عائلة بالفعل — اخرج منها أولاً', 'already_in_family');

  const id = await tx(async (c) => {
    const created = await c
      .query<{ id: string }>(
        `INSERT INTO families (name, name_key, description, logo_url, leader_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (name_key) DO NOTHING
         RETURNING id`,
        [name, normalizeFamilyName(name), description, logoUrl, userId]
      )
      .catch((error) => {
        throw error;
      });
    if (!created.rowCount) throw new HttpError(409, 'اسم العائلة محجوز — جرّب اسماً آخر', 'family_name_taken');
    const familyId = created.rows[0].id;
    await c.query(
      `INSERT INTO family_members (family_id, user_id, role, permissions)
       VALUES ($1, $2, 'leader', $3::jsonb)`,
      [familyId, userId, JSON.stringify(FAMILY_PERMISSIONS)]
    );
    await logEvent(c, familyId, userId, 'created', { name });
    return familyId;
  });
  return familyDetail(id, { viewerId: userId });
}

export async function requestJoin(familyId: string, userId: string, message: string) {
  const family = await one<FamilyRow>('SELECT * FROM families WHERE id = $1', [familyId]);
  if (!family || !family.is_active) throw new HttpError(404, 'Family not found', 'family_not_found');
  if (await familyMembership(userId)) {
    throw new HttpError(409, 'أنت عضو في عائلة بالفعل', 'already_in_family');
  }
  const banned = await one('SELECT 1 AS banned FROM family_bans WHERE family_id = $1 AND user_id = $2', [
    familyId,
    userId,
  ]);
  if (banned) throw new HttpError(403, 'لا يمكنك إرسال طلب لهذه العائلة', 'family_banned');
  const count = await one<{ total: number }>('SELECT count(*)::int AS total FROM family_members WHERE family_id = $1', [
    familyId,
  ]);
  if (Number(count?.total ?? 0) >= FAMILY_MAX_MEMBERS) {
    throw new HttpError(409, 'العائلة مكتملة العدد', 'family_full');
  }
  const clean = String(message || '').trim().slice(0, 200);
  const inserted = await one<{ id: string }>(
    `INSERT INTO family_requests (family_id, user_id, message)
     VALUES ($1, $2, $3)
     ON CONFLICT (family_id, user_id) WHERE status = 'pending' DO NOTHING
     RETURNING id`,
    [familyId, userId, clean]
  );
  if (!inserted) throw new HttpError(409, 'طلبك موجود بالفعل بانتظار المراجعة', 'request_pending');
  const leaders = await staffIds(familyId);
  for (const leader of leaders) {
    await notify(
      leader,
      'family_request',
      'طلب انضمام لعائلة ' + family.name,
      clean || 'عضو جديد يطلب الانضمام',
      { familyId, requestId: inserted.id, userId }
    );
  }
  emitToUsers(leaders, 'family:update', { familyId });
  return { ok: true };
}

export async function decideRequest(requestId: string, actorId: string, accept: boolean) {
  const request = await one<{
    id: string;
    family_id: string;
    user_id: string;
    status: string;
    message: string;
  }>('SELECT id, family_id, user_id, status, message FROM family_requests WHERE id = $1', [requestId]);
  if (!request) throw new HttpError(404, 'Request not found', 'request_not_found');
  const actor = await familyMembership(actorId);
  if (!actor || actor.family_id !== request.family_id || !canFamily(actor, 'approve_requests')) {
    throw new HttpError(403, 'لا تملك صلاحية مراجعة الطلبات', 'forbidden');
  }
  if (request.status !== 'pending') throw new HttpError(409, 'تمت مراجعة الطلب مسبقاً', 'request_done');
  const family = await one<FamilyRow>('SELECT * FROM families WHERE id = $1', [request.family_id]);
  if (!family) throw new HttpError(404, 'Family not found', 'family_not_found');

  if (accept) {
    await tx(async (c) => {
      const locked = await c.query<{ status: string }>(
        'SELECT status FROM family_requests WHERE id = $1 FOR UPDATE',
        [requestId]
      );
      if (locked.rows[0]?.status !== 'pending') throw new HttpError(409, 'تمت مراجعة الطلب مسبقاً', 'request_done');
      const member = await c.query('SELECT 1 FROM family_members WHERE user_id = $1', [request.user_id]);
      if (member.rowCount) throw new HttpError(409, 'المستخدم انضم لعائلة أخرى', 'already_in_family');
      const total = await c.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM family_members WHERE family_id = $1',
        [request.family_id]
      );
      if (Number(total.rows[0]?.total ?? 0) >= FAMILY_MAX_MEMBERS) {
        throw new HttpError(409, 'العائلة مكتملة العدد', 'family_full');
      }
      const banned = await c.query('SELECT 1 FROM family_bans WHERE family_id = $1 AND user_id = $2', [
        request.family_id,
        request.user_id,
      ]);
      if (banned.rowCount) throw new HttpError(403, 'هذا العضو محظور من العائلة', 'family_banned');
      await c.query(
        `INSERT INTO family_members (family_id, user_id, role) VALUES ($1, $2, 'member')`,
        [request.family_id, request.user_id]
      );
      await c.query(
        "UPDATE family_requests SET status = 'accepted', decided_by = $2, decided_at = now() WHERE id = $1",
        [requestId, actorId]
      );
      await logEvent(c, request.family_id, request.user_id, 'joined', { by: actorId });
      await notifyWith(
        c,
        request.user_id,
        'family_accepted',
        'تم قبولك في عائلة ' + family.name,
        'أهلاً بك في العائلة 👑',
        { familyId: request.family_id }
      );
    });
  } else {
    await tx(async (c) => {
      await c.query(
        "UPDATE family_requests SET status = 'rejected', decided_by = $2, decided_at = now() WHERE id = $1 AND status = 'pending'",
        [requestId, actorId]
      );
      await logEvent(c, request.family_id, request.user_id, 'rejected', { by: actorId });
      await notifyWith(
        c,
        request.user_id,
        'family_rejected',
        'تم رفض طلب الانضمام لعائلة ' + family.name,
        'يمكنك التقديم على عائلة أخرى',
        { familyId: request.family_id }
      );
    });
  }
  const members = await familyMemberIds(request.family_id);
  emitToUsers(members, 'family:update', { familyId: request.family_id });
  return { ok: true };
}

export async function leaveFamily(userId: string) {
  const mine = await familyMembership(userId);
  if (!mine) throw new HttpError(404, 'أنت لست عضواً في عائلة', 'not_in_family');
  if (mine.role === 'leader') {
    throw new HttpError(409, 'قائد العائلة لا يغادرها — انقل القيادة أو احلّ العائلة', 'leader_must_transfer');
  }
  await tx(async (c) => {
    await c.query('DELETE FROM family_members WHERE family_id = $1 AND user_id = $2', [mine.family_id, userId]);
    await logEvent(c, mine.family_id, userId, 'left');
  });
  const members = await familyMemberIds(mine.family_id);
  emitToUsers(members, 'family:update', { familyId: mine.family_id });
  return { ok: true };
}

async function targetMember(familyId: string, targetId: string) {
  const target = await one<{ role: FamilyRole }>(
    'SELECT role FROM family_members WHERE family_id = $1 AND user_id = $2',
    [familyId, targetId]
  );
  if (!target) throw new HttpError(404, 'العضو غير موجود في العائلة', 'member_not_found');
  return target;
}

export async function kickMember(
  familyId: string,
  actorId: string,
  targetId: string,
  options: { ban?: boolean; reason?: string } = {}
) {
  if (actorId === targetId) throw new HttpError(400, 'لا يمكنك طرد نفسك', 'cannot_kick_self');
  const actor = await familyMembership(actorId);
  if (!actor || actor.family_id !== familyId || !canFamily(actor, 'manage_members')) {
    throw new HttpError(403, 'لا تملك صلاحية إدارة الأعضاء', 'forbidden');
  }
  const target = await targetMember(familyId, targetId);
  if (target.role === 'leader') throw new HttpError(403, 'لا يمكن طرد قائد العائلة', 'cannot_kick_leader');
  if (actor.role === 'deputy' && target.role === 'deputy') {
    throw new HttpError(403, 'لا يمكنك طرد نائب قائد مثلك', 'forbidden');
  }
  await tx(async (c) => {
    await c.query('DELETE FROM family_members WHERE family_id = $1 AND user_id = $2', [familyId, targetId]);
    if (options.ban) {
      await c.query(
        `INSERT INTO family_bans (family_id, user_id, banned_by, reason)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (family_id, user_id) DO UPDATE SET reason = EXCLUDED.reason`,
        [familyId, targetId, actorId, String(options.reason ?? '').slice(0, 200)]
      );
    }
    await logEvent(c, familyId, targetId, options.ban ? 'banned' : 'kicked', { by: actorId });
    await notifyWith(
      c,
      targetId,
      options.ban ? 'family_banned' : 'family_kicked',
      options.ban ? 'تم حظرك من عائلة' : 'تم إخراجك من العائلة',
      options.ban ? String(options.reason ?? '') : 'يمكنك الانضمام لعائلة أخرى',
      { familyId }
    );
  });
  const members = await familyMemberIds(familyId);
  emitToUsers([...members, targetId], 'family:update', { familyId });
  return { ok: true };
}

export async function setMemberRole(
  familyId: string,
  actorId: string,
  targetId: string,
  role: FamilyRole,
  permissions: string[]
) {
  if (!['deputy', 'supervisor', 'member'].includes(role)) {
    throw new HttpError(400, 'رتبة غير صالحة', 'invalid_role');
  }
  const actor = await familyMembership(actorId);
  if (!actor || actor.family_id !== familyId || actor.role !== 'leader') {
    throw new HttpError(403, 'قائد العائلة فقط يوزّع الرتب', 'forbidden');
  }
  await targetMember(familyId, targetId);
  if (targetId === actorId) throw new HttpError(400, 'لا يمكنك تغيير رتبتك', 'cannot_change_self');
  const clean = role === 'member' ? [] : permissions.filter((item) => (FAMILY_PERMISSIONS as readonly string[]).includes(item));
  await tx(async (c) => {
    await c.query('UPDATE family_members SET role = $3, permissions = $4::jsonb WHERE family_id = $1 AND user_id = $2', [
      familyId,
      targetId,
      role,
      JSON.stringify(clean),
    ]);
    await logEvent(c, familyId, targetId, 'role', { role, permissions: clean, by: actorId });
    await notifyWith(
      c,
      targetId,
      'family_role',
      role === 'deputy' ? 'صرت نائب قائد العائلة' : role === 'supervisor' ? 'صرت مشرفاً في العائلة' : 'تغيّرت رتبتك العائلية',
      clean.length ? `صلاحياتك: ${clean.length}` : '',
      { familyId, role }
    );
  });
  emitToUsers(await familyMemberIds(familyId), 'family:update', { familyId });
  return { ok: true };
}

export async function transferLeadership(familyId: string, actorId: string, targetId: string) {
  const actor = await familyMembership(actorId);
  if (!actor || actor.family_id !== familyId || actor.role !== 'leader') {
    throw new HttpError(403, 'قائد العائلة فقط ينقل القيادة', 'forbidden');
  }
  if (actorId === targetId) throw new HttpError(400, 'أنت القائد بالفعل', 'already_leader');
  await targetMember(familyId, targetId);
  await tx(async (c) => {
    await c.query('UPDATE families SET leader_id = $2, updated_at = now() WHERE id = $1', [familyId, targetId]);
    await c.query("UPDATE family_members SET role = 'deputy', permissions = $3::jsonb WHERE family_id = $1 AND user_id = $2", [
      familyId,
      actorId,
      JSON.stringify(FAMILY_PERMISSIONS),
    ]);
    await c.query("UPDATE family_members SET role = 'leader', permissions = $3::jsonb WHERE family_id = $1 AND user_id = $2", [
      familyId,
      targetId,
      JSON.stringify(FAMILY_PERMISSIONS),
    ]);
    await logEvent(c, familyId, targetId, 'transfer', { from: actorId });
    await notifyWith(c, targetId, 'family_leader', 'صرت قائد العائلة 👑', 'القيادة انتقلت إليك', { familyId });
    await notifyWith(c, actorId, 'family_leader', 'تم نقل قيادة العائلة', 'صرت نائب القائد', { familyId });
  });
  emitToUsers(await familyMemberIds(familyId), 'family:update', { familyId });
  return { ok: true };
}

export async function updateFamily(
  familyId: string,
  actorId: string,
  patch: { name?: string; description?: string; logoUrl?: string | null; badgeUrl?: string | null }
) {
  const actor = await familyMembership(actorId);
  if (!actor || actor.family_id !== familyId || !canFamily(actor, 'edit_family')) {
    throw new HttpError(403, 'لا تملك صلاحية تعديل العائلة', 'forbidden');
  }
  const sets: string[] = [];
  const values: unknown[] = [familyId];
  if (patch.name !== undefined) {
    const name = assertFamilyName(patch.name);
    values.push(name, normalizeFamilyName(name));
    sets.push(`name = $${values.length - 1}`, `name_key = $${values.length}`);
  }
  if (patch.description !== undefined) {
    values.push(String(patch.description).trim().slice(0, 300));
    sets.push(`description = $${values.length}`);
  }
  if (patch.logoUrl !== undefined) {
    values.push(patch.logoUrl ? String(patch.logoUrl).slice(0, 500) : null);
    sets.push(`logo_url = $${values.length}`);
  }
  if (patch.badgeUrl !== undefined) {
    values.push(patch.badgeUrl ? String(patch.badgeUrl).slice(0, 500) : null);
    sets.push(`badge_url = $${values.length}`);
  }
  if (!sets.length) return { ok: true };
  sets.push('updated_at = now()');
  await q(`UPDATE families SET ${sets.join(', ')} WHERE id = $1`, values).catch((error) => {
    if (String((error as Error).message).includes('name_key')) {
      throw new HttpError(409, 'اسم العائلة محجوز — جرّب اسماً آخر', 'family_name_taken');
    }
    throw error;
  });
  emitToUsers(await familyMemberIds(familyId), 'family:update', { familyId });
  return { ok: true };
}

export async function dissolveFamily(familyId: string, actorId: string) {
  const actor = await familyMembership(actorId);
  if (!actor || actor.family_id !== familyId || actor.role !== 'leader') {
    throw new HttpError(403, 'قائد العائلة فقط يحلّها', 'forbidden');
  }
  const members = await familyMemberIds(familyId);
  await q('DELETE FROM families WHERE id = $1', [familyId]);
  for (const member of members) {
    if (member !== actorId) {
      await notify(member, 'family_dissolved', 'تم حل العائلة', 'يمكنك إنشاء عائلة جديدة', { familyId });
    }
  }
  emitToUsers(members, 'family:update', { familyId });
  return { ok: true };
}

export async function familyMessages(familyId: string, userId: string) {
  const mine = await familyMembership(userId);
  if (!mine || mine.family_id !== familyId) {
    throw new HttpError(403, 'الدردشة العائلية للأعضاء فقط', 'not_member');
  }
  const rows = await q<{
    id: string;
    user_id: string;
    body: string;
    created_at: string;
    display_name: string | null;
    username: string | null;
    avatar_url: string | null;
    role: FamilyRole;
  }>(
    `SELECT m.id, m.user_id, m.body, m.created_at, u.display_name, u.username, u.avatar_url, fm.role
       FROM family_messages m
       JOIN users u ON u.id = m.user_id
       JOIN family_members fm ON fm.family_id = m.family_id AND fm.user_id = m.user_id
      WHERE m.family_id = $1
      ORDER BY m.created_at DESC
      LIMIT 60`,
    [familyId]
  );
  return rows.reverse().map((row) => ({
    id: row.id,
    userId: row.user_id,
    displayName: row.display_name || row.username || '',
    avatarUrl: row.avatar_url,
    role: row.role,
    body: row.body,
    createdAt: row.created_at,
  }));
}

export async function sendFamilyMessage(familyId: string, userId: string, raw: string) {
  const mine = await familyMembership(userId);
  if (!mine || mine.family_id !== familyId) {
    throw new HttpError(403, 'الدردشة العائلية للأعضاء فقط', 'not_member');
  }
  const body = String(raw || '').trim().slice(0, 500);
  if (!body) throw new HttpError(400, 'اكتب رسالة أولاً', 'empty_message');
  const moderation = await moderateTextForUser({ userId, text: body, surface: 'family_chat' });
  if (!moderation.allowed) {
    throw new HttpError(422, moderation.reason || 'الرسالة مخالفة لسياسة السلامة', 'content_blocked');
  }
  const inserted = await one<{ id: string; created_at: string }>(
    'INSERT INTO family_messages (family_id, user_id, body) VALUES ($1, $2, $3) RETURNING id, created_at',
    [familyId, userId, body]
  );
  const me = await one<{ display_name: string | null; username: string | null; avatar_url: string | null }>(
    'SELECT display_name, username, avatar_url FROM users WHERE id = $1',
    [userId]
  );
  const message = {
    id: inserted!.id,
    userId,
    displayName: me?.display_name || me?.username || '',
    avatarUrl: me?.avatar_url ?? null,
    role: mine.role,
    body,
    createdAt: inserted!.created_at,
  };
  emitToUsers(await familyMemberIds(familyId), 'family:message', { familyId, message });
  return message;
}

/** The signed-in player's own family (or null) with the summary the app shows. */
export async function myFamily(userId: string, period = 'all') {
  const mine = await familyMembership(userId);
  if (!mine) return { family: null, membership: null };
  const detail = await familyDetail(mine.family_id, { viewerId: userId, period });
  return { family: detail.family, membership: detail.me };
}

/** Admin: every family, active or not, with its real numbers. */
export async function adminFamilies(query = '') {
  const search = String(query || '').trim();
  const rows = await q<FamilyBoardRow>(
    `SELECT * FROM (
       SELECT f.*, u.display_name AS leader_name, u.avatar_url AS leader_avatar_url,
              (SELECT count(*)::int FROM family_members fm WHERE fm.family_id = f.id) AS members,
              COALESCE((SELECT sum(gs.coins)::bigint FROM gift_sends gs
                          JOIN family_members fm ON fm.user_id = gs.sender_id
                         WHERE fm.family_id = f.id AND gs.currency = 'diamond'
                           AND gs.created_at >= fm.joined_at), 0) AS diamonds,
              COALESCE((SELECT sum(e.xp)::bigint FROM room_xp_events e
                          JOIN family_members fm ON fm.user_id = e.user_id
                         WHERE fm.family_id = f.id AND e.created_at >= fm.joined_at), 0) AS xp
         FROM families f
         LEFT JOIN users u ON u.id = f.leader_id
     ) board
     WHERE $1 = '' OR board.name ILIKE '%' || $1 || '%'
     ORDER BY (board.diamonds + board.xp) DESC
     LIMIT 200`,
    [search]
  );
  return rows.map((row) => ({
    ...serializeFamily(row),
    isActive: row.is_active,
    suspendedReason: row.suspended_reason,
  }));
}
