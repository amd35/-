/**
 * Real-time matchmaking for TON LUDO GOLD (البحث التلقائي عن منافسين).
 *
 * A member who taps «العب الآن» takes one seat in `ludo_queue` with the table
 * size and the entry coins they chose. While the search sheet is open the client
 * polls its status every two seconds, and that poll **is** the heartbeat: a row that
 * stops polling (closed tab, lost connection, sleeping phone) is deleted by the loop,
 * so a registered account is never treated as an online player. The queue row is the
 * primary key of the account, which is what stops one member from sitting in two
 * tables at once.
 *
 * `startLudoMatchmakingLoop()` groups the fresh rows of one bucket and starts a
 * real public table through the same engine a manually opened room uses: the entry
 * fee is charged by that engine only when the table starts, the server rolls the
 * dice, and the winner takes the pot. Nothing here touches a wallet, a cosmetic,
 * the store or the recharge flow.
 */

import { one, q } from './db';
import { emitToUser } from './realtime';
import { HttpError } from './utils';
import {
  activeMatchFor,
  assertCanAfford,
  assertPlayable,
  clampFee,
  clampPlayers,
  getLudoSettings,
  startBotFilledMatch,
  startQueuedMatch,
} from './ludo';

/** A searching client that has not polled for this long loses its seat. */
export const LUDO_QUEUE_TTL_SECONDS = 20;

/** Two join requests from the same account closer than this are refused. */
const JOIN_COOLDOWN_MS = 800;

/** How often the matchmaker looks for a full bucket. */
const MATCHMAKER_MS = 1500;

export interface LudoQueueStatus {
  /** This member is sitting in the queue right now. */
  searching: boolean;
  /** The matchmaker already seated this member. */
  matched: boolean;
  matchId: string | null;
  status: 'waiting' | 'playing' | null;
  maxPlayers: number;
  fee: number;
  /** Real searching members of this exact table size, this member included. */
  waiting: number;
  /** Seats still missing before the table starts. */
  needed: number;
  /** Members searching across every table size. */
  total: number;
  waitedMs: number;
  /** Searching members per table size (2 / 3 / 4). */
  bySize: Record<string, number>;
}

const lastJoin = new Map<string, number>();

function emptySizes(): Record<string, number> {
  return { 2: 0, 3: 0, 4: 0 };
}

/** Fresh (still polling) members per table size — stale rows are not counted. */
export async function ludoQueueCounts(): Promise<Record<string, number>> {
  const rows = await q<{ max_players: number; total: string }>(
    `SELECT max_players, count(*)::text AS total
       FROM ludo_queue
      WHERE last_seen_at > now() - ($1 || ' seconds')::interval
      GROUP BY max_players`,
    [LUDO_QUEUE_TTL_SECONDS]
  );
  const sizes = emptySizes();
  for (const row of rows) sizes[String(row.max_players)] = Number(row.total);
  return sizes;
}

function totalOf(sizes: Record<string, number>): number {
  return Object.values(sizes).reduce((sum, value) => sum + Number(value || 0), 0);
}

/** Current search state of one member; also the heartbeat of an open search. */
export async function ludoQueueStatus(userId: string): Promise<LudoQueueStatus> {
  const sizes = await ludoQueueCounts();
  const row = await one<{ max_players: number; entry_fee: number; joined_at: string }>(
    'SELECT max_players, entry_fee, joined_at FROM ludo_queue WHERE user_id = $1',
    [userId]
  );

  if (!row) {
    const active = await activeMatchFor(userId);
    return {
      searching: false,
      matched: Boolean(active),
      matchId: active?.id ?? null,
      status: active ? (active.status as 'waiting' | 'playing') : null,
      maxPlayers: active ? Number(active.max_players) : 0,
      fee: active ? Number(active.entry_fee) : 0,
      waiting: 0,
      needed: 0,
      total: totalOf(sizes),
      waitedMs: 0,
      bySize: sizes,
    };
  }

  await q('UPDATE ludo_queue SET last_seen_at = now() WHERE user_id = $1', [userId]);
  const maxPlayers = Number(row.max_players);
  const waiting = Math.max(1, Number(sizes[String(maxPlayers)] ?? 0));
  return {
    searching: true,
    matched: false,
    matchId: null,
    status: null,
    maxPlayers,
    fee: Number(row.entry_fee),
    waiting,
    needed: Math.max(0, maxPlayers - waiting),
    total: totalOf(sizes),
    waitedMs: Math.max(0, Date.now() - new Date(row.joined_at).getTime()),
    bySize: sizes,
  };
}

/** Takes (or keeps) this member's place in the queue of one table size. */
export async function joinLudoQueue(
  userId: string,
  input: { maxPlayers?: unknown; fee?: unknown } = {}
): Promise<LudoQueueStatus> {
  const now = Date.now();
  const last = lastJoin.get(userId) ?? 0;
  if (now - last < JOIN_COOLDOWN_MS) throw new HttpError(429, 'طلبك السابق قيد المعالجة', 'too_fast');
  lastJoin.set(userId, now);

  const settings = await assertPlayable(userId);
  const account = await one<{ is_bot: boolean }>('SELECT is_bot FROM users WHERE id = $1', [userId]);
  if (!account || account.is_bot) {
    throw new HttpError(403, 'البحث التلقائي للحسابات الحقيقية فقط', 'not_a_real_account');
  }

  const active = await activeMatchFor(userId);
  if (active) {
    await q('DELETE FROM ludo_queue WHERE user_id = $1', [userId]);
    return {
      searching: false,
      matched: true,
      matchId: active.id,
      status: active.status as 'waiting' | 'playing',
      maxPlayers: Number(active.max_players),
      fee: Number(active.entry_fee),
      waiting: 0,
      needed: 0,
      total: 0,
      waitedMs: 0,
      bySize: emptySizes(),
    };
  }

  const maxPlayers = clampPlayers(input.maxPlayers);
  const fee = clampFee(settings, input.fee);
  await assertCanAfford(userId, fee);

  // One row per account: changing the table size moves the member to that queue
  // instead of opening a second search.
  await q(
    `INSERT INTO ludo_queue (user_id, max_players, entry_fee) VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE
        SET max_players = EXCLUDED.max_players,
            entry_fee = EXCLUDED.entry_fee,
            last_seen_at = now(),
            joined_at = CASE
              WHEN ludo_queue.max_players = EXCLUDED.max_players
               AND ludo_queue.entry_fee = EXCLUDED.entry_fee
              THEN ludo_queue.joined_at
              ELSE now()
            END`,
    [userId, maxPlayers, fee]
  );
  return ludoQueueStatus(userId);
}

/** Leaves the queue; a member already seated in a table keeps the table. */
export async function leaveLudoQueue(userId: string): Promise<{ searching: false }> {
  lastJoin.delete(userId);
  await q('DELETE FROM ludo_queue WHERE user_id = $1', [userId]);
  return { searching: false };
}

/**
 * One matchmaker pass: drops the members whose search stopped polling, then seats
 * every bucket that now holds enough real players.
 */
export async function runLudoMatchmaker(): Promise<number> {
  await q(`DELETE FROM ludo_queue WHERE last_seen_at < now() - ($1 || ' seconds')::interval`, [
    LUDO_QUEUE_TTL_SECONDS,
  ]);
  const buckets = await q<{ max_players: number; entry_fee: number }>(
    `SELECT max_players, entry_fee FROM ludo_queue
      WHERE last_seen_at > now() - ($1 || ' seconds')::interval
      GROUP BY max_players, entry_fee
      HAVING count(*) >= 2`,
    [LUDO_QUEUE_TTL_SECONDS]
  );

  let started = 0;
  for (const bucket of buckets) {
    try {
      const outcome = await startQueuedMatch(Number(bucket.max_players), Number(bucket.entry_fee), LUDO_QUEUE_TTL_SECONDS);
      if (!outcome) continue;
      started += 1;
      for (const playerId of outcome.players) {
        emitToUser(playerId, 'ludo:matched', { matchId: outcome.matchId, status: outcome.status });
      }
    } catch (error) {
      // A bucket that cannot start (a wallet changed between the seat and the
      // charge) rolls back; the members keep their place for the next pass.
      console.error('[ludo] matchmaking bucket failed', (error as Error).message);
    }
  }

  // «تعبئة المقاعد»: a free table that waited long enough gets the computer accounts
  // in its empty seats, so a single member can play a full round without a second
  // real player. Paid tables are never filled — a bot has no wallet.
  const settings = await getLudoSettings();
  if (settings.botFillSeconds > 0) {
    const fillable = await q<{ max_players: number }>(
      `SELECT max_players FROM ludo_queue
        WHERE entry_fee = 0
          AND last_seen_at > now() - ($1 || ' seconds')::interval
          AND joined_at <= now() - ($2 || ' seconds')::interval
        GROUP BY max_players`,
      [LUDO_QUEUE_TTL_SECONDS, settings.botFillSeconds]
    );
    for (const bucket of fillable) {
      try {
        const outcome = await startBotFilledMatch(
          Number(bucket.max_players),
          settings.botFillSeconds,
          LUDO_QUEUE_TTL_SECONDS
        );
        if (!outcome) continue;
        started += 1;
        for (const playerId of outcome.players) {
          emitToUser(playerId, 'ludo:matched', { matchId: outcome.matchId, status: outcome.status });
        }
      } catch (error) {
        console.error('[ludo] bot fill failed', (error as Error).message);
      }
    }
  }
  return started;
}

export function startLudoMatchmakingLoop(): ReturnType<typeof setInterval> {
  let running = false;
  return setInterval(() => {
    if (running) return;
    running = true;
    void runLudoMatchmaker()
      .catch((error) => console.error('[ludo] matchmaker failed', (error as Error).message))
      .finally(() => {
        running = false;
      });
  }, MATCHMAKER_MS);
}
