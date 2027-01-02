import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { hasPermission } from './permissions';
import { activeRankFor, isOfficialAdmin } from './ranks';
import { isOnline } from './realtime';
import { activeRoomFrames } from './roomFrames';
import { roomLevelInfo } from './roomLevels';
import { isRoomMember, roomCapacity, roomLikeState, roomStaff } from './roomMembers';
import { royalTierSql } from './royalTiers';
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
import { HttpError } from './utils';

export const MIC_KINDS = ['host', 'speaker', 'audience'] as const;
export type MicKind = (typeof MIC_KINDS)[number];

/** Mic seat designs selectable from the admin panel (all transparent). */
export const MIC_STYLES = ['fire', 'glass', 'crystal', 'neon', 'gold', 'ice'] as const;

export interface RoomRow {
  id: string;
  code: string | null;
  name: string;
  description: string;
  cover_url: string | null;
  avatar_url: string | null;
  rules: string;
  is_active: boolean;
  sort_order: number;
  owner_id: string | null;
  created_by: string | null;
  background: string;
  music_url: string | null;
  /** Saved library entry that plays now, its position and playing state. */
  music_track_id: string | null;
  music_position_seconds: number;
  music_playing: boolean;
  music_updated_at: string | null;
  country: string;
  language: string;
  mic_style: string;
  mic_color: string;
  level_xp: number;
  created_at: string;
}

export interface MicRow {
  id: string;
  room_id: string;
  position: number;
  label: string;
  kind: string;
  is_locked: boolean;
  muted: boolean;
  user_id: string | null;
  joined_at: string | null;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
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
  level?: number | null;
  user_title?: string | null;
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
}

export interface SeatUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  online: boolean;
  frame: FrameInfo | null;
  rank: RankInfo | null;
  level: number;
  vip: import('./progression').VipInfo | null;
  /** Royal title earned from an activity chest (shown under the seat name). */
  title: string | null;
  /** The crown tier the member wears (0 = ROYAL 0 — no crown). */
  royalTier: number;
}

/** Short numeric room code shown in the stage header (stable, derived from the id). */
export function roomCode(id: string): string {
  const digits = id.replace(/[^0-9]/g, '');
  return (digits.slice(-5) || id.slice(0, 5)).padStart(5, '0');
}

export function serializeRoom(row: RoomRow) {
  return {
    id: row.id,
    code: row.code || roomCode(row.id),
    name: row.name,
    description: row.description,
    coverUrl: row.cover_url,
    avatarUrl: row.avatar_url,
    rules: row.rules,
    isActive: row.is_active,
    sortOrder: Number(row.sort_order),
    background: row.background || 'fire',
    musicUrl: row.music_url,
    musicTrackId: row.music_track_id ?? null,
    musicPosition: Number(row.music_position_seconds) || 0,
    musicPlaying: Boolean(row.music_playing),
    country: row.country || 'العراق',
    language: row.language || 'العربية',
    micStyle: row.mic_style || 'fire',
    micColor: row.mic_color || '#ff3b0f',
    ownerId: row.owner_id,
    ...roomLevelInfo(row.level_xp),
    createdAt: row.created_at,
  };
}

export function serializeMic(row: MicRow, meId: string) {
  const user: SeatUser | null = row.user_id
    ? {
        id: row.user_id,
        username: row.username ?? '',
        displayName: row.display_name ?? '',
        avatarUrl: row.avatar_url,
        online: isOnline(row.user_id),
        frame: frameFromRow(row),
        rank: rankFromRow(row),
        level: Number(row.level ?? 1) || 1,
        vip: vipFromRow(row),
        title: row.user_title ?? null,
        royalTier: Number(row.royal_tier ?? 0),
      }
    : null;
  return {
    id: row.id,
    position: Number(row.position),
    label: row.label,
    kind: row.kind,
    isLocked: row.is_locked,
    muted: Boolean(row.muted),
    mine: Boolean(row.user_id && row.user_id === meId),
    user,
  };
}

const MIC_SELECT = `
  SELECT m.id, m.room_id, m.position, m.label, m.kind, m.is_locked, m.muted, m.user_id, m.joined_at,
         u.username, u.level, u.display_name, u.avatar_url, u.title AS user_title,
         ${FRAME_FIELDS}, ${RANK_FIELDS}, ${VIP_FIELDS},
         ${royalTierSql('u')} AS royal_tier
  FROM room_mics m
  LEFT JOIN users u ON u.id = m.user_id
  LEFT JOIN user_royal_state s ON s.user_id = u.id
  ${frameJoins('u')}
  ${rankJoins('u')}
  ${vipJoins('u')}`;

export async function roomMics(roomId: string, meId: string) {
  const rows = await q<MicRow>(`${MIC_SELECT} WHERE m.room_id = $1 ORDER BY m.position ASC`, [roomId]);
  return rows.map((row) => serializeMic(row, meId));
}

export type RoomRole = 'owner' | 'admin' | 'supervisor' | 'member';

export interface RoomAccess {
  role: RoomRole;
  /** Owner/admin: background, roles, room settings. */
  canManage: boolean;
  /** Owner/admin/supervisor: lock, mute, kick, delete messages. */
  canModerate: boolean;
}

export async function roomAccess(
  roomId: string,
  userId: string,
  ownerId: string | null
): Promise<RoomAccess> {
  if (ownerId && ownerId === userId) return { role: 'owner', canManage: true, canModerate: true };
  const granted = await one<{ role: 'admin' | 'supervisor' }>(
    'SELECT role FROM room_roles WHERE room_id = $1 AND user_id = $2',
    [roomId, userId]
  );
  if (granted) {
    return {
      role: granted.role,
      canManage: granted.role === 'admin',
      canModerate: true,
    };
  }
  // Official platform administration can moderate any room.
  const rank = await activeRankFor(userId);
  if (isOfficialAdmin(rank)) {
    return { role: 'admin', canManage: true, canModerate: true };
  }
  return { role: 'member', canManage: false, canModerate: false };
}

interface RoomOwnerRow {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  level: number | null;
  rank_key?: string | null;
  rank_name_ar?: string | null;
  rank_name_en?: string | null;
  rank_kind?: string | null;
  rank_tier?: number | null;
  rank_color?: string | null;
  rank_badge_url?: string | null;
  frame_id?: string | null;
  frame_design?: string | null;
  frame_kind?: string | null;
  frame_image_url?: string | null;
  frame_rarity?: string | null;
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
}

/** The owner's public identity (avatar, rank, frame) shown in the room header. */
export async function roomOwner(ownerId: string | null) {
  if (!ownerId) return null;
  const row = await one<RoomOwnerRow>(
    `SELECT u.id, u.username, u.level, u.display_name, u.avatar_url,
            ${FRAME_FIELDS}, ${RANK_FIELDS}, ${VIP_FIELDS}
     FROM users u
     ${frameJoins('u')}
     ${rankJoins('u')}
     ${vipJoins('u')}
     WHERE u.id = $1`,
    [ownerId]
  );
  if (!row) return null;
  return {
    id: row.id,
    displayName: row.display_name || row.username || '',
    avatarUrl: row.avatar_url,
    online: isOnline(row.id),
    frame: frameFromRow(row),
    rank: rankFromRow(row),
    level: Number(row.level ?? 1) || 1,
    vip: vipFromRow(row),
  };
}

export async function getRoomDetail(roomId: string, meId: string) {
  const room = await one<RoomRow>('SELECT * FROM rooms WHERE id = $1', [roomId]);
  if (!room || !room.is_active) throw new HttpError(404, 'Room not found', 'room_not_found');
  const [mics, owner, access, roles, frames, capacity, like, member, staff, save, rank, canEditMicLayout] =
    await Promise.all([
      roomMics(roomId, meId),
      roomOwner(room.owner_id),
      roomAccess(roomId, meId, room.owner_id),
      roomRoles(roomId),
      activeRoomFrames(roomId),
      roomCapacity(roomId),
      roomLikeState(roomId, meId),
      isRoomMember(roomId, meId),
      roomStaff(roomId),
      roomSaveState(roomId, meId),
      roomRank(roomId),
      // «تحرير ترتيب المايكات»: the general admin, or a member the admin granted
      // the `manage_mic_layout` permission. Nobody else may rearrange the stage.
      hasPermission(meId, 'manage_mic_layout'),
    ]);
  // The room's latest gift keeps the fixed announcement bar filled for everyone
  // who walks in, not only for the people who were there when it was sent.
  const lastGift = await one<{
    id: string;
    sender_name: string | null;
    recipient_name: string | null;
    gift_name: string;
    quantity: number;
    coins: number;
    gift_design: string | null;
    gift_video_url: string | null;
    gift_cover_url: string | null;
    gift_rarity: string | null;
  }>(
    `SELECT gs.id, s.display_name AS sender_name, r.display_name AS recipient_name,
            gs.gift_name, gs.quantity, gs.coins,
            g.design AS gift_design, g.video_url AS gift_video_url,
            g.cover_url AS gift_cover_url, g.rarity AS gift_rarity
       FROM gift_sends gs
       JOIN users s ON s.id = gs.sender_id
       JOIN users r ON r.id = gs.recipient_id
       LEFT JOIN gifts g ON g.id = gs.gift_id
      WHERE gs.room_id = $1
      ORDER BY gs.created_at DESC
      LIMIT 1`,
    [roomId]
  );
  return {
    ...serializeRoom(room),
    lastGift: lastGift
      ? {
          id: lastGift.id,
          roomId,
          roomName: room.name,
          senderName: lastGift.sender_name ?? '',
          recipientName: lastGift.recipient_name ?? '',
          giftName: lastGift.gift_name,
          quantity: Math.max(1, Number(lastGift.quantity) || 1),
          coins: Number(lastGift.coins) || 0,
          gift: {
            name: lastGift.gift_name,
            design: lastGift.gift_design,
            videoUrl: lastGift.gift_video_url,
            coverUrl: lastGift.gift_cover_url,
            rarity: lastGift.gift_rarity ?? 'common',
          },
        }
      : null,
    owner,
    ...access,
    canEditMicLayout,
    roles,
    mics,
    frames,
    capacity,
    staff,
    ...like,
    ...save,
    member,
    rank,
  };
}

/**
 * The room's real position on the public room board (التصنيفات والترتيب) — the same
 * all-time order `roomLeaderboard('all', 'active')` uses: room XP, then members,
 * then likes. `null` when the room is outside the board's top 100.
 */
export async function roomRank(roomId: string): Promise<number | null> {
  const rows = await q<{ rank: string }>(
    `WITH board AS (
       SELECT r.id,
              (SELECT count(*)::int FROM room_members m WHERE m.room_id = r.id) AS members,
              (SELECT count(*)::int FROM room_likes l WHERE l.room_id = r.id) AS likes,
              COALESCE((SELECT sum(e.xp)::int FROM room_xp_events e WHERE e.room_id = r.id), 0) AS period_xp
         FROM rooms r
        WHERE r.is_active = true
     ), ranked AS (
       SELECT id, ROW_NUMBER() OVER (ORDER BY period_xp DESC, members DESC, likes DESC) AS rank
         FROM board
     )
     SELECT rank FROM ranked WHERE id = $1`,
    [roomId]
  );
  return rows.length ? Number(rows[0].rank) : null;
}

export interface RoomRoleEntry {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  role: 'admin' | 'supervisor';
}

export async function roomRoles(roomId: string): Promise<RoomRoleEntry[]> {
  const rows = await q<{
    user_id: string;
    role: 'admin' | 'supervisor';
    display_name: string | null;
    username: string | null;
    avatar_url: string | null;
  }>(
    `SELECT rr.user_id, rr.role, u.display_name, u.username, u.avatar_url
     FROM room_roles rr JOIN users u ON u.id = rr.user_id
     WHERE rr.room_id = $1 ORDER BY rr.created_at ASC`,
    [roomId]
  );
  return rows.map((row) => ({
    userId: row.user_id,
    displayName: row.display_name || row.username || '',
    avatarUrl: row.avatar_url,
    role: row.role,
  }));
}

export async function listRooms(userId?: string | null) {
  const rows = await q<
    RoomRow & {
      mic_count: string;
      occupied: string;
      saved: boolean;
      member: boolean;
      members: string;
      owner_name: string | null;
      owner_avatar: string | null;
    }
  >(
    `SELECT r.*,
       (SELECT count(*)::text FROM room_mics m WHERE m.room_id = r.id) AS mic_count,
       (SELECT count(*)::text FROM room_mics m WHERE m.room_id = r.id AND m.user_id IS NOT NULL) AS occupied,
       EXISTS (SELECT 1 FROM saved_rooms s WHERE s.room_id = r.id AND s.user_id = $1::uuid) AS saved,
       EXISTS (SELECT 1 FROM room_members rm WHERE rm.room_id = r.id AND rm.user_id = $1::uuid) AS member,
       (SELECT count(*)::text FROM room_members rm WHERE rm.room_id = r.id) AS members,
       u.display_name AS owner_name, u.avatar_url AS owner_avatar
     FROM rooms r
     LEFT JOIN users u ON u.id = r.owner_id
     WHERE r.is_active = true
     ORDER BY r.sort_order ASC, r.created_at ASC`,
    [userId ?? null]
  );
  return rows.map((row) => ({
    ...serializeRoom(row),
    micCount: Number(row.mic_count),
    occupied: Number(row.occupied),
    members: Number(row.members),
    mine: Boolean(userId && row.created_by === userId),
    saved: Boolean(row.saved),
    /** Already walked into this room — the «غرفي» tab on the home screen. */
    member: Boolean(row.member),
    ownerName: row.owner_name || '',
    ownerAvatarUrl: row.owner_avatar,
  }));
}

/** Is this room pinned to the user's floating bubble (حفظ الغرفة)? */
export async function roomSaveState(roomId: string, userId: string) {
  const row = await one('SELECT 1 AS pinned FROM saved_rooms WHERE room_id = $1 AND user_id = $2', [
    roomId,
    userId,
  ]);
  return { saved: Boolean(row) };
}

/** Admin view: every room (active or not) with its seats and current occupants. */
export async function allRoomsWithMics() {
  const rooms = await q<RoomRow>('SELECT * FROM rooms ORDER BY sort_order ASC, created_at ASC');
  const mics = await q<MicRow>(`${MIC_SELECT} ORDER BY m.room_id, m.position ASC`);
  return rooms.map((room) => ({
    ...serializeRoom(room),
    mics: mics.filter((mic) => mic.room_id === room.id).map((mic) => serializeMic(mic, '')),
  }));
}

export interface RoomMessageRow {
  id: string;
  room_id: string;
  user_id: string;
  body: string;
  type: string;
  created_at: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  is_announcement: boolean;
  level?: number | null;
  royal_tier?: number | null;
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
  vip_expires_at?: string | Date | null;
  gift_send_id: string | null;
  gift_coins: string | null;
  gift_recipient_coins: string | null;
  gift_quantity: number | null;
  gift_currency: string | null;
  gift_send_name: string | null;
  gift_slug: string | null;
  gift_name: string | null;
  gift_name_en: string | null;
  gift_design: string | null;
  gift_video_url: string | null;
  gift_cover_url: string | null;
  gift_rarity: string | null;
}

export function serializeRoomMessage(row: RoomMessageRow) {
  return {
    id: row.id,
    roomId: row.room_id,
    userId: row.user_id,
    displayName: row.display_name || row.username || '',
    avatarUrl: row.avatar_url,
    body: row.body,
    type: row.type,
    isAnnouncement: Boolean(row.is_announcement),
    level: Number(row.level ?? 0),
    royalTier: Number(row.royal_tier ?? 0),
    rank: rankFromRow(row),
    vip: vipFromRow(row),
    createdAt: row.created_at,
    gift: row.gift_send_id
      ? {
          id: row.gift_send_id,
          name: row.gift_name || row.gift_send_name || 'Gift',
          nameEn: row.gift_name_en || row.gift_send_name || 'Gift',
          slug: row.gift_slug,
          design: row.gift_design,
          videoUrl: row.gift_video_url,
          coverUrl: row.gift_cover_url,
          rarity: row.gift_rarity || 'common',
          price: Number(row.gift_coins ?? 0),
          recipientCoins: Number(row.gift_recipient_coins ?? 0),
          quantity: Number(row.gift_quantity ?? 1),
          currency: String(row.gift_currency || 'diamond'),
        }
      : null,
  };
}

const ROOM_MESSAGE_SELECT = `
  SELECT rm.id, rm.room_id, rm.user_id, rm.body, rm.type, rm.created_at, rm.is_announcement,
         u.display_name, u.username, u.avatar_url, u.level, ${RANK_FIELDS}, ${VIP_FIELDS},
         ${royalTierSql('u')} AS royal_tier,
         gs.id AS gift_send_id, gs.coins AS gift_coins, gs.recipient_coins AS gift_recipient_coins,
         gs.quantity AS gift_quantity, gs.currency AS gift_currency,
         gs.gift_name AS gift_send_name, g.slug AS gift_slug, g.name AS gift_name,
         g.name_en AS gift_name_en, g.design AS gift_design, g.video_url AS gift_video_url,
         g.cover_url AS gift_cover_url, g.rarity AS gift_rarity
  FROM room_messages rm
  JOIN users u ON u.id = rm.user_id
  LEFT JOIN user_royal_state s ON s.user_id = u.id
  ${rankJoins('u')}
  ${vipJoins('u')}
  LEFT JOIN gift_sends gs ON gs.id = rm.gift_send_id
  LEFT JOIN gifts g ON g.id = gs.gift_id`;

/** Latest messages of a room, oldest first so the client can append at the bottom. */
export async function roomMessages(roomId: string) {
  const rows = await q<RoomMessageRow>(
    `${ROOM_MESSAGE_SELECT} WHERE rm.room_id = $1 ORDER BY rm.created_at DESC LIMIT 60`,
    [roomId]
  );
  return rows.reverse().map(serializeRoomMessage);
}

export async function roomMessageById(messageId: string) {
  const row = await one<RoomMessageRow>(`${ROOM_MESSAGE_SELECT} WHERE rm.id = $1`, [messageId]);
  return row ? serializeRoomMessage(row) : null;
}

/**
 * «دخول الغرفة» in the room chat: one `type = 'join'` line each time a member
 * really walks in (the websocket calls this on their first socket only), so the
 * chat shows a royal welcome line instead of nothing. The chat is wiped on every
 * entry, so the line is always the first thing in it.
 */
export async function postRoomJoinMessage(roomId: string, userId: string) {
  const inserted = await q<{ id: string }>(
    `INSERT INTO room_messages (room_id, user_id, body, type) VALUES ($1, $2, 'دخل الغرفة', 'join') RETURNING id`,
    [roomId, userId]
  );
  return roomMessageById(inserted[0].id);
}

/** «الدردشة تُمسح تلقائياً»: a real entry or exit starts the room chat fresh. */
export async function clearRoomMessages(roomId: string): Promise<void> {
  await q('DELETE FROM room_messages WHERE room_id = $1', [roomId]);
}

/**
 * Re-numbers a room's seats to 1..n. Positions are shifted to negative values first so
 * the (room_id, position) unique index never collides halfway through the rewrite.
 */
export async function packMicPositions(client: PoolClient, roomId: string): Promise<void> {
  const rows = await client.query<{ id: string }>(
    'SELECT id FROM room_mics WHERE room_id = $1 ORDER BY position ASC, created_at ASC',
    [roomId]
  );
  await client.query('UPDATE room_mics SET position = -position - 1000000 WHERE room_id = $1', [roomId]);
  let position = 1;
  for (const row of rows.rows) {
    await client.query('UPDATE room_mics SET position = $2 WHERE id = $1', [row.id, position]);
    position += 1;
  }
}

/**
 * «تحرير ترتيب المايكات»: the admin's own seat order becomes positions 1..n.
 * Only the row's `position` changes — the occupant, mute/lock state and joined_at
 * stay on the seat, so nobody is moved off the mic or re-connected to voice.
 */
export async function saveMicLayout(roomId: string, orderedIds: string[]): Promise<void> {
  await tx(async (client) => {
    const found = await client.query<{ id: string }>('SELECT id FROM room_mics WHERE room_id = $1', [roomId]);
    const current = found.rows.map((row) => row.id);
    const complete = current.length === orderedIds.length && current.every((id) => orderedIds.includes(id));
    if (!complete) throw new HttpError(400, 'The order must list every mic exactly once', 'invalid_order');
    // Positions go negative first so the (room_id, position) unique index never collides.
    await client.query('UPDATE room_mics SET position = -position - 1000000 WHERE room_id = $1', [roomId]);
    for (let index = 0; index < orderedIds.length; index += 1) {
      await client.query('UPDATE room_mics SET position = $2 WHERE id = $1', [orderedIds[index], index + 1]);
    }
  });
}

/** The seats' original order (creation order) — «إعادة الترتيب الافتراضي». */
export async function defaultMicOrder(roomId: string): Promise<string[]> {
  const rows = await q<{ id: string }>(
    'SELECT id FROM room_mics WHERE room_id = $1 ORDER BY default_position ASC NULLS LAST, id ASC',
    [roomId]
  );
  return rows.map((row) => row.id);
}
