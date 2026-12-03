import type { PoolClient, QueryResultRow } from 'pg';
import { one, q, tx } from './db';
import { isOnline } from './realtime';
import { FRAME_FIELDS, frameFromRow, frameJoins, type FrameInfo } from './serializers';
import { HttpError } from './utils';

/**
 * Room membership, likes and capacity.
 *
 * Presence (who has the room open) stays live over the websocket. Membership is
 * stored: it is what makes a visitor an «عضو», and the room's member limit comes
 * from the upgrade tier the room owns — a room with no upgrade seats 1000.
 */

/** Member limit of a room that has not bought any upgrade. */
export const FREE_ROOM_CAPACITY = 1000;

/**
 * Staff a room may appoint, by how much it has invested in upgrades (its «مستوى»):
 * 7 supervisors at the start, 14 from level 2000, and 28 + 2 vice owners from 40000.
 */
export function staffLimitsForLevel(level: number) {
  const value = Math.max(0, Number(level) || 0);
  if (value >= 40000) return { level: value, supervisors: 28, viceOwners: 2 };
  if (value >= 2000) return { level: value, supervisors: 14, viceOwners: 0 };
  return { level: value, supervisors: 7, viceOwners: 0 };
}

/** The room's level: every diamond it spent on upgrades counts towards it. */
export async function roomLevel(roomId: string): Promise<number> {
  const row = await one<{ total: string }>(
    'SELECT COALESCE(sum(price_paid), 0)::text AS total FROM room_upgrades WHERE room_id = $1',
    [roomId]
  );
  return Number(row?.total ?? 0);
}

export interface RoomStaff {
  level: number;
  supervisorCount: number;
  supervisorLimit: number;
  viceCount: number;
  viceLimit: number;
}

/** Current staff of the room next to the limits its level allows. */
export async function roomStaff(roomId: string): Promise<RoomStaff> {
  const [level, counts] = await Promise.all([
    roomLevel(roomId),
    q<{ role: string; total: string }>(
      'SELECT role, count(*)::text AS total FROM room_roles WHERE room_id = $1 GROUP BY role',
      [roomId]
    ),
  ]);
  const limits = staffLimitsForLevel(level);
  const used = (role: string) => Number(counts.find((row) => row.role === role)?.total ?? 0);
  return {
    level: limits.level,
    supervisorCount: used('supervisor'),
    supervisorLimit: limits.supervisors,
    viceCount: used('admin'),
    viceLimit: limits.viceOwners,
  };
}

export type RoomMemberRole = 'owner' | 'admin' | 'supervisor' | 'member';

export interface RoomCapacity {
  count: number;
  limit: number;
  tierId: string | null;
  tierName: string | null;
}

export interface RoomMemberEntry {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  level: number;
  online: boolean;
  /** The frame the member wears, so the list shows the same avatar as the stage. */
  frame: FrameInfo | null;
  role: RoomMemberRole;
  joinedAt: string | null;
}

interface MemberRow {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  level: number | null;
  joined_at: string | null;
  frame_id?: string | null;
  frame_design?: string | null;
  frame_kind?: string | null;
  frame_image_url?: string | null;
  frame_rarity?: string | null;
}

function run<T extends QueryResultRow>(
  client: PoolClient | undefined,
  sql: string,
  params: unknown[]
): Promise<T[]> {
  if (client) return client.query(sql, params).then((result) => result.rows as T[]);
  return q<T>(sql, params);
}

/** Current members and the limit their owned upgrade allows (locked inside a tx when given). */
export async function roomCapacity(roomId: string, client?: PoolClient): Promise<RoomCapacity> {
  const [top, counted] = await Promise.all([
    run<{ id: string; name: string; member_capacity: number }>(
      client,
      `SELECT t.id, t.name, t.member_capacity
         FROM room_upgrades u
         JOIN room_upgrade_tiers t ON t.id = u.tier_id
        WHERE u.room_id = $1 AND t.is_active = true
        ORDER BY t.member_capacity DESC
        LIMIT 1`,
      [roomId]
    ),
    run<{ total: string }>(
      client,
      `SELECT (
         (SELECT count(*) FROM room_members WHERE room_id = $1)
         + (SELECT CASE
                     WHEN owner_id IS NOT NULL AND NOT EXISTS (
                       SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = rooms.owner_id
                     ) THEN 1 ELSE 0
                   END
              FROM rooms WHERE id = $1)
       )::text AS total`,
      [roomId]
    ),
  ]);
  const best = top[0];
  return {
    count: Number(counted[0]?.total ?? 0),
    limit: Math.max(FREE_ROOM_CAPACITY, Number(best?.member_capacity ?? 0)),
    tierId: best?.id ?? null,
    tierName: best?.name ?? null,
  };
}

/** Every member of the room, oldest first; the owner is always part of the list. */
export async function roomMembers(roomId: string): Promise<RoomMemberEntry[]> {
  const [rows, room, roles] = await Promise.all([
    q<MemberRow>(
      `SELECT u.id, u.display_name, u.username, u.avatar_url, u.level, m.joined_at, ${FRAME_FIELDS}
         FROM room_members m
         JOIN users u ON u.id = m.user_id
         ${frameJoins('u')}
        WHERE m.room_id = $1
        ORDER BY m.joined_at ASC
        LIMIT 300`,
      [roomId]
    ),
    one<{ owner_id: string | null }>('SELECT owner_id FROM rooms WHERE id = $1', [roomId]),
    q<{ user_id: string; role: 'admin' | 'supervisor' }>(
      'SELECT user_id, role FROM room_roles WHERE room_id = $1',
      [roomId]
    ),
  ]);

  const roleByUser = new Map(roles.map((row) => [row.user_id, row.role as RoomMemberRole]));
  const list: RoomMemberEntry[] = rows.map((row) => ({
    id: row.id,
    displayName: row.display_name || row.username || '',
    avatarUrl: row.avatar_url,
    level: Number(row.level ?? 1) || 1,
    online: isOnline(row.id),
    frame: frameFromRow(row),
    role: room?.owner_id === row.id ? 'owner' : roleByUser.get(row.id) ?? 'member',
    joinedAt: row.joined_at,
  }));

  // The owner counts as a member even before their first join row exists.
  const ownerId = room?.owner_id;
  if (ownerId && !list.some((entry) => entry.id === ownerId)) {
    const owner = await one<MemberRow>(
      `SELECT u.id, u.display_name, u.username, u.avatar_url, u.level, ${FRAME_FIELDS}
         FROM users u ${frameJoins('u')} WHERE u.id = $1`,
      [ownerId]
    );
    if (owner) {
      list.unshift({
        id: owner.id,
        displayName: owner.display_name || owner.username || '',
        avatarUrl: owner.avatar_url,
        level: Number(owner.level ?? 1) || 1,
        online: isOnline(owner.id),
        frame: frameFromRow(owner),
        role: 'owner',
        joinedAt: null,
      });
    }
  }
  return list;
}

export async function isRoomMember(roomId: string, userId: string): Promise<boolean> {
  const found = await one('SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2', [roomId, userId]);
  return Boolean(found);
}

export async function roomLikeState(roomId: string, userId: string) {
  const [liked, total] = await Promise.all([
    one('SELECT 1 FROM room_likes WHERE room_id = $1 AND user_id = $2', [roomId, userId]),
    one<{ total: string }>('SELECT count(*)::text AS total FROM room_likes WHERE room_id = $1', [roomId]),
  ]);
  return { liked: Boolean(liked), likes: Number(total?.total ?? 0) };
}

/** Joins the caller as a member; refuses once the room's limit is reached. */
export async function joinRoomMember(roomId: string, userId: string): Promise<RoomCapacity> {
  return tx(async (client) => {
    // Locking the room row serialises joins, so the count can never pass the limit.
    const room = await client.query<{ is_active: boolean }>(
      'SELECT is_active FROM rooms WHERE id = $1 FOR UPDATE',
      [roomId]
    );
    if (!room.rows[0]?.is_active) throw new HttpError(404, 'Room not found', 'room_not_found');

    const ban = await client.query<{ until: string }>(
      'SELECT until FROM room_bans WHERE room_id = $1 AND user_id = $2 AND until > now()',
      [roomId, userId]
    );
    if (ban.rowCount) {
      throw new HttpError(403, 'أنت محظور من هذه الغرفة مؤقتاً', 'room_banned', { until: ban.rows[0].until });
    }

    const existing = await client.query(
      'SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2',
      [roomId, userId]
    );
    const capacity = await roomCapacity(roomId, client);
    if (!existing.rowCount) {
      if (capacity.count >= capacity.limit) {
        throw new HttpError(
          409,
          `الغرفة ممتلئة (${capacity.limit} عضو) — رقّي الغرفة أو أزل بعض الأعضاء`,
          'room_full',
          capacity
        );
      }
      await client.query(
        'INSERT INTO room_members (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [roomId, userId]
      );
    }
    return roomCapacity(roomId, client);
  });
}

export async function leaveRoomMember(roomId: string, userId: string): Promise<RoomCapacity> {
  await q('DELETE FROM room_members WHERE room_id = $1 AND user_id = $2', [roomId, userId]);
  return roomCapacity(roomId);
}

/** Removes a member and frees any mic they hold. Returns the removed member's id. */
export async function removeRoomMember(roomId: string, userId: string): Promise<void> {
  await tx(async (client) => {
    const room = await client.query<{ owner_id: string | null }>(
      'SELECT owner_id FROM rooms WHERE id = $1',
      [roomId]
    );
    if (room.rows[0]?.owner_id === userId) {
      throw new HttpError(400, 'The room owner cannot be removed', 'owner');
    }
    await client.query('DELETE FROM room_members WHERE room_id = $1 AND user_id = $2', [roomId, userId]);
    await client.query(
      'UPDATE room_mics SET user_id = NULL, joined_at = NULL, muted = false WHERE room_id = $1 AND user_id = $2',
      [roomId, userId]
    );
    await client.query('DELETE FROM room_roles WHERE room_id = $1 AND user_id = $2', [roomId, userId]);
  });
}

/** Toggles the heart for the caller and returns the fresh state. */
export async function toggleRoomLike(roomId: string, userId: string) {
  const liked = await one('SELECT 1 FROM room_likes WHERE room_id = $1 AND user_id = $2', [roomId, userId]);
  if (liked) {
    await q('DELETE FROM room_likes WHERE room_id = $1 AND user_id = $2', [roomId, userId]);
  } else {
    await q('INSERT INTO room_likes (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
      roomId,
      userId,
    ]);
  }
  return roomLikeState(roomId, userId);
}

/** Members list + capacity + heart state, everything the member panel needs. */
export async function roomMembershipSnapshot(roomId: string, meId: string) {
  const [members, capacity, likes, member, staff] = await Promise.all([
    roomMembers(roomId),
    roomCapacity(roomId),
    roomLikeState(roomId, meId),
    isRoomMember(roomId, meId),
    roomStaff(roomId),
  ]);
  return { members, capacity, staff, ...likes, member };
}
