import { one, q } from './db';
import {
  FRAME_FIELDS,
  RANK_FIELDS,
  VIP_FIELDS,
  frameFromRow,
  frameJoins,
  rankFromRow,
  rankJoins,
  vipFromRow,
  vipJoins,
  type FrameInfo,
  type RankInfo,
} from './serializers';
import type { VipInfo } from './progression';
import { isOnline } from './realtime';
import { royalTierSql } from './royalTiers';
import { HttpError } from './utils';

/**
 * «نظام الأعضاء الخمسة + قائمة العين + الكتم»:
 *
 * `room_presence` is the real join ledger — one row per visit, written by the
 * websocket when a member actually walks in and closed when their last socket
 * leaves. The first five open rows (join order, `seq` breaks ties) are the strip
 * above the stage; everyone after them is the eye list. Leaving closes the row,
 * so the next member in line is promoted by the same query — no client state.
 *
 * `room_mutes` is the room-level «كتم» (not the mic mute): a member may not chat,
 * take a mic, send gifts, invite or play inside the room while it is active.
 * Every route re-checks it on the server, so a reconnect cannot bypass it.
 */
export const ROOM_PEOPLE_FEATURED = 5;

export type RoomPersonRole = 'owner' | 'admin' | 'supervisor' | 'member';

export interface RoomMuteInfo {
  id: string;
  reason: string | null;
  createdAt: string;
  expiresAt: string | null;
  permanent: boolean;
  byId: string | null;
  byName: string | null;
  byCode: string | null;
}

export interface RoomPerson {
  id: string;
  code: string;
  displayName: string;
  avatarUrl: string | null;
  level: number;
  gender: string | null;
  country: string | null;
  online: boolean;
  role: RoomPersonRole;
  frame: FrameInfo | null;
  rank: RankInfo | null;
  vip: VipInfo | null;
  /** The crown tier the member wears (0 = ROYAL 0 — no badge). */
  royalTier: number;
  muted: boolean;
  mute: RoomMuteInfo | null;
  joinedAt: string;
}

interface PersonRow {
  user_id: string;
  joined_at: string;
  email?: string | null;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  level: number | null;
  gender: string | null;
  country: string | null;
  frame_id?: string | null;
  frame_design?: string | null;
  frame_kind?: string | null;
  frame_image_url?: string | null;
  frame_rarity?: string | null;
  rank_key?: string | null;
  rank_name_ar?: string | null;
  rank_name_en?: string | null;
  rank_kind?: string | null;
  rank_tier?: number | null;
  rank_color?: string | null;
  rank_badge_url?: string | null;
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
  vip_expires_at?: string | null;
  royal_tier?: number | null;
  mute_id: string | null;
  mute_reason: string | null;
  mute_created_at: string | null;
  mute_expires_at: string | null;
  mute_by_name: string | null;
  mute_by_code: string | null;
}

const ACTIVE_MUTE = `m.revoked_at IS NULL AND (m.expires_at IS NULL OR m.expires_at > now())`;

/** Records a real entry. A second tab of the same account keeps the first row. */
export async function enterRoomVisit(roomId: string, userId: string): Promise<void> {
  await q(
    `INSERT INTO room_presence (room_id, user_id)
     VALUES ($1, $2)
     ON CONFLICT (room_id, user_id) WHERE left_at IS NULL DO NOTHING`,
    [roomId, userId]
  );
}

/** Closes the visit when the account's last socket leaves the room. */
export async function leaveRoomVisit(roomId: string, userId: string): Promise<void> {
  await q(
    `UPDATE room_presence SET left_at = now()
      WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL`,
    [roomId, userId]
  );
}

function muteFromRow(row: PersonRow): RoomMuteInfo | null {
  if (!row.mute_id) return null;
  return {
    id: row.mute_id,
    reason: row.mute_reason,
    createdAt: row.mute_created_at ?? new Date().toISOString(),
    expiresAt: row.mute_expires_at,
    permanent: !row.mute_expires_at,
    byId: null,
    byName: row.mute_by_name,
    byCode: row.mute_by_code,
  };
}

/**
 * Everyone inside the room right now, in real entry order. `liveIds` comes from
 * the websocket presence map, so a stale row left by a dead socket can never
 * occupy one of the five seats.
 */
export async function roomPeople(
  roomId: string,
  liveIds: string[]
): Promise<{ featured: RoomPerson[]; others: RoomPerson[]; total: number; featuredLimit: number }> {
  const live = new Set(liveIds);
  const rows = await q<PersonRow>(
    `SELECT p.user_id, p.joined_at, u.email,
            u.username, u.display_name, u.avatar_url, u.level, u.gender, u.country,
            ${FRAME_FIELDS}, ${RANK_FIELDS}, ${VIP_FIELDS},
            ${royalTierSql('u')} AS royal_tier,
            m.id AS mute_id, m.reason AS mute_reason, m.created_at AS mute_created_at,
            m.expires_at AS mute_expires_at,
            mb.display_name AS mute_by_name, mb.username AS mute_by_code
       FROM room_presence p
       JOIN users u ON u.id = p.user_id
       LEFT JOIN user_royal_state s ON s.user_id = u.id
       ${frameJoins('u')}
       ${rankJoins('u')}
       ${vipJoins('u')}
       LEFT JOIN room_mutes m
         ON m.room_id = p.room_id AND m.user_id = p.user_id AND ${ACTIVE_MUTE}
       LEFT JOIN users mb ON mb.id = m.muted_by
      WHERE p.room_id = $1 AND p.left_at IS NULL
      ORDER BY (u.email LIKE 'seed.%') ASC, p.joined_at ASC, p.seq ASC`,
    [roomId]
  );

  const room = await one<{ owner_id: string | null }>('SELECT owner_id FROM rooms WHERE id = $1', [roomId]);
  const roles = await q<{ user_id: string; role: string }>(
    'SELECT user_id, role FROM room_roles WHERE room_id = $1',
    [roomId]
  );
  const roleByUser = new Map(roles.map((row) => [row.user_id, row.role]));

  const seen = new Set<string>();
  const people: RoomPerson[] = [];
  for (const row of rows) {
    // The seeded member accounts («حسابات الأعضاء») have no socket of their own, but
    // they really are inside the room, so they fill the eye list like any member.
    const seeded = String(row.email || '').startsWith('seed.');
    if ((!live.has(row.user_id) && !seeded) || seen.has(row.user_id)) continue;
    seen.add(row.user_id);
    const role: RoomPersonRole =
      room?.owner_id === row.user_id
        ? 'owner'
        : ((roleByUser.get(row.user_id) as RoomPersonRole | undefined) ?? 'member');
    const mute = muteFromRow(row);
    people.push({
      id: row.user_id,
      code: row.username ?? '',
      displayName: row.display_name || row.username || '',
      avatarUrl: row.avatar_url,
      level: Number(row.level ?? 1) || 1,
      gender: row.gender,
      country: row.country,
      online: seeded || isOnline(row.user_id),
      role,
      frame: frameFromRow(row),
      rank: rankFromRow(row),
      vip: vipFromRow(row),
      royalTier: Number(row.royal_tier ?? 0),
      muted: Boolean(mute),
      mute,
      joinedAt: row.joined_at,
    });
  }

  return {
    featured: people.slice(0, ROOM_PEOPLE_FEATURED),
    others: people.slice(ROOM_PEOPLE_FEATURED),
    total: people.length,
    featuredLimit: ROOM_PEOPLE_FEATURED,
  };
}

/** The room-level mute in force for this member, or null. */
export async function activeRoomMute(roomId: string, userId: string): Promise<RoomMuteInfo | null> {
  const row = await one<{
    id: string;
    reason: string | null;
    created_at: string;
    expires_at: string | null;
    muted_by: string | null;
    by_name: string | null;
    by_code: string | null;
  }>(
    `SELECT m.id, m.reason, m.created_at, m.expires_at, m.muted_by,
            mb.display_name AS by_name, mb.username AS by_code
       FROM room_mutes m
       LEFT JOIN users mb ON mb.id = m.muted_by
      WHERE m.room_id = $1 AND m.user_id = $2 AND ${ACTIVE_MUTE}
      ORDER BY m.created_at DESC
      LIMIT 1`,
    [roomId, userId]
  );
  if (!row) return null;
  return {
    id: row.id,
    reason: row.reason,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    permanent: !row.expires_at,
    byId: row.muted_by,
    byName: row.by_name,
    byCode: row.by_code,
  };
}

/** Server-side gate every interactive room route calls before doing its work. */
export async function assertRoomNotMuted(roomId: string, userId: string): Promise<void> {
  const mute = await activeRoomMute(roomId, userId);
  if (!mute) return;
  throw new HttpError(403, 'أنت مكتوم داخل الغرفة — لا يمكنك التفاعل حتى يلغى الكتم', 'room_muted', {
    mute,
  });
}

/** The room's mute log, newest first (management view). */
export async function roomMuteLog(roomId: string) {
  const rows = await q<{
    id: string;
    user_id: string;
    display_name: string | null;
    username: string | null;
    reason: string | null;
    created_at: string;
    expires_at: string | null;
    revoked_at: string | null;
    muted_by_name: string | null;
    revoked_by_name: string | null;
  }>(
    `SELECT m.id, m.user_id, u.display_name, u.username, m.reason, m.created_at,
            m.expires_at, m.revoked_at,
            mb.display_name AS muted_by_name, rb.display_name AS revoked_by_name
       FROM room_mutes m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN users mb ON mb.id = m.muted_by
       LEFT JOIN users rb ON rb.id = m.revoked_by
      WHERE m.room_id = $1
      ORDER BY m.created_at DESC
      LIMIT 100`,
    [roomId]
  );
  return rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    displayName: row.display_name || row.username || '',
    code: row.username ?? '',
    reason: row.reason,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    active: !row.revoked_at && (!row.expires_at || new Date(row.expires_at) > new Date()),
    mutedByName: row.muted_by_name,
    revokedByName: row.revoked_by_name,
  }));
}
