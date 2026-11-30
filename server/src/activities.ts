import { one, q, tx } from './db';
import { broadcast } from './realtime';
import { HttpError } from './utils';

/**
 * The three interactive home banners: recharge, spending and room ranking.
 *
 * Every banner opens a ranking window whose numbers come straight from the
 * ledger tables (transactions for the user activities, room_cup_ledger for the
 * rooms), so nothing on the window is mock data:
 *   - recharge → coins credited by paid orders (`transactions.type = 'recharge'`)
 *   - spend    → coins consumed on calls, gifts, frames, cosmetics and VIP
 *   - room     → gift coins received by each room (`room_cup_ledger`, settled)
 *
 * Periods follow the Baghdad day/week/month, the same clock the app bills on.
 */

export type ActivityKind = 'recharge' | 'spend' | 'room';
export type ActivityPeriod = 'daily' | 'weekly' | 'monthly';

const KINDS: ActivityKind[] = ['recharge', 'spend', 'room'];
const PERIODS: ActivityPeriod[] = ['daily', 'weekly', 'monthly'];

/** Ledger types that move coins out of a wallet without being "consumption". */
const NOT_SPENDING = ['withdrawal', 'withdrawal_hold', 'call_reserve', 'admin_adjust'];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ActivityRow {
  id: string;
  kind: ActivityKind;
  title_ar: string;
  title_en: string;
  body_ar: string;
  body_en: string;
  is_active: boolean;
  slide_interval_ms: number;
  animation_speed: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ActivityMediaRow {
  id: string;
  activity_id: string;
  media_type: 'image' | 'video';
  media_url: string;
  sort_order: number;
  created_at: string;
}

export interface ActivityPrizeRow {
  id: string;
  activity_id: string;
  rank: number;
  title_ar: string;
  title_en: string;
  coins: number;
}

export interface RankingEntry {
  rank: number;
  id: string;
  code: string;
  name: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  subtitle: string | null;
  value: number;
  isMe: boolean;
}

function serializeMedia(row: ActivityMediaRow) {
  return {
    id: row.id,
    mediaType: row.media_type,
    mediaUrl: row.media_url,
    sortOrder: row.sort_order,
  };
}

function serializePrize(row: ActivityPrizeRow) {
  return {
    rank: row.rank,
    titleAr: row.title_ar,
    titleEn: row.title_en,
    coins: row.coins,
  };
}

function serializeActivity(row: ActivityRow, media: ActivityMediaRow[], prizes: ActivityPrizeRow[]) {
  return {
    id: row.id,
    kind: row.kind,
    titleAr: row.title_ar,
    titleEn: row.title_en,
    bodyAr: row.body_ar,
    bodyEn: row.body_en,
    isActive: row.is_active,
    slideIntervalMs: row.slide_interval_ms,
    animationSpeed: row.animation_speed,
    sortOrder: row.sort_order,
    media: media.filter((item) => item.activity_id === row.id).map(serializeMedia),
    prizes: prizes
      .filter((item) => item.activity_id === row.id)
      .sort((a, b) => a.rank - b.rank)
      .map(serializePrize),
  };
}

async function mediaFor(ids: string[]): Promise<ActivityMediaRow[]> {
  if (!ids.length) return [];
  return q<ActivityMediaRow>(
    'SELECT * FROM activity_media WHERE activity_id = ANY($1::uuid[]) ORDER BY sort_order ASC, created_at ASC',
    [ids]
  );
}

async function prizesFor(ids: string[]): Promise<ActivityPrizeRow[]> {
  if (!ids.length) return [];
  return q<ActivityPrizeRow>(
    'SELECT * FROM activity_prizes WHERE activity_id = ANY($1::uuid[]) ORDER BY rank ASC',
    [ids]
  );
}

function assertKind(value: unknown): ActivityKind {
  const kind = String(value ?? '') as ActivityKind;
  if (!KINDS.includes(kind)) throw new HttpError(404, 'Activity not found', 'activity_not_found');
  return kind;
}

function assertPeriod(value: unknown): ActivityPeriod {
  const period = String(value ?? 'daily') as ActivityPeriod;
  if (!PERIODS.includes(period)) throw new HttpError(400, 'Invalid period', 'invalid_period');
  return period;
}

function assertId(id: string): string {
  if (!UUID_RE.test(id)) throw new HttpError(404, 'Media not found', 'media_not_found');
  return id;
}

async function getActivity(kind: ActivityKind): Promise<ActivityRow> {
  const row = await one<ActivityRow>('SELECT * FROM activities WHERE kind = $1', [kind]);
  if (!row) throw new HttpError(404, 'Activity not found', 'activity_not_found');
  return row;
}

/** Banners shown on the home page: active activities in the admin order. */
export async function listPublicActivities() {
  const rows = await q<ActivityRow>(
    'SELECT * FROM activities WHERE is_active ORDER BY sort_order ASC, created_at ASC'
  );
  const ids = rows.map((row) => row.id);
  const [media, prizes] = await Promise.all([mediaFor(ids), prizesFor(ids)]);
  return rows.map((row) => serializeActivity(row, media, prizes));
}

/** Start of the current Baghdad day / week / month, as a timestamptz expression. */
function periodStart(period: ActivityPeriod): string {
  const unit = period === 'daily' ? 'day' : period === 'weekly' ? 'week' : 'month';
  return `(date_trunc('${unit}', now() AT TIME ZONE 'Asia/Baghdad')) AT TIME ZONE 'Asia/Baghdad'`;
}

function userTotals(period: ActivityPeriod, kind: 'recharge' | 'spend'): string {
  const filter =
    kind === 'recharge'
      ? `t.type = 'recharge' AND t.amount > 0`
      : `t.amount < 0 AND t.type NOT IN (${NOT_SPENDING.map((type) => `'${type}'`).join(', ')})`;
  const total = kind === 'recharge' ? 'sum(t.amount)' : '(-sum(t.amount))';
  return `SELECT t.user_id AS id, ${total}::bigint AS total
          FROM transactions t
          JOIN users u ON u.id = t.user_id
          WHERE ${filter}
            AND t.created_at >= ${periodStart(period)}
            AND u.is_bot = false AND u.is_banned = false
          GROUP BY t.user_id`;
}

interface UserTotalRow {
  rank: number;
  total: number;
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
}

interface RoomTotalRow {
  rank: number;
  total: number;
  id: string;
  name: string;
  cover_url: string | null;
  owner_id: string | null;
  owner_name: string | null;
  owner_avatar: string | null;
}

function serializeUserEntry(row: UserTotalRow, meId: string): RankingEntry {
  return {
    rank: Number(row.rank),
    id: row.id,
    code: row.username,
    name: row.display_name || row.username,
    avatarUrl: row.avatar_url,
    coverUrl: null,
    subtitle: null,
    value: Number(row.total),
    isMe: row.id === meId,
  };
}

function serializeRoomEntry(row: RoomTotalRow, meId: string): RankingEntry {
  return {
    rank: Number(row.rank),
    id: row.id,
    code: row.id.slice(0, 6).toUpperCase(),
    name: row.name,
    avatarUrl: row.owner_avatar,
    coverUrl: row.cover_url,
    subtitle: row.owner_name,
    value: Number(row.total),
    isMe: row.owner_id === meId,
  };
}

/**
 * The activity window: top 100 plus the caller's own row even when it sits
 * outside the top 100, the prizes for every rank and the period totals.
 */
export async function activityRanking(kindInput: unknown, periodInput: unknown, userId: string) {
  const kind = assertKind(kindInput);
  const period = assertPeriod(periodInput);
  const activity = await getActivity(kind);
  if (!activity.is_active) throw new HttpError(404, 'Activity is not running', 'activity_inactive');

  const [media, prizes] = await Promise.all([mediaFor([activity.id]), prizesFor([activity.id])]);

  if (kind === 'room') {
    const [rows, stats] = await Promise.all([
      q<RoomTotalRow>(
        `WITH totals AS (
           SELECT l.room_id AS id, sum(l.coins)::bigint AS total
           FROM room_cup_ledger l
           WHERE l.status = 'settled' AND l.created_at >= ${periodStart(period)}
           GROUP BY l.room_id
         ), ranked AS (
           SELECT id, total, row_number() OVER (ORDER BY total DESC, id) AS rank FROM totals
         )
         SELECT ranked.rank, ranked.total, rm.id, rm.name, rm.cover_url, rm.owner_id,
                ow.display_name AS owner_name, ow.avatar_url AS owner_avatar
         FROM ranked
         JOIN rooms rm ON rm.id = ranked.id
         LEFT JOIN users ow ON ow.id = rm.owner_id
         WHERE ranked.rank <= 100 OR rm.owner_id = $1
         ORDER BY ranked.rank ASC`,
        [userId]
      ),
      one<{ participants: number; total: number }>(
        `SELECT count(*)::int AS participants, COALESCE(sum(agg.total), 0)::bigint AS total
         FROM (
           SELECT l.room_id, sum(l.coins)::bigint AS total
           FROM room_cup_ledger l
           WHERE l.status = 'settled' AND l.created_at >= ${periodStart(period)}
           GROUP BY l.room_id
         ) agg`
      ),
    ]);

    const entries = rows.map((row) => serializeRoomEntry(row, userId));
    return {
      activity: serializeActivity(activity, media, prizes),
      period,
      entries,
      me: entries.find((entry) => entry.isMe) ?? null,
      prizes: prizes.sort((a, b) => a.rank - b.rank).map(serializePrize),
      stats: { participants: Number(stats?.participants ?? 0), total: Number(stats?.total ?? 0) },
      generatedAt: new Date().toISOString(),
    };
  }

  const totals = userTotals(period, kind);
  const [rows, stats] = await Promise.all([
    q<UserTotalRow>(
      `WITH totals AS (${totals}), ranked AS (
         SELECT id, total, row_number() OVER (ORDER BY total DESC, id) AS rank FROM totals
       )
       SELECT ranked.rank, ranked.total, u.id, u.username, u.display_name, u.avatar_url
       FROM ranked
       JOIN users u ON u.id = ranked.id
       WHERE ranked.rank <= 100 OR ranked.id = $1
       ORDER BY ranked.rank ASC`,
      [userId]
    ),
    one<{ participants: number; total: number }>(
      `SELECT count(*)::int AS participants, COALESCE(sum(agg.total), 0)::bigint AS total
       FROM (${totals}) agg`
    ),
  ]);

  const entries = rows.map((row) => serializeUserEntry(row, userId));
  return {
    activity: serializeActivity(activity, media, prizes),
    period,
    entries,
    me: entries.find((entry) => entry.isMe) ?? null,
    prizes: prizes.sort((a, b) => a.rank - b.rank).map(serializePrize),
    stats: { participants: Number(stats?.participants ?? 0), total: Number(stats?.total ?? 0) },
    generatedAt: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------- admin */

export async function adminActivitiesOverview() {
  const rows = await q<ActivityRow>('SELECT * FROM activities ORDER BY sort_order ASC, created_at ASC');
  const ids = rows.map((row) => row.id);
  const [media, prizes] = await Promise.all([mediaFor(ids), prizesFor(ids)]);
  return { activities: rows.map((row) => serializeActivity(row, media, prizes)) };
}

function readText(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

function readBool(value: unknown, fallback: boolean): boolean {
  return value === undefined ? fallback : Boolean(value);
}

function readInt(value: unknown, fallback: number, min: number, max: number, code: string): number {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new HttpError(400, 'Invalid number', code);
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

export interface ActivityInput {
  titleAr?: unknown;
  titleEn?: unknown;
  bodyAr?: unknown;
  bodyEn?: unknown;
  isActive?: unknown;
  slideIntervalMs?: unknown;
  animationSpeed?: unknown;
  sortOrder?: unknown;
}

export async function updateActivity(kindInput: unknown, body: ActivityInput) {
  const kind = assertKind(kindInput);
  const current = await getActivity(kind);

  const row = await one<ActivityRow>(
    `UPDATE activities SET
       title_ar = $2, title_en = $3, body_ar = $4, body_en = $5,
       is_active = $6, slide_interval_ms = $7, animation_speed = $8,
       sort_order = $9, updated_at = now()
     WHERE kind = $1
     RETURNING *`,
    [
      kind,
      body.titleAr === undefined ? current.title_ar : readText(body.titleAr, 160),
      body.titleEn === undefined ? current.title_en : readText(body.titleEn, 160),
      body.bodyAr === undefined ? current.body_ar : readText(body.bodyAr, 600),
      body.bodyEn === undefined ? current.body_en : readText(body.bodyEn, 600),
      readBool(body.isActive, current.is_active),
      readInt(body.slideIntervalMs, current.slide_interval_ms, 2000, 30000, 'invalid_slide_interval'),
      readInt(body.animationSpeed, current.animation_speed, 1, 3, 'invalid_animation_speed'),
      readInt(body.sortOrder, current.sort_order, -999, 999, 'invalid_order'),
    ]
  );

  broadcast('activities', { kind });
  return row!;
}

function readMediaUrl(value: unknown): string {
  const url = String(value ?? '').trim();
  if (!url) throw new HttpError(400, 'Upload an image or video first', 'missing_media');
  if (!url.startsWith('/uploads/') && !url.startsWith('/banners/') && !/^https?:\/\//.test(url)) {
    throw new HttpError(400, 'Media URL is not valid', 'invalid_media');
  }
  return url;
}

export async function addActivityMedia(kindInput: unknown, input: { mediaType?: unknown; mediaUrl?: unknown }) {
  const kind = assertKind(kindInput);
  const activity = await getActivity(kind);
  const mediaType = String(input.mediaType ?? '');
  if (mediaType !== 'image' && mediaType !== 'video') {
    throw new HttpError(400, 'Media type must be image or video', 'invalid_media_type');
  }
  const mediaUrl = readMediaUrl(input.mediaUrl);

  const next = await one<{ next: number }>(
    'SELECT COALESCE(max(sort_order) + 1, 0)::int AS next FROM activity_media WHERE activity_id = $1',
    [activity.id]
  );
  const row = await one<ActivityMediaRow>(
    `INSERT INTO activity_media (activity_id, media_type, media_url, sort_order)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [activity.id, mediaType, mediaUrl, next?.next ?? 0]
  );
  broadcast('activities', { kind });
  return row!;
}

export async function deleteActivityMedia(idInput: string) {
  const id = assertId(idInput);
  const row = await one<{ kind: ActivityKind }>(
    `DELETE FROM activity_media m USING activities a
     WHERE m.id = $1 AND a.id = m.activity_id
     RETURNING a.kind`,
    [id]
  );
  if (!row) throw new HttpError(404, 'Media not found', 'media_not_found');
  broadcast('activities', { kind: row.kind });
}

/** Swaps the artwork with its neighbour inside one activity and renumbers it. */
export async function moveActivityMedia(idInput: string, direction: unknown) {
  const id = assertId(idInput);
  const dir = String(direction ?? '');
  if (dir !== 'up' && dir !== 'down') {
    throw new HttpError(400, 'Direction must be up or down', 'invalid_direction');
  }
  const target = await one<ActivityMediaRow & { kind: ActivityKind }>(
    `SELECT m.*, a.kind FROM activity_media m
     JOIN activities a ON a.id = m.activity_id
     WHERE m.id = $1`,
    [id]
  );
  if (!target) throw new HttpError(404, 'Media not found', 'media_not_found');

  const rows = await q<ActivityMediaRow>(
    'SELECT * FROM activity_media WHERE activity_id = $1 ORDER BY sort_order ASC, created_at ASC',
    [target.activity_id]
  );
  const index = rows.findIndex((row) => row.id === id);
  const neighbour = dir === 'up' ? index - 1 : index + 1;
  if (neighbour < 0 || neighbour >= rows.length) return;

  const ids = rows.map((row) => row.id);
  [ids[index], ids[neighbour]] = [ids[neighbour], ids[index]];
  await tx(async (client) => {
    for (let position = 0; position < ids.length; position += 1) {
      await client.query('UPDATE activity_media SET sort_order = $2 WHERE id = $1', [ids[position], position]);
    }
  });
  broadcast('activities', { kind: target.kind });
}

export interface PrizeInput {
  rank?: unknown;
  titleAr?: unknown;
  titleEn?: unknown;
  coins?: unknown;
}

/** Replaces the whole prize table of one activity with the admin's list. */
export async function setActivityPrizes(kindInput: unknown, input: PrizeInput[]) {
  const kind = assertKind(kindInput);
  const activity = await getActivity(kind);
  if (!Array.isArray(input)) throw new HttpError(400, 'Prizes must be a list', 'invalid_prizes');
  if (input.length > 100) throw new HttpError(400, 'At most 100 prize rows', 'invalid_prizes');

  const seen = new Set<number>();
  const rows = input.map((prize) => {
    const rank = Math.trunc(Number(prize.rank));
    if (!Number.isFinite(rank) || rank < 1 || rank > 100) {
      throw new HttpError(400, 'Prize rank must be between 1 and 100', 'invalid_prize_rank');
    }
    if (seen.has(rank)) throw new HttpError(400, 'Duplicate prize rank', 'duplicate_prize_rank');
    seen.add(rank);
    const coins = Math.trunc(Number(prize.coins ?? 0));
    if (!Number.isFinite(coins) || coins < 0 || coins > 1_000_000_000) {
      throw new HttpError(400, 'Invalid prize amount', 'invalid_prize_amount');
    }
    return {
      rank,
      titleAr: readText(prize.titleAr, 120),
      titleEn: readText(prize.titleEn, 120),
      coins,
    };
  });

  await tx(async (client) => {
    await client.query('DELETE FROM activity_prizes WHERE activity_id = $1', [activity.id]);
    for (const row of rows) {
      await client.query(
        `INSERT INTO activity_prizes (activity_id, rank, title_ar, title_en, coins)
         VALUES ($1, $2, $3, $4, $5)`,
        [activity.id, row.rank, row.titleAr, row.titleEn, row.coins]
      );
    }
  });
  broadcast('activities', { kind });
}
