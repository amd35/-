/**
 * TON LUDO GOLD — real-time Ludo for 2–4 real players.
 *
 * The server owns the whole game: it rolls the dice, validates every move, applies
 * captures, decides the winner and moves the money. A client can only ask to roll or
 * to move a piece, so a tampered client cannot cheat. Match state lives in
 * `ludo_matches.state`, which is why a player who loses connection finds the same
 * board (and the same turn) when they come back.
 *
 * Economy: the entry fee is charged in gold (the games currency) when the room
 * fills up, the winner takes the pot minus the app cut, and cosmetics are bought
 * with diamonds through the normal wallet ledger. Every credit is idempotent.
 */

import { randomInt, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { emitToUsers, onlineUserIds } from './realtime';
import { notify } from './notify';
import { GAME_PLAY_XP, GAME_WIN_XP, awardGameProgress } from './gameProgress';
import { royalTierForUsers } from './royalTiers';
import { moveCoins, moveGold } from './wallet';
import { moderateTextForUser } from './security/service';
import { HttpError } from './utils';
import {
  BOARD,
  HOME_STEP,
  LUDO_COLORS,
  cellFor,
  isSafeStep,
  sameCell,
  type LudoColor,
} from './ludoBoard';

export interface LudoSettings {
  enabled: boolean;
  entryFee: number;
  minEntry: number;
  maxEntry: number;
  appPercent: number;
  turnSeconds: number;
  /** Seconds of searching before the computer accounts fill a free table (0 = off). */
  botFillSeconds: number;
  /** Diamonds a paid re-roll of the dice already on the table costs. */
  rerollCost: number;
}

interface MatchRow {
  id: string;
  mode: 'public' | 'private';
  code: string | null;
  host_id: string | null;
  status: 'waiting' | 'playing' | 'finished' | 'cancelled';
  max_players: number;
  entry_fee: number;
  pot: number;
  app_cut: number;
  prize: number;
  winner_id: string | null;
  turn_user_id: string | null;
  turn_deadline: string | null;
  state: LudoState | Record<string, never>;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
}

interface PlayerRow {
  user_id: string;
  color: LudoColor;
  seat: number;
  paid: number;
  pieces_home: number;
  result: string | null;
  display_name: string | null;
  avatar_url: string | null;
  is_bot: boolean | null;
}

export interface LudoState {
  v: number;
  pieces: Record<LudoColor, number[]>;
  turn: LudoColor;
  dice: number | null;
  /**
   * Every number thrown in this turn that the player may still spend. The player
   * picks which one moves which piece, so a 6·6·4 turn can be played 4 then 6 then
   * 6 instead of being forced into the order the dice happened to throw.
   */
  pending?: number[];
  sixes: number;
  /** How many throws the table has seen — the client re-animates the die on every change. */
  rolls?: number;
  /** Colour that threw last, so each player's die shows only their own throw. */
  rollBy?: LudoColor | null;
  finished: LudoColor[];
  last: {
    color: LudoColor;
    piece: number;
    from: number;
    to: number;
    dice: number;
    captured: { color: LudoColor; piece: number }[];
  } | null;
}

/* ------------------------------------------------------------------ settings */

export async function getLudoSettings(): Promise<LudoSettings> {
  const row = await one<{
    enabled: boolean;
    entry_fee: number;
    min_entry: number;
    max_entry: number;
    app_percent: number;
    turn_seconds: number;
    bot_fill_seconds: number;
    reroll_cost: number;
  }>(
    `SELECT enabled, entry_fee, min_entry, max_entry, app_percent, turn_seconds, bot_fill_seconds,
            reroll_cost
       FROM ludo_settings WHERE id = true`
  );
  return {
    enabled: Boolean(row?.enabled ?? true),
    entryFee: Number(row?.entry_fee ?? 0),
    minEntry: Number(row?.min_entry ?? 0),
    maxEntry: Number(row?.max_entry ?? 5000),
    appPercent: Number(row?.app_percent ?? 10),
    turnSeconds: Math.max(10, Math.min(90, Number(row?.turn_seconds ?? 25))),
    botFillSeconds: Math.max(0, Math.min(120, Number(row?.bot_fill_seconds ?? 6))),
    rerollCost: Math.max(0, Math.min(1000, Number(row?.reroll_cost ?? LUDO_REROLL_COST))),
  };
}

export async function updateLudoSettings(patch: Record<string, unknown>): Promise<LudoSettings> {
  const current = await getLudoSettings();
  const next: LudoSettings = { ...current };
  if ('enabled' in patch) next.enabled = Boolean(patch.enabled);
  if ('entryFee' in patch) next.entryFee = Math.max(0, Math.trunc(Number(patch.entryFee) || 0));
  if ('minEntry' in patch) next.minEntry = Math.max(0, Math.trunc(Number(patch.minEntry) || 0));
  if ('maxEntry' in patch) next.maxEntry = Math.max(0, Math.trunc(Number(patch.maxEntry) || 0));
  if ('appPercent' in patch) next.appPercent = Math.max(0, Math.min(50, Math.trunc(Number(patch.appPercent) || 0)));
  if ('turnSeconds' in patch) next.turnSeconds = Math.max(10, Math.min(90, Math.trunc(Number(patch.turnSeconds) || 25)));
  if ('botFillSeconds' in patch) {
    next.botFillSeconds = Math.max(0, Math.min(120, Math.trunc(Number(patch.botFillSeconds) || 0)));
  }
  if ('rerollCost' in patch) {
    next.rerollCost = Math.max(0, Math.min(1000, Math.trunc(Number(patch.rerollCost) || 0)));
  }
  if (next.minEntry > next.maxEntry) {
    throw new HttpError(400, 'الحد الأدنى أكبر من الحد الأعلى', 'invalid_limits');
  }
  next.entryFee = Math.max(next.minEntry, Math.min(next.maxEntry, next.entryFee));
  await q(
    `UPDATE ludo_settings
        SET enabled = $1, entry_fee = $2, min_entry = $3, max_entry = $4, app_percent = $5,
            turn_seconds = $6, bot_fill_seconds = $7, reroll_cost = $8,
            updated_at = now()
      WHERE id = true`,
    [
      next.enabled,
      next.entryFee,
      next.minEntry,
      next.maxEntry,
      next.appPercent,
      next.turnSeconds,
      next.botFillSeconds,
      next.rerollCost,
    ]
  );
  return next;
}

/* -------------------------------------------------------------------- state */

function freshState(colors: LudoColor[]): LudoState {
  const pieces: Record<LudoColor, number[]> = {
    green: [-1, -1, -1, -1],
    red: [-1, -1, -1, -1],
    blue: [-1, -1, -1, -1],
    yellow: [-1, -1, -1, -1],
  };
  return {
    v: 1,
    pieces,
    turn: colors[0],
    dice: null,
    pending: [],
    sixes: 0,
    rolls: 0,
    rollBy: null,
    finished: [],
    last: null,
  };
}

/** Piece indexes the player may move with this dice value. */
export function legalMoves(state: LudoState, color: LudoColor, dice: number): number[] {
  const moves: number[] = [];
  state.pieces[color].forEach((pos, index) => {
    if (pos === HOME_STEP) return;
    if (pos < 0) {
      if (dice === 6) moves.push(index);
      return;
    }
    if (pos + dice <= HOME_STEP) moves.push(index);
  });
  return moves;
}

/** Numbers thrown in this turn that the player may still spend on a move. */
export function pendingValues(state: LudoState): number[] {
  if (Array.isArray(state.pending)) return state.pending;
  // A board stored before the pool existed still has its single die in play.
  return state.dice === null ? [] : [state.dice];
}

/** Every piece the player can move with any of the numbers still in hand. */
export function pendingMoves(state: LudoState, color: LudoColor): number[] {
  const moves = new Set<number>();
  for (const value of pendingValues(state)) {
    for (const piece of legalMoves(state, color, value)) moves.add(piece);
  }
  return [...moves].sort((a, b) => a - b);
}

/** A throw is allowed while nothing is in hand, or while the last throw was a six. */
export function canThrow(state: LudoState): boolean {
  return pendingValues(state).length === 0 || state.dice === 6;
}

function applyMove(state: LudoState, color: LudoColor, piece: number, dice: number) {
  const pieces = state.pieces[color];
  const from = pieces[piece];
  const to = from < 0 ? 0 : from + dice;
  pieces[piece] = to;
  const captured: { color: LudoColor; piece: number }[] = [];
  if (to <= 50) {
    const target = cellFor(color, to);
    for (const other of LUDO_COLORS) {
      if (other === color) continue;
      state.pieces[other].forEach((pos, index) => {
        if (pos < 0 || pos > 50) return;
        if (!sameCell(cellFor(other, pos), target)) return;
        if (isSafeStep(other, pos)) return;
        state.pieces[other][index] = -1;
        captured.push({ color: other, piece: index });
      });
    }
  }
  return { from, to, captured };
}

function nextColor(state: LudoState, seats: LudoColor[]): LudoColor {
  const start = seats.indexOf(state.turn);
  for (let step = 1; step <= seats.length; step += 1) {
    const color = seats[(start + step) % seats.length];
    if (!state.pieces[color].every((pos) => pos === HOME_STEP)) return color;
  }
  return state.turn;
}

/* ------------------------------------------------------------------ helpers */

function goldBalance(userId: string): Promise<number> {
  return one<{ gold: number }>('SELECT COALESCE(gold, 0) AS gold FROM wallets WHERE user_id = $1', [userId]).then(
    (row) => Number(row?.gold ?? 0)
  );
}

function coinBalance(userId: string): Promise<number> {
  return one<{ balance: number }>('SELECT COALESCE(balance, 0) AS balance FROM wallets WHERE user_id = $1', [
    userId,
  ]).then((row) => Number(row?.balance ?? 0));
}

export async function activeMatchFor(userId: string): Promise<MatchRow | null> {
  return one<MatchRow>(
    `SELECT m.* FROM ludo_matches m
       JOIN ludo_players p ON p.match_id = m.id
      WHERE p.user_id = $1 AND m.status IN ('waiting', 'playing')
      ORDER BY m.created_at DESC
      LIMIT 1`,
    [userId]
  );
}

async function matchPlayers(matchId: string, client?: PoolClient): Promise<PlayerRow[]> {
  const sql = `SELECT p.user_id, p.color, p.seat, p.paid, p.pieces_home, p.result,
                      u.display_name, u.avatar_url, u.is_bot
                 FROM ludo_players p JOIN users u ON u.id = p.user_id
                WHERE p.match_id = $1
                ORDER BY p.seat ASC`;
  if (client) {
    const result = await client.query<PlayerRow>(sql, [matchId]);
    return result.rows;
  }
  return q<PlayerRow>(sql, [matchId]);
}

function seatsOf(players: PlayerRow[]): LudoColor[] {
  return players.slice().sort((a, b) => a.seat - b.seat).map((player) => player.color);
}

/**
 * Corner each seat takes on the fixed reference board (green TL, yellow TR, blue BR,
 * red BL): 0 = bottom-left, 1 = top-right, 2 = top-left, 3 = bottom-right.
 * Seat 0 is the host, so their own base sits at the bottom-left next to their card and
 * a two-player table always takes **opposite** corners, exactly like the reference.
 */
const SEAT_COLORS: LudoColor[] = ['red', 'yellow', 'green', 'blue'];

function colorForSeat(seat: number): LudoColor {
  return SEAT_COLORS[seat % SEAT_COLORS.length];
}

export async function assertPlayable(userId: string): Promise<LudoSettings> {
  const settings = await getLudoSettings();
  if (!settings.enabled) throw new HttpError(403, 'لعبة اللودو متوقفة حالياً', 'ludo_disabled');
  const ban = await one<{ until: string; reason: string }>(
    'SELECT until, reason FROM game_bans WHERE user_id = $1 AND until > now()',
    [userId]
  );
  if (ban) {
    throw new HttpError(403, 'أنت محظور من الألعاب', 'game_banned', { until: ban.until, reason: ban.reason });
  }
  return settings;
}

export function clampFee(settings: LudoSettings, input: unknown): number {
  const raw = Math.trunc(Number(input));
  const fee = Number.isFinite(raw) && raw > 0 ? raw : settings.entryFee;
  return Math.max(settings.minEntry, Math.min(settings.maxEntry, fee));
}

export function clampPlayers(input: unknown): number {
  const count = Math.trunc(Number(input));
  return count === 3 || count === 4 ? count : 2;
}

export async function assertCanAfford(userId: string, fee: number): Promise<void> {
  if (fee <= 0) return;
  const balance = await goldBalance(userId);
  if (balance < fee) {
    throw new HttpError(402, 'رصيد الذهب لا يكفي لرسوم الدخول', 'insufficient_gold', {
      balance,
      required: fee,
    });
  }
}

async function newCode(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const code = String(randomInt(100000, 1000000));
    const taken = await one('SELECT 1 FROM ludo_matches WHERE code = $1 AND status = $2', [code, 'waiting']);
    if (!taken) return code;
  }
  throw new HttpError(503, 'تعذر إنشاء كود الغرفة', 'code_failed');
}

function emitUpdate(playerIds: string[], match: { id: string; status: string; turnUserId?: string | null }, state?: unknown) {
  emitToUsers(playerIds, 'ludo:update', {
    matchId: match.id,
    status: match.status,
    turnUserId: match.turnUserId ?? null,
    state: state ?? null,
  });
}

/* --------------------------------------------------------- computer player */

/**
 * Reserved accounts that fill a table so a member can play alone. They are real
 * `users` rows flagged `is_bot` (hidden from discovery, lists and the ladder), so
 * seats, turns, realtime updates and the money-free practice table work unchanged.
 * A bot table is always free — a bot has no wallet, so no gold ever moves.
 */
const LUDO_BOT_SEEDS = [
  { username: '000901', displayName: 'لاعب آلي ١' },
  { username: '000902', displayName: 'لاعب آلي ٢' },
  { username: '000903', displayName: 'لاعب آلي ٣' },
];

/** Bots take the seat opposite the host first, so a two-seat table is diagonal. */
const BOT_SEAT_ORDER = [1, 2, 3, 0];

export async function ensureLudoBots(): Promise<string[]> {
  const ids: string[] = [];
  for (const seed of LUDO_BOT_SEEDS) {
    const row = await one<{ id: string }>(
      `INSERT INTO users (username, display_name, bio, gender, is_bot, provider)
       VALUES ($1, $2, 'لاعب آلي في TON LUDO GOLD', 'male', true, 'bot')
       ON CONFLICT (username) DO UPDATE SET is_bot = true, display_name = EXCLUDED.display_name
       RETURNING id`,
      [seed.username, seed.displayName]
    );
    if (row) ids.push(row.id);
  }
  return ids;
}

/** Seats the computer players in every free seat of a waiting table and starts it. */
export async function addLudoBots(userId: string, matchId: string) {
  await assertPlayable(userId);
  const bots = await ensureLudoBots();
  const outcome = await tx(async (c) => {
    const found = await c.query<MatchRow>('SELECT * FROM ludo_matches WHERE id = $1 FOR UPDATE', [matchId]);
    const match = found.rows[0];
    if (!match) throw new HttpError(404, 'المباراة غير موجودة', 'match_not_found');
    if (match.status !== 'waiting') throw new HttpError(409, 'المباراة بدأت بالفعل', 'match_started');
    if (match.host_id !== userId) throw new HttpError(403, 'صاحب الطاولة فقط يضيف لاعباً آلياً', 'not_host');
    if (Number(match.entry_fee) > 0) {
      throw new HttpError(409, 'اللعب مع اللاعب الآلي مجاني — افتح طاولة بلا رسوم', 'bot_requires_free_table');
    }
    const players = await matchPlayers(matchId, c);
    const taken = new Set(players.map((player) => player.seat));
    const free = BOT_SEAT_ORDER.filter((seat) => !taken.has(seat));
    const need = Math.min(
      Math.max(0, Number(match.max_players) - players.length),
      free.length,
      bots.length
    );
    for (let index = 0; index < need; index += 1) {
      await c.query(
        `INSERT INTO ludo_players (match_id, user_id, color, seat) VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [matchId, bots[index], colorForSeat(free[index]), free[index]]
      );
    }
    const started = await startMatchTx(c, match);
    return {
      matchId: match.id,
      status: started ? ('playing' as const) : ('waiting' as const),
      players: started?.players ?? players.map((player) => player.user_id),
      turnUserId: started?.turnUserId ?? null,
      state: started?.state ?? null,
    };
  });
  emitUpdate(outcome.players, { id: outcome.matchId, status: outcome.status, turnUserId: outcome.turnUserId }, outcome.state);
  return outcome;
}

/** Opens a free practice table with the computer players in the free seats. */
export async function quickBotMatch(userId: string, input: { maxPlayers?: unknown } = {}) {
  await assertPlayable(userId);
  const active = await activeMatchFor(userId);
  if (active) return { matchId: active.id, status: active.status, mode: active.mode, code: active.code };
  const maxPlayers = clampPlayers(input.maxPlayers);
  const created = await tx(async (c) => {
    const match = await c.query<MatchRow>(
      `INSERT INTO ludo_matches (mode, host_id, max_players, entry_fee) VALUES ('public', $1, $2, 0) RETURNING *`,
      [userId, maxPlayers]
    );
    await c.query(`INSERT INTO ludo_players (match_id, user_id, color, seat) VALUES ($1, $2, $3, 0)`, [
      match.rows[0].id,
      userId,
      colorForSeat(0),
    ]);
    await c.query('DELETE FROM ludo_queue WHERE user_id = $1', [userId]);
    return match.rows[0];
  });
  return addLudoBots(userId, created.id);
}

/**
 * A free public table between seeded member accounts, so the lobby really has
 * players at tables. The entry fee is 0 on purpose: a seeded account never moves
 * gold, and a 0 fee means `prize` is 0, so no wallet is touched at the end.
 */
export async function seedLudoTable(): Promise<boolean> {
  const settings = await getLudoSettings();
  if (!settings.enabled) return false;
  const players = await q<{ id: string }>(
    `SELECT id FROM users
      WHERE email LIKE 'seed.%' AND is_banned = false
      ORDER BY random() LIMIT 2`
  );
  if (players.length < 2) return false;

  const outcome = await tx(async (c) => {
    const match = await c.query<MatchRow>(
      `INSERT INTO ludo_matches (mode, host_id, max_players, entry_fee)
       VALUES ('public', $1, 2, 0) RETURNING *`,
      [players[0].id]
    );
    for (let seat = 0; seat < 2; seat += 1) {
      await c.query(
        `INSERT INTO ludo_players (match_id, user_id, color, seat) VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [match.rows[0].id, players[seat].id, colorForSeat(seat), seat]
      );
    }
    const started = await startMatchTx(c, match.rows[0]);
    if (!started) return null;
    return {
      matchId: match.rows[0].id,
      players: started.players,
      turnUserId: started.turnUserId,
      state: started.state,
    };
  });
  if (!outcome) return false;
  emitUpdate(
    outcome.players,
    { id: outcome.matchId, status: 'playing', turnUserId: outcome.turnUserId },
    outcome.state
  );
  return true;
}

/**
 * Plays the computer seats: roll, then the first legal piece, a beat apart so the
 * table shows the dice before the piece slides. Every refusal is swallowed — the
 * next tick retries, and the board itself always comes from the server.
 */
export function startLudoBotLoop(): ReturnType<typeof setInterval> {
  return setInterval(() => {
    void (async () => {
      try {
        // The computer accounts and the seeded member accounts («حسابات الأعضاء»)
        // are both played for, so a table they opened never sits frozen.
        const due = await q<MatchRow>(
          `SELECT m.* FROM ludo_matches m JOIN users u ON u.id = m.turn_user_id
            WHERE m.status = 'playing' AND (u.is_bot = true OR u.email LIKE 'seed.%')
            LIMIT 20`
        );
        for (const match of due) {
          const turnUserId = match.turn_user_id;
          if (!turnUserId) continue;
          try {
            const state = match.state as LudoState;
            if (canThrow(state)) {
              await rollLudoDice(turnUserId, match.id);
            } else {
              const moves = pendingMoves(state, state.turn);
              if (moves.length) await moveLudoPiece(turnUserId, match.id, moves[0]);
            }
          } catch {
            // Not its turn any more (a human moved first) — the next tick re-reads.
          }
        }
      } catch (error) {
        console.error('[ludo] bot loop failed', (error as Error).message);
      }
    })();
  }, 1600);
}

/* --------------------------------------------------------------- cosmetics */

export type LudoCosmeticKind = 'dice' | 'piece' | 'effect' | 'board' | 'table' | 'roll' | 'entry';

/** A piece sprite keeps the player's colour: `{color}` is replaced on the client. */
const pieceSprite = (style: string) => `/games/pieces/${style}-{color}.png`;

const STARTER_COSMETICS: {
  slug: string;
  name: string;
  kind: LudoCosmeticKind;
  price: number;
  currency: 'diamond' | 'gold';
  art: Record<string, string>;
  sort_order: number;
}[] = [
  // ---- قطع اللعب (أحجار اللودو) -------------------------------------------
  // The free starter piece is the reference table's gold crown coin, drawn by the client.
  { slug: 'piece-classic', name: 'عملات ذهبية', kind: 'piece', price: 0, currency: 'diamond', sort_order: 1,
    art: { light: '#fff6cf', dark: '#9a6512', glow: '#ffd166', style: 'classic' } },
  { slug: 'piece-gold', name: 'قطع ذهبية', kind: 'piece', price: 5000, currency: 'gold', sort_order: 2,
    art: { light: '#fff6cf', dark: '#9a6512', glow: '#ffcf40', style: 'gold', sprite: pieceSprite('gold') } },
  { slug: 'piece-crystal', name: 'قطع كريستالية', kind: 'piece', price: 15000, currency: 'diamond', sort_order: 3,
    art: { light: '#ffffff', dark: '#4f9fd0', glow: '#a8ecff', style: 'crystal', sprite: pieceSprite('crystal') } },
  { slug: 'piece-flame', name: 'أحجار لهب', kind: 'piece', price: 35000, currency: 'diamond', sort_order: 4,
    art: { light: '#fff1d6', dark: '#ff6a00', glow: '#ffb347', style: 'flame', sprite: pieceSprite('flame') } },
  { slug: 'piece-royal', name: 'أحجار ملكية', kind: 'piece', price: 75000, currency: 'diamond', sort_order: 5,
    art: { light: '#f3e9ff', dark: '#8b3dff', glow: '#d0a6ff', style: 'royal', sprite: pieceSprite('royal') } },
  { slug: 'piece-rare', name: 'قطع نادرة', kind: 'piece', price: 200000, currency: 'diamond', sort_order: 6,
    art: { light: '#ffe9ff', dark: '#6d1b9c', glow: '#e07bff', style: 'rare', sprite: pieceSprite('rare') } },

  // ---- النرد --------------------------------------------------------------
  { slug: 'dice-classic', name: 'نرد كلاسيكي', kind: 'dice', price: 0, currency: 'diamond', sort_order: 7,
    art: { light: '#fffdf5', dark: '#c9a227', glow: '#ffd166', style: 'classic' } },
  { slug: 'dice-gold', name: 'نرد ذهبي', kind: 'dice', price: 8000, currency: 'gold', sort_order: 8,
    art: { light: '#fff3c4', dark: '#a4711a', glow: '#ffcf40', style: 'gold' } },
  { slug: 'dice-neon', name: 'نرد متحرك نيون', kind: 'dice', price: 10000, currency: 'diamond', sort_order: 9,
    art: { light: '#ffe6fb', dark: '#ff3ea5', glow: '#ff8ad8', style: 'neon' } },
  { slug: 'dice-royal', name: 'نرد ملكي', kind: 'dice', price: 30000, currency: 'diamond', sort_order: 10,
    art: { light: '#efe6ff', dark: '#7b3ff2', glow: '#b78bff', style: 'royal' } },
  { slug: 'dice-ruby', name: 'نرد ياقوت', kind: 'dice', price: 60000, currency: 'diamond', sort_order: 11,
    art: { light: '#ffe9e9', dark: '#d81e3f', glow: '#ff7b8f', style: 'ruby' } },
  { slug: 'dice-legendary', name: 'نرد أسطوري', kind: 'dice', price: 250000, currency: 'diamond', sort_order: 12,
    art: { light: '#3a1f66', dark: '#ffe27a', glow: '#ffd166', style: 'legendary' } },

  // ---- نرد الأحجار الكريمة (متجر النرد المتحرك) ----------------------------
  // The palette of each row paints its stone (light → dark) and the gold pips read
  // on top, so a new stone is a row here — no client change.
  { slug: 'dice-jade', name: 'نرد يشب أخضر', kind: 'dice', price: 12000, currency: 'diamond', sort_order: 13,
    art: { light: '#d9f7e4', dark: '#0f7a4a', glow: '#4ade80', style: 'gem' } },
  { slug: 'dice-lapis', name: 'نرد لازورد أزرق', kind: 'dice', price: 16000, currency: 'diamond', sort_order: 14,
    art: { light: '#cfe3ff', dark: '#1a3fa8', glow: '#6ea8ff', style: 'gem' } },
  { slug: 'dice-amber', name: 'نرد عنبر عسلي', kind: 'dice', price: 20000, currency: 'diamond', sort_order: 15,
    art: { light: '#ffe9b8', dark: '#b06b12', glow: '#ffb347', style: 'gem' } },
  { slug: 'dice-pearl', name: 'نرد لؤلؤي أبيض', kind: 'dice', price: 22000, currency: 'diamond', sort_order: 16,
    art: { light: '#ffffff', dark: '#c9c2d6', glow: '#ffe9f3', style: 'gem' } },
  { slug: 'dice-tiger', name: 'نرد عين النمر', kind: 'dice', price: 35000, currency: 'diamond', sort_order: 17,
    art: { light: '#ffe6a8', dark: '#6b3f12', glow: '#ffcf40', style: 'gem' } },
  { slug: 'dice-amethyst', name: 'نرد جمشت بنفسجي', kind: 'dice', price: 42000, currency: 'diamond', sort_order: 18,
    art: { light: '#e9d5ff', dark: '#4b1d8f', glow: '#b78bff', style: 'gem' } },
  { slug: 'dice-obsidian', name: 'نرد أوبسيديان أسود', kind: 'dice', price: 48000, currency: 'diamond', sort_order: 19,
    art: { light: '#5b5b6b', dark: '#0a0a12', glow: '#9aa6c8', style: 'gem' } },
  // «نرد الأسد الملكي»: a real gold lion face on every side, with a pulsing royal glow.
  { slug: 'dice-lion', name: 'نرد الأسد الملكي', kind: 'dice', price: 150000, currency: 'diamond', sort_order: 20,
    art: { light: '#3a2410', dark: '#0b0703', glow: '#ffcf40', style: 'lion', image: '/games/dice/lion-face.jpg' } },
  // «نرد التاج الأبيض»: white marble stone with a gold crown, standing still on the table.
  { slug: 'dice-crown', name: 'نرد التاج الأبيض', kind: 'dice', price: 95000, currency: 'diamond', sort_order: 21,
    art: { light: '#ffffff', dark: '#bcc7dd', glow: '#dfe9ff', style: 'crown', image: '/games/dice/crown-face.svg' } },

  // ---- تأثيرات الفوز ------------------------------------------------------
  { slug: 'effect-gold', name: 'انفجار ذهبي', kind: 'effect', price: 0, currency: 'diamond', sort_order: 13,
    art: { light: '#ffe9a8', dark: '#b07a12', glow: '#ffd166', style: 'gold' } },
  { slug: 'effect-fireworks', name: 'ألعاب نارية', kind: 'effect', price: 50000, currency: 'diamond', sort_order: 14,
    art: { light: '#d9f4ff', dark: '#2b7bd6', glow: '#7fe3ff', style: 'fireworks' } },
  { slug: 'effect-royal', name: 'تاج ملكي', kind: 'effect', price: 120000, currency: 'diamond', sort_order: 15,
    art: { light: '#fff2c0', dark: '#8b3dff', glow: '#ffe27a', style: 'royal' } },

  // ---- أغلفة لوحات اللعب ---------------------------------------------------
  { slug: 'board-velvet', name: 'غلاف مخملي بنفسجي', kind: 'board', price: 0, currency: 'diamond', sort_order: 16,
    art: { image: '/games/skins/board-velvet.jpg', glow: '#b98cff', style: 'velvet' } },
  { slug: 'board-gold', name: 'غلاف ذهبي فاخر', kind: 'board', price: 12000, currency: 'gold', sort_order: 17,
    art: { image: '/games/skins/board-gold.jpg', glow: '#ffd166', style: 'gold' } },
  { slug: 'board-marble', name: 'رخام أبيض وذهبي', kind: 'board', price: 25000, currency: 'diamond', sort_order: 18,
    art: { image: '/games/skins/board-marble.jpg', glow: '#f3e2b8', style: 'marble' } },
  { slug: 'board-onyx', name: 'أونكس أسود حصري', kind: 'board', price: 90000, currency: 'diamond', sort_order: 19,
    art: { image: '/games/skins/board-onyx.jpg', glow: '#ffc46a', style: 'onyx' } },

  // ---- خلفيات الطاولات ----------------------------------------------------
  { slug: 'table-velvet', name: 'مخمل بنفسجي فاخر', kind: 'table', price: 0, currency: 'diamond', sort_order: 20,
    art: { image: '/games/skins/table-velvet.jpg', glow: '#b98cff', style: 'velvet' } },
  { slug: 'table-gold', name: 'ذهبي ملكي', kind: 'table', price: 9000, currency: 'gold', sort_order: 21,
    art: { image: '/games/skins/table-gold.jpg', glow: '#ffd166', style: 'gold' } },
  { slug: 'table-marble', name: 'رخام أبيض وذهبي', kind: 'table', price: 20000, currency: 'diamond', sort_order: 22,
    art: { image: '/games/skins/table-marble.jpg', glow: '#f3e2b8', style: 'marble' } },
  { slug: 'table-crystal', name: 'كريستال', kind: 'table', price: 45000, currency: 'diamond', sort_order: 23,
    art: { image: '/games/skins/table-crystal.jpg', glow: '#9ad8ff', style: 'crystal' } },
  { slug: 'table-neon', name: 'نيون فاخر', kind: 'table', price: 70000, currency: 'diamond', sort_order: 24,
    art: { image: '/games/skins/table-neon.jpg', glow: '#ff5ec4', style: 'neon' } },
  { slug: 'table-onyx', name: 'أونكس أسود حصري', kind: 'table', price: 150000, currency: 'diamond', sort_order: 25,
    art: { image: '/games/skins/table-onyx.jpg', glow: '#ffc46a', style: 'onyx' } },

  // ---- تأثيرات رمي النرد ---------------------------------------------------
  { slug: 'roll-classic', name: 'رمية كلاسيكية', kind: 'roll', price: 0, currency: 'diamond', sort_order: 26,
    art: { glow: '#ffd166', style: 'classic' } },
  { slug: 'roll-spark', name: 'شرر ذهبي', kind: 'roll', price: 8000, currency: 'diamond', sort_order: 27,
    art: { glow: '#ffd166', style: 'spark' } },
  { slug: 'roll-flame', name: 'عاصفة لهب', kind: 'roll', price: 18000, currency: 'diamond', sort_order: 28,
    art: { glow: '#ff8a2b', style: 'flame' } },
  { slug: 'roll-galaxy', name: 'مجرة', kind: 'roll', price: 60000, currency: 'diamond', sort_order: 29,
    art: { glow: '#b98cff', style: 'galaxy' } },

  // ---- تأثيرات دخول القطع --------------------------------------------------
  { slug: 'entry-glow', name: 'دخول متوهج', kind: 'entry', price: 0, currency: 'diamond', sort_order: 30,
    art: { glow: '#ffffff', style: 'glow' } },
  { slug: 'entry-burst', name: 'انفجار دخول', kind: 'entry', price: 10000, currency: 'diamond', sort_order: 31,
    art: { glow: '#7fe3ff', style: 'burst' } },
  { slug: 'entry-crown', name: 'دخول ملكي', kind: 'entry', price: 35000, currency: 'diamond', sort_order: 32,
    art: { glow: '#ffe27a', style: 'crown' } },
];

/** Seeds the cosmetic catalogue once; an admin edit survives every restart. */
export async function ensureLudoCosmetics(): Promise<void> {
  for (const item of STARTER_COSMETICS) {
    await q(
      `INSERT INTO ludo_cosmetics (slug, name, kind, price, currency, art, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
       ON CONFLICT (slug) DO NOTHING`,
      [item.slug, item.name, item.kind, item.price, item.currency, JSON.stringify(item.art), item.sort_order]
    );
    // Rows seeded before the piece artwork existed get it added — an admin edit
    // (price, name, colours) is left untouched.
    if (item.art.sprite) {
      await q(
        `UPDATE ludo_cosmetics
            SET art = art || jsonb_build_object('sprite', $2::text)
          WHERE slug = $1 AND NOT (art ? 'sprite')`,
        [item.slug, item.art.sprite]
      );
    }
    // The free starter piece became the reference's gold coin: drop its old coloured
    // sprite, but only while it is still the seeded path (an admin upload stays).
    if (item.slug === 'piece-classic') {
      await q(
        `UPDATE ludo_cosmetics
            SET art = art - 'sprite'
          WHERE slug = 'piece-classic' AND art->>'sprite' = $1`,
        [pieceSprite('classic')]
      );
    }
  }
}

interface CosmeticRow {
  id: string;
  slug: string;
  name: string;
  kind: LudoCosmeticKind;
  price: number;
  currency: 'diamond' | 'gold';
  art: Record<string, string>;
  owned: boolean;
  equipped: boolean;
}

async function cosmeticList(userId: string): Promise<CosmeticRow[]> {
  const rows = await q<{
    id: string;
    slug: string;
    name: string;
    kind: LudoCosmeticKind;
    price: number;
    currency: 'diamond' | 'gold';
    art: Record<string, string>;
    owned: boolean | null;
    equipped: boolean | null;
  }>(
    `SELECT k.id, k.slug, k.name, k.kind, k.price, k.currency, k.art,
            (u.cosmetic_id IS NOT NULL) AS owned,
            COALESCE(u.equipped, false) AS equipped
       FROM ludo_cosmetics k
       LEFT JOIN user_ludo_cosmetics u ON u.cosmetic_id = k.id AND u.user_id = $1
      WHERE k.is_active
      ORDER BY k.sort_order ASC, k.created_at ASC`,
    [userId]
  );
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    kind: row.kind,
    price: Number(row.price),
    currency: row.currency === 'gold' ? 'gold' : 'diamond',
    art: row.art ?? {},
    owned: Boolean(row.owned),
    equipped: Boolean(row.equipped),
  }));
}

/** Dice/piece/win-effect artwork of every player's equipped cosmetics. */
type LudoSkinArt = Partial<Record<LudoCosmeticKind, Record<string, string>>>;

async function skinMap(userIds: string[]): Promise<Record<string, LudoSkinArt>> {
  if (!userIds.length) return {};
  const rows = await q<{ user_id: string; kind: LudoCosmeticKind; art: Record<string, string> }>(
    `SELECT u.user_id, k.kind, k.art
       FROM user_ludo_cosmetics u JOIN ludo_cosmetics k ON k.id = u.cosmetic_id
      WHERE u.user_id = ANY($1::uuid[]) AND u.equipped`,
    [userIds]
  );
  const map: Record<string, LudoSkinArt> = {};
  for (const row of rows) {
    map[row.user_id] = { ...(map[row.user_id] ?? {}), [row.kind]: row.art };
  }
  // A table looks finished even before the first purchase: any kind the member has
  // not equipped falls back to its free starter artwork.
  const defaults = await defaultSkinArts(['piece', 'dice', 'table', 'board']);
  for (const userId of userIds) {
    map[userId] = { ...defaults, ...(map[userId] ?? {}) };
  }
  return map;
}

/** The free starter artwork of each kind — the fallback for an unequipped player. */
async function defaultSkinArts(kinds: LudoCosmeticKind[]): Promise<LudoSkinArt> {
  const rows = await q<{ kind: LudoCosmeticKind; art: Record<string, string> }>(
    `SELECT DISTINCT ON (kind) kind, art
       FROM ludo_cosmetics
      WHERE is_active AND price = 0 AND kind = ANY($1::text[])
      ORDER BY kind, sort_order ASC`,
    [kinds]
  );
  const out: LudoSkinArt = {};
  for (const row of rows) out[row.kind] = row.art;
  return out;
}

export async function buyLudoCosmetic(userId: string, cosmeticId: string) {
  const result = await tx(async (c) => {
    const found = await c.query<{ id: string; slug: string; price: number; currency: string; is_active: boolean }>(
      'SELECT id, slug, price, currency, is_active FROM ludo_cosmetics WHERE id = $1',
      [cosmeticId]
    );
    const cosmetic = found.rows[0];
    if (!cosmetic || !cosmetic.is_active) throw new HttpError(404, 'العنصر غير موجود', 'cosmetic_not_found');
    const owned = await c.query('SELECT 1 FROM user_ludo_cosmetics WHERE user_id = $1 AND cosmetic_id = $2', [
      userId,
      cosmetic.id,
    ]);
    if (!owned.rowCount) {
      if (Number(cosmetic.price) > 0) {
        const charge = {
          userId,
          amount: -Number(cosmetic.price),
          type: 'ludo_cosmetic',
          refType: 'ludo_cosmetic',
          refId: cosmetic.id,
          meta: { slug: cosmetic.slug },
        };
        if (cosmetic.currency === 'gold') await moveGold(c, charge);
        else await moveCoins(c, charge);
      }
      await c.query(
        `INSERT INTO user_ludo_cosmetics (user_id, cosmetic_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [userId, cosmetic.id]
      );
    }
    return { owned: true as const, slug: cosmetic.slug, currency: cosmetic.currency === 'gold' ? 'gold' : 'diamond' };
  });
  return { ...result, diamonds: await coinBalance(userId), gold: await goldBalance(userId) };
}

export async function equipLudoCosmetic(userId: string, cosmeticId: string) {
  const cosmetic = await one<{ id: string; kind: string }>('SELECT id, kind FROM ludo_cosmetics WHERE id = $1', [
    cosmeticId,
  ]);
  if (!cosmetic) throw new HttpError(404, 'العنصر غير موجود', 'cosmetic_not_found');
  const owned = await one('SELECT 1 FROM user_ludo_cosmetics WHERE user_id = $1 AND cosmetic_id = $2', [
    userId,
    cosmetic.id,
  ]);
  if (!owned) throw new HttpError(403, 'لم تشترِ هذا العنصر بعد', 'cosmetic_not_owned');
  await q(
    `UPDATE user_ludo_cosmetics u
        SET equipped = (u.cosmetic_id = $2)
       FROM ludo_cosmetics k
      WHERE k.id = u.cosmetic_id AND k.kind = $3 AND u.user_id = $1`,
    [userId, cosmetic.id, cosmetic.kind]
  );
  return { equipped: true, cosmeticId: cosmetic.id };
}

/* ------------------------------------------------------------------- lobby */

export async function ludoLobby(userId: string) {
  const settings = await getLudoSettings();
  const active = await activeMatchFor(userId);
  const [gold, diamonds, stats, history, leaderboard, openRooms, cosmetics, live] = await Promise.all([
    goldBalance(userId),
    coinBalance(userId),
    one<{ played: string; wins: string }>(
      `SELECT count(*)::text AS played,
              count(*) FILTER (WHERE m.winner_id = $1)::text AS wins
         FROM ludo_players p JOIN ludo_matches m ON m.id = p.match_id
        WHERE p.user_id = $1 AND m.status = 'finished' AND p.result IS NOT NULL`,
      [userId]
    ),
    q<{
      id: string;
      status: string;
      entry_fee: number;
      prize: number;
      winner_id: string | null;
      ended_at: string | null;
      max_players: number;
    }>(
      `SELECT m.id, m.status, m.entry_fee, m.prize, m.winner_id, m.ended_at, m.max_players
         FROM ludo_matches m JOIN ludo_players p ON p.match_id = m.id AND p.user_id = $1
        WHERE m.status = 'finished'
        ORDER BY m.ended_at DESC NULLS LAST
        LIMIT 8`,
      [userId]
    ),
    q<{ user_id: string; display_name: string | null; avatar_url: string | null; wins: string; played: string }>(
      `SELECT m.winner_id AS user_id, u.display_name, u.avatar_url,
              count(*)::text AS wins,
              (SELECT count(*)::text FROM ludo_players gp WHERE gp.user_id = m.winner_id) AS played
         FROM ludo_matches m JOIN users u ON u.id = m.winner_id
        WHERE m.status = 'finished' AND m.winner_id IS NOT NULL AND u.is_bot = false
        GROUP BY m.winner_id, u.display_name, u.avatar_url
        ORDER BY count(*) DESC
        LIMIT 10`
    ),
    q<{
      id: string;
      entry_fee: number;
      max_players: number;
      host_name: string | null;
      host_avatar: string | null;
      players: string;
    }>(
      `SELECT m.id, m.entry_fee, m.max_players,
              u.display_name AS host_name, u.avatar_url AS host_avatar,
              (SELECT count(*)::text FROM ludo_players lp WHERE lp.match_id = m.id) AS players
         FROM ludo_matches m JOIN users u ON u.id = m.host_id
        WHERE m.status = 'waiting' AND m.mode = 'public'
          AND NOT EXISTS (SELECT 1 FROM ludo_players lp WHERE lp.match_id = m.id AND lp.user_id = $1)
        ORDER BY m.created_at DESC
        LIMIT 12`,
      [userId]
    ),
    cosmeticList(userId),
    one<{ live: string }>(
      `SELECT count(DISTINCT lp.user_id)::text AS live
         FROM ludo_players lp JOIN ludo_matches m ON m.id = lp.match_id
        WHERE m.status IN ('waiting', 'playing')`
    ),
  ]);

  const played = Number(stats?.played ?? 0);
  const wins = Number(stats?.wins ?? 0);
  return {
    settings,
    gold,
    diamonds,
    online: Math.max(Number(live?.live ?? 0), 0),
    appOnline: onlineUserIds().length,
    stats: { played, wins, losses: Math.max(0, played - wins) },
    active: active
      ? {
          matchId: active.id,
          status: active.status,
          mode: active.mode,
          code: active.code,
          fee: Number(active.entry_fee),
          maxPlayers: Number(active.max_players),
        }
      : null,
    history: history.map((row) => ({
      id: row.id,
      entryFee: Number(row.entry_fee),
      prize: Number(row.prize),
      won: row.winner_id === userId,
      players: Number(row.max_players),
      endedAt: row.ended_at,
    })),
    leaderboard: leaderboard.map((row, index) => ({
      rank: index + 1,
      userId: row.user_id,
      displayName: row.display_name || 'لاعب',
      avatarUrl: row.avatar_url,
      wins: Number(row.wins),
      played: Number(row.played),
    })),
    openRooms: openRooms.map((row) => ({
      id: row.id,
      entryFee: Number(row.entry_fee),
      maxPlayers: Number(row.max_players),
      players: Number(row.players),
      hostName: row.host_name || 'لاعب',
      hostAvatar: row.host_avatar,
    })),
    shop: { cosmetics, diamonds, gold },
    board: BOARD,
  };
}

/* ---------------------------------------------------------------- matchmaking */

/** Charges every player and starts the round. Must run inside a transaction. */
async function startMatchTx(c: PoolClient, match: MatchRow) {
  const players = await matchPlayers(match.id, c);
  if (players.length < Number(match.max_players)) return null;
  const settings = await getLudoSettings();
  const seats = seatsOf(players);
  const state = freshState(seats);

  for (const player of players) {
    if (Number(match.entry_fee) > 0) {
      await moveGold(c, {
        userId: player.user_id,
        amount: -Number(match.entry_fee),
        type: 'ludo_entry',
        refType: 'ludo_match',
        refId: match.id,
        meta: { fee: match.entry_fee, players: players.length },
      });
      await c.query('UPDATE ludo_players SET paid = $2 WHERE match_id = $1 AND user_id = $3', [
        match.id,
        match.entry_fee,
        player.user_id,
      ]);
    }
  }

  const pot = Number(match.entry_fee) * players.length;
  const appCut = Math.floor((pot * settings.appPercent) / 100);
  const prize = pot - appCut;
  const first = players.find((player) => player.seat === 0) ?? players[0];
  await c.query(
    `UPDATE ludo_matches
        SET status = 'playing', pot = $2, app_cut = $3, prize = $4, state = $5::jsonb,
            turn_user_id = $6, started_at = now(),
            turn_deadline = now() + ($7 || ' seconds')::interval
      WHERE id = $1`,
    [match.id, pot, appCut, prize, JSON.stringify(state), first.user_id, settings.turnSeconds]
  );
  return { players: players.map((player) => player.user_id), state, turnUserId: first.user_id };
}

async function joinMatchTx(c: PoolClient, match: MatchRow, userId: string) {
  const players = await matchPlayers(match.id, c);
  if (players.length >= Number(match.max_players)) throw new HttpError(409, 'الغرفة مكتملة', 'room_full');
  if (players.some((player) => player.user_id === userId)) {
    return {
      matchId: match.id,
      status: match.status,
      mode: match.mode,
      code: match.code,
      players: players.map((player) => player.user_id),
    };
  }
  if (Number(match.entry_fee) > 0) {
    const wallet = await c.query<{ gold: number }>('SELECT COALESCE(gold, 0) AS gold FROM wallets WHERE user_id = $1', [
      userId,
    ]);
    if (Number(wallet.rows[0]?.gold ?? 0) < Number(match.entry_fee)) {
      throw new HttpError(402, 'رصيد الذهب لا يكفي لرسوم الدخول', 'insufficient_gold');
    }
  }
  const taken = new Set(players.map((player) => player.seat));
  const seat = [0, 1, 2, 3].find((value) => !taken.has(value)) ?? players.length;
  await c.query(
    `INSERT INTO ludo_players (match_id, user_id, color, seat) VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING`,
    [match.id, userId, colorForSeat(seat), seat]
  );
  // A member can only be in one table: joining one leaves the search queue.
  await c.query('DELETE FROM ludo_queue WHERE user_id = $1', [userId]);
  const started = await startMatchTx(c, match);
  return {
    matchId: match.id,
    status: started ? ('playing' as const) : ('waiting' as const),
    mode: match.mode,
    code: match.code,
    players: started?.players ?? [...players.map((player) => player.user_id), userId],
  };
}

/**
 * Matchmaking: seats the longest-waiting real members of one bucket in a fresh
 * public table and starts it. The queue rows are locked here, so a second pass can
 * never seat the same member twice, and a table that fails to start rolls the whole
 * transaction back — the members keep their place in the queue.
 */
export async function startQueuedMatch(
  maxPlayers: number,
  fee: number,
  ttlSeconds = 20
): Promise<{ matchId: string; players: string[]; status: 'waiting' | 'playing' } | null> {
  const outcome = await tx(async (c) => {
    const waiting = await c.query<{ user_id: string }>(
      `SELECT q.user_id FROM ludo_queue q
         JOIN users u ON u.id = q.user_id
        WHERE q.max_players = $1 AND q.entry_fee = $2
          AND u.is_bot = false
          AND q.last_seen_at > now() - ($3 || ' seconds')::interval
          AND COALESCE((SELECT w.gold FROM wallets w WHERE w.user_id = q.user_id), 0) >= q.entry_fee
          AND NOT EXISTS (
            SELECT 1 FROM ludo_players p JOIN ludo_matches m ON m.id = p.match_id
             WHERE p.user_id = q.user_id AND m.status IN ('waiting', 'playing'))
        ORDER BY q.joined_at ASC
        LIMIT $1
        FOR UPDATE OF q SKIP LOCKED`,
      [maxPlayers, fee, ttlSeconds]
    );
    if (waiting.rows.length < maxPlayers) return null;
    const userIds = waiting.rows.map((row) => row.user_id);
    await c.query('DELETE FROM ludo_queue WHERE user_id = ANY($1::uuid[])', [userIds]);
    const created = await c.query<MatchRow>(
      `INSERT INTO ludo_matches (mode, host_id, max_players, entry_fee) VALUES ('public', $1, $2, $3) RETURNING *`,
      [userIds[0], maxPlayers, fee]
    );
    const match = created.rows[0];
    for (let seat = 0; seat < userIds.length; seat += 1) {
      await c.query(
        `INSERT INTO ludo_players (match_id, user_id, color, seat) VALUES ($1, $2, $3, $4)`,
        [match.id, userIds[seat], colorForSeat(seat), seat]
      );
    }
    const started = await startMatchTx(c, match);
    return { matchId: match.id, players: userIds, status: started ? ('playing' as const) : ('waiting' as const) };
  });
  if (!outcome) return null;
  emitUpdate(outcome.players, { id: outcome.matchId, status: outcome.status }, null);
  return outcome;
}

/**
 * «تعبئة المقاعد»: a free table whose searchers have waited long enough starts with
 * the computer accounts in the empty seats, so one member can always play a full
 * 2- or 4-seat round. Only free tables are filled — a bot has no wallet, so no gold
 * ever moves — and the seated members are returned so they get `ludo:matched`.
 */
export async function startBotFilledMatch(
  maxPlayers: number,
  waitedSeconds: number,
  ttlSeconds = 20
): Promise<{ matchId: string; players: string[]; status: 'waiting' | 'playing' } | null> {
  const bots = await ensureLudoBots();
  const outcome = await tx(async (c) => {
    const waiting = await c.query<{ user_id: string }>(
      `SELECT q.user_id FROM ludo_queue q
         JOIN users u ON u.id = q.user_id
        WHERE q.max_players = $1 AND q.entry_fee = 0
          AND u.is_bot = false
          AND q.last_seen_at > now() - ($2 || ' seconds')::interval
          AND q.joined_at <= now() - ($3 || ' seconds')::interval
          AND NOT EXISTS (
            SELECT 1 FROM ludo_players p JOIN ludo_matches m ON m.id = p.match_id
             WHERE p.user_id = q.user_id AND m.status IN ('waiting', 'playing'))
        ORDER BY q.joined_at ASC
        LIMIT $1
        FOR UPDATE OF q SKIP LOCKED`,
      [maxPlayers, ttlSeconds, waitedSeconds]
    );
    if (!waiting.rows.length) return null;
    const userIds = waiting.rows.map((row) => row.user_id);
    await c.query('DELETE FROM ludo_queue WHERE user_id = ANY($1::uuid[])', [userIds]);
    const created = await c.query<MatchRow>(
      `INSERT INTO ludo_matches (mode, host_id, max_players, entry_fee) VALUES ('public', $1, $2, 0) RETURNING *`,
      [userIds[0], maxPlayers]
    );
    const match = created.rows[0];
    for (let seat = 0; seat < maxPlayers; seat += 1) {
      const userId =
        seat < userIds.length ? userIds[seat] : bots[(seat - userIds.length) % bots.length];
      await c.query(
        `INSERT INTO ludo_players (match_id, user_id, color, seat) VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [match.id, userId, colorForSeat(seat), seat]
      );
    }
    const started = await startMatchTx(c, match);
    return {
      matchId: match.id,
      players: userIds,
      status: started ? ('playing' as const) : ('waiting' as const),
    };
  });
  if (!outcome) return null;
  emitUpdate(outcome.players, { id: outcome.matchId, status: outcome.status }, null);
  return outcome;
}

export async function createLudoRoom(
  userId: string,
  input: { mode?: string; maxPlayers?: unknown; fee?: unknown }
) {
  const settings = await assertPlayable(userId);
  const active = await activeMatchFor(userId);
  if (active) return { matchId: active.id, status: active.status, mode: active.mode, code: active.code };
  const mode = input.mode === 'private' ? 'private' : 'public';
  const maxPlayers = clampPlayers(input.maxPlayers);
  const fee = clampFee(settings, input.fee);
  await assertCanAfford(userId, fee);
  const code = await newCode();

  const created = await tx(async (c) => {
    const match = await c.query<MatchRow>(
      `INSERT INTO ludo_matches (mode, host_id, max_players, entry_fee, code)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [mode, userId, maxPlayers, fee, mode === 'private' ? code : null]
    );
    await c.query(
      `INSERT INTO ludo_players (match_id, user_id, color, seat) VALUES ($1, $2, $3, 0)`,
      [match.rows[0].id, userId, colorForSeat(0)]
    );
    await c.query('DELETE FROM ludo_queue WHERE user_id = $1', [userId]);
    return match.rows[0];
  });
  return {
    matchId: created.id,
    status: 'waiting' as const,
    mode,
    code: created.code,
    maxPlayers,
    fee,
  };
}

/** Quick match: joins the oldest public room with the same setup, or opens one. */
export async function quickLudoMatch(userId: string, input: { maxPlayers?: unknown; fee?: unknown }) {
  const settings = await assertPlayable(userId);
  const active = await activeMatchFor(userId);
  if (active) return { matchId: active.id, status: active.status, mode: active.mode, code: active.code };
  const maxPlayers = clampPlayers(input.maxPlayers);
  const fee = clampFee(settings, input.fee);
  await assertCanAfford(userId, fee);

  const outcome = await tx(async (c) => {
    const waiting = await c.query<MatchRow>(
      `SELECT m.* FROM ludo_matches m
        WHERE m.status = 'waiting' AND m.mode = 'public'
          AND m.max_players = $1 AND m.entry_fee = $2
          AND (SELECT count(*) FROM ludo_players lp WHERE lp.match_id = m.id) < m.max_players
          AND NOT EXISTS (SELECT 1 FROM ludo_players lp WHERE lp.match_id = m.id AND lp.user_id = $3)
        ORDER BY m.created_at ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED`,
      [maxPlayers, fee, userId]
    );
    if (waiting.rowCount) return joinMatchTx(c, waiting.rows[0], userId);
    const created = await c.query<MatchRow>(
      `INSERT INTO ludo_matches (mode, host_id, max_players, entry_fee) VALUES ('public', $1, $2, $3) RETURNING *`,
      [userId, maxPlayers, fee]
    );
    await c.query(`INSERT INTO ludo_players (match_id, user_id, color, seat) VALUES ($1, $2, $3, 0)`, [
      created.rows[0].id,
      userId,
      colorForSeat(0),
    ]);
    return { matchId: created.rows[0].id, status: 'waiting' as const, mode: 'public', code: null, players: [userId] };
  });

  emitUpdate(outcome.players ?? [], { id: outcome.matchId, status: outcome.status }, null);
  return outcome;
}

export async function joinLudoByCode(userId: string, rawCode: string) {
  await assertPlayable(userId);
  const code = String(rawCode || '').trim();
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'كود الغرفة غير صحيح', 'invalid_code');
  const active = await activeMatchFor(userId);
  if (active) return { matchId: active.id, status: active.status, mode: active.mode, code: active.code };

  const outcome = await tx(async (c) => {
    const found = await c.query<MatchRow>(
      `SELECT * FROM ludo_matches WHERE code = $1 AND status = 'waiting' FOR UPDATE`,
      [code]
    );
    if (!found.rowCount) throw new HttpError(404, 'الغرفة غير موجودة أو انتهت', 'room_not_found');
    return joinMatchTx(c, found.rows[0], userId);
  });
  emitUpdate(outcome.players ?? [], { id: outcome.matchId, status: outcome.status }, null);
  return outcome;
}

export async function joinLudoRoom(userId: string, matchId: string) {
  await assertPlayable(userId);
  const active = await activeMatchFor(userId);
  if (active) return { matchId: active.id, status: active.status, mode: active.mode, code: active.code };
  const outcome = await tx(async (c) => {
    const found = await c.query<MatchRow>('SELECT * FROM ludo_matches WHERE id = $1 FOR UPDATE', [matchId]);
    const match = found.rows[0];
    if (!match || match.status !== 'waiting') throw new HttpError(404, 'الغرفة غير متاحة', 'room_not_found');
    return joinMatchTx(c, match, userId);
  });
  emitUpdate(outcome.players ?? [], { id: outcome.matchId, status: outcome.status }, null);
  return outcome;
}

/* --------------------------------------------------------------- match detail */

export async function ludoMatchDetail(matchId: string, userId: string) {
  const match = await one<MatchRow>('SELECT * FROM ludo_matches WHERE id = $1', [matchId]);
  if (!match) throw new HttpError(404, 'المباراة غير موجودة', 'match_not_found');
  const players = await matchPlayers(matchId);
  const me = players.find((player) => player.user_id === userId);
  if (!me) throw new HttpError(403, 'أنت لست لاعباً في هذه المباراة', 'not_a_player');
  const [messages, skins, gold, diamonds, settings, royalTiers] = await Promise.all([
    q<{ id: string; user_id: string; kind: string; body: string; created_at: string }>(
      `SELECT id, user_id, kind, body, created_at FROM ludo_messages
        WHERE match_id = $1 ORDER BY created_at ASC LIMIT 60`,
      [matchId]
    ),
    skinMap(players.map((player) => player.user_id)),
    goldBalance(userId),
    coinBalance(userId),
    getLudoSettings(),
    royalTierForUsers(players.map((player) => player.user_id)),
  ]);
  return {
    match: {
      id: match.id,
      mode: match.mode,
      code: match.code,
      status: match.status,
      maxPlayers: Number(match.max_players),
      entryFee: Number(match.entry_fee),
      pot: Number(match.pot),
      appCut: Number(match.app_cut),
      prize: Number(match.prize),
      winnerId: match.winner_id,
      turnUserId: match.turn_user_id,
      turnDeadline: match.turn_deadline,
      turnSeconds: settings.turnSeconds,
      rerollCost: settings.rerollCost,
      rerollSpent: await rerollSpent(matchId, userId),
      rerollCap: settings.rerollCost * LUDO_REROLL_MATCH_LIMIT,
      /** The server's clock, so the table's countdown never runs on the device's own time. */
      serverNow: Date.now(),
      state: match.state,
      startedAt: match.started_at,
      endedAt: match.ended_at,
    },
    players: players.map((player) => ({
      userId: player.user_id,
      displayName: player.display_name || 'لاعب',
      avatarUrl: player.avatar_url,
      color: player.color,
      seat: Number(player.seat),
      piecesHome: Number(player.pieces_home),
      result: player.result,
      isBot: Boolean(player.is_bot),
      isHost: player.user_id === match.host_id,
      skin: skins[player.user_id] ?? {},
      /** The crown tier the player wears (0 = ROYAL 0 — no crown). */
      royalTier: royalTiers.get(player.user_id) ?? 0,
    })),
    myColor: me.color,
    messages: messages.map((row) => ({
      id: row.id,
      userId: row.user_id,
      kind: row.kind,
      body: row.body,
      createdAt: row.created_at,
    })),
    gold,
    diamonds,
    board: BOARD,
  };
}

/* ------------------------------------------------------------------- play */

async function bumpTurn(
  c: PoolClient,
  matchId: string,
  state: LudoState,
  turnUserId: string,
  turnSeconds: number
) {
  await c.query(
    `UPDATE ludo_matches
        SET state = $2::jsonb, turn_user_id = $3, last_action_at = now(),
            turn_deadline = now() + ($4 || ' seconds')::interval
      WHERE id = $1`,
    [matchId, JSON.stringify(state), turnUserId, turnSeconds]
  );
}

/** Roll: only the player on turn, and only while the turn still has a throw in it. */
export async function rollLudoDice(userId: string, matchId: string) {
  const settings = await getLudoSettings();
  const outcome = await tx(async (c) => {
    const found = await c.query<MatchRow>('SELECT * FROM ludo_matches WHERE id = $1 FOR UPDATE', [matchId]);
    const match = found.rows[0];
    if (!match) throw new HttpError(404, 'المباراة غير موجودة', 'match_not_found');
    if (match.status !== 'playing') throw new HttpError(409, 'المباراة لم تبدأ بعد', 'match_not_playing');
    if (match.turn_user_id !== userId) throw new HttpError(409, 'ليس دورك الآن', 'not_your_turn');
    const state = match.state as LudoState;
    if (!canThrow(state)) throw new HttpError(409, 'حرّك حجرك أولاً', 'move_pending');

    const players = await matchPlayers(matchId, c);
    const seats = seatsOf(players);
    const dice = randomInt(1, 7);
    state.v += 1;
    state.dice = dice;
    // The throw joins the numbers still in hand: the player spends whichever he likes.
    state.pending = [...pendingValues(state), dice];
    state.sixes = dice === 6 ? state.sixes + 1 : 0;
    state.rolls = (state.rolls ?? 0) + 1;
    state.rollBy = state.turn;

    const moves = pendingMoves(state, state.turn);

    // 666: three sixes in a row forfeit the turn — it passes to the next player at once.
    if (state.sixes >= 3) {
      state.dice = null;
      state.pending = [];
      state.sixes = 0;
      state.turn = nextColor(state, seats);
      state.v += 1;
      const turnUserId = players.find((player) => player.color === state.turn)?.user_id ?? userId;
      await bumpTurn(c, matchId, state, turnUserId, settings.turnSeconds);
      return {
        players: players.map((player) => player.user_id),
        state,
        turnUserId,
        passed: true,
        reason: 'six_out' as const,
        dice,
        moves: [] as number[],
      };
    }

    // Nothing in hand can move anything and no extra throw is left: the turn passes.
    const passed = moves.length === 0 && dice !== 6;
    if (passed) {
      state.dice = null;
      state.pending = [];
      state.sixes = 0;
      state.turn = nextColor(state, seats);
      state.v += 1;
    }
    const turnUserId = passed
      ? players.find((player) => player.color === state.turn)?.user_id ?? userId
      : userId;
    await bumpTurn(c, matchId, state, turnUserId, settings.turnSeconds);
    return {
      players: players.map((player) => player.user_id),
      state,
      turnUserId,
      passed,
      reason: (passed ? 'no_moves' : null) as 'no_moves' | null,
      dice,
      moves: passed ? [] : moves,
    };
  });

  emitUpdate(outcome.players, { id: matchId, status: 'playing', turnUserId: outcome.turnUserId }, outcome.state);
  return {
    state: outcome.state,
    turnUserId: outcome.turnUserId,
    passed: outcome.passed,
    reason: outcome.reason,
    dice: outcome.dice,
    moves: outcome.moves,
  };
}

/** A paid re-roll costs this many diamonds, charged through the normal wallet ledger. */
export const LUDO_REROLL_COST = 2;

/** Paid re-rolls one player gets in a single match before the button locks. */
export const LUDO_REROLL_MATCH_LIMIT = 3;

/** Diamond budget of those re-rolls (the ledger keeps the diamonds spent). */
export const LUDO_REROLL_MATCH_CAP = LUDO_REROLL_COST * LUDO_REROLL_MATCH_LIMIT;

/** How much this player already spent on re-rolls in this match (read from the ledger). */
async function rerollSpent(matchId: string, userId: string): Promise<number> {
  const row = await one<{ spent: string }>(
    `SELECT COALESCE(SUM(-amount), 0)::text AS spent FROM transactions
      WHERE user_id = $1 AND type = 'ludo_reroll' AND meta->>'matchId' = $2
        AND COALESCE(meta->>'kind', '') <> 'six_out'`,
    [userId, matchId]
  );
  return Number(row?.spent ?? 0);
}

/**
 * Paid re-roll: the player keeps the turn but swaps the dice they just threw for a
 * fresh server throw. The charge and the new board commit in the same transaction, so
 * a refused or failed re-roll never costs a diamond.
 */
export async function rerollLudoDice(userId: string, matchId: string) {
  const settings = await getLudoSettings();
  const outcome = await tx(async (c) => {
    const found = await c.query<MatchRow>('SELECT * FROM ludo_matches WHERE id = $1 FOR UPDATE', [matchId]);
    const match = found.rows[0];
    if (!match) throw new HttpError(404, 'المباراة غير موجودة', 'match_not_found');
    if (match.status !== 'playing') throw new HttpError(409, 'المباراة لم تبدأ بعد', 'match_not_playing');
    if (match.turn_user_id !== userId) throw new HttpError(409, 'ليس دورك الآن', 'not_your_turn');
    const state = match.state as LudoState;
    if (!pendingValues(state).length) throw new HttpError(409, 'ارمِ النرد أولاً', 'roll_first');

    const cost = settings.rerollCost;
    const cap = cost * LUDO_REROLL_MATCH_LIMIT;
    const spent = await rerollSpent(matchId, userId);
    if (cost > 0 && spent + cost > cap) {
      throw new HttpError(
        403,
        `انتهى حد إعادة الرمي في هذه المباراة (${LUDO_REROLL_MATCH_LIMIT} مرات فقط)`,
        'reroll_limit'
      );
    }

    if (cost > 0) {
      try {
        await moveCoins(c, {
          userId,
          amount: -cost,
          type: 'ludo_reroll',
          refType: 'ludo_match',
          refId: randomUUID(),
          meta: { matchId, cost },
        });
      } catch (error) {
        if ((error as HttpError).status === 402) {
          throw new HttpError(402, `تحتاج ${cost} جواهر لإعادة الرمي`, 'insufficient_diamonds', {
            balance: await coinBalance(userId),
            required: cost,
          });
        }
        throw error;
      }
    }

    const players = await matchPlayers(matchId, c);
    const seats = seatsOf(players);
    const dice = randomInt(1, 7);
    state.v += 1;
    state.dice = dice;
    // The paid re-roll swaps the newest number in hand for a fresh throw.
    const kept = pendingValues(state);
    kept[kept.length - 1] = dice;
    state.pending = kept;
    state.sixes = dice === 6 ? state.sixes + 1 : 0;
    state.rolls = (state.rolls ?? 0) + 1;
    state.rollBy = state.turn;

    const moves = pendingMoves(state, state.turn);
    // A re-roll that lands on a third six forfeits the turn like any other 666.
    if (state.sixes >= 3) {
      state.dice = null;
      state.pending = [];
      state.sixes = 0;
      state.turn = nextColor(state, seats);
      state.v += 1;
      const turnUserId = players.find((player) => player.color === state.turn)?.user_id ?? userId;
      await bumpTurn(c, matchId, state, turnUserId, settings.turnSeconds);
      return {
        players: players.map((player) => player.user_id),
        state,
        turnUserId,
        passed: true,
        reason: 'six_out' as const,
        dice,
        moves: [] as number[],
      };
    }
    const passed = moves.length === 0 && dice !== 6;
    if (passed) {
      state.dice = null;
      state.pending = [];
      state.sixes = 0;
      state.turn = nextColor(state, seats);
      state.v += 1;
    }
    const turnUserId = passed
      ? players.find((player) => player.color === state.turn)?.user_id ?? userId
      : userId;
    await bumpTurn(c, matchId, state, turnUserId, settings.turnSeconds);
    return {
      players: players.map((player) => player.user_id),
      state,
      turnUserId,
      passed,
      reason: (passed ? 'no_moves' : null) as 'no_moves' | null,
      dice,
      moves: passed ? [] : moves,
    };
  });

  emitUpdate(outcome.players, { id: matchId, status: 'playing', turnUserId: outcome.turnUserId }, outcome.state);
  return {
    state: outcome.state,
    turnUserId: outcome.turnUserId,
    passed: outcome.passed,
    reason: outcome.reason,
    dice: outcome.dice,
    moves: outcome.moves,
    diamonds: await coinBalance(userId),
    rerollSpent: await rerollSpent(matchId, userId),
    rerollCap: settings.rerollCost * LUDO_REROLL_MATCH_LIMIT,
  };
}

async function settleMatch(
  c: PoolClient,
  match: MatchRow,
  winnerId: string | null,
  reason: string,
  results: Record<string, 'win' | 'loss' | 'left'>
) {
  const players = await matchPlayers(match.id, c);
  const state = match.state as LudoState;
  for (const player of players) {
    const result = results[player.user_id] ?? (winnerId === player.user_id ? 'win' : 'loss');
    const home = state.pieces?.[player.color]?.filter((pos) => pos === HOME_STEP).length ?? 0;
    await c.query(
      'UPDATE ludo_players SET result = $2, pieces_home = $3 WHERE match_id = $1 AND user_id = $4',
      [match.id, result, home, player.user_id]
    );
  }
  if (winnerId && Number(match.prize) > 0) {
    await moveGold(c, {
      userId: winnerId,
      amount: Number(match.prize),
      type: 'ludo_prize',
      refType: 'ludo_match',
      refId: match.id,
      meta: { reason, pot: match.pot, appCut: match.app_cut },
    });
  } else if (!winnerId && Number(match.entry_fee) > 0) {
    for (const player of players) {
      if (Number(player.paid) > 0) {
        await moveGold(c, {
          userId: player.user_id,
          amount: Number(player.paid),
          type: 'ludo_refund',
          refType: 'ludo_match',
          refId: match.id,
          meta: { reason },
        });
      }
    }
  }
  await c.query(
    `UPDATE ludo_matches SET status = 'finished', winner_id = $2, ended_at = now(), turn_deadline = NULL
      WHERE id = $1`,
    [match.id, winnerId]
  );
  return { prize: winnerId ? Number(match.prize) : 0, refunded: !winnerId };
}

async function afterMatch(playerIds: string[], matchId: string, winnerId: string | null, prize: number) {
  const match = await one<MatchRow>('SELECT * FROM ludo_matches WHERE id = $1', [matchId]);
  if (!match) return;
  for (const userId of playerIds) {
    const won = winnerId === userId;
    await notify(
      userId,
      won ? 'game_win' : 'game_play',
      won ? 'فوز في TON LUDO GOLD 🏆' : 'انتهت مباراة TON LUDO GOLD',
      won ? `فزت بالمباراة وحصلت على ${prize} ذهب.` : 'حظاً أوفر في المباراة القادمة!',
      { matchId, won }
    ).catch(() => undefined);
    // Per-game progression (level, missions, achievements). The match id is the
    // reference, so a replayed finish can never award the same round twice, and a
    // failure here can never break the match.
    void awardGameProgress(
      userId,
      'ludo',
      won ? 'game_win' : 'game_play',
      matchId,
      won ? GAME_WIN_XP : GAME_PLAY_XP
    ).catch(() => undefined);
  }
}

/** Move: the player spends one of the numbers he threw on the piece he chooses. */
export async function moveLudoPiece(userId: string, matchId: string, piece: number, value?: number) {
  const settings = await getLudoSettings();
  const outcome = await tx(async (c) => {
    const found = await c.query<MatchRow>('SELECT * FROM ludo_matches WHERE id = $1 FOR UPDATE', [matchId]);
    const match = found.rows[0];
    if (!match) throw new HttpError(404, 'المباراة غير موجودة', 'match_not_found');
    if (match.status !== 'playing') throw new HttpError(409, 'المباراة لم تبدأ بعد', 'match_not_playing');
    if (match.turn_user_id !== userId) throw new HttpError(409, 'ليس دورك الآن', 'not_your_turn');
    const state = match.state as LudoState;
    const pending = pendingValues(state);
    if (!pending.length) throw new HttpError(409, 'ارمِ النرد أولاً', 'roll_first');
    const color = state.turn;
    // The player picks which of the numbers he threw this piece walks with.
    const usable = pending.filter((candidate) => legalMoves(state, color, candidate).includes(piece));
    if (!usable.length) throw new HttpError(409, 'هذه الحركة غير مسموحة', 'illegal_move');
    const requested = Math.trunc(Number(value));
    // A number the player did not throw is refused, never silently swapped for another.
    const dice = Number.isFinite(requested) ? requested : usable[0];
    if (!usable.includes(dice)) throw new HttpError(409, 'هذه الحركة غير مسموحة', 'illegal_move');

    const players = await matchPlayers(matchId, c);
    const seats = seatsOf(players);
    const from = state.pieces[color][piece];
    const { to, captured } = applyMove(state, color, piece, dice);
    state.last = { color, piece, from, to, dice, captured };
    state.v += 1;

    // The spent number leaves the hand; a number that can move nothing leaves it too,
    // so a turn can never stick on a value no piece can use.
    const left = pending.slice();
    left.splice(left.indexOf(dice), 1);
    state.pending = left.filter((candidate) => legalMoves(state, color, candidate).length > 0);

    const finishedPiece = to === HOME_STEP;
    const won = state.pieces[color].every((pos) => pos === HOME_STEP);
    if (won && !state.finished.includes(color)) state.finished.push(color);
    // A capture or a piece reaching home still earns another throw; otherwise the turn
    // ends once every number he threw has been spent.
    const extraTurn = !won && (state.pending.length > 0 || captured.length > 0 || finishedPiece);

    if (won) {
      state.dice = null;
      state.pending = [];
    } else if (extraTurn) {
      if (!state.pending.length) state.dice = null;
    } else {
      state.dice = null;
      state.pending = [];
      state.sixes = 0;
      state.turn = nextColor(state, seats);
    }

    const turnUserId = won
      ? userId
      : players.find((player) => player.color === state.turn)?.user_id ?? userId;

    if (won) {
      const winnerId = players.find((player) => player.color === color)?.user_id ?? userId;
      const results: Record<string, 'win' | 'loss'> = {};
      for (const player of players) results[player.user_id] = player.user_id === winnerId ? 'win' : 'loss';
      state.turn = color;
      const settled = await settleMatch(c, match, winnerId, 'finished', results);
      return {
        players: players.map((player) => player.user_id),
        state,
        turnUserId,
        winnerId,
        finished: true,
        prize: settled.prize,
        captured,
      };
    }

    await bumpTurn(c, matchId, state, turnUserId, settings.turnSeconds);
    return {
      players: players.map((player) => player.user_id),
      state,
      turnUserId,
      winnerId: null,
      finished: false,
      prize: 0,
      captured,
    };
  });

  emitUpdate(outcome.players, { id: matchId, status: outcome.finished ? 'finished' : 'playing', turnUserId: outcome.turnUserId }, outcome.state);
  if (outcome.finished) {
    emitToUsers(outcome.players, 'ludo:ended', {
      matchId,
      winnerId: outcome.winnerId,
      prize: outcome.prize,
    });
    await afterMatch(outcome.players, matchId, outcome.winnerId, outcome.prize);
  }
  return {
    state: outcome.state,
    turnUserId: outcome.turnUserId,
    captured: outcome.captured,
    finished: outcome.finished,
    winnerId: outcome.winnerId,
    prize: outcome.prize,
  };
}

/** Leaving a live round forfeits it; the furthest remaining player wins. */
export async function leaveLudoMatch(userId: string, matchId: string) {
  const outcome = await tx(async (c) => {
    const found = await c.query<MatchRow>('SELECT * FROM ludo_matches WHERE id = $1 FOR UPDATE', [matchId]);
    const match = found.rows[0];
    if (!match) throw new HttpError(404, 'المباراة غير موجودة', 'match_not_found');
    const players = await matchPlayers(matchId, c);
    if (!players.some((player) => player.user_id === userId)) {
      throw new HttpError(403, 'أنت لست لاعباً في هذه المباراة', 'not_a_player');
    }
    const ids = players.map((player) => player.user_id);

    if (match.status === 'waiting') {
      await c.query(`UPDATE ludo_matches SET status = 'cancelled', ended_at = now() WHERE id = $1`, [matchId]);
      await c.query(`DELETE FROM ludo_players WHERE match_id = $1 AND user_id = $2`, [matchId, userId]);
      return { status: 'cancelled' as const, winnerId: null, prize: 0, players: ids };
    }
    if (match.status !== 'playing') return { status: match.status, winnerId: match.winner_id, prize: 0, players: [] };

    const state = match.state as LudoState;
    const remaining = players.filter((player) => player.user_id !== userId);
    const progress = (player: PlayerRow) => {
      const pieces = state.pieces[player.color] ?? [];
      const home = pieces.filter((pos) => pos === HOME_STEP).length;
      const travelled = pieces.filter((pos) => pos > 0 && pos < HOME_STEP).reduce((sum, pos) => sum + pos, 0);
      return home * 1000 + travelled;
    };
    remaining.sort((a, b) => progress(b) - progress(a));
    const winnerId = remaining[0]?.user_id ?? null;
    const results: Record<string, 'win' | 'loss' | 'left'> = {};
    for (const player of players) {
      results[player.user_id] = player.user_id === userId ? 'left' : player.user_id === winnerId ? 'win' : 'loss';
    }
    const settled = await settleMatch(c, match, winnerId, 'forfeit', results);
    return { status: 'finished' as const, winnerId, prize: settled.prize, players: ids };
  });

  if (outcome.status === 'cancelled') {
    emitToUsers(outcome.players, 'ludo:ended', { matchId, cancelled: true });
  } else if (outcome.status === 'finished') {
    emitToUsers(outcome.players, 'ludo:ended', { matchId, winnerId: outcome.winnerId, forfeit: true });
    await afterMatch(outcome.players, matchId, outcome.winnerId, outcome.prize);
  }
  return outcome;
}

export async function postLudoMessage(userId: string, matchId: string, kind: 'text' | 'emoji', rawBody: string) {
  const match = await one<MatchRow>('SELECT * FROM ludo_matches WHERE id = $1', [matchId]);
  if (!match) throw new HttpError(404, 'المباراة غير موجودة', 'match_not_found');
  if (match.status !== 'playing' && match.status !== 'waiting') {
    throw new HttpError(409, 'المباراة انتهت', 'match_not_playing');
  }
  const players = await matchPlayers(matchId);
  if (!players.some((player) => player.user_id === userId)) {
    throw new HttpError(403, 'أنت لست لاعباً في هذه المباراة', 'not_a_player');
  }
  const body = String(rawBody || '').slice(0, 200).trim();
  if (!body) throw new HttpError(400, 'الرسالة فارغة', 'empty_message');
  if (kind === 'text') {
    const verdict = await moderateTextForUser({ userId, text: body, surface: 'game_chat' });
    if (!verdict.allowed) {
      throw new HttpError(403, verdict.reason || 'الرسالة مخالفة لسياسة المحتوى', 'message_blocked');
    }
  }
  const inserted = await one<{ id: string; created_at: string }>(
    `INSERT INTO ludo_messages (match_id, user_id, kind, body) VALUES ($1, $2, $3, $4)
     RETURNING id, created_at`,
    [matchId, userId, kind, body]
  );
  const message = { id: inserted!.id, userId, kind, body, createdAt: inserted!.created_at };
  emitToUsers(
    players.map((player) => player.user_id),
    'ludo:message',
    { matchId, message }
  );
  return message;
}

/* -------------------------------------------------------------------- loop */

/**
 * Drives turns that were left hanging: a player who disconnects keeps their seat and
 * the board is untouched, but once their turn expires the server plays the dice and
 * the first legal move so the others are not stuck. It never acts for a match whose
 * players are all offline — that game simply waits for them to come back.
 */
export async function autoPlay(matchId: string) {
  const settings = await getLudoSettings();
  const outcome = await tx(async (c) => {
    const found = await c.query<MatchRow>('SELECT * FROM ludo_matches WHERE id = $1 FOR UPDATE', [matchId]);
    const match = found.rows[0];
    if (!match || match.status !== 'playing') return null;
    const players = await matchPlayers(matchId, c);
    const seats = seatsOf(players);
    const state = match.state as LudoState;
    let dice = state.dice;
    if (canThrow(state)) {
      dice = randomInt(1, 7);
      state.dice = dice;
      state.pending = [...pendingValues(state), dice];
      state.sixes = dice === 6 ? state.sixes + 1 : 0;
      state.rolls = (state.rolls ?? 0) + 1;
      state.rollBy = state.turn;
    }
    const moves = pendingMoves(state, state.turn);
    let finished = false;
    let winnerId: string | null = null;
    let prize = 0;

    if (state.sixes >= 3 || moves.length === 0) {
      state.dice = null;
      state.pending = [];
      state.sixes = 0;
      state.turn = nextColor(state, seats);
      state.v += 1;
    } else {
      const color = state.turn;
      const piece = moves[0];
      const pending = pendingValues(state);
      const chosen = pending.find((candidate) => legalMoves(state, color, candidate).includes(piece)) ?? pending[0];
      const from = state.pieces[color][piece];
      const applied = applyMove(state, color, piece, chosen);
      state.last = { color, piece, from, to: applied.to, dice: chosen, captured: applied.captured };
      state.v += 1;
      const left = pending.slice();
      left.splice(left.indexOf(chosen), 1);
      state.pending = left.filter((candidate) => legalMoves(state, color, candidate).length > 0);
      const won = state.pieces[color].every((pos) => pos === HOME_STEP);
      const extraTurn = !won && (state.pending.length > 0 || applied.captured.length > 0 || applied.to === HOME_STEP);
      if (won) {
        state.dice = null;
        state.pending = [];
        state.finished.push(color);
        winnerId = players.find((player) => player.color === color)?.user_id ?? null;
        const results: Record<string, 'win' | 'loss'> = {};
        for (const player of players) results[player.user_id] = player.user_id === winnerId ? 'win' : 'loss';
        const settled = await settleMatch(c, match, winnerId, 'timeout_finish', results);
        prize = settled.prize;
        finished = true;
      } else if (extraTurn) {
        if (!state.pending.length) state.dice = null;
      } else {
        state.dice = null;
        state.pending = [];
        state.sixes = 0;
        state.turn = nextColor(state, seats);
      }
    }

    const turnUserId = finished
      ? match.turn_user_id
      : players.find((player) => player.color === state.turn)?.user_id ?? match.turn_user_id;
    if (!finished) await bumpTurn(c, matchId, state, turnUserId as string, settings.turnSeconds);
    return {
      players: players.map((player) => player.user_id),
      state,
      turnUserId,
      finished,
      winnerId,
      prize,
    };
  });
  if (!outcome) return;
  emitUpdate(outcome.players, {
    id: matchId,
    status: outcome.finished ? 'finished' : 'playing',
    turnUserId: outcome.turnUserId,
  }, outcome.state);
  if (outcome.finished) {
    emitToUsers(outcome.players, 'ludo:ended', { matchId, winnerId: outcome.winnerId, prize: outcome.prize });
    await afterMatch(outcome.players, matchId, outcome.winnerId, outcome.prize);
  }
}

export function startLudoLoop(): ReturnType<typeof setInterval> {
  return setInterval(() => {
    void (async () => {
      try {
        await q(
          `UPDATE ludo_matches SET status = 'cancelled', ended_at = now()
            WHERE status = 'waiting' AND created_at < now() - interval '20 minutes'`
        );
        const due = await q<MatchRow>(
          `SELECT * FROM ludo_matches m
            WHERE status = 'playing' AND turn_deadline IS NOT NULL AND turn_deadline < now()
              -- «اللعب الآلي الذكي» owns its own match: one driver only, never two moves at once.
              AND NOT EXISTS (
                SELECT 1 FROM game_auto_play a
                 WHERE a.match_id = m.id AND a.user_id = m.turn_user_id AND a.enabled
              )
            LIMIT 40`
        );
        if (!due.length) return;
        const online = new Set(onlineUserIds());
        for (const match of due) {
          const players = await matchPlayers(match.id);
          if (!players.some((player) => online.has(player.user_id))) continue;
          // The die belongs to whoever is at the table: an online member keeps the turn until
          // they press it, so a six is never replaced by a roll the server made for them. Only a
          // seat whose player has actually left the table is played for, so no match stalls.
          const onTurn = players.find((player) => player.user_id === match.turn_user_id);
          if (onTurn && online.has(onTurn.user_id)) continue;
          await autoPlay(match.id);
        }
      } catch (error) {
        console.error('[ludo] loop failed', (error as Error).message);
      }
    })();
  }, 5000);
}
