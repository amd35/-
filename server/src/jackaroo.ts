/**
 * JACKAROO — a real four-player card-driven board game.
 *
 * The server owns the whole match: it deals the deck, validates every card against the
 * marbles that may move with it, applies captures, decides the winning team and keeps
 * the state in `jackaroo_matches.state`, so a player who loses connection finds the same
 * table when they come back. A client can only ask to play a card, move a marble or pass,
 * so a tampered client cannot cheat — and each player only ever receives their own hand.
 *
 * Rules implemented (classic Jackaroo):
 *   - 52-card deck, four cards in hand, four marbles each, teams of two opposite seats.
 *   - A or K brings a marble out of its base; K also moves 13.
 *   - 2…10 move that many steps, J 11, Q 12, A 1.
 *   - Landing exactly on an opponent's marble sends it back to its base (a marble on its
 *     own start cell is safe); partners never knock each other out.
 *   - The last home cell needs an exact count; overshooting is refused.
 *   - A team wins when all eight of its marbles are home.
 */

import { randomInt, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { emitToUsers, onlineUserIds } from './realtime';
import { GAME_PLAY_XP, GAME_WIN_XP, awardGameProgress } from './gameProgress';
import { royalTierForUsers } from './royalTiers';
import { HttpError } from './utils';
import {
  JACKAROO_COLORS,
  MAX_STEP,
  RING,
  SEAT_ORDER,
  START_RING,
  TEAMS,
  boardGeometry,
  nextColor,
  type JackarooColor,
} from './jackarooBoard';

const HAND_SIZE = 4;
const TURN_SECONDS = 45;

export type JackarooSuit = 'clubs' | 'diamonds' | 'spades' | 'hearts';
export type JackarooRank = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';

export interface JackarooCard {
  id: string;
  suit: JackarooSuit;
  rank: JackarooRank;
}

export interface JackarooLastMove {
  color: JackarooColor;
  marble: number;
  from: number;
  to: number;
  card: JackarooCard;
  captured: { color: JackarooColor; marble: number }[];
}

export interface JackarooState {
  v: number;
  turn: JackarooColor;
  marbles: Record<JackarooColor, number[]>;
  hands: Record<JackarooColor, JackarooCard[]>;
  deck: JackarooCard[];
  discard: JackarooCard[];
  pending: { color: JackarooColor; card: JackarooCard } | null;
  last: JackarooLastMove | null;
  winnerTeam: number | null;
}

interface MatchRow {
  id: string;
  mode: 'public' | 'private';
  code: string | null;
  host_id: string | null;
  status: 'waiting' | 'playing' | 'finished' | 'cancelled';
  winner_team: number | null;
  turn_user_id: string | null;
  turn_deadline: string | null;
  state: JackarooState | Record<string, never>;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
}

interface PlayerRow {
  user_id: string;
  color: JackarooColor;
  seat: number;
  team: number;
  result: string | null;
  display_name: string | null;
  avatar_url: string | null;
  is_bot: boolean | null;
}

const RANKS: JackarooRank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS: JackarooSuit[] = ['clubs', 'diamonds', 'spades', 'hearts'];

/** Steps a card moves. A also brings a marble out, K also brings one out. */
export const CARD_STEPS: Record<JackarooRank, number> = {
  A: 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  '10': 10,
  J: 11,
  Q: 12,
  K: 13,
};

const OUT_OF_BASE: JackarooRank[] = ['A', 'K'];

const shuffle = <T>(items: T[]): T[] => {
  const list = [...items];
  for (let index = list.length - 1; index > 0; index -= 1) {
    const swap = randomInt(0, index + 1);
    [list[index], list[swap]] = [list[swap], list[index]];
  }
  return list;
};

const freshDeck = (): JackarooCard[] =>
  shuffle(SUITS.flatMap((suit) => RANKS.map((rank) => ({ id: randomUUID(), suit, rank }))));

/* ------------------------------------------------------------------- state */

function freshState(): JackarooState {
  const deck = freshDeck();
  const hands = {} as Record<JackarooColor, JackarooCard[]>;
  const marbles = {} as Record<JackarooColor, number[]>;
  for (const color of JACKAROO_COLORS) {
    hands[color] = deck.splice(0, HAND_SIZE);
    marbles[color] = [-1, -1, -1, -1];
  }
  return {
    v: 1,
    turn: SEAT_ORDER[0],
    marbles,
    hands,
    deck,
    discard: [],
    pending: null,
    last: null,
    winnerTeam: null,
  };
}

/** Marbles this card may move: out of the base with A/K, or exactly into the last cell. */
export function legalMarbles(state: JackarooState, color: JackarooColor, card: JackarooCard): number[] {
  const steps = CARD_STEPS[card.rank];
  const fromBase = OUT_OF_BASE.includes(card.rank);
  const list: number[] = [];
  state.marbles[color].forEach((position, index) => {
    if (position === MAX_STEP) return;
    if (position < 0) {
      if (fromBase) list.push(index);
      return;
    }
    if (position + steps <= MAX_STEP) list.push(index);
  });
  return list;
}

const teamOf = (color: JackarooColor) => TEAMS[color];

function teamIsHome(state: JackarooState, team: number): boolean {
  return JACKAROO_COLORS.filter((color) => teamOf(color) === team).every((color) =>
    state.marbles[color].every((position) => position === MAX_STEP)
  );
}

function draw(state: JackarooState): JackarooCard | null {
  if (!state.deck.length) {
    if (!state.discard.length) return null;
    state.deck = shuffle(state.discard);
    state.discard = [];
  }
  return state.deck.pop() ?? null;
}

function refill(state: JackarooState, color: JackarooColor) {
  while (state.hands[color].length < HAND_SIZE) {
    const card = draw(state);
    if (!card) return;
    state.hands[color].push(card);
  }
}

function applyMove(state: JackarooState, color: JackarooColor, marble: number, card: JackarooCard) {
  const steps = CARD_STEPS[card.rank];
  const from = state.marbles[color][marble];
  // Leaving the base with a King really walks its 13 steps (the rules sheet promises it).
  const to = from < 0 ? (card.rank === 'K' ? 13 : 0) : from + steps;
  state.marbles[color][marble] = to;
  const captured: { color: JackarooColor; marble: number }[] = [];

  // Only a marble on the loop can knock another one out; home runs never collide.
  if (to < RING) {
    const cell = (START_RING[color] + to) % RING;
    for (const other of JACKAROO_COLORS) {
      if (other === color || teamOf(other) === teamOf(color)) continue;
      state.marbles[other].forEach((position, index) => {
        if (position <= 0 || position >= RING) return; // in the base, or already home
        if ((START_RING[other] + position) % RING !== cell) return;
        state.marbles[other][index] = -1;
        captured.push({ color: other, marble: index });
      });
    }
  }
  return { from, to, captured };
}

function advance(state: JackarooState) {
  state.turn = nextColor(state.turn);
  state.pending = null;
  state.v += 1;
}

/* ------------------------------------------------------------- serializing */

function serializeState(state: JackarooState, color: JackarooColor | null) {
  const handCounts = {} as Record<JackarooColor, number>;
  for (const seat of JACKAROO_COLORS) handCounts[seat] = state.hands[seat].length;
  return {
    v: state.v,
    turn: state.turn,
    marbles: state.marbles,
    hand: color ? state.hands[color] ?? [] : [],
    handCounts,
    deckCount: state.deck.length,
    discardTop: state.discard[state.discard.length - 1] ?? null,
    discardCount: state.discard.length,
    pending: state.pending
      ? state.pending.color === color
        ? { color: state.pending.color, card: state.pending.card }
        : { color: state.pending.color, card: null }
      : null,
    last: state.last,
    winnerTeam: state.winnerTeam,
  };
}

export type JackarooView = ReturnType<typeof serializeState>;

/* ------------------------------------------------------------------ tables */

async function matchPlayers(matchId: string, c?: PoolClient): Promise<PlayerRow[]> {
  const sql = `SELECT p.user_id, p.color, p.seat, p.team, p.result,
                      u.display_name, u.avatar_url, u.is_bot
                 FROM jackaroo_players p JOIN users u ON u.id = p.user_id
                WHERE p.match_id = $1
                ORDER BY p.seat`;
  if (c) return (await c.query<PlayerRow>(sql, [matchId])).rows;
  return q<PlayerRow>(sql, [matchId]);
}

export async function activeJackarooMatch(userId: string) {
  return one<{ id: string; status: string; mode: string; code: string | null }>(
    `SELECT m.id, m.status, m.mode, m.code
       FROM jackaroo_matches m JOIN jackaroo_players p ON p.match_id = m.id
      WHERE p.user_id = $1 AND m.status IN ('waiting', 'playing')
      ORDER BY m.created_at DESC
      LIMIT 1`,
    [userId]
  );
}

async function emitUpdate(playerIds: string[], matchId: string, status: string, turnUserId: string | null) {
  if (!playerIds.length) return;
  emitToUsers(playerIds, 'jackaroo:update', { matchId, status, turnUserId });
}

function emitEnded(playerIds: string[], matchId: string, winnerTeam: number | null) {
  if (!playerIds.length) return;
  emitToUsers(playerIds, 'jackaroo:ended', { matchId, winnerTeam });
  // Per-game progression for the four seats of the finished table. Every finish
  // path (marble home, leave, expired turn) ends here, the match id is the
  // reference so a replay can never award the same round twice, and a failure
  // here can never break the match.
  awardJackarooProgress(matchId, winnerTeam);
}

function awardJackarooProgress(matchId: string, winnerTeam: number | null) {
  void q<{ user_id: string; team: number }>(
    'SELECT user_id, team FROM jackaroo_players WHERE match_id = $1',
    [matchId]
  )
    .then((rows) =>
      Promise.all(
        rows.map((row) => {
          const won = winnerTeam !== null && Number(row.team) === Number(winnerTeam);
          return awardGameProgress(
            row.user_id,
            'jackaroo',
            won ? 'game_win' : 'game_play',
            matchId,
            won ? GAME_WIN_XP : GAME_PLAY_XP
          );
        })
      )
    )
    .catch(() => undefined);
}

/* ------------------------------------------------------------------ create */

const code6 = () => String(randomInt(100000, 1000000));

async function startMatchTx(c: PoolClient, match: MatchRow) {
  const players = await matchPlayers(match.id, c);
  const state = freshState();
  await c.query(
    `UPDATE jackaroo_matches
        SET status = 'playing', state = $2::jsonb, started_at = now(),
            turn_user_id = $3, turn_deadline = now() + ($4 || ' seconds')::interval
      WHERE id = $1`,
    [match.id, JSON.stringify(state), players.find((player) => player.color === state.turn)?.user_id ?? null, TURN_SECONDS]
  );
  return { state, players };
}

/**
 * A free table of four seeded member accounts, so the lobby really has players.
 * Their turns are played by `startJackarooLoop()` when the 45 s clock runs out
 * (they have no socket), so the table genuinely moves — no gold is involved.
 */
export async function seedJackarooTable(): Promise<boolean> {
  const players = await q<{ id: string }>(
    `SELECT id FROM users
      WHERE email LIKE 'seed.%' AND is_banned = false
      ORDER BY random() LIMIT 4`
  );
  if (players.length < 4) return false;

  const outcome = await tx(async (c) => {
    const match = await c.query<MatchRow>(
      `INSERT INTO jackaroo_matches (mode, host_id) VALUES ('public', $1) RETURNING *`,
      [players[0].id]
    );
    for (let seat = 0; seat < 4; seat += 1) {
      const color = SEAT_ORDER[seat];
      await c.query(
        `INSERT INTO jackaroo_players (match_id, user_id, color, seat, team)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
        [match.rows[0].id, players[seat].id, color, seat, TEAMS[color]]
      );
    }
    return startMatchTx(c, match.rows[0]);
  });
  return Boolean(outcome);
}

export async function createJackarooRoom(userId: string, input: { mode?: unknown } = {}) {
  const active = await activeJackarooMatch(userId);
  if (active) return { matchId: active.id, status: active.status, mode: active.mode, code: active.code };
  const mode = input.mode === 'private' ? 'private' : 'public';
  const created = await tx(async (c) => {
    const match = await c.query<MatchRow>(
      `INSERT INTO jackaroo_matches (mode, code, host_id) VALUES ($1, $2, $3) RETURNING *`,
      [mode, mode === 'private' ? code6() : null, userId]
    );
    await c.query(
      `INSERT INTO jackaroo_players (match_id, user_id, color, seat, team) VALUES ($1, $2, $3, 0, $4)`,
      [match.rows[0].id, userId, SEAT_ORDER[0], TEAMS[SEAT_ORDER[0]]]
    );
    return match.rows[0];
  });
  return { matchId: created.id, status: created.status, mode: created.mode, code: created.code };
}

export async function joinJackarooRoom(userId: string, matchId: string) {
  const outcome = await tx(async (c) => {
    const found = await c.query<MatchRow>('SELECT * FROM jackaroo_matches WHERE id = $1 FOR UPDATE', [matchId]);
    const match = found.rows[0];
    if (!match) throw new HttpError(404, 'الغرفة غير موجودة', 'match_not_found');
    const players = await matchPlayers(matchId, c);
    if (players.some((player) => player.user_id === userId)) {
      return { matchId, status: match.status, players: players.map((player) => player.user_id) };
    }
    if (match.status !== 'waiting') throw new HttpError(409, 'الغرفة بدأت بالفعل', 'match_started');
    if (players.length >= 4) throw new HttpError(409, 'الغرفة مكتملة', 'match_full');
    // Reuse the lowest free seat: a player who left a waiting room leaves a hole, and
    // `players.length` would then collide with the unique (match_id, seat) index.
    const taken = new Set(players.map((player) => Number(player.seat)));
    const seat = [0, 1, 2, 3].find((value) => !taken.has(value)) ?? players.length;
    const color = SEAT_ORDER[seat];
    await c.query(
      `INSERT INTO jackaroo_players (match_id, user_id, color, seat, team) VALUES ($1, $2, $3, $4, $5)`,
      [matchId, userId, color, seat, TEAMS[color]]
    );
    const ids = [...players.map((player) => player.user_id), userId];
    if (ids.length === 4) {
      const started = await startMatchTx(c, match);
      return { matchId, status: 'playing' as const, players: ids, started: started.state };
    }
    return { matchId, status: 'waiting' as const, players: ids };
  });
  emitUpdate(outcome.players, matchId, outcome.status, null);
  return outcome;
}

export async function joinJackarooByCode(userId: string, rawCode: string) {
  const code = String(rawCode || '').replace(/\D/g, '').slice(0, 6);
  if (code.length !== 6) throw new HttpError(400, 'رمز الغرفة غير صحيح', 'invalid_code');
  const row = await one<{ id: string }>(
    `SELECT id FROM jackaroo_matches WHERE code = $1 AND status = 'waiting' ORDER BY created_at DESC LIMIT 1`,
    [code]
  );
  if (!row) throw new HttpError(404, 'لا توجد غرفة بهذا الرمز', 'room_not_found');
  return joinJackarooRoom(userId, row.id);
}

/* ------------------------------------------------------- computer players */

const BOT_SEEDS = [
  { username: '000911', displayName: 'جاكارو آلي ١' },
  { username: '000912', displayName: 'جاكارو آلي ٢' },
  { username: '000913', displayName: 'جاكارو آلي ٣' },
];

export async function ensureJackarooBots(): Promise<string[]> {
  const ids: string[] = [];
  for (const seed of BOT_SEEDS) {
    const row = await one<{ id: string }>(
      `INSERT INTO users (username, display_name, bio, gender, is_bot, provider)
       VALUES ($1, $2, 'لاعب آلي في جاكارو', 'male', true, 'bot')
       ON CONFLICT (username) DO UPDATE SET is_bot = true, display_name = EXCLUDED.display_name
       RETURNING id`,
      [seed.username, seed.displayName]
    );
    if (row) ids.push(row.id);
  }
  return ids;
}

async function botIds(count: number): Promise<string[]> {
  const rows = await q<{ id: string }>(
    `SELECT id FROM users WHERE is_bot = true AND username = ANY($1::text[]) ORDER BY username`,
    [BOT_SEEDS.map((seed) => seed.username)]
  );
  return rows.slice(0, count).map((row) => row.id);
}

/** Opens a practice table against three computer players (free, no money involved). */
export async function quickJackarooMatch(userId: string) {
  const active = await activeJackarooMatch(userId);
  if (active) return { matchId: active.id, status: active.status, mode: active.mode, code: active.code };
  const bots = await botIds(3);
  if (bots.length < 3) throw new HttpError(503, 'اللاعب الآلي غير متاح الآن', 'bots_unavailable');
  const outcome = await tx(async (c) => {
    const match = await c.query<MatchRow>(
      `INSERT INTO jackaroo_matches (mode, host_id) VALUES ('public', $1) RETURNING *`,
      [userId]
    );
    const id = match.rows[0].id;
    const seats: { userId: string; color: JackarooColor; seat: number; bot: boolean }[] = [
      { userId, color: SEAT_ORDER[0], seat: 0, bot: false },
      ...bots.map((bot, index) => ({
        userId: bot,
        color: SEAT_ORDER[index + 1],
        seat: index + 1,
        bot: true,
      })),
    ];
    for (const seat of seats) {
      await c.query(
        `INSERT INTO jackaroo_players (match_id, user_id, color, seat, team) VALUES ($1, $2, $3, $4, $5)`,
        [id, seat.userId, seat.color, seat.seat, TEAMS[seat.color]]
      );
    }
    const started = await startMatchTx(c, match.rows[0]);
    return { matchId: id, status: 'playing' as const, players: seats.map((seat) => seat.userId) };
  });
  emitUpdate(outcome.players, outcome.matchId, 'playing', null);
  return { matchId: outcome.matchId, status: outcome.status, mode: 'public', code: null };
}

/* ------------------------------------------------------------------ detail */

export async function jackarooMatchDetail(matchId: string, userId: string) {
  const match = await one<MatchRow>('SELECT * FROM jackaroo_matches WHERE id = $1', [matchId]);
  if (!match) throw new HttpError(404, 'الغرفة غير موجودة', 'match_not_found');
  const players = await matchPlayers(matchId);
  const me = players.find((player) => player.user_id === userId);
  if (!me) throw new HttpError(403, 'أنت لست لاعباً في هذه الغرفة', 'not_a_player');
  // A room that has not started still holds the column default `{}`, which is truthy
  // but has no marbles — reading it used to throw and answer 500 for every waiting room.
  const state =
    match.state && Array.isArray((match.state as JackarooState).marbles)
      ? (match.state as JackarooState)
      : null;
  const playing = match.status === 'playing' || match.status === 'finished';
  const royalTiers = await royalTierForUsers(players.map((player) => player.user_id));

  return {
    match: {
      id: match.id,
      mode: match.mode,
      code: match.code,
      status: match.status,
      hostId: match.host_id,
      winnerTeam: match.winner_team,
      turnUserId: match.turn_user_id,
      turnDeadline: match.turn_deadline,
      turnSeconds: TURN_SECONDS,
      startedAt: match.started_at,
      endedAt: match.ended_at,
    },
    players: players.map((player) => ({
      userId: player.user_id,
      displayName: player.display_name || 'لاعب',
      avatarUrl: player.avatar_url,
      color: player.color,
      seat: Number(player.seat),
      team: Number(player.team),
      isBot: Boolean(player.is_bot),
      isHost: player.user_id === match.host_id,
      result: player.result,
      home: state ? state.marbles[player.color]?.filter((position) => position === MAX_STEP).length ?? 0 : 0,
      /** The crown tier the player wears (0 = ROYAL 0 — no crown). */
      royalTier: royalTiers.get(player.user_id) ?? 0,
    })),
    myColor: me.color,
    state: state && playing ? serializeState(state, me.color) : null,
    board: boardGeometry(),
  };
}

/* -------------------------------------------------------------------- play */

async function lockMatch(c: PoolClient, matchId: string) {
  const found = await c.query<MatchRow>('SELECT * FROM jackaroo_matches WHERE id = $1 FOR UPDATE', [matchId]);
  const match = found.rows[0];
  if (!match) throw new HttpError(404, 'الغرفة غير موجودة', 'match_not_found');
  if (match.status !== 'playing') throw new HttpError(409, 'المباراة لم تبدأ بعد', 'match_not_playing');
  return match;
}

async function bumpTurn(c: PoolClient, matchId: string, state: JackarooState, turnUserId: string | null) {
  await c.query(
    `UPDATE jackaroo_matches
        SET state = $2::jsonb, turn_user_id = $3, last_action_at = now(),
            turn_deadline = now() + ($4 || ' seconds')::interval
      WHERE id = $1`,
    [matchId, JSON.stringify(state), turnUserId, TURN_SECONDS]
  );
}

/** Picks the card the player wants to play; the marble choice follows. */
export async function playJackarooCard(userId: string, matchId: string, cardId: string) {
  const outcome = await tx(async (c) => {
    const match = await lockMatch(c, matchId);
    const players = await matchPlayers(matchId, c);
    const me = players.find((player) => player.user_id === userId);
    if (!me) throw new HttpError(403, 'أنت لست لاعباً في هذه الغرفة', 'not_a_player');
    if (match.turn_user_id !== userId) throw new HttpError(409, 'ليس دورك الآن', 'not_your_turn');
    const state = match.state as JackarooState;
    if (state.pending) throw new HttpError(409, 'اختر القطعة أولاً', 'card_pending');
    const card = state.hands[me.color].find((item) => item.id === cardId);
    if (!card) throw new HttpError(404, 'هذه الورقة ليست في يدك', 'card_not_found');
    const marbles = legalMarbles(state, me.color, card);
    if (!marbles.length) throw new HttpError(409, 'هذه الورقة لا تحرّك أي قطعة', 'no_move');

    state.pending = { color: me.color, card };
    state.v += 1;
    await bumpTurn(c, matchId, state, userId);
    return { players: players.map((player) => player.user_id), state, marbles };
  });
  emitUpdate(outcome.players, matchId, 'playing', userId);
  return { marbles: outcome.marbles };
}

/** Applies the chosen marble, then closes the turn. */
export async function moveJackarooMarble(userId: string, matchId: string, marble: number) {
  const outcome = await tx(async (c) => {
    const match = await lockMatch(c, matchId);
    const players = await matchPlayers(matchId, c);
    const me = players.find((player) => player.user_id === userId);
    if (!me) throw new HttpError(403, 'أنت لست لاعباً في هذه الغرفة', 'not_a_player');
    if (match.turn_user_id !== userId) throw new HttpError(409, 'ليس دورك الآن', 'not_your_turn');
    const state = match.state as JackarooState;
    const pending = state.pending;
    if (!pending || pending.color !== me.color) throw new HttpError(409, 'اختر ورقة أولاً', 'card_required');
    if (!legalMarbles(state, me.color, pending.card).includes(marble)) {
      throw new HttpError(409, 'هذه القطعة لا تتحرك بهذه الورقة', 'illegal_move');
    }

    const applied = applyMove(state, me.color, marble, pending.card);
    state.last = { color: me.color, marble, from: applied.from, to: applied.to, card: pending.card, captured: applied.captured };
    state.hands[me.color] = state.hands[me.color].filter((card) => card.id !== pending.card.id);
    state.discard.push(pending.card);
    refill(state, me.color);

    const won = teamIsHome(state, TEAMS[me.color]);
    if (won) {
      state.winnerTeam = TEAMS[me.color];
      state.pending = null;
      state.v += 1;
      await c.query(
        `UPDATE jackaroo_matches
            SET state = $2::jsonb, status = 'finished', winner_team = $3, ended_at = now(), turn_deadline = NULL
          WHERE id = $1`,
        [matchId, JSON.stringify(state), TEAMS[me.color]]
      );
      for (const player of players) {
        const result = player.team === TEAMS[me.color] ? 'win' : 'loss';
        await c.query('UPDATE jackaroo_players SET result = $2 WHERE match_id = $1 AND user_id = $3', [
          matchId,
          result,
          player.user_id,
        ]);
      }
      return {
        players: players.map((player) => player.user_id),
        state,
        finished: true,
        winnerTeam: TEAMS[me.color],
        turnUserId: null as string | null,
      };
    }

    advance(state);
    const turnUserId = players.find((player) => player.color === state.turn)?.user_id ?? null;
    await bumpTurn(c, matchId, state, turnUserId);
    return { players: players.map((player) => player.user_id), state, finished: false, winnerTeam: null, turnUserId };
  });

  emitUpdate(outcome.players, matchId, outcome.finished ? 'finished' : 'playing', outcome.turnUserId);
  if (outcome.finished) emitEnded(outcome.players, matchId, outcome.winnerTeam);
  return {
    finished: outcome.finished,
    winnerTeam: outcome.winnerTeam,
    captured: outcome.state.last?.captured ?? [],
    last: outcome.state.last,
  };
}

/** Discards a card and passes when nothing in hand can move. */
export async function passJackarooTurn(userId: string, matchId: string, cardId?: string) {
  const outcome = await tx(async (c) => {
    const match = await lockMatch(c, matchId);
    const players = await matchPlayers(matchId, c);
    const me = players.find((player) => player.user_id === userId);
    if (!me) throw new HttpError(403, 'أنت لست لاعباً في هذه الغرفة', 'not_a_player');
    if (match.turn_user_id !== userId) throw new HttpError(409, 'ليس دورك الآن', 'not_your_turn');
    const state = match.state as JackarooState;
    if (state.pending) throw new HttpError(409, 'أكمل حركتك أولاً', 'card_pending');
    const playable = state.hands[me.color].find((card) => legalMarbles(state, me.color, card).length > 0);
    if (playable) throw new HttpError(409, 'لديك ورقة قابلة للعب', 'move_available');

    const card = state.hands[me.color].find((item) => item.id === cardId) ?? state.hands[me.color][0];
    if (card) {
      state.hands[me.color] = state.hands[me.color].filter((item) => item.id !== card.id);
      state.discard.push(card);
      refill(state, me.color);
    }
    advance(state);
    const turnUserId = players.find((player) => player.color === state.turn)?.user_id ?? null;
    await bumpTurn(c, matchId, state, turnUserId);
    return { players: players.map((player) => player.user_id), state, turnUserId };
  });
  emitUpdate(outcome.players, matchId, 'playing', outcome.turnUserId);
  return { discarded: outcome.state.discard[outcome.state.discard.length - 1] ?? null };
}

export async function leaveJackarooMatch(userId: string, matchId: string) {
  const outcome = await tx(async (c) => {
    const found = await c.query<MatchRow>('SELECT * FROM jackaroo_matches WHERE id = $1 FOR UPDATE', [matchId]);
    const match = found.rows[0];
    if (!match) throw new HttpError(404, 'الغرفة غير موجودة', 'match_not_found');
    const players = await matchPlayers(matchId, c);
    if (!players.some((player) => player.user_id === userId)) {
      throw new HttpError(403, 'أنت لست لاعباً في هذه الغرفة', 'not_a_player');
    }
    const ids = players.map((player) => player.user_id);
    if (match.status === 'waiting') {
      await c.query('DELETE FROM jackaroo_players WHERE match_id = $1 AND user_id = $2', [matchId, userId]);
      const left = ids.filter((id) => id !== userId);
      if (!left.length) {
        await c.query(`UPDATE jackaroo_matches SET status = 'cancelled', ended_at = now() WHERE id = $1`, [matchId]);
      }
      return { status: 'waiting' as const, players: left, winnerTeam: null };
    }
    if (match.status !== 'playing') return { status: match.status, players: ids, winnerTeam: match.winner_team };
    const me = players.find((player) => player.user_id === userId)!;
    const winner = players.find((player) => player.team !== me.team)?.team ?? null;
    await c.query(
      `UPDATE jackaroo_matches SET status = 'finished', winner_team = $2, ended_at = now(), turn_deadline = NULL WHERE id = $1`,
      [matchId, winner]
    );
    for (const player of players) {
      await c.query('UPDATE jackaroo_players SET result = $2 WHERE match_id = $1 AND user_id = $3', [
        matchId,
        player.user_id === userId ? 'left' : player.team === winner ? 'win' : 'loss',
        player.user_id,
      ]);
    }
    return { status: 'finished' as const, players: ids, winnerTeam: winner };
  });
  emitUpdate(outcome.players, matchId, outcome.status, null);
  if (outcome.status === 'finished') emitEnded(outcome.players, matchId, outcome.winnerTeam);
  return outcome;
}

/* -------------------------------------------------------------------- loop */

/** One automatic turn: the first playable card, the first marble it may move. */
export async function autoPlay(matchId: string) {
  const outcome = await tx(async (c) => {
    const found = await c.query<MatchRow>('SELECT * FROM jackaroo_matches WHERE id = $1 FOR UPDATE', [matchId]);
    const match = found.rows[0];
    if (!match || match.status !== 'playing') return null;
    const players = await matchPlayers(matchId, c);
    const state = match.state as JackarooState;
    const me = players.find((player) => player.color === state.turn);
    if (!me) return null;

    if (state.pending) {
      const marble = legalMarbles(state, me.color, state.pending.card)[0];
      if (marble === undefined) {
        state.pending = null;
        state.v += 1;
      } else {
        const applied = applyMove(state, me.color, marble, state.pending.card);
        state.last = {
          color: me.color,
          marble,
          from: applied.from,
          to: applied.to,
          card: state.pending.card,
          captured: applied.captured,
        };
        state.hands[me.color] = state.hands[me.color].filter((card) => card.id !== state.pending!.card.id);
        state.discard.push(state.pending.card);
        refill(state, me.color);
        const won = teamIsHome(state, TEAMS[me.color]);
        if (won) {
          state.winnerTeam = TEAMS[me.color];
          state.pending = null;
          state.v += 1;
          await c.query(
            `UPDATE jackaroo_matches SET state = $2::jsonb, status = 'finished', winner_team = $3,
                    ended_at = now(), turn_deadline = NULL WHERE id = $1`,
            [matchId, JSON.stringify(state), TEAMS[me.color]]
          );
          for (const player of players) {
            await c.query('UPDATE jackaroo_players SET result = $2 WHERE match_id = $1 AND user_id = $3', [
              matchId,
              player.team === TEAMS[me.color] ? 'win' : 'loss',
              player.user_id,
            ]);
          }
          return {
            players: players.map((player) => player.user_id),
            finished: true,
            winnerTeam: TEAMS[me.color],
            turnUserId: null as string | null,
          };
        }
        advance(state);
        const nextUserId = players.find((player) => player.color === state.turn)?.user_id ?? null;
        await bumpTurn(c, matchId, state, nextUserId);
        return { players: players.map((player) => player.user_id), finished: false, winnerTeam: null, turnUserId: nextUserId };
      }
    }

    const card = state.hands[me.color].find((item) => legalMarbles(state, me.color, item).length > 0);
    if (card) {
      state.pending = { color: me.color, card };
      state.v += 1;
      await bumpTurn(c, matchId, state, me.user_id);
      return { players: players.map((player) => player.user_id), finished: false, winnerTeam: null, turnUserId: me.user_id };
    }

    const discard = state.hands[me.color][0];
    if (discard) {
      state.hands[me.color] = state.hands[me.color].filter((item) => item.id !== discard.id);
      state.discard.push(discard);
      refill(state, me.color);
    }
    advance(state);
    const nextUserId = players.find((player) => player.color === state.turn)?.user_id ?? null;
    await bumpTurn(c, matchId, state, nextUserId);
    return { players: players.map((player) => player.user_id), finished: false, winnerTeam: null, turnUserId: nextUserId };
  });
  if (!outcome) return;
  emitUpdate(outcome.players, matchId, outcome.finished ? 'finished' : 'playing', outcome.turnUserId);
  if (outcome.finished) emitEnded(outcome.players, matchId, outcome.winnerTeam);
}

/**
 * Drives the computer seats and any turn whose clock ran out, so a member who closes the
 * app never freezes the table for the other three.
 */
export function startJackarooLoop(): ReturnType<typeof setInterval> {
  return setInterval(() => {
    void (async () => {
      try {
        const due = await q<MatchRow>(
          `SELECT m.* FROM jackaroo_matches m
             JOIN users u ON u.id = m.turn_user_id
            WHERE m.status = 'playing'
              AND (u.is_bot = true OR (m.turn_deadline IS NOT NULL AND m.turn_deadline < now()))
              -- «اللعب الآلي الذكي» owns its own match: one driver only, never two moves at once.
              AND NOT EXISTS (
                SELECT 1 FROM game_auto_play a
                 WHERE a.match_id = m.id AND a.user_id = m.turn_user_id AND a.enabled
              )
            ORDER BY m.turn_deadline NULLS LAST
            LIMIT 20`
        );
        const online = new Set(onlineUserIds());
        for (const match of due) {
          const state = match.state as JackarooState;
          // A bot plays a card and then its marble on the next tick, so the table shows both.
          if (!state || state.winnerTeam !== null) continue;
          // The member whose turn it is keeps it while they are at the table, exactly like
          // Ludo: only a seat whose player has left is played for.
          if (match.turn_user_id && online.has(match.turn_user_id)) continue;
          await autoPlay(match.id);
        }
        await q(
          `UPDATE jackaroo_matches SET status = 'cancelled', ended_at = now()
            WHERE status = 'waiting' AND created_at < now() - interval '20 minutes'`
        );
      } catch (error) {
        console.error('[jackaroo] loop failed', (error as Error).message);
      }
    })();
  }, 1500);
}

/* ------------------------------------------------------------------- lobby */

export async function jackarooLobby(userId: string) {
  const active = await activeJackarooMatch(userId);
  const [stats, openRooms, live, history] = await Promise.all([
    one<{ played: string; wins: string }>(
      `SELECT count(*)::text AS played,
              count(*) FILTER (WHERE p.result = 'win')::text AS wins
         FROM jackaroo_players p JOIN jackaroo_matches m ON m.id = p.match_id
        WHERE p.user_id = $1 AND m.status = 'finished'`,
      [userId]
    ),
    q<{ id: string; code: string | null; host_name: string | null; host_avatar: string | null; players: string }>(
      `SELECT m.id, m.code, u.display_name AS host_name, u.avatar_url AS host_avatar,
              (SELECT count(*)::text FROM jackaroo_players jp WHERE jp.match_id = m.id) AS players
         FROM jackaroo_matches m JOIN users u ON u.id = m.host_id
        WHERE m.status = 'waiting' AND m.mode = 'public'
          AND NOT EXISTS (SELECT 1 FROM jackaroo_players jp WHERE jp.match_id = m.id AND jp.user_id = $1)
        ORDER BY m.created_at DESC
        LIMIT 12`,
      [userId]
    ),
    one<{ live: string }>(
      `SELECT count(DISTINCT p.user_id)::text AS live
         FROM jackaroo_players p JOIN jackaroo_matches m ON m.id = p.match_id
        WHERE m.status = 'playing'`
    ),
    q<{ id: string; winner_team: number | null; ended_at: string | null }>(
      `SELECT m.id, m.winner_team, m.ended_at
         FROM jackaroo_matches m JOIN jackaroo_players p ON p.match_id = m.id AND p.user_id = $1
        WHERE m.status = 'finished'
        ORDER BY m.ended_at DESC NULLS LAST
        LIMIT 6`,
      [userId]
    ),
  ]);

  return {
    active,
    stats: { played: Number(stats?.played ?? 0), wins: Number(stats?.wins ?? 0) },
    live: Number(live?.live ?? 0),
    rooms: openRooms.map((room) => ({
      id: room.id,
      code: room.code,
      hostName: room.host_name,
      hostAvatar: room.host_avatar,
      players: Number(room.players),
    })),
    history: history.map((row) => ({ id: row.id, winnerTeam: row.winner_team, endedAt: row.ended_at })),
    board: boardGeometry(),
  };
}
