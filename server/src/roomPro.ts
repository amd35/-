import bcrypt from 'bcryptjs';
import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { activeRankFor, isOfficialAdmin } from './ranks';
import { HttpError } from './utils';

/**
 * «نظام الغرف الصوتية الاحترافي» — the rules of the premium room.
 *
 * Everything here is server-side truth: who may moderate what, which seat a
 * member may take, who may enter a private room, and what the room's own
 * statistics really are. The client never decides any of it.
 */

// ---------------------------------------------------------------------------
// Permission catalog — the 12 moderator permissions of the spec.
// ---------------------------------------------------------------------------
export const ROOM_PERMISSIONS = [
  'view_room',
  'manage_members',
  'manage_mics',
  'accept_mic_requests',
  'reject_mic_requests',
  'mute_members',
  'remove_members',
  'manage_messages',
  'manage_invitations',
  'manage_events',
  'edit_settings',
  'view_logs',
] as const;

export type RoomPermission = (typeof ROOM_PERMISSIONS)[number];

export const ROOM_PERMISSION_LABELS: Record<RoomPermission, string> = {
  view_room: 'مشاهدة الغرفة',
  manage_members: 'إدارة الأعضاء',
  manage_mics: 'إدارة المايكات',
  accept_mic_requests: 'قبول طلبات الصعود',
  reject_mic_requests: 'رفض طلبات الصعود',
  mute_members: 'كتم الأعضاء',
  remove_members: 'إخراج الأعضاء',
  manage_messages: 'إدارة الرسائل',
  manage_invitations: 'إدارة الدعوات',
  manage_events: 'إدارة الفعاليات',
  edit_settings: 'تعديل إعدادات الغرفة',
  view_logs: 'عرض سجل النشاط',
};

/**
 * What a supervisor (مشرف) may do by default. Least privilege: room
 * administration, settings, invitations and events stay with the owner and the
 * vice owners unless the owner grants them explicitly.
 */
export const SUPERVISOR_DEFAULT_PERMISSIONS: RoomPermission[] = [
  'view_room',
  'manage_mics',
  'accept_mic_requests',
  'reject_mic_requests',
  'mute_members',
  'manage_messages',
  'view_logs',
];

export const ROOM_TYPES = ['public', 'private', 'friends', 'official', 'event', 'gaming', 'podcast'] as const;
export const ROOM_PRIVACY = ['public', 'private', 'friends', 'invite'] as const;
export const ROOM_MODES = ['open', 'podcast', 'party', 'meeting', 'competition', 'private'] as const;
export const ROOM_STATUS = [
  'created',
  'waiting',
  'active',
  'full',
  'paused',
  'closing',
  'closed',
  'suspended',
] as const;
export const MIC_TEMPLATES = ['classic', 'circular', 'royal', 'glass', 'crystal', 'minimal', 'stage', 'podcast'] as const;
/** The seat cap the spec asks for; the room level still decides the real seats. */
export const MAX_SEAT_CAP = 20;

export type RoomRole = 'owner' | 'admin' | 'supervisor' | 'official' | 'member';

export interface RoomPermissionState {
  role: RoomRole;
  permissions: RoomPermission[];
  /** Owner, vice owner and the official administration hold everything. */
  all: boolean;
  overrides: { permission: RoomPermission; granted: boolean }[];
}

function normalisePermission(value: unknown): RoomPermission | null {
  const key = String(value ?? '').trim();
  return (ROOM_PERMISSIONS as readonly string[]).includes(key) ? (key as RoomPermission) : null;
}

export { normalisePermission as toRoomPermission };

/**
 * Effective moderator permissions of one member in one room.
 * Owner / vice owner / official administration: every permission.
 * Supervisor: the defaults, then the owner's explicit grants and revocations.
 * Anybody else: nothing.
 */
export async function roomPermissionState(roomId: string, userId: string): Promise<RoomPermissionState> {
  const room = await one<{ owner_id: string | null }>('SELECT owner_id FROM rooms WHERE id = $1', [roomId]);
  if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');

  const all = [...ROOM_PERMISSIONS];
  if (room.owner_id && room.owner_id === userId) {
    return { role: 'owner', permissions: all, all: true, overrides: [] };
  }

  const rank = await activeRankFor(userId);
  if (isOfficialAdmin(rank)) {
    return { role: 'official', permissions: all, all: true, overrides: [] };
  }

  const role = await one<{ role: string }>('SELECT role FROM room_roles WHERE room_id = $1 AND user_id = $2', [
    roomId,
    userId,
  ]);
  if (role?.role === 'admin') {
    return { role: 'admin', permissions: all, all: true, overrides: [] };
  }
  if (role?.role !== 'supervisor') {
    return { role: 'member', permissions: [], all: false, overrides: [] };
  }

  const rows = await q<{ permission: string; granted: boolean }>(
    'SELECT permission, granted FROM room_mod_permissions WHERE room_id = $1 AND user_id = $2',
    [roomId, userId]
  );
  const set = new Set<RoomPermission>(SUPERVISOR_DEFAULT_PERMISSIONS);
  const overrides: { permission: RoomPermission; granted: boolean }[] = [];
  for (const row of rows) {
    const key = normalisePermission(row.permission);
    if (!key) continue;
    overrides.push({ permission: key, granted: row.granted });
    if (row.granted) set.add(key);
    else set.delete(key);
  }
  return {
    role: 'supervisor',
    permissions: ROOM_PERMISSIONS.filter((key) => set.has(key)),
    all: false,
    overrides,
  };
}

export async function canRoom(roomId: string, userId: string, permission: RoomPermission): Promise<boolean> {
  const state = await roomPermissionState(roomId, userId);
  return state.all || state.permissions.includes(permission);
}

/** Throws 403 unless the member really holds that room permission. */
export async function assertRoomPermission(
  roomId: string,
  userId: string,
  permission: RoomPermission
): Promise<RoomPermissionState> {
  const state = await roomPermissionState(roomId, userId);
  if (state.all || state.permissions.includes(permission)) return state;
  throw new HttpError(403, 'لا تملك هذه الصلاحية في الغرفة', 'room_permission_denied', { permission });
}

/**
 * Grants or revokes one permission for one moderator. Only the owner and the
 * vice owners may call this, and a moderator can never change their own set —
 * the route checks `canManage` before reaching here.
 */
export async function setModeratorPermission(
  roomId: string,
  userId: string,
  permission: RoomPermission,
  granted: boolean,
  actorId: string
): Promise<RoomPermissionState> {
  const role = await one<{ role: string }>('SELECT role FROM room_roles WHERE room_id = $1 AND user_id = $2', [
    roomId,
    userId,
  ]);
  if (!role) throw new HttpError(404, 'هذا العضو ليس من كادر الغرفة', 'not_room_staff');
  if (role.role === 'admin') {
    throw new HttpError(400, 'نائب المالك يملك كل الصلاحيات', 'vice_owner_all');
  }
  await q(
    `INSERT INTO room_mod_permissions (room_id, user_id, permission, granted, granted_by)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (room_id, user_id, permission)
     DO UPDATE SET granted = EXCLUDED.granted, granted_by = EXCLUDED.granted_by, created_at = now()`,
    [roomId, userId, permission, granted, actorId]
  );
  return roomPermissionState(roomId, userId);
}

// ---------------------------------------------------------------------------
// Activity log — append-only.
// ---------------------------------------------------------------------------
export async function logRoomAction(
  roomId: string,
  actorId: string | null,
  action: string,
  extra: { targetId?: string | null; targetLabel?: string; meta?: Record<string, unknown> } = {}
): Promise<void> {
  await q(
    `INSERT INTO room_activity_logs (room_id, actor_id, action, target_id, target_label, meta)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [roomId, actorId, action, extra.targetId ?? null, (extra.targetLabel ?? '').slice(0, 200), extra.meta ?? {}]
  ).catch(() => {
    /* the log must never break the action it describes */
  });
}

export async function roomActivityLog(roomId: string, limit = 60) {
  const rows = await q<{
    id: number;
    action: string;
    target_label: string;
    meta: Record<string, unknown>;
    created_at: string;
    actor_name: string | null;
    actor_code: string | null;
    actor_avatar: string | null;
  }>(
    `SELECT l.id, l.action, l.target_label, l.meta, l.created_at,
            u.display_name AS actor_name, u.username AS actor_code, u.avatar_url AS actor_avatar
       FROM room_activity_logs l
       LEFT JOIN users u ON u.id = l.actor_id
      WHERE l.room_id = $1
      ORDER BY l.created_at DESC
      LIMIT $2`,
    [roomId, Math.min(Math.max(limit, 1), 200)]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    action: row.action,
    targetLabel: row.target_label,
    meta: row.meta ?? {},
    createdAt: row.created_at,
    actorName: row.actor_name ?? '',
    actorCode: row.actor_code ?? '',
    actorAvatarUrl: row.actor_avatar ?? null,
  }));
}

/** Stamps real activity on the room (drives «نشطة الآن» and the sweep). */
export async function touchRoom(roomId: string): Promise<void> {
  await q('UPDATE rooms SET last_active_at = now() WHERE id = $1', [roomId]).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Seats — the single view of every mic and its state.
// ---------------------------------------------------------------------------
export const SEAT_STATES = [
  'available',
  'occupied',
  'muted',
  'speaking',
  'requested',
  'reserved',
  'locked',
] as const;

export type SeatState = (typeof SEAT_STATES)[number];

export interface SeatView {
  id: string;
  position: number;
  kind: string;
  label: string;
  locked: boolean;
  muted: boolean;
  state: SeatState;
  userId: string | null;
  displayName: string;
  accountId: string;
  avatarUrl: string | null;
  joinedAt: string | null;
  reservedFor: { userId: string; displayName: string; accountId: string; expiresAt: string | null } | null;
  requestedBy: { userId: string; displayName: string; accountId: string } | null;
}

/**
 * Every seat of the room with its real state. A seat is:
 * `occupied` (someone sits), `muted` (that someone is muted), `locked` (the
 * seat itself is closed), `reserved` (held for a member), `requested` (a member
 * asked for this seat) or `available`.
 */
export async function roomSeats(roomId: string): Promise<SeatView[]> {
  const seats = await q<{
    id: string;
    position: number;
    kind: string;
    label: string;
    is_locked: boolean;
    muted: boolean;
    user_id: string | null;
    joined_at: string | null;
    display_name: string | null;
    username: string | null;
    avatar_url: string | null;
    reserved_user: string | null;
    reserved_name: string | null;
    reserved_code: string | null;
    reserved_until: string | null;
    requested_user: string | null;
    requested_name: string | null;
    requested_code: string | null;
  }>(
    `SELECT m.id, m.position, m.kind, m.label, m.is_locked, m.muted, m.user_id, m.joined_at,
            u.display_name, u.username, u.avatar_url,
            r.user_id AS reserved_user, ru.display_name AS reserved_name, ru.username AS reserved_code,
            r.expires_at AS reserved_until,
            mr.user_id AS requested_user, mu.display_name AS requested_name, mu.username AS requested_code
       FROM room_mics m
       LEFT JOIN users u ON u.id = m.user_id
       LEFT JOIN room_seat_reservations r
              ON r.room_id = m.room_id AND r.position = m.position
             AND (r.expires_at IS NULL OR r.expires_at > now())
       LEFT JOIN users ru ON ru.id = r.user_id
       LEFT JOIN LATERAL (
         SELECT user_id FROM room_mic_requests
          WHERE room_id = m.room_id AND status = 'pending' AND seat_position = m.position
          ORDER BY created_at LIMIT 1
       ) mr ON true
       LEFT JOIN users mu ON mu.id = mr.user_id
      WHERE m.room_id = $1
      ORDER BY m.position`,
    [roomId]
  );

  return seats.map((seat) => {
    let state: SeatState = 'available';
    if (seat.user_id) state = seat.muted ? 'muted' : 'occupied';
    else if (seat.is_locked) state = 'locked';
    else if (seat.reserved_user) state = 'reserved';
    else if (seat.requested_user) state = 'requested';
    return {
      id: seat.id,
      position: Number(seat.position),
      kind: seat.kind,
      label: seat.label,
      locked: seat.is_locked,
      muted: seat.muted,
      state,
      userId: seat.user_id,
      displayName: seat.display_name ?? '',
      accountId: seat.username ?? '',
      avatarUrl: seat.avatar_url ?? null,
      joinedAt: seat.joined_at,
      reservedFor: seat.reserved_user
        ? {
            userId: seat.reserved_user,
            displayName: seat.reserved_name ?? '',
            accountId: seat.reserved_code ?? '',
            expiresAt: seat.reserved_until,
          }
        : null,
      requestedBy: seat.requested_user
        ? { userId: seat.requested_user, displayName: seat.requested_name ?? '', accountId: seat.requested_code ?? '' }
        : null,
    };
  });
}

/** The first seat a member may actually take right now. */
export async function nextFreeSeat(roomId: string, forUserId: string): Promise<{ id: string; position: number } | null> {
  const seats = await roomSeats(roomId);
  const mine = seats.find((seat) => seat.userId === forUserId);
  if (mine) return { id: mine.id, position: mine.position };
  const free = seats.find(
    (seat) => !seat.userId && !seat.locked && (!seat.reservedFor || seat.reservedFor.userId === forUserId)
  );
  return free ? { id: free.id, position: free.position } : null;
}

/** Puts a member on a seat inside the caller's transaction. Returns the seat id. */
export async function seatMember(
  client: PoolClient,
  roomId: string,
  userId: string,
  seatId?: string
): Promise<{ id: string; position: number }> {
  const taken = await client.query<{ id: string; position: number }>(
    'SELECT id, position FROM room_mics WHERE room_id = $1 AND user_id = $2 LIMIT 1',
    [roomId, userId]
  );
  if (taken.rows[0]) return { id: taken.rows[0].id, position: Number(taken.rows[0].position) };

  const target = seatId
    ? await client.query<{ id: string; position: number }>(
        `SELECT id, position FROM room_mics
          WHERE room_id = $1 AND id = $2 AND user_id IS NULL AND is_locked = false
          FOR UPDATE`,
        [roomId, seatId]
      )
    : await client.query<{ id: string; position: number }>(
        `SELECT m.id, m.position FROM room_mics m
          WHERE m.room_id = $1 AND m.user_id IS NULL AND m.is_locked = false
            AND NOT EXISTS (
              SELECT 1 FROM room_seat_reservations r
               WHERE r.room_id = m.room_id AND r.position = m.position
                 AND r.user_id <> $2 AND (r.expires_at IS NULL OR r.expires_at > now())
            )
          ORDER BY m.position
          LIMIT 1
          FOR UPDATE`,
        [roomId, userId]
      );
  const seat = target.rows[0];
  if (!seat) throw new HttpError(409, 'لا يوجد مقعد متاح الآن', 'no_free_seat');

  await client.query('UPDATE room_mics SET user_id = $3, joined_at = now(), muted = false WHERE id = $1 AND room_id = $2', [
    seat.id,
    roomId,
    userId,
  ]);
  await client.query('DELETE FROM room_seat_reservations WHERE room_id = $1 AND position = $2', [roomId, seat.position]);
  return { id: seat.id, position: Number(seat.position) };
}

/** Takes the member off their seat (if any). */
export async function unseatMember(roomId: string, userId: string): Promise<void> {
  await q(
    'UPDATE room_mics SET user_id = NULL, joined_at = NULL, muted = false WHERE room_id = $1 AND user_id = $2',
    [roomId, userId]
  );
}

/** Moves a seated member to another free seat (swap when the target is occupied). */
export async function moveSeat(roomId: string, userId: string, targetSeatId: string): Promise<void> {
  await tx(async (client) => {
    const mine = await client.query<{ id: string; position: number }>(
      'SELECT id, position FROM room_mics WHERE room_id = $1 AND user_id = $2 FOR UPDATE',
      [roomId, userId]
    );
    const from = mine.rows[0];
    if (!from) throw new HttpError(409, 'أنت لست على مايك', 'not_seated');

    const target = await client.query<{ id: string; position: number; user_id: string | null; is_locked: boolean }>(
      'SELECT id, position, user_id, is_locked FROM room_mics WHERE room_id = $1 AND id = $2 FOR UPDATE',
      [roomId, targetSeatId]
    );
    const to = target.rows[0];
    if (!to) throw new HttpError(404, 'المقعد غير موجود', 'seat_not_found');
    if (to.id === from.id) return;
    if (to.is_locked) throw new HttpError(409, 'المقعد مقفل', 'seat_locked');

    if (to.user_id) {
      // Swap the two occupants.
      await client.query('UPDATE room_mics SET user_id = $2, joined_at = now() WHERE id = $1', [from.id, to.user_id]);
      await client.query('UPDATE room_mics SET user_id = $2, joined_at = now() WHERE id = $1', [to.id, userId]);
    } else {
      await client.query('UPDATE room_mics SET user_id = NULL, joined_at = NULL, muted = false WHERE id = $1', [from.id]);
      await client.query('UPDATE room_mics SET user_id = $2, joined_at = now(), muted = false WHERE id = $1', [
        to.id,
        userId,
      ]);
    }
  });
}

/** Locks or unlocks every seat of the room at once. */
export async function lockAllSeats(roomId: string, locked: boolean): Promise<void> {
  await q('UPDATE room_mics SET is_locked = $2 WHERE room_id = $1', [roomId, locked]);
}

// ---------------------------------------------------------------------------
// «طلب الصعود» — the mic request queue.
// ---------------------------------------------------------------------------
export async function requestSeat(roomId: string, userId: string, note = '') {
  const existing = await one<{ id: string; created_at: string }>(
    `SELECT id, created_at FROM room_mic_requests
      WHERE room_id = $1 AND user_id = $2 AND status = 'pending'`,
    [roomId, userId]
  );
  if (existing) return { id: existing.id, createdAt: existing.created_at, duplicate: true };

  const seated = await one('SELECT 1 FROM room_mics WHERE room_id = $1 AND user_id = $2', [roomId, userId]);
  if (seated) throw new HttpError(409, 'أنت على المايك بالفعل', 'already_seated');

  const locked = await one<{ total: number }>(
    'SELECT count(*)::int AS total FROM room_mics WHERE room_id = $1 AND is_locked = false AND user_id IS NULL',
    [roomId]
  );
  if (!locked || Number(locked.total) === 0) throw new HttpError(409, 'كل المايكات مقفلة الآن', 'all_seats_locked');

  const row = await one<{ id: string; created_at: string }>(
    `INSERT INTO room_mic_requests (room_id, user_id, note)
     VALUES ($1, $2, $3)
     RETURNING id, created_at`,
    [roomId, userId, note.slice(0, 200)]
  );
  return { id: row!.id, createdAt: row!.created_at, duplicate: false };
}

export async function cancelSeatRequest(roomId: string, userId: string): Promise<boolean> {
  const rows = await q(
    `UPDATE room_mic_requests SET status = 'cancelled', resolved_at = now()
      WHERE room_id = $1 AND user_id = $2 AND status = 'pending'
      RETURNING id`,
    [roomId, userId]
  );
  return rows.length > 0;
}

export interface MicRequestView {
  id: string;
  userId: string;
  displayName: string;
  accountId: string;
  avatarUrl: string | null;
  note: string;
  createdAt: string;
}

export async function pendingSeatRequests(roomId: string): Promise<MicRequestView[]> {
  const rows = await q<{
    id: string;
    user_id: string;
    display_name: string | null;
    username: string | null;
    avatar_url: string | null;
    note: string;
    created_at: string;
  }>(
    `SELECT r.id, r.user_id, u.display_name, u.username, u.avatar_url, r.note, r.created_at
       FROM room_mic_requests r
       JOIN users u ON u.id = r.user_id
      WHERE r.room_id = $1 AND r.status = 'pending'
      ORDER BY r.created_at`,
    [roomId]
  );
  return rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    displayName: row.display_name ?? '',
    accountId: row.username ?? '',
    avatarUrl: row.avatar_url ?? null,
    note: row.note,
    createdAt: row.created_at,
  }));
}

/** Approves one pending request: seats the member and closes the request. */
export async function approveSeatRequest(roomId: string, requestId: string, actorId: string, seatId?: string) {
  return tx(async (client) => {
    const request = await client.query<{ id: string; user_id: string; status: string }>(
      'SELECT id, user_id, status FROM room_mic_requests WHERE id = $1 AND room_id = $2 FOR UPDATE',
      [requestId, roomId]
    );
    const row = request.rows[0];
    if (!row) throw new HttpError(404, 'الطلب غير موجود', 'request_not_found');
    if (row.status !== 'pending') throw new HttpError(409, 'تمت معالجة هذا الطلب', 'request_resolved');

    const seat = await seatMember(client, roomId, row.user_id, seatId);
    await client.query(
      `UPDATE room_mic_requests
          SET status = 'approved', resolved_by = $2, resolved_at = now(), seat_position = $3
        WHERE id = $1`,
      [row.id, actorId, seat.position]
    );
    return { userId: row.user_id, seatId: seat.id, position: seat.position };
  });
}

export async function rejectSeatRequest(roomId: string, requestId: string, actorId: string, reason = '') {
  const rows = await q<{ user_id: string }>(
    `UPDATE room_mic_requests
        SET status = 'rejected', resolved_by = $3, resolved_at = now(), note = $4
      WHERE id = $1 AND room_id = $2 AND status = 'pending'
      RETURNING user_id`,
    [requestId, roomId, actorId, reason.slice(0, 200)]
  );
  if (!rows.length) throw new HttpError(409, 'تمت معالجة هذا الطلب', 'request_resolved');
  return { userId: rows[0].user_id };
}

// ---------------------------------------------------------------------------
// «حجز المقعد»
// ---------------------------------------------------------------------------
export async function reserveSeat(
  roomId: string,
  position: number,
  forUserId: string,
  actorId: string,
  minutes = 30
): Promise<void> {
  const seat = await one<{ id: string; user_id: string | null }>(
    'SELECT id, user_id FROM room_mics WHERE room_id = $1 AND position = $2',
    [roomId, position]
  );
  if (!seat) throw new HttpError(404, 'المقعد غير موجود', 'seat_not_found');
  if (seat.user_id && seat.user_id !== forUserId) throw new HttpError(409, 'المقعد مشغول', 'seat_occupied');
  const until = minutes > 0 ? new Date(Date.now() + minutes * 60_000).toISOString() : null;
  await q(
    `INSERT INTO room_seat_reservations (room_id, position, user_id, reserved_by, expires_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (room_id, position)
     DO UPDATE SET user_id = EXCLUDED.user_id, reserved_by = EXCLUDED.reserved_by, expires_at = EXCLUDED.expires_at`,
    [roomId, position, forUserId, actorId, until]
  );
}

export async function releaseSeatReservation(roomId: string, position: number): Promise<void> {
  await q('DELETE FROM room_seat_reservations WHERE room_id = $1 AND position = $2', [roomId, position]);
}

// ---------------------------------------------------------------------------
// Privacy — who may walk into this room.
// ---------------------------------------------------------------------------
export interface RoomGate {
  privacy: string;
  hasPassword: boolean;
  ownerId: string | null;
  banned: { until: string } | null;
}

export async function roomGate(roomId: string): Promise<RoomGate> {
  const room = await one<{
    privacy: string;
    password_hash: string | null;
    owner_id: string | null;
  }>('SELECT privacy, password_hash, owner_id FROM rooms WHERE id = $1', [roomId]);
  if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
  return {
    privacy: room.privacy || 'public',
    hasPassword: Boolean(room.password_hash),
    ownerId: room.owner_id,
    banned: null,
  };
}

/** A member who passed the gate keeps the right to walk in for a few minutes. */
const entryGrants = new Map<string, number>();
const ENTRY_GRANT_MS = 5 * 60_000;

function entryKey(roomId: string, userId: string): string {
  return `${roomId}:${userId}`;
}

export function grantRoomEntry(roomId: string, userId: string): void {
  entryGrants.set(entryKey(roomId, userId), Date.now() + ENTRY_GRANT_MS);
}

export function hasRoomEntryGrant(roomId: string, userId: string): boolean {
  const key = entryKey(roomId, userId);
  const until = entryGrants.get(key);
  if (!until) return false;
  if (until < Date.now()) {
    entryGrants.delete(key);
    return false;
  }
  return true;
}

/**
 * The real entry gate. Staff and the official administration always pass; a
 * banned member never does. `private` needs the room password (or an
 * invitation when the room has none), `friends` needs a friendship with the
 * owner, `invite` needs a direct invitation.
 */
export async function assertRoomEntry(roomId: string, userId: string, password?: string): Promise<void> {
  const gate = await roomGate(roomId);
  await assertRoomEntryInner(roomId, userId, password);
  // Only a gated room keeps a grant: a public room must never leave one behind,
  // otherwise a member who walked in while it was public would skip the password
  // the moment the owner turns it private.
  if (gate.privacy !== 'public') grantRoomEntry(roomId, userId);
}

async function assertRoomEntryInner(roomId: string, userId: string, password?: string): Promise<void> {
  const gate = await roomGate(roomId);

  const ban = await one<{ until: string }>(
    'SELECT until FROM room_bans WHERE room_id = $1 AND user_id = $2 AND until > now()',
    [roomId, userId]
  );
  if (ban) throw new HttpError(403, 'أنت محظور من هذه الغرفة مؤقتاً', 'room_banned', { until: ban.until });

  // The member already gave the password / opened the invitation a moment ago.
  if (hasRoomEntryGrant(roomId, userId)) return;

  const state = await roomPermissionState(roomId, userId);
  if (state.all || state.role === 'supervisor') return;
  if (gate.privacy === 'public') return;

  const member = await one('SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2', [roomId, userId]);

  if (gate.privacy === 'friends') {
    const friend = gate.ownerId
      ? await one(
          `SELECT 1 FROM friendships
            WHERE status = 'accepted'
              AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))`,
          [userId, gate.ownerId]
        )
      : null;
    if (friend || member) return;
    throw new HttpError(403, 'هذه الغرفة للأصدقاء فقط', 'friends_only');
  }

  if (gate.privacy === 'private' || gate.privacy === 'invite') {
    const invited = await one(
      "SELECT 1 FROM room_invites WHERE room_id = $1 AND recipient_id = $2 AND status IN ('sent', 'joined')",
      [roomId, userId]
    );
    if (invited) return;
    if (gate.privacy === 'private' && gate.hasPassword) {
      const room = await one<{ password_hash: string }>('SELECT password_hash FROM rooms WHERE id = $1', [roomId]);
      const given = String(password ?? '');
      if (!given) {
        if (member) return; // already a member: the password was given once
        throw new HttpError(403, 'هذه الغرفة محمية بكلمة مرور', 'room_password_required');
      }
      const ok = await bcrypt.compare(given, room!.password_hash);
      if (!ok) throw new HttpError(403, 'كلمة المرور غير صحيحة', 'room_password_wrong');
      return;
    }
    if (member) return;
    throw new HttpError(403, 'الدخول إلى هذه الغرفة بالدعوة فقط', 'invite_only');
  }
}

// ---------------------------------------------------------------------------
// Analytics — computed from the real rows, never stored.
// ---------------------------------------------------------------------------
export interface RoomAnalytics {
  range: 'day' | 'week' | 'month';
  visits: number;
  uniqueVisitors: number;
  presentNow: number;
  avgSessionSeconds: number;
  messages: number;
  gifts: number;
  giftDiamonds: number;
  speakers: number;
  events: number;
  followers: number;
  busiestHour: number | null;
  busiestHourVisits: number;
}

const RANGE_MS: Record<RoomAnalytics['range'], number> = {
  day: 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
};

export async function roomAnalytics(roomId: string, range: RoomAnalytics['range'] = 'day'): Promise<RoomAnalytics> {
  const since = new Date(Date.now() - RANGE_MS[range]).toISOString();
  const [presence, messages, gifts, speakers, events, followers, hours] = await Promise.all([
    one<{ visits: number; uniques: number; present: number; avg_seconds: number }>(
      `SELECT count(*)::int AS visits,
              count(DISTINCT user_id)::int AS uniques,
              count(*) FILTER (WHERE left_at IS NULL)::int AS present,
              COALESCE(avg(EXTRACT(EPOCH FROM (COALESCE(left_at, now()) - joined_at))), 0)::int AS avg_seconds
         FROM room_presence
        WHERE room_id = $1 AND joined_at >= $2`,
      [roomId, since]
    ),
    one<{ total: number }>(
      "SELECT count(*)::int AS total FROM room_messages WHERE room_id = $1 AND created_at >= $2 AND type <> 'join'",
      [roomId, since]
    ),
    one<{ total: number; diamonds: number }>(
      `SELECT count(*)::int AS total, COALESCE(sum(coins), 0)::int AS diamonds
         FROM gift_sends WHERE room_id = $1 AND created_at >= $2 AND currency = 'diamond'`,
      [roomId, since]
    ),
    one<{ total: number }>(
      `SELECT count(DISTINCT user_id)::int AS total FROM room_xp_events
        WHERE room_id = $1 AND kind = 'mic_minute' AND created_at >= $2`,
      [roomId, since]
    ),
    one<{ total: number }>(
      'SELECT count(*)::int AS total FROM room_events WHERE room_id = $1 AND starts_at >= $2',
      [roomId, since]
    ),
    one<{ total: number }>('SELECT count(*)::int AS total FROM room_follows WHERE room_id = $1', [roomId]),
    q<{ hour: number; visits: number }>(
      `SELECT EXTRACT(HOUR FROM joined_at + interval '3 hour')::int AS hour, count(*)::int AS visits
         FROM room_presence WHERE room_id = $1 AND joined_at >= $2
        GROUP BY 1 ORDER BY visits DESC LIMIT 1`,
      [roomId, since]
    ),
  ]);

  return {
    range,
    visits: Number(presence?.visits ?? 0),
    uniqueVisitors: Number(presence?.uniques ?? 0),
    presentNow: Number(presence?.present ?? 0),
    avgSessionSeconds: Number(presence?.avg_seconds ?? 0),
    messages: Number(messages?.total ?? 0),
    gifts: Number(gifts?.total ?? 0),
    giftDiamonds: Number(gifts?.diamonds ?? 0),
    speakers: Number(speakers?.total ?? 0),
    events: Number(events?.total ?? 0),
    followers: Number(followers?.total ?? 0),
    busiestHour: hours[0] ? Number(hours[0].hour) : null,
    busiestHourVisits: hours[0] ? Number(hours[0].visits) : 0,
  };
}

/** Keeps `rooms.status` honest after a real membership change. */
export async function refreshRoomStatus(roomId: string): Promise<void> {
  const room = await one<{ is_active: boolean; status: string }>('SELECT is_active, status FROM rooms WHERE id = $1', [
    roomId,
  ]);
  if (!room) return;
  // A closed / suspended room is an administrative decision: never overridden here.
  if (!room.is_active || room.status === 'suspended' || room.status === 'closed') return;
  const present = await one<{ total: number }>(
    'SELECT count(*)::int AS total FROM room_presence WHERE room_id = $1 AND left_at IS NULL',
    [roomId]
  );
  const next = Number(present?.total ?? 0) > 0 ? 'active' : 'waiting';
  if (next !== room.status) await q('UPDATE rooms SET status = $2 WHERE id = $1', [roomId, next]);
}
