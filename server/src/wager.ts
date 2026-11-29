import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { HttpError, isUuid } from './utils';
import { moveCoins } from './wallet';

/**
 * «ألعاب الرهن» — collective games played from inside a voice room.
 *
 * The server draws every outcome (`crypto.randomInt`), charges the entry fee from
 * the normal diamond wallet and pays the win back into the same wallet. There is no
 * cash-out: diamonds only ever move between the wallet and the game.
 *
 * `wager_rounds` is both the history (who played, what they won) and the
 * idempotency ledger — the unique `(user_id, request_id)` index makes a retried
 * request return the stored round instead of charging again.
 */

export const WAGER_SLUGS = ['jackpot', 'luck-roulette', 'dice', 'luck-box', 'cards'] as const;
export type WagerSlug = (typeof WAGER_SLUGS)[number];

export interface WagerGameRow {
  id: string;
  slug: string;
  name_ar: string;
  name_en: string;
  subtitle_ar: string;
  entry_fee: number;
  jackpot: number;
  jackpot_share: string;
  accent: string;
  sort_order: number;
  is_active: boolean;
}

interface WagerRoundRow {
  id: string;
  game_id: string;
  room_id: string | null;
  user_id: string;
  request_id: string;
  entry_fee: number;
  outcome: 'win' | 'lose' | 'jackpot';
  multiplier: string;
  payout: number;
  detail: Record<string, unknown>;
  created_at: string;
}

export interface WagerResult {
  id: string;
  gameSlug: string;
  gameNameAr: string;
  outcome: 'win' | 'lose' | 'jackpot';
  entryFee: number;
  multiplier: number;
  payout: number;
  balance: number;
  detail: Record<string, unknown>;
  jackpot: number;
  createdAt: string;
  /** Filled in by `playWager` so the room announcement shows who played. */
  playerName?: string;
}

export interface WagerFeedEntry {
  id: string;
  gameSlug: string;
  gameNameAr: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  outcome: 'win' | 'lose' | 'jackpot';
  multiplier: number;
  payout: number;
  detail: Record<string, unknown>;
  createdAt: string;
  isMe: boolean;
}

interface Draw {
  outcome: 'win' | 'lose' | 'jackpot';
  multiplier: number;
  detail: Record<string, unknown>;
}

/** The server-side result table of each game — the client never sends an outcome. */
function drawOutcome(slug: string): Draw {
  switch (slug) {
    case 'jackpot': {
      // Fruit roulette: the pool segment is rare, the rest are small multipliers.
      const segments = [0, 0, 0, 0, 0, 0, 0.5, 1, 1, 2, 3, 'jackpot'] as const;
      const segment = segments[crypto.randomInt(segments.length)];
      if (segment === 'jackpot') return { outcome: 'jackpot', multiplier: 0, detail: { segment } };
      return {
        outcome: segment > 0 ? 'win' : 'lose',
        multiplier: segment,
        detail: { segment },
      };
    }
    case 'luck-roulette': {
      const segments = [0, 0, 0, 0.5, 1, 1, 2, 3, 5, 10] as const;
      const segment = segments[crypto.randomInt(segments.length)];
      return {
        outcome: segment > 0 ? 'win' : 'lose',
        multiplier: segment,
        detail: { segment },
      };
    }
    case 'dice': {
      const a = crypto.randomInt(1, 7);
      const b = crypto.randomInt(1, 7);
      const sum = a + b;
      const multiplier = a === b ? 3 : sum >= 9 ? 2 : sum >= 7 ? 1 : 0;
      return { outcome: multiplier > 0 ? 'win' : 'lose', multiplier, detail: { a, b, sum } };
    }
    case 'luck-box': {
      const multipliers = [0, 0.5, 1, 3] as const;
      const box = crypto.randomInt(multipliers.length);
      const multiplier = multipliers[box];
      return { outcome: multiplier > 0 ? 'win' : 'lose', multiplier, detail: { box: box + 1 } };
    }
    case 'cards':
    default: {
      const player = crypto.randomInt(1, 14);
      const dealer = crypto.randomInt(1, 14);
      const multiplier = player > dealer ? 2 : player === dealer ? 1 : 0;
      return { outcome: multiplier > 0 ? 'win' : 'lose', multiplier, detail: { player, dealer } };
    }
  }
}

function roundResult(row: WagerRoundRow, game: WagerGameRow, balance: number): WagerResult {
  return {
    id: row.id,
    gameSlug: game.slug,
    gameNameAr: game.name_ar,
    outcome: row.outcome,
    entryFee: Number(row.entry_fee),
    multiplier: Number(row.multiplier),
    payout: Number(row.payout),
    balance,
    detail: row.detail ?? {},
    jackpot: Number(game.jackpot),
    createdAt: row.created_at,
  };
}

async function currentBalance(userId: string): Promise<number> {
  const row = await one<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = $1', [userId]);
  return Number(row?.balance ?? 0);
}

/** One participation: charge the entry, draw the result, pay the win, store the round. */
export async function playWager(input: {
  userId: string;
  slug: string;
  roomId: string;
  requestId: string;
}): Promise<WagerResult> {
  const { userId, slug, roomId, requestId } = input;
  if (!isUuid(roomId)) throw new HttpError(400, 'Unknown room', 'invalid_room');
  if (!requestId.trim()) throw new HttpError(400, 'Missing request id', 'invalid_request');

  return tx(async (client: PoolClient) => {
    // The game row is locked so two players cannot race the shared jackpot pool.
    const { rows: games } = await client.query<WagerGameRow>(
      'SELECT * FROM wager_games WHERE slug = $1 FOR UPDATE',
      [slug]
    );
    const game = games[0];
    if (!game || !game.is_active) throw new HttpError(404, 'Game not found', 'game_not_found');

    const { rows: rooms } = await client.query<{ owner_id: string | null; is_active: boolean }>(
      'SELECT owner_id, is_active FROM rooms WHERE id = $1',
      [roomId]
    );
    const room = rooms[0];
    if (!room || !room.is_active) throw new HttpError(404, 'Room not found', 'room_not_found');

    const { rowCount: member } = await client.query(
      'SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2',
      [roomId, userId]
    );
    if (room.owner_id !== userId && !member) {
      throw new HttpError(403, 'Join the room before playing', 'not_member');
    }

    // A replayed request returns the round it already produced.
    const { rows: existing } = await client.query<WagerRoundRow>(
      'SELECT * FROM wager_rounds WHERE user_id = $1 AND request_id = $2',
      [userId, requestId]
    );
    if (existing[0]) return roundResult(existing[0], game, await currentBalance(userId));

    const entryFee = Number(game.entry_fee);
    const draw = drawOutcome(game.slug);
    const id = crypto.randomUUID();

    const charge = await moveCoins(client, {
      userId,
      amount: -entryFee,
      type: 'wager_entry',
      refType: 'wager_round',
      refId: id,
      meta: { game: game.slug, roomId },
    });

    let payout = 0;
    let jackpot = Number(game.jackpot);
    if (draw.outcome === 'jackpot') {
      // An emptied pool still pays a small prize instead of announcing a zero jackpot.
      payout = jackpot > 0 ? jackpot : entryFee * 5;
    } else {
      payout = Math.floor(entryFee * draw.multiplier);
    }

    let balance = charge.balanceAfter;
    if (payout > 0) {
      const win = await moveCoins(client, {
        userId,
        amount: payout,
        type: 'wager_win',
        refType: 'wager_round',
        refId: id,
        meta: { game: game.slug, roomId, multiplier: draw.multiplier },
      });
      balance = win.balanceAfter;
    }

    // Only the jackpot game carries a pool: it grows with every entry and empties when won.
    if (game.slug === 'jackpot') {
      const share = Math.round(entryFee * Number(game.jackpot_share));
      jackpot = draw.outcome === 'jackpot' ? 0 : jackpot + share;
      await client.query('UPDATE wager_games SET jackpot = $2, updated_at = now() WHERE id = $1', [
        game.id,
        jackpot,
      ]);
    }

    const { rows: inserted } = await client.query<WagerRoundRow>(
      `INSERT INTO wager_rounds
         (id, game_id, room_id, user_id, request_id, entry_fee, outcome, multiplier, payout, detail)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
       RETURNING *`,
      [
        id,
        game.id,
        roomId,
        userId,
        requestId,
        entryFee,
        draw.outcome,
        draw.multiplier,
        payout,
        JSON.stringify(draw.detail),
      ]
    );

    const { rows: users } = await client.query<{ display_name: string | null; username: string | null }>(
      'SELECT display_name, username FROM users WHERE id = $1',
      [userId]
    );
    const result = roundResult(inserted[0], { ...game, jackpot }, balance);
    return { ...result, playerName: users[0]?.display_name || users[0]?.username || '' };
  });
}

/** Recent rounds in one room — the «سجل المشاركات» feed under the games. */
export async function wagerFeed(roomId: string, meId: string): Promise<WagerFeedEntry[]> {
  if (!isUuid(roomId)) return [];
  const rows = await q<{
    id: string;
    game_slug: string;
    game_name_ar: string;
    user_id: string;
    display_name: string | null;
    username: string | null;
    avatar_url: string | null;
    outcome: 'win' | 'lose' | 'jackpot';
    multiplier: string;
    payout: number;
    detail: Record<string, unknown>;
    created_at: string;
  }>(
    `SELECT r.id, g.slug AS game_slug, g.name_ar AS game_name_ar, r.user_id,
            u.display_name, u.username, u.avatar_url,
            r.outcome, r.multiplier, r.payout, r.detail, r.created_at
     FROM wager_rounds r
     JOIN wager_games g ON g.id = r.game_id
     JOIN users u ON u.id = r.user_id
     WHERE r.room_id = $1
     ORDER BY r.created_at DESC
     LIMIT 20`,
    [roomId]
  );
  return rows.map((row) => ({
    id: row.id,
    gameSlug: row.game_slug,
    gameNameAr: row.game_name_ar,
    userId: row.user_id,
    displayName: row.display_name || row.username || '',
    avatarUrl: row.avatar_url,
    outcome: row.outcome,
    multiplier: Number(row.multiplier),
    payout: Number(row.payout),
    detail: row.detail ?? {},
    createdAt: row.created_at,
    isMe: row.user_id === meId,
  }));
}

/** The games catalog for the room sheet, plus the biggest winners. */
export async function wagerCatalog(roomId: string, meId: string) {
  const games = await q<WagerGameRow>(
    'SELECT * FROM wager_games WHERE is_active = true ORDER BY sort_order, slug'
  );
  const winners = await q<{
    user_id: string;
    display_name: string | null;
    username: string | null;
    avatar_url: string | null;
    total: number;
  }>(
    `SELECT u.id AS user_id, u.display_name, u.username, u.avatar_url, SUM(r.payout)::bigint AS total
     FROM wager_rounds r JOIN users u ON u.id = r.user_id
     WHERE r.payout > 0 AND r.created_at > now() - interval '7 days'
     GROUP BY u.id, u.display_name, u.username, u.avatar_url
     ORDER BY total DESC
     LIMIT 5`
  );
  return {
    games: games.map((game) => ({
      id: game.id,
      slug: game.slug,
      nameAr: game.name_ar,
      nameEn: game.name_en,
      subtitleAr: game.subtitle_ar,
      entryFee: Number(game.entry_fee),
      jackpot: Number(game.jackpot),
      accent: game.accent,
      sortOrder: Number(game.sort_order),
    })),
    winners: winners.map((row) => ({
      id: row.user_id,
      displayName: row.display_name || row.username || '',
      avatarUrl: row.avatar_url,
      total: Number(row.total),
    })),
    feed: await wagerFeed(roomId, meId),
  };
}

/** Admin: every game with how often it was played and how much it paid. */
export async function adminWagerGames() {
  const rows = await q<WagerGameRow & { rounds: number; wagered: number; paid: number }>(
    `SELECT g.*,
            (SELECT count(*)::int FROM wager_rounds r WHERE r.game_id = g.id) AS rounds,
            (SELECT COALESCE(sum(r.entry_fee), 0)::bigint FROM wager_rounds r WHERE r.game_id = g.id) AS wagered,
            (SELECT COALESCE(sum(r.payout), 0)::bigint FROM wager_rounds r WHERE r.game_id = g.id) AS paid
     FROM wager_games g ORDER BY g.sort_order, g.slug`
  );
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    nameAr: row.name_ar,
    subtitleAr: row.subtitle_ar,
    entryFee: Number(row.entry_fee),
    jackpot: Number(row.jackpot),
    jackpotShare: Number(row.jackpot_share),
    accent: row.accent,
    sortOrder: Number(row.sort_order),
    isActive: Boolean(row.is_active),
    rounds: Number(row.rounds || 0),
    wagered: Number(row.wagered || 0),
    paid: Number(row.paid || 0),
  }));
}

/** Admin: the diamond ledger of the wager games (charges and wins). */
export async function adminWagerRounds(limit = 100) {
  const rows = await q<{
    id: string;
    game_name_ar: string;
    display_name: string | null;
    username: string | null;
    entry_fee: number;
    outcome: 'win' | 'lose' | 'jackpot';
    multiplier: string;
    payout: number;
    created_at: string;
  }>(
    `SELECT r.id, g.name_ar, u.display_name, u.username,
            r.entry_fee, r.outcome, r.multiplier, r.payout, r.created_at
     FROM wager_rounds r
     JOIN wager_games g ON g.id = r.game_id
     JOIN users u ON u.id = r.user_id
     ORDER BY r.created_at DESC
     LIMIT ${Math.min(300, Math.max(1, Math.trunc(limit)))}`
  );
  return rows.map((row) => ({
    id: row.id,
    gameNameAr: row.game_name_ar,
    displayName: row.display_name || row.username || '',
    entryFee: Number(row.entry_fee),
    outcome: row.outcome,
    multiplier: Number(row.multiplier),
    payout: Number(row.payout),
    createdAt: row.created_at,
  }));
}

/** Admin: edit one game's price, pool or availability. */
export async function updateWagerGame(
  id: string,
  patch: {
    entryFee?: number;
    jackpot?: number;
    jackpotShare?: number;
    isActive?: boolean;
    nameAr?: string;
    subtitleAr?: string;
    sortOrder?: number;
  }
): Promise<WagerGameRow> {
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (sql: string, value: unknown) => {
    values.push(value);
    sets.push(`${sql} = $${values.length}`);
  };
  if (patch.entryFee !== undefined) {
    const fee = Math.trunc(Number(patch.entryFee));
    if (!Number.isFinite(fee) || fee <= 0) {
      throw new HttpError(400, 'Enter a valid entry fee', 'invalid_entry_fee');
    }
    add('entry_fee', fee);
  }
  if (patch.jackpot !== undefined) {
    const jackpot = Math.trunc(Number(patch.jackpot));
    if (!Number.isFinite(jackpot) || jackpot < 0) {
      throw new HttpError(400, 'Enter a valid jackpot', 'invalid_jackpot');
    }
    add('jackpot', jackpot);
  }
  if (patch.jackpotShare !== undefined) {
    const share = Number(patch.jackpotShare);
    if (!Number.isFinite(share) || share < 0 || share > 1) {
      throw new HttpError(400, 'Jackpot share must be between 0 and 1', 'invalid_share');
    }
    add('jackpot_share', share);
  }
  if (patch.isActive !== undefined) add('is_active', Boolean(patch.isActive));
  if (patch.nameAr !== undefined) add('name_ar', String(patch.nameAr).trim().slice(0, 60));
  if (patch.subtitleAr !== undefined) {
    add('subtitle_ar', String(patch.subtitleAr).trim().slice(0, 120));
  }
  if (patch.sortOrder !== undefined) add('sort_order', Math.trunc(Number(patch.sortOrder)) || 0);
  if (!sets.length) throw new HttpError(400, 'Nothing to update', 'empty_patch');

  values.push(id);
  const rows = await q<WagerGameRow>(
    `UPDATE wager_games SET ${sets.join(', ')}, updated_at = now()
     WHERE id = $${values.length} RETURNING *`,
    values
  );
  if (!rows[0]) throw new HttpError(404, 'Game not found', 'game_not_found');
  return rows[0];
}
