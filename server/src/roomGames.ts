import crypto from 'node:crypto';
import { one, q, tx } from './db';
import { broadcast, emitToUser } from './realtime';
import { moveCoins } from './wallet';
import { isRoomMember } from './roomMembers';
import { HttpError } from './utils';

/**
 * «ألعاب الرهن» — group betting games inside a voice room.
 *
 * A round is opened by a member with a bet and stays open for a few seconds so
 * the other members of the room can join it. When the timer ends the server
 * draws the result, settles every bet and pays the winners into the same
 * diamond wallet used by gifts. Nothing is drawn on the client: `pick` only
 * selects an option, never a result, and the payout is computed here.
 */

export const GAME_KEYS = ['jackpot', 'roulette', 'dice', 'lucky_box', 'cards'] as const;
export type GameKey = (typeof GAME_KEYS)[number];

export const ROUND_OPEN_MS = 8_000;
export const MAX_PLAYERS = 8;

const SYMBOLS = ['🍒', '🍋', '🔔', '⭐', '💎', '7️⃣'];
/** Multiplier of each roulette segment (0 = lose). */
const WHEEL = [0, 2, 0, 3, 0, 2, 0, 5];
/** Multiplier of each lucky box (one pick, the box decides). */
const BOX_PRIZES = [0, 0, 1.5, 2, 3, 5];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = [
  { key: 'hearts', color: 'red', symbol: '♥' },
  { key: 'diamonds', color: 'red', symbol: '♦' },
  { key: 'clubs', color: 'black', symbol: '♣' },
  { key: 'spades', color: 'black', symbol: '♠' },
] as const;

function draw<T>(list: readonly T[]): T {
  return list[crypto.randomInt(list.length)];
}

export interface GameSettingRow {
  game_key: GameKey;
  name_ar: string;
  name_en: string;
  subtitle_ar: string;
  min_bet: number;
  max_bet: number;
  multiplier: number;
  is_active: boolean;
  sort_order: number;
}

export function serializeGame(row: GameSettingRow) {
  return {
    key: row.game_key,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    subtitleAr: row.subtitle_ar,
    minBet: Number(row.min_bet),
    maxBet: Number(row.max_bet),
    multiplier: Number(row.multiplier),
    isActive: row.is_active,
    sortOrder: Number(row.sort_order),
  };
}

export async function gameSettings(): Promise<GameSettingRow[]> {
  return q<GameSettingRow>('SELECT * FROM room_game_settings ORDER BY sort_order ASC');
}

/** Valid picks per game — anything else is rejected before money moves. */
export function validPick(game: GameKey, pick: string): boolean {
  if (game === 'jackpot') return SYMBOLS.includes(pick);
  if (game === 'roulette') return /^[1-8]$/.test(pick);
  if (game === 'dice') return pick === 'high' || pick === 'low' || pick === 'seven';
  if (game === 'lucky_box') return /^[1-3]$/.test(pick);
  if (game === 'cards') return pick === 'red' || pick === 'black';
  return false;
}

interface RoundRow {
  id: string;
  room_id: string;
  game_key: GameKey;
  status: 'open' | 'settled';
  result: Record<string, unknown>;
  started_by: string | null;
  settles_at: string;
  created_at: string;
  settled_at: string | null;
}

interface BetRow {
  id: string;
  round_id: string;
  user_id: string;
  bet: number;
  pick: string;
  outcome: 'pending' | 'win' | 'lose';
  payout: number;
  created_at: string;
  display_name?: string | null;
  username?: string | null;
  avatar_url?: string | null;
}

/** The state of one round as every client in the room sees it. */
export async function roundSnapshot(roundId: string) {
  const round = await one<RoundRow>('SELECT * FROM room_game_rounds WHERE id = $1', [roundId]);
  if (!round) return null;
  const bets = await q<BetRow>(
    `SELECT b.*, u.display_name, u.username, u.avatar_url
       FROM room_game_bets b
       JOIN users u ON u.id = b.user_id
      WHERE b.round_id = $1
      ORDER BY b.created_at ASC`,
    [roundId]
  );
  return {
    id: round.id,
    roomId: round.room_id,
    game: round.game_key,
    status: round.status,
    result: round.result ?? {},
    settlesAt: round.settles_at,
    startedBy: round.started_by,
    players: bets.map((bet) => ({
      id: bet.id,
      userId: bet.user_id,
      displayName: bet.display_name || bet.username || '',
      avatarUrl: bet.avatar_url,
      bet: Number(bet.bet),
      pick: bet.pick,
      outcome: bet.outcome,
      payout: Number(bet.payout),
    })),
    totalBet: bets.reduce((sum, bet) => sum + Number(bet.bet), 0),
    totalPaid: bets.reduce((sum, bet) => sum + Number(bet.payout), 0),
  };
}

/** Opens a round (or joins the one still open) and charges the player's bet. */
export async function playGame(input: {
  roomId: string;
  userId: string;
  game: string;
  bet: number;
  pick: string;
}) {
  const game = String(input.game) as GameKey;
  if (!GAME_KEYS.includes(game)) throw new HttpError(404, 'Game not found', 'game_not_found');
  const setting = await one<GameSettingRow>('SELECT * FROM room_game_settings WHERE game_key = $1', [game]);
  if (!setting || !setting.is_active) throw new HttpError(409, 'This game is paused', 'game_paused');
  const bet = Math.trunc(Number(input.bet));
  if (!Number.isFinite(bet) || bet < Number(setting.min_bet) || bet > Number(setting.max_bet)) {
    throw new HttpError(
      400,
      `الرهان يجب أن يكون بين ${setting.min_bet} و ${setting.max_bet} ماسة`,
      'invalid_bet',
      { minBet: Number(setting.min_bet), maxBet: Number(setting.max_bet) }
    );
  }
  const pick = String(input.pick || '');
  if (!validPick(game, pick)) throw new HttpError(400, 'اختر خياراً صحيحاً أولاً', 'invalid_pick');

  const room = await one<{ id: string; owner_id: string | null }>('SELECT id, owner_id FROM rooms WHERE id = $1 AND is_active = true', [
    input.roomId,
  ]);
  if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
  const member = room.owner_id === input.userId || (await isRoomMember(input.roomId, input.userId));
  if (!member) throw new HttpError(403, 'انضم لعضوية الغرفة أولاً للمشاركة في الألعاب', 'not_member');

  const result = await tx(async (c) => {
    let round = (
      await c.query<RoundRow>(
        `SELECT * FROM room_game_rounds
          WHERE room_id = $1 AND game_key = $2 AND status = 'open' AND settles_at > now()
          ORDER BY created_at DESC LIMIT 1
          FOR UPDATE`,
        [input.roomId, game]
      )
    ).rows[0];
    if (!round) {
      const created = await c.query<RoundRow>(
        `INSERT INTO room_game_rounds (room_id, game_key, started_by, settles_at)
         VALUES ($1, $2, $3, now() + ($4::int || ' milliseconds')::interval)
         RETURNING *`,
        [input.roomId, game, input.userId, ROUND_OPEN_MS]
      );
      round = created.rows[0];
    }

    const seated = await c.query('SELECT count(*)::int AS total FROM room_game_bets WHERE round_id = $1', [
      round.id,
    ]);
    if (Number(seated.rows[0]?.total ?? 0) >= MAX_PLAYERS) {
      throw new HttpError(409, 'الطاولة ممتلئة — انتظر الجولة القادمة', 'table_full');
    }

    const betId = crypto.randomUUID();
    const inserted = await c.query(
      `INSERT INTO room_game_bets (id, round_id, room_id, game_key, user_id, bet, pick)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (round_id, user_id) DO NOTHING
       RETURNING id`,
      [betId, round.id, input.roomId, game, input.userId, bet, pick]
    );
    if (!inserted.rowCount) {
      throw new HttpError(409, 'شاركت في هذه الجولة بالفعل', 'already_joined');
    }
    // The bet leaves the diamond wallet immediately; a win is credited at settlement.
    await moveCoins(c, {
      userId: input.userId,
      amount: -bet,
      type: 'room_game_bet',
      refType: 'room_game_bet',
      refId: betId,
      meta: { game, roomId: input.roomId, roundId: round.id, pick },
    });
    return { roundId: round.id, betId };
  });

  const snapshot = await roundSnapshot(result.roundId);
  if (snapshot) broadcast('room_game', { roomId: input.roomId, round: snapshot });
  emitToUser(input.userId, 'wallet:update', {});
  return { round: snapshot, betId: result.betId };
}

/** Draws the result for one open round and settles every bet inside it. */
async function settleRound(roundId: string): Promise<void> {
  const settled = await tx(async (c) => {
    const roundResult = await c.query<RoundRow>(
      "SELECT * FROM room_game_rounds WHERE id = $1 AND status = 'open' FOR UPDATE",
      [roundId]
    );
    const round = roundResult.rows[0];
    if (!round) return null;
    const setting = (
      await c.query<GameSettingRow>('SELECT * FROM room_game_settings WHERE game_key = $1', [round.game_key])
    ).rows[0];
    const cap = Math.max(1, Number(setting?.multiplier ?? 2));
    const bets = (
      await c.query<BetRow>('SELECT * FROM room_game_bets WHERE round_id = $1', [roundId])
    ).rows;

    const game = round.game_key;
    let result: Record<string, unknown> = {};
    const multiplierFor = (pick: string): number => {
      if (game === 'jackpot') {
        const reels = result.reels as string[];
        const matches = reels.filter((symbol) => symbol === pick).length;
        if (matches >= 3) return cap;
        if (matches === 2) return 3;
        if (matches === 1) return 1;
        return 0;
      }
      if (game === 'roulette') {
        const segment = Number(result.segment);
        const pickNumber = Number(pick);
        if (pickNumber !== segment) return 0;
        return Math.min(cap, WHEEL[segment - 1] ?? 0);
      }
      if (game === 'dice') {
        const total = Number(result.total);
        if (pick === 'seven') return total === 7 ? Math.min(cap, 5) : 0;
        if (pick === 'high') return total >= 8 ? 2 : 0;
        if (pick === 'low') return total <= 6 ? 2 : 0;
        return 0;
      }
      if (game === 'lucky_box') {
        const prizes = result.prizes as number[];
        return Math.min(cap, Number(prizes[Number(pick) - 1] ?? 0));
      }
      if (game === 'cards') {
        const card = result.card as { color: string; rank: string };
        if (card.color !== pick) return 0;
        return Math.min(cap, card.rank === 'A' ? 3 : 2);
      }
      return 0;
    };

    // Draw the server-side result once for the whole table.
    if (game === 'jackpot') result = { reels: [draw(SYMBOLS), draw(SYMBOLS), draw(SYMBOLS)] };
    else if (game === 'roulette') {
      const segment = crypto.randomInt(8) + 1;
      result = { segment, multiplier: WHEEL[segment - 1] };
    } else if (game === 'dice') {
      const dice = [crypto.randomInt(6) + 1, crypto.randomInt(6) + 1];
      result = { dice, total: dice[0] + dice[1] };
    } else if (game === 'lucky_box') {
      result = { prizes: [draw(BOX_PRIZES), draw(BOX_PRIZES), draw(BOX_PRIZES)] };
    } else if (game === 'cards') {
      const rank = draw(RANKS);
      const suit = draw(SUITS);
      result = { card: { rank, suit: suit.key, color: suit.color, symbol: suit.symbol } };
    }

    const winners: { userId: string; bet: number; payout: number }[] = [];
    for (const bet of bets) {
      const multiplier = multiplierFor(bet.pick);
      const payout = multiplier > 0 ? Math.floor(Number(bet.bet) * multiplier) : 0;
      await c.query('UPDATE room_game_bets SET outcome = $2, payout = $3 WHERE id = $1', [
        bet.id,
        payout > 0 ? 'win' : 'lose',
        payout,
      ]);
      if (payout > 0) {
        await moveCoins(c, {
          userId: bet.user_id,
          amount: payout,
          type: 'room_game_win',
          refType: 'room_game_bet',
          refId: bet.id,
          meta: { game, roomId: round.room_id, roundId, multiplier },
        });
        winners.push({ userId: bet.user_id, bet: Number(bet.bet), payout });
      }
    }

    const full = {
      ...result,
      game,
      winners,
      totalBet: bets.reduce((sum, bet) => sum + Number(bet.bet), 0),
      totalPaid: winners.reduce((sum, winner) => sum + winner.payout, 0),
    };
    await c.query(
      "UPDATE room_game_rounds SET status = 'settled', result = $2::jsonb, settled_at = now() WHERE id = $1",
      [roundId, JSON.stringify(full)]
    );
    return { roomId: round.room_id, userIds: bets.map((bet) => bet.user_id) };
  });

  if (!settled) return;
  const snapshot = await roundSnapshot(roundId);
  if (snapshot) broadcast('room_game', { roomId: settled.roomId, round: snapshot });
  for (const userId of new Set(settled.userIds)) emitToUser(userId, 'wallet:update', {});
}

/** Settles every round whose join window has ended. */
export async function settleDueRounds(): Promise<void> {
  const due = await q<{ id: string }>(
    "SELECT id FROM room_game_rounds WHERE status = 'open' AND settles_at <= now() ORDER BY settles_at ASC LIMIT 20"
  );
  for (const row of due) {
    await settleRound(row.id).catch((error) =>
      console.error('[room-games] settle failed', row.id, (error as Error).message)
    );
  }
}

let loop: ReturnType<typeof setInterval> | null = null;

export function startRoomGameLoop(): void {
  if (loop) return;
  loop = setInterval(() => void settleDueRounds(), 2_000);
  loop.unref?.();
}

/** Everything the room's game sheet needs: the games, open rounds and winners. */
export async function roomGameState(roomId: string, userId: string) {
  const [settings, openRounds, recent, wallet, room, membership] = await Promise.all([
    gameSettings(),
    q<RoundRow>(
      `SELECT * FROM room_game_rounds WHERE room_id = $1 AND status = 'open' AND settles_at > now()
        ORDER BY created_at DESC`,
      [roomId]
    ),
    q<RoundRow>(
      `SELECT * FROM room_game_rounds WHERE room_id = $1 AND status = 'settled'
        ORDER BY settled_at DESC LIMIT 12`,
      [roomId]
    ),
    one<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = $1', [userId]),
    one<{ owner_id: string | null }>('SELECT owner_id FROM rooms WHERE id = $1', [roomId]),
    isRoomMember(roomId, userId),
  ]);
  const open = await Promise.all(openRounds.map((round) => roundSnapshot(round.id)));
  return {
    games: settings.map(serializeGame),
    openRounds: open.filter(Boolean),
    history: recent.map((round) => ({
      id: round.id,
      game: round.game_key,
      result: round.result,
      settledAt: round.settled_at,
    })),
    balance: Number(wallet?.balance ?? 0),
    member: Boolean(membership || room?.owner_id === userId),
  };
}
