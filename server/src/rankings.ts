import { q } from './db';
import { cupPeriodBounds } from './roomCup';
import { roomLevelInfo } from './roomLevels';
import { VIP_FIELDS, vipFromRow, vipJoins, type VipColumns } from './serializers';

/**
 * «التصنيفات والترتيب».
 *
 * Every number here is read from the real ledgers on each request — nothing is
 * stored or sent by the client, so a ranking cannot be edited from the app:
 *
 *  - Supporters: diamonds actually charged by sending gifts. `transactions`
 *    holds the diamond ledger (`type = 'gift_send'`, negative amount), and its
 *    unique (user, type, reference) index means one send counts once. Gold
 *    gifts live in another ledger and never appear here.
 *  - Rooms: activity XP from `room_xp_events` (server-observed chat/mic time),
 *    members from `room_members` and gifts from `gift_sends` — all scoped to
 *    the selected Baghdad-time window.
 *
 * Windows follow the room cup (Baghdad UTC+3): day, Monday-start week, month,
 * or the whole history for «الإجمالي».
 */

export const RANKING_PERIODS = ['daily', 'weekly', 'monthly', 'total'] as const;
export type RankingPeriod = (typeof RANKING_PERIODS)[number];

export const ROOM_RANK_SORTS = ['activity', 'members', 'gifts'] as const;
export type RoomRankSort = (typeof ROOM_RANK_SORTS)[number];

export const RANKING_LIMIT = 100;

export function rankingPeriod(raw: unknown): RankingPeriod {
  return RANKING_PERIODS.includes(raw as RankingPeriod) ? (raw as RankingPeriod) : 'total';
}

export function roomRankSort(raw: unknown): RoomRankSort {
  return ROOM_RANK_SORTS.includes(raw as RoomRankSort) ? (raw as RoomRankSort) : 'activity';
}

/** Baghdad-time window for a period; «total» has no bounds (whole history). */
function periodBounds(period: RankingPeriod): { from: string | null; to: string | null } {
  if (period === 'total') return { from: null, to: null };
  const { startsAt, endsAt } = cupPeriodBounds(period);
  return { from: startsAt.toISOString(), to: endsAt.toISOString() };
}

interface SupporterRow extends VipColumns {
  rank: string | number;
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  diamonds: string | number;
}

export interface Supporter {
  rank: number;
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  diamonds: number;
  vip: ReturnType<typeof vipFromRow>;
  isMe: boolean;
}

const SUPPORTERS_SQL = `
  WITH spent AS (
    SELECT t.user_id, SUM(-t.amount)::bigint AS diamonds
    FROM transactions t
    WHERE t.type = 'gift_send' AND t.amount < 0
      AND ($1::timestamptz IS NULL OR t.created_at >= $1)
      AND ($2::timestamptz IS NULL OR t.created_at < $2)
    GROUP BY t.user_id
  ), ranked AS (
    SELECT s.user_id, s.diamonds,
           row_number() OVER (ORDER BY s.diamonds DESC, u.created_at ASC, u.id ASC) AS rank
    FROM spent s
    JOIN users u ON u.id = s.user_id
    WHERE u.is_bot = false
  )
  SELECT ranked.rank, u.id, u.username, u.display_name, u.avatar_url, ranked.diamonds,
         ${VIP_FIELDS}
  FROM ranked
  JOIN users u ON u.id = ranked.user_id
  ${vipJoins('u')}
  WHERE ranked.rank <= ${RANKING_LIMIT}
  ORDER BY ranked.rank`;

const SUPPORTERS_SUMMARY_SQL = `
  WITH spent AS (
    SELECT t.user_id, SUM(-t.amount)::bigint AS diamonds
    FROM transactions t
    WHERE t.type = 'gift_send' AND t.amount < 0
      AND ($1::timestamptz IS NULL OR t.created_at >= $1)
      AND ($2::timestamptz IS NULL OR t.created_at < $2)
    GROUP BY t.user_id
  ), ranked AS (
    SELECT s.user_id, s.diamonds,
           row_number() OVER (ORDER BY s.diamonds DESC, u.created_at ASC, u.id ASC) AS rank
    FROM spent s
    JOIN users u ON u.id = s.user_id
    WHERE u.is_bot = false
  )
  SELECT (SELECT count(*)::int FROM ranked) AS supporters,
         (SELECT COALESCE(SUM(diamonds), 0)::bigint FROM ranked) AS diamonds,
         (SELECT rank FROM ranked WHERE user_id = $3) AS my_rank,
         (SELECT diamonds FROM ranked WHERE user_id = $3) AS my_diamonds`;

export async function supporterRanking(period: RankingPeriod, meId: string) {
  const { from, to } = periodBounds(period);
  const [rows, summaryRows] = await Promise.all([
    q<SupporterRow>(SUPPORTERS_SQL, [from, to]),
    q<{ supporters: number; diamonds: string | number; my_rank: string | number | null; my_diamonds: string | number | null }>(
      SUPPORTERS_SUMMARY_SQL,
      [from, to, meId]
    ),
  ]);
  const summary = summaryRows[0];
  const items: Supporter[] = rows.map((row) => ({
    rank: Number(row.rank),
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    avatarUrl: row.avatar_url,
    diamonds: Number(row.diamonds || 0),
    vip: vipFromRow(row),
    isMe: row.id === meId,
  }));
  return {
    period,
    items,
    supporters: Number(summary?.supporters ?? 0),
    totalDiamonds: Number(summary?.diamonds ?? 0),
    me: summary?.my_rank
      ? { rank: Number(summary.my_rank), diamonds: Number(summary.my_diamonds ?? 0) }
      : null,
  };
}

interface RoomRankRow {
  rank: string | number;
  id: string;
  name: string;
  code: string | null;
  cover_url: string | null;
  avatar_url: string | null;
  owner_id: string | null;
  owner_name: string | null;
  owner_code: string | null;
  level_xp: string | number;
  members: string | number;
  present: string | number;
  xp: string | number;
  gift_diamonds: string | number;
  created_at: string;
}

export interface RoomRankItem {
  rank: number;
  id: string;
  name: string;
  code: string;
  coverUrl: string | null;
  avatarUrl: string | null;
  ownerId: string | null;
  ownerName: string | null;
  level: number;
  members: number;
  present: number;
  activityXp: number;
  giftDiamonds: number;
}

const ROOM_ORDER: Record<RoomRankSort, string> = {
  activity: 'm.xp DESC, m.members DESC, m.created_at ASC, m.id ASC',
  members: 'm.members DESC, m.xp DESC, m.created_at ASC, m.id ASC',
  gifts: 'm.gift_diamonds DESC, m.xp DESC, m.created_at ASC, m.id ASC',
};

export async function roomRanking(period: RankingPeriod, sort: RoomRankSort) {
  const { from, to } = periodBounds(period);
  const [rows, summaryRows] = await Promise.all([
    q<RoomRankRow>(
      `WITH metrics AS (
         SELECT r.id, r.name, r.code, r.cover_url, r.avatar_url, r.owner_id, r.created_at, r.level_xp,
                (SELECT count(*)::int FROM room_members rm
                  WHERE rm.room_id = r.id
                    AND ($1::timestamptz IS NULL OR rm.joined_at >= $1)
                    AND ($2::timestamptz IS NULL OR rm.joined_at < $2)) AS members,
                (SELECT count(*)::int FROM room_mics mc
                  WHERE mc.room_id = r.id AND mc.user_id IS NOT NULL) AS present,
                (SELECT COALESCE(SUM(x.xp), 0)::bigint FROM room_xp_events x
                  WHERE x.room_id = r.id
                    AND ($1::timestamptz IS NULL OR x.created_at >= $1)
                    AND ($2::timestamptz IS NULL OR x.created_at < $2)) AS xp,
                (SELECT COALESCE(SUM(gs.coins), 0)::bigint FROM gift_sends gs
                  WHERE gs.room_id = r.id AND gs.currency = 'diamond'
                    AND ($1::timestamptz IS NULL OR gs.created_at >= $1)
                    AND ($2::timestamptz IS NULL OR gs.created_at < $2)) AS gift_diamonds
         FROM rooms r
         WHERE r.is_active = true
       ), ranked AS (
         SELECT m.*, row_number() OVER (ORDER BY ${ROOM_ORDER[sort]}) AS rank
         FROM metrics m
       )
       SELECT ranked.*, u.display_name AS owner_name, u.username AS owner_code
       FROM ranked
       LEFT JOIN users u ON u.id = ranked.owner_id
       WHERE ranked.rank <= ${RANKING_LIMIT}
       ORDER BY ranked.rank`,
      [from, to]
    ),
    q<{ rooms: number; members: string | number; gift_diamonds: string | number }>(
      `SELECT (SELECT count(*)::int FROM rooms WHERE is_active = true) AS rooms,
              (SELECT count(*)::int FROM room_members rm
                JOIN rooms r ON r.id = rm.room_id AND r.is_active = true) AS members,
              (SELECT COALESCE(SUM(gs.coins), 0)::bigint FROM gift_sends gs
                WHERE gs.room_id IS NOT NULL AND gs.currency = 'diamond'
                  AND ($1::timestamptz IS NULL OR gs.created_at >= $1)
                  AND ($2::timestamptz IS NULL OR gs.created_at < $2)) AS gift_diamonds`,
      [from, to]
    ),
  ]);
  const summary = summaryRows[0];
  const items: RoomRankItem[] = rows.map((row) => ({
    rank: Number(row.rank),
    id: row.id,
    name: row.name,
    code: row.code || row.id.slice(0, 8),
    coverUrl: row.cover_url,
    avatarUrl: row.avatar_url,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    level: roomLevelInfo(Number(row.level_xp || 0)).level,
    members: Number(row.members || 0),
    present: Number(row.present || 0),
    activityXp: Number(row.xp || 0),
    giftDiamonds: Number(row.gift_diamonds || 0),
  }));
  return {
    period,
    sort,
    items,
    rooms: Number(summary?.rooms ?? 0),
    totalMembers: Number(summary?.members ?? 0),
    totalGiftDiamonds: Number(summary?.gift_diamonds ?? 0),
  };
}
