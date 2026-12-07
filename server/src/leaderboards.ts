import { q } from './db';
import { VIP_FIELDS, vipFromRow } from './serializers';
import { roomPresenceCounts } from './wsHandlers';
import { roomLevelInfo } from './roomLevels';
import type { VipInfo } from './progression';

/**
 * Public rankings («التصنيفات والترتيب»).
 *
 * Every number is read from the real ledgers — gift sends, room membership, room
 * XP and live presence — so nothing here can be inflated by a client request.
 */

export const BOARD_LIMIT = 100;

const BAGHDAD_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Start of the period in Baghdad time (UTC+3, no DST), or null for «الكل». */
export function periodStart(period: string): string | null {
  if (period !== 'day' && period !== 'week' && period !== 'month') return null;
  const local = new Date(Date.now() + BAGHDAD_OFFSET_MS);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const day = local.getUTCDate();
  let startLocal: number;
  if (period === 'day') startLocal = Date.UTC(year, month, day);
  else if (period === 'week') {
    const weekday = (local.getUTCDay() + 6) % 7; // Monday starts the week
    startLocal = Date.UTC(year, month, day - weekday);
  } else startLocal = Date.UTC(year, month, 1);
  return new Date(startLocal - BAGHDAD_OFFSET_MS).toISOString();
}

export interface SupporterEntry {
  rank: number;
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  level: number;
  vip: VipInfo | null;
  /** Diamonds this user actually spent on gifts inside the period. */
  diamonds: number;
  gifts: number;
}

interface SupporterRow {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  level: number | null;
  diamonds: number;
  gifts: number;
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

/**
 * Top supporters. Consumption is read from the gift ledger itself
 * (`gift_sends.coins`, diamonds only), so it can never be inflated by the client
 * and a free bag send adds nothing.
 */
export async function supporterLeaderboard(period: string): Promise<SupporterEntry[]> {
  const start = periodStart(period);
  const rows = await q<SupporterRow>(
    `SELECT u.id, u.display_name, u.username, u.avatar_url, u.level,
            spent.diamonds, spent.gifts, ${VIP_FIELDS}
       FROM (
         SELECT sender_id AS id, sum(coins)::bigint AS diamonds, count(*)::int AS gifts
           FROM gift_sends
          WHERE currency = 'diamond' AND ($1::timestamptz IS NULL OR created_at >= $1)
          GROUP BY sender_id
       ) spent
       JOIN users u ON u.id = spent.id
       LEFT JOIN user_vips uv ON uv.user_id = u.id AND uv.is_active
         AND (uv.expires_at IS NULL OR uv.expires_at > now())
       LEFT JOIN vip_tiers vt ON vt.tier = uv.tier AND vt.is_active = true
      WHERE u.is_bot = false AND u.is_support = false
      ORDER BY spent.diamonds DESC, spent.gifts DESC, u.created_at ASC
      LIMIT ${BOARD_LIMIT}`,
    [start]
  );

  return rows.map((row, index) => ({
    rank: index + 1,
    id: row.id,
    displayName: row.display_name || row.username || '',
    username: row.username || '',
    avatarUrl: row.avatar_url,
    level: Number(row.level ?? 1) || 1,
    vip: vipFromRow(row),
    diamonds: Number(row.diamonds) || 0,
    gifts: Number(row.gifts) || 0,
  }));
}

export interface RoomEntry {
  rank: number;
  id: string;
  code: string;
  name: string;
  coverUrl: string | null;
  avatarUrl: string | null;
  ownerId: string | null;
  ownerName: string;
  ownerAvatarUrl: string | null;
  members: number;
  /** People with the room open right now (live websocket presence). */
  present: number;
  micSeats: number;
  level: number;
  xp: number;
  /** Diamonds gifted inside this room during the period. */
  diamonds: number;
  likes: number;
}

interface RoomBoardRow {
  id: string;
  name: string;
  code: string | null;
  cover_url: string | null;
  avatar_url: string | null;
  owner_id: string | null;
  owner_name: string | null;
  owner_avatar_url: string | null;
  level_xp: number | null;
  members: number;
  mic_seats: number;
  diamonds: number;
  likes: number;
  period_xp: number;
}

/**
 * Room rankings. Members come from `room_members`, activity from the room XP
 * ledger, interaction from the room's gift ledger, and presence from the live
 * websocket — all stored server-side.
 */
export async function roomLeaderboard(period: string, sort: string): Promise<RoomEntry[]> {
  const start = periodStart(period);
  const presence = roomPresenceCounts();
  const order =
    sort === 'members'
      ? 'members DESC, period_xp DESC, likes DESC'
      : sort === 'interaction'
        ? 'diamonds DESC, likes DESC, members DESC'
        : 'period_xp DESC, members DESC, likes DESC';
  const rows = await q<RoomBoardRow>(
    `SELECT r.id, r.name, r.code, r.cover_url, r.avatar_url, r.owner_id,
            u.display_name AS owner_name, u.avatar_url AS owner_avatar_url, r.level_xp,
            (SELECT count(*)::int FROM room_members m WHERE m.room_id = r.id) AS members,
            (SELECT count(*)::int FROM room_mics m WHERE m.room_id = r.id) AS mic_seats,
            COALESCE((
              SELECT sum(g.coins)::bigint FROM gift_sends g
               WHERE g.room_id = r.id AND g.currency = 'diamond'
                 AND ($1::timestamptz IS NULL OR g.created_at >= $1)
            ), 0) AS diamonds,
            (SELECT count(*)::int FROM room_likes l WHERE l.room_id = r.id) AS likes,
            COALESCE((
              SELECT sum(e.xp)::int FROM room_xp_events e
               WHERE e.room_id = r.id AND ($1::timestamptz IS NULL OR e.created_at >= $1)
            ), 0) AS period_xp
       FROM rooms r
       LEFT JOIN users u ON u.id = r.owner_id
      WHERE r.is_active = true
      ORDER BY ${order}
      LIMIT ${BOARD_LIMIT}`,
    [start]
  );

  return rows.map((row, index) => {
    const level = roomLevelInfo(Number(row.level_xp) || 0);
    return {
      rank: index + 1,
      id: row.id,
      code: row.code || '',
      name: row.name,
      coverUrl: row.cover_url,
      avatarUrl: row.avatar_url,
      ownerId: row.owner_id,
      ownerName: row.owner_name || '',
      ownerAvatarUrl: row.owner_avatar_url,
      members: Number(row.members) || 0,
      present: presenceCounts(row.id) ?? 0,
      micSeats: Number(row.mic_seats) || 0,
      level: level.level,
      xp: Number(row.period_xp) || level.levelXp,
      diamonds: Number(row.diamonds) || 0,
      likes: Number(row.likes) || 0,
    };
  });

  function presenceCounts(roomId: string): number {
    return presence.get(roomId) ?? 0;
  }
}

/* ------------------------------------------------------- home ranking cards */

/** How many members each home ranking card shows. */
export const HOME_BOARD_SIZE = 3;

export interface HomeBoardEntry {
  rank: number;
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  level: number;
  /** The number the card prints beside the member (diamonds or gold coins). */
  value: number;
}

export interface HomeBoard {
  key: 'lovers' | 'honor' | 'players';
  label: string;
  unit: 'diamond' | 'gold';
  entries: HomeBoardEntry[];
}

interface BoardRow {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  level: number | null;
  value: string | number | null;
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

const BOARD_MEMBER_FILTER = 'u.is_bot = false AND u.is_support = false';

function toEntries(rows: BoardRow[]): HomeBoardEntry[] {
  return rows.map((row, index) => ({
    rank: index + 1,
    id: row.id,
    displayName: row.display_name || row.username || '',
    username: row.username || '',
    avatarUrl: row.avatar_url,
    level: Number(row.level ?? 1) || 1,
    value: Number(row.value) || 0,
  }));
}

/** «ترتيب العشاق»: the members who actually spent the most diamonds on gifts. */
export async function loversBoard(period: string): Promise<HomeBoardEntry[]> {
  const start = periodStart(period);
  const rows = await q<BoardRow>(
    `SELECT u.id, u.display_name, u.username, u.avatar_url, u.level, spent.diamonds AS value, ${VIP_FIELDS}
       FROM (
         SELECT sender_id AS id, sum(coins)::bigint AS diamonds
           FROM gift_sends
          WHERE currency = 'diamond' AND ($1::timestamptz IS NULL OR created_at >= $1)
          GROUP BY sender_id
       ) spent
       JOIN users u ON u.id = spent.id
       LEFT JOIN user_vips uv ON uv.user_id = u.id AND uv.is_active
         AND (uv.expires_at IS NULL OR uv.expires_at > now())
       LEFT JOIN vip_tiers vt ON vt.tier = uv.tier AND vt.is_active = true
      WHERE ${BOARD_MEMBER_FILTER}
      ORDER BY spent.diamonds DESC, u.created_at ASC
      LIMIT ${HOME_BOARD_SIZE}`,
    [start]
  );
  return toEntries(rows);
}

/** «ترتيب الشرف»: the members who actually received the most diamonds in gifts. */
export async function honorBoard(period: string): Promise<HomeBoardEntry[]> {
  const start = periodStart(period);
  const rows = await q<BoardRow>(
    `SELECT u.id, u.display_name, u.username, u.avatar_url, u.level, earned.diamonds AS value, ${VIP_FIELDS}
       FROM (
         SELECT recipient_id AS id, sum(coins)::bigint AS diamonds
           FROM gift_sends
          WHERE currency = 'diamond' AND ($1::timestamptz IS NULL OR created_at >= $1)
          GROUP BY recipient_id
       ) earned
       JOIN users u ON u.id = earned.id
       LEFT JOIN user_vips uv ON uv.user_id = u.id AND uv.is_active
         AND (uv.expires_at IS NULL OR uv.expires_at > now())
       LEFT JOIN vip_tiers vt ON vt.tier = uv.tier AND vt.is_active = true
      WHERE ${BOARD_MEMBER_FILTER}
      ORDER BY earned.diamonds DESC, u.created_at ASC
      LIMIT ${HOME_BOARD_SIZE}`,
    [start]
  );
  return toEntries(rows);
}

/** «ترتيب اللاعبين»: the members who actually won the most gold in the games. */
export async function playersBoard(period: string): Promise<HomeBoardEntry[]> {
  const start = periodStart(period);
  const rows = await q<BoardRow>(
    `SELECT u.id, u.display_name, u.username, u.avatar_url, u.level, won.gold AS value, ${VIP_FIELDS}
       FROM (
         SELECT user_id AS id, sum(amount)::bigint AS gold
           FROM gold_transactions
          WHERE type = 'game_prize' AND amount > 0
            AND ($1::timestamptz IS NULL OR created_at >= $1)
          GROUP BY user_id
       ) won
       JOIN users u ON u.id = won.id
       LEFT JOIN user_vips uv ON uv.user_id = u.id AND uv.is_active
         AND (uv.expires_at IS NULL OR uv.expires_at > now())
       LEFT JOIN vip_tiers vt ON vt.tier = uv.tier AND vt.is_active = true
      WHERE ${BOARD_MEMBER_FILTER}
      ORDER BY won.gold DESC, u.created_at ASC
      LIMIT ${HOME_BOARD_SIZE}`,
    [start]
  );
  return toEntries(rows);
}

/** The three cards the home screen shows, all read from the real ledgers. */
export async function homeBoards(period = 'week'): Promise<HomeBoard[]> {
  const [lovers, honor, players] = await Promise.all([
    loversBoard(period),
    honorBoard(period),
    playersBoard(period),
  ]);
  return [
    { key: 'lovers', label: 'ترتيب العشاق', unit: 'diamond', entries: lovers },
    { key: 'honor', label: 'ترتيب الشرف', unit: 'diamond', entries: honor },
    { key: 'players', label: 'ترتيب اللاعبين', unit: 'gold', entries: players },
  ];
}
