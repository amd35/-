import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { moveGold } from './wallet';
import { HttpError, isUuid } from './utils';

/**
 * «ألعاب الرهان» — the standalone betting games (jackpot / roulette / rocket).
 *
 * Every round is decided here, on the server, with `crypto.randomInt`; the client
 * only sends its stake and (for roulette) its pick. The stake leaves the member's
 * GOLD wallet when the round is created and the prize is credited with the same
 * round id, so the unique `(user_id, type, ref_id)` index on `gold_transactions`
 * makes a retried request physically unable to charge or pay twice.
 *
 * The rocket crash point is generated when the round starts and stored in
 * `bet_rounds.secret`, which is never sent to the client until the round is over:
 * a cashout is validated against server time, so the client can neither choose
 * nor delay the explosion. Administrators can edit the odds and limits only —
 * there is no route that can change a round that already started.
 */

export const BET_GAMES = ['jackpot', 'roulette', 'rocket'] as const;
export type BetGame = (typeof BET_GAMES)[number];

export const GAME_LABEL: Record<BetGame, string> = {
  jackpot: 'مكينة الحظ',
  roulette: 'روليت الحظ',
  rocket: 'الصاروخ',
};

interface JackpotSymbol {
  id: string;
  emoji: string;
  weight: number;
  triple: number;
  pair: number;
}

interface JackpotConfig {
  symbols: JackpotSymbol[];
}

interface RouletteConfig {
  payouts: Record<string, number>;
}

interface RocketConfig {
  houseEdge: number;
  growth: number;
  maxMultiplier: number;
}

const JACKPOT_DEFAULT: JackpotConfig = {
  symbols: [
    { id: 'seven', emoji: '7️⃣', weight: 4, triple: 300, pair: 5 },
    { id: 'diamond', emoji: '💎', weight: 8, triple: 120, pair: 3 },
    { id: 'crown', emoji: '👑', weight: 12, triple: 70, pair: 2 },
    { id: 'bell', emoji: '🔔', weight: 16, triple: 40, pair: 0 },
    { id: 'grape', emoji: '🍇', weight: 20, triple: 26, pair: 0 },
    { id: 'cherry', emoji: '🍒', weight: 24, triple: 18, pair: 0 },
    { id: 'lemon', emoji: '🍋', weight: 26, triple: 14, pair: 0 },
  ],
};

const ROULETTE_DEFAULT: RouletteConfig = {
  payouts: { number: 36, red: 2, black: 2, even: 2, odd: 2, low: 2, high: 2, dozen: 3 },
};

const ROCKET_DEFAULT: RocketConfig = { houseEdge: 0.05, growth: 0.14, maxMultiplier: 100 };

const DEFAULTS: Record<
  BetGame,
  { min: number; max: number; config: JackpotConfig | RouletteConfig | RocketConfig }
> = {
  jackpot: { min: 50, max: 5000, config: JACKPOT_DEFAULT },
  roulette: { min: 50, max: 5000, config: ROULETTE_DEFAULT },
  rocket: { min: 50, max: 5000, config: ROCKET_DEFAULT },
};

export interface BetSettingsRow {
  game_key: BetGame;
  is_enabled: boolean;
  min_bet: number;
  max_bet: number;
  config: Record<string, unknown>;
}

export interface BetRoundRow {
  id: string;
  user_id: string;
  game_key: BetGame;
  bet: number;
  pick: Record<string, unknown>;
  result: Record<string, unknown>;
  secret: string | number | null;
  multiplier: string | number;
  payout: number;
  status: 'playing' | 'settled' | 'lost';
  request_id: string;
  created_at: string;
  settled_at: string | null;
}

/** Seeds the three games once; an admin edit is never overwritten. */
export async function ensureBetGameSettings(): Promise<void> {
  for (const game of BET_GAMES) {
    const preset = DEFAULTS[game];
    await q(
      `INSERT INTO bet_game_settings (game_key, min_bet, max_bet, config)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (game_key) DO NOTHING`,
      [game, preset.min, preset.max, JSON.stringify(preset.config)]
    );
  }
}

async function loadSettings(game: BetGame): Promise<BetSettingsRow> {
  await ensureBetGameSettings();
  const row = await one<BetSettingsRow>(
    'SELECT game_key, is_enabled, min_bet, max_bet, config FROM bet_game_settings WHERE game_key = $1',
    [game]
  );
  if (!row) throw new HttpError(503, 'Game not configured', 'game_unconfigured');
  return row;
}

const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export function rouletteColor(n: number): 'red' | 'black' | 'green' {
  if (n === 0) return 'green';
  return RED_NUMBERS.has(n) ? 'red' : 'black';
}

function jackpotOdds(config: JackpotConfig) {
  const total = config.symbols.reduce((sum, symbol) => sum + Math.max(0, symbol.weight), 0) || 1;
  return config.symbols.map((symbol) => {
    const p = Math.max(0, symbol.weight) / total;
    return {
      ...symbol,
      tripleChance: Number((p * p * p * 100).toFixed(4)),
      pairChance: Number((3 * p * p * (1 - p) * 100).toFixed(4)),
    };
  });
}

export function serializeSettings(row: BetSettingsRow) {
  const base = {
    key: row.game_key,
    label: GAME_LABEL[row.game_key],
    enabled: row.is_enabled,
    minBet: Number(row.min_bet),
    maxBet: Number(row.max_bet),
    config: row.config,
  };
  if (row.game_key === 'jackpot') {
    return { ...base, odds: jackpotOdds(row.config as unknown as JackpotConfig) };
  }
  return base;
}

export function serializeRound(row: BetRoundRow) {
  return {
    id: row.id,
    game: row.game_key,
    bet: Number(row.bet),
    pick: row.pick,
    result: row.result,
    multiplier: Number(row.multiplier),
    payout: Number(row.payout),
    status: row.status,
    createdAt: row.created_at,
    settledAt: row.settled_at,
  };
}

function validateBet(settings: BetSettingsRow, raw: unknown): number {
  const bet = Math.floor(Number(raw));
  if (!Number.isFinite(bet) || bet <= 0) {
    throw new HttpError(400, 'قيمة المشاركة غير صحيحة', 'invalid_bet');
  }
  if (!settings.is_enabled) throw new HttpError(403, 'اللعبة متوقفة حالياً', 'game_disabled');
  const min = Number(settings.min_bet);
  const max = Number(settings.max_bet);
  if (bet < min || bet > max) {
    throw new HttpError(400, `المشاركة بين ${min} و ${max} ذهب`, 'bet_out_of_range', { min, max });
  }
  return bet;
}

function requestKey(raw: unknown): string {
  const key = String(raw ?? '').trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(key)) {
    throw new HttpError(400, 'معرّف الطلب غير صالح', 'invalid_request');
  }
  return key;
}

async function logEvent(
  c: PoolClient,
  userId: string | null,
  game: BetGame | null,
  kind: string,
  detail: string,
  meta: Record<string, unknown> = {}
): Promise<void> {
  await c.query(
    `INSERT INTO bet_game_events (user_id, game_key, kind, detail, meta)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [userId, game, kind, detail.slice(0, 300), JSON.stringify(meta)]
  );
}

async function goldOf(c: PoolClient, userId: string): Promise<number> {
  const res = await c.query<{ gold: number }>('SELECT gold FROM wallets WHERE user_id = $1', [userId]);
  return Number(res.rows[0]?.gold ?? 0);
}

async function chargeStake(c: PoolClient, userId: string, game: BetGame, bet: number, roundId: string) {
  await moveGold(c, {
    userId,
    amount: -bet,
    type: 'bet_stake',
    refType: 'bet_round',
    refId: roundId,
    meta: { game },
  });
}

async function payPrize(c: PoolClient, userId: string, game: BetGame, amount: number, roundId: string) {
  if (amount <= 0) return;
  await moveGold(c, {
    userId,
    amount,
    type: 'bet_payout',
    refType: 'bet_round',
    refId: roundId,
    meta: { game },
  });
}

function pickSymbol(symbols: JackpotSymbol[]): JackpotSymbol {
  const total = symbols.reduce((sum, symbol) => sum + Math.max(0, symbol.weight), 0);
  let roll = crypto.randomInt(Math.max(1, total));
  for (const symbol of symbols) {
    roll -= Math.max(0, symbol.weight);
    if (roll < 0) return symbol;
  }
  return symbols[symbols.length - 1];
}

/** The rocket multiplier for `seconds` of flight — shared rule with the client display. */
export function rocketMultiplierAt(
  seconds: number,
  growth = ROCKET_DEFAULT.growth,
  max = ROCKET_DEFAULT.maxMultiplier
): number {
  const safeSeconds = Math.max(0, Math.min(120, seconds));
  const raw = Math.exp(growth * safeSeconds);
  return Math.min(max, Math.floor(raw * 100) / 100);
}

function drawCrash(houseEdge: number): number {
  const edge = Math.min(0.4, Math.max(0, Number(houseEdge) || 0));
  const u = crypto.randomInt(1, 1_000_000) / 1_000_000;
  if (u > 1 - edge) return 1;
  const crash = (1 - edge) / (1 - u);
  return Math.max(1, Math.floor(crash * 100) / 100);
}

function rocketState(row: BetRoundRow, config: RocketConfig) {
  const startedAt = new Date(row.created_at).getTime();
  const elapsed = Math.max(0, (Date.now() - startedAt) / 1000);
  const live = rocketMultiplierAt(elapsed, config.growth, config.maxMultiplier);
  const finished = row.status !== 'playing';
  const crash = finished ? Number(row.result?.crash ?? row.secret ?? 0) : null;
  return {
    ...serializeRound(row),
    startedAt: row.created_at,
    serverNow: new Date().toISOString(),
    liveMultiplier: finished ? Number(row.multiplier) : live,
    crash,
  };
}

/** Closes rockets whose explosion time already passed (a player who closed the app). */
export async function settleStaleRockets(userId?: string): Promise<void> {
  const settings = await loadSettings('rocket');
  const config = settings.config as unknown as RocketConfig;
  const rows = await q<BetRoundRow>(
    `SELECT * FROM bet_rounds
      WHERE game_key = 'rocket' AND status = 'playing'${userId ? ' AND user_id = $1' : ''}`,
    userId ? [userId] : []
  );
  for (const row of rows) {
    const elapsed = (Date.now() - new Date(row.created_at).getTime()) / 1000;
    const crash = Number(row.secret);
    if (rocketMultiplierAt(elapsed, config.growth, config.maxMultiplier) < crash) continue;
    await q(
      `UPDATE bet_rounds
          SET status = 'lost', result = $2::jsonb, settled_at = now()
        WHERE id = $1 AND status = 'playing'`,
      [row.id, JSON.stringify({ crash })]
    );
  }
}

export async function betGamesSnapshot(userId: string) {
  await settleStaleRockets(userId);
  const settingsRows = await q<BetSettingsRow>(
    'SELECT game_key, is_enabled, min_bet, max_bet, config FROM bet_game_settings ORDER BY game_key'
  );
  const rocketSettings = settingsRows.find((row) => row.game_key === 'rocket');
  const rocketConfig = (rocketSettings?.config ?? ROCKET_DEFAULT) as unknown as RocketConfig;
  const gold = await one<{ gold: number }>('SELECT gold FROM wallets WHERE user_id = $1', [userId]);
  const recent = await q<BetRoundRow>(
    'SELECT * FROM bet_rounds WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20',
    [userId]
  );
  const stats = await one<{ rounds: number; staked: number; paid: number; wins: number }>(
    `SELECT count(*)::int AS rounds,
            coalesce(sum(bet), 0) AS staked,
            coalesce(sum(payout), 0) AS paid,
            count(*) FILTER (WHERE payout > bet)::int AS wins
       FROM bet_rounds WHERE user_id = $1`,
    [userId]
  );
  const open = await one<BetRoundRow>(
    `SELECT * FROM bet_rounds
      WHERE user_id = $1 AND game_key = 'rocket' AND status = 'playing'
      ORDER BY created_at DESC LIMIT 1`,
    [userId]
  );
  return {
    gold: Number(gold?.gold ?? 0),
    games: settingsRows.map(serializeSettings),
    recent: recent.map(serializeRound),
    stats: {
      rounds: Number(stats?.rounds ?? 0),
      staked: Number(stats?.staked ?? 0),
      paid: Number(stats?.paid ?? 0),
      wins: Number(stats?.wins ?? 0),
    },
    openRound: open ? rocketState(open, rocketConfig) : null,
    rocket: {
      growth: rocketConfig.growth ?? ROCKET_DEFAULT.growth,
      maxMultiplier: rocketConfig.maxMultiplier ?? ROCKET_DEFAULT.maxMultiplier,
    },
  };
}

export async function playJackpot(userId: string, body: { bet?: unknown; requestId?: unknown }) {
  const settings = await loadSettings('jackpot');
  const bet = validateBet(settings, body.bet);
  const key = requestKey(body.requestId);
  const config = settings.config as unknown as JackpotConfig;
  const symbols = (config.symbols ?? []).filter((symbol) => Number(symbol.weight) > 0);
  if (!symbols.length) throw new HttpError(503, 'اللعبة غير مهيأة', 'game_unconfigured');

  return tx(async (c) => {
    const existing = await c.query<BetRoundRow>(
      'SELECT * FROM bet_rounds WHERE user_id = $1 AND request_id = $2',
      [userId, key]
    );
    if (existing.rows[0]) return { ...serializeRound(existing.rows[0]), gold: await goldOf(c, userId) };

    const reels = [pickSymbol(symbols), pickSymbol(symbols), pickSymbol(symbols)];
    const counts = new Map<string, number>();
    reels.forEach((reel) => counts.set(reel.id, (counts.get(reel.id) ?? 0) + 1));

    let multiplier = 0;
    let matched: string | null = null;
    const triple = [...counts.entries()].find(([, count]) => count === 3);
    if (triple) {
      const symbol = symbols.find((item) => item.id === triple[0]);
      multiplier = Number(symbol?.triple ?? 0);
      matched = symbol?.id ?? null;
    } else {
      const pair = [...counts.entries()].find(([, count]) => count === 2);
      if (pair) {
        const symbol = symbols.find((item) => item.id === pair[0]);
        if (symbol && Number(symbol.pair) > 0) {
          multiplier = Number(symbol.pair);
          matched = symbol.id;
        }
      }
    }

    const payout = Math.floor(bet * multiplier);
    const inserted = await c.query<BetRoundRow>(
      `INSERT INTO bet_rounds (user_id, game_key, bet, pick, result, multiplier, payout, status, request_id, settled_at)
       VALUES ($1, 'jackpot', $2, '{}'::jsonb, $3::jsonb, $4, $5, 'settled', $6, now())
       RETURNING *`,
      [
        userId,
        bet,
        JSON.stringify({
          reels: reels.map((reel) => reel.id),
          emojis: reels.map((reel) => reel.emoji),
          matched,
        }),
        multiplier,
        payout,
        key,
      ]
    );
    const row = inserted.rows[0];
    await chargeStake(c, userId, 'jackpot', bet, row.id);
    await payPrize(c, userId, 'jackpot', payout, row.id);
    return { ...serializeRound(row), gold: await goldOf(c, userId) };
  });
}

export async function playRoulette(
  userId: string,
  body: { bet?: unknown; betType?: unknown; number?: unknown; requestId?: unknown }
) {
  const settings = await loadSettings('roulette');
  const bet = validateBet(settings, body.bet);
  const key = requestKey(body.requestId);
  const config = settings.config as unknown as RouletteConfig;
  const payouts = config.payouts ?? ROULETTE_DEFAULT.payouts;

  const betType = String(body.betType ?? '').trim();
  const allowed = ['number', 'red', 'black', 'green', 'even', 'odd', 'low', 'high', 'dozen1', 'dozen2', 'dozen3'];
  if (!allowed.includes(betType)) throw new HttpError(400, 'نوع الرهان غير معروف', 'invalid_bet_type');

  let picked: number | null = null;
  if (betType === 'number') {
    picked = Math.trunc(Number(body.number));
    if (!Number.isFinite(picked) || picked < 0 || picked > 36) {
      throw new HttpError(400, 'الرقم بين 0 و 36', 'invalid_number');
    }
  }

  return tx(async (c) => {
    const existing = await c.query<BetRoundRow>(
      'SELECT * FROM bet_rounds WHERE user_id = $1 AND request_id = $2',
      [userId, key]
    );
    if (existing.rows[0]) return { ...serializeRound(existing.rows[0]), gold: await goldOf(c, userId) };

    const spin = crypto.randomInt(37);
    const color = rouletteColor(spin);

    let multiplier = 0;
    if (betType === 'number') multiplier = picked === spin ? Number(payouts.number ?? 36) : 0;
    else if (betType === 'green') multiplier = spin === 0 ? Number(payouts.number ?? 36) : 0;
    else if (betType === 'red') multiplier = color === 'red' ? Number(payouts.red ?? 2) : 0;
    else if (betType === 'black') multiplier = color === 'black' ? Number(payouts.black ?? 2) : 0;
    else if (betType === 'even') multiplier = spin !== 0 && spin % 2 === 0 ? Number(payouts.even ?? 2) : 0;
    else if (betType === 'odd') multiplier = spin % 2 === 1 ? Number(payouts.odd ?? 2) : 0;
    else if (betType === 'low') multiplier = spin >= 1 && spin <= 18 ? Number(payouts.low ?? 2) : 0;
    else if (betType === 'high') multiplier = spin >= 19 && spin <= 36 ? Number(payouts.high ?? 2) : 0;
    else if (betType === 'dozen1') multiplier = spin >= 1 && spin <= 12 ? Number(payouts.dozen ?? 3) : 0;
    else if (betType === 'dozen2') multiplier = spin >= 13 && spin <= 24 ? Number(payouts.dozen ?? 3) : 0;
    else if (betType === 'dozen3') multiplier = spin >= 25 && spin <= 36 ? Number(payouts.dozen ?? 3) : 0;

    const payout = Math.floor(bet * multiplier);
    const inserted = await c.query<BetRoundRow>(
      `INSERT INTO bet_rounds (user_id, game_key, bet, pick, result, multiplier, payout, status, request_id, settled_at)
       VALUES ($1, 'roulette', $2, $3::jsonb, $4::jsonb, $5, $6, 'settled', $7, now())
       RETURNING *`,
      [
        userId,
        bet,
        JSON.stringify({ type: betType, number: picked }),
        JSON.stringify({ number: spin, color }),
        multiplier,
        payout,
        key,
      ]
    );
    const row = inserted.rows[0];
    await chargeStake(c, userId, 'roulette', bet, row.id);
    await payPrize(c, userId, 'roulette', payout, row.id);
    return { ...serializeRound(row), gold: await goldOf(c, userId) };
  });
}

export async function startRocket(userId: string, body: { bet?: unknown; requestId?: unknown }) {
  const settings = await loadSettings('rocket');
  const bet = validateBet(settings, body.bet);
  const key = requestKey(body.requestId);
  const config = settings.config as unknown as RocketConfig;

  return tx(async (c) => {
    const existing = await c.query<BetRoundRow>(
      'SELECT * FROM bet_rounds WHERE user_id = $1 AND request_id = $2',
      [userId, key]
    );
    if (existing.rows[0]) return rocketState(existing.rows[0], config);

    const open = await c.query<BetRoundRow>(
      `SELECT * FROM bet_rounds
        WHERE user_id = $1 AND game_key = 'rocket' AND status = 'playing'
        ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [userId]
    );
    if (open.rows[0]) {
      const state = rocketState(open.rows[0], config);
      if (state.liveMultiplier < Number(open.rows[0].secret)) {
        throw new HttpError(409, 'لديك جولة صاروخ مفتوحة', 'round_open', { round: state });
      }
      await c.query(
        `UPDATE bet_rounds SET status = 'lost', result = $2::jsonb, settled_at = now()
          WHERE id = $1 AND status = 'playing'`,
        [open.rows[0].id, JSON.stringify({ crash: Number(open.rows[0].secret) })]
      );
    }

    const crash = drawCrash(config.houseEdge ?? ROCKET_DEFAULT.houseEdge);
    const inserted = await c.query<BetRoundRow>(
      `INSERT INTO bet_rounds (user_id, game_key, bet, pick, result, secret, multiplier, payout, status, request_id)
       VALUES ($1, 'rocket', $2, '{}'::jsonb, '{}'::jsonb, $3, 1, 0, 'playing', $4)
       RETURNING *`,
      [userId, bet, crash, key]
    );
    const row = inserted.rows[0];
    await chargeStake(c, userId, 'rocket', bet, row.id);
    const state = rocketState(row, config);
    return { ...state, gold: await goldOf(c, userId) };
  });
}

export async function cashoutRocket(userId: string, roundId: string) {
  if (!isUuid(roundId)) throw new HttpError(404, 'الجولة غير موجودة', 'not_found');
  const settings = await loadSettings('rocket');
  const config = settings.config as unknown as RocketConfig;

  return tx(async (c) => {
    const res = await c.query<BetRoundRow>(
      'SELECT * FROM bet_rounds WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [roundId, userId]
    );
    const row = res.rows[0];
    if (!row) throw new HttpError(404, 'الجولة غير موجودة', 'not_found');
    if (row.game_key !== 'rocket') throw new HttpError(400, 'ليست جولة صاروخ', 'wrong_game');

    if (row.status !== 'playing') {
      return { ...rocketState(row, config), crashed: row.status === 'lost', gold: await goldOf(c, userId) };
    }

    const elapsed = Math.max(0, (Date.now() - new Date(row.created_at).getTime()) / 1000);
    const crash = Number(row.secret);
    const live = rocketMultiplierAt(elapsed, config.growth, config.maxMultiplier);

    if (live >= crash) {
      await c.query(
        `UPDATE bet_rounds SET status = 'lost', result = $2::jsonb, settled_at = now()
          WHERE id = $1 AND status = 'playing'`,
        [row.id, JSON.stringify({ crash })]
      );
      await logEvent(c, userId, 'rocket', 'late_cashout', 'cashout after the explosion', {
        roundId: row.id,
        elapsed: Number(elapsed.toFixed(2)),
        live,
        crash,
      });
      const fresh = await c.query<BetRoundRow>('SELECT * FROM bet_rounds WHERE id = $1', [row.id]);
      return { ...rocketState(fresh.rows[0], config), crashed: true, gold: await goldOf(c, userId) };
    }

    const multiplier = Math.max(1, live);
    const payout = Math.floor(Number(row.bet) * multiplier);
    const updated = await c.query<BetRoundRow>(
      `UPDATE bet_rounds
          SET status = 'settled', multiplier = $2, payout = $3, result = $4::jsonb, settled_at = now()
        WHERE id = $1
        RETURNING *`,
      [row.id, multiplier, payout, JSON.stringify({ crash })]
    );
    await payPrize(c, userId, 'rocket', payout, row.id);
    return { ...rocketState(updated.rows[0], config), crashed: false, gold: await goldOf(c, userId) };
  });
}

/** Live state of one rocket round; also closes it when the explosion already passed. */
export async function rocketRound(userId: string, roundId: string) {
  if (!isUuid(roundId)) throw new HttpError(404, 'الجولة غير موجودة', 'not_found');
  await settleStaleRockets(userId);
  const row = await one<BetRoundRow>('SELECT * FROM bet_rounds WHERE id = $1 AND user_id = $2', [roundId, userId]);
  if (!row) throw new HttpError(404, 'الجولة غير موجودة', 'not_found');
  const settings = await loadSettings('rocket');
  return rocketState(row, settings.config as unknown as RocketConfig);
}

export async function betHistory(userId: string, game: BetGame | null, limit: number) {
  const rows = await q<BetRoundRow>(
    `SELECT * FROM bet_rounds
      WHERE user_id = $1${game ? ' AND game_key = $3' : ''}
      ORDER BY created_at DESC LIMIT $2`,
    game ? [userId, limit, game] : [userId, limit]
  );
  return rows.map(serializeRound);
}

/* ------------------------------ administration ------------------------------ */

function sanitizeConfig(game: BetGame, raw: unknown): Record<string, unknown> {
  const value = (raw ?? {}) as Record<string, unknown>;
  if (game === 'jackpot') {
    const symbols = Array.isArray(value.symbols) ? value.symbols : [];
    const clean = symbols
      .map((item) => {
        const symbol = item as Record<string, unknown>;
        return {
          id: String(symbol.id ?? '').slice(0, 24),
          emoji: String(symbol.emoji ?? '').slice(0, 8),
          weight: Math.max(0, Math.min(10000, Math.trunc(Number(symbol.weight) || 0))),
          triple: Math.max(0, Math.min(100000, Number(symbol.triple) || 0)),
          pair: Math.max(0, Math.min(1000, Number(symbol.pair) || 0)),
        };
      })
      .filter((symbol) => symbol.id && symbol.weight > 0);
    if (!clean.length) throw new HttpError(400, 'جدول الرموز فارغ', 'invalid_config');
    return { symbols: clean };
  }
  if (game === 'roulette') {
    const payoutsRaw = (value.payouts ?? {}) as Record<string, unknown>;
    const payouts: Record<string, number> = {};
    for (const key of ['number', 'red', 'black', 'even', 'odd', 'low', 'high', 'dozen']) {
      payouts[key] = Math.max(1, Math.min(1000, Number(payoutsRaw[key]) || ROULETTE_DEFAULT.payouts[key]));
    }
    return { payouts };
  }
  const houseEdge = Number(value.houseEdge);
  const growth = Number(value.growth);
  const maxMultiplier = Number(value.maxMultiplier);
  return {
    houseEdge: Math.min(0.4, Math.max(0, Number.isFinite(houseEdge) ? houseEdge : ROCKET_DEFAULT.houseEdge)),
    growth: Math.min(0.5, Math.max(0.02, Number.isFinite(growth) ? growth : ROCKET_DEFAULT.growth)),
    maxMultiplier: Math.min(
      1000,
      Math.max(1.2, Number.isFinite(maxMultiplier) ? maxMultiplier : ROCKET_DEFAULT.maxMultiplier)
    ),
  };
}

export async function updateBetGameSettings(
  game: BetGame,
  patch: { enabled?: unknown; minBet?: unknown; maxBet?: unknown; config?: unknown }
) {
  const current = await loadSettings(game);
  const minBet = Math.max(1, Math.trunc(Number(patch.minBet ?? current.min_bet) || 0));
  const maxBet = Math.max(minBet, Math.trunc(Number(patch.maxBet ?? current.max_bet) || 0));
  const enabled = patch.enabled === undefined ? current.is_enabled : Boolean(patch.enabled);
  const config = patch.config === undefined ? current.config : sanitizeConfig(game, patch.config);

  const row = await one<BetSettingsRow>(
    `UPDATE bet_game_settings
        SET is_enabled = $2, min_bet = $3, max_bet = $4, config = $5::jsonb, updated_at = now()
      WHERE game_key = $1
      RETURNING game_key, is_enabled, min_bet, max_bet, config`,
    [game, enabled, minBet, maxBet, JSON.stringify(config)]
  );
  return serializeSettings(row as BetSettingsRow);
}

export async function adminBetOverview() {
  await ensureBetGameSettings();
  const settingsRows = await q<BetSettingsRow>(
    'SELECT game_key, is_enabled, min_bet, max_bet, config FROM bet_game_settings ORDER BY game_key'
  );
  const totals = await q<{ game_key: BetGame; rounds: number; staked: number; paid: number; wins: number }>(
    `SELECT game_key,
            count(*)::int AS rounds,
            coalesce(sum(bet), 0) AS staked,
            coalesce(sum(payout), 0) AS paid,
            count(*) FILTER (WHERE payout > bet)::int AS wins
       FROM bet_rounds GROUP BY game_key`
  );
  const recent = await q<BetRoundRow & { display_name: string; username: string }>(
    `SELECT r.*, u.display_name, u.username
       FROM bet_rounds r JOIN users u ON u.id = r.user_id
      ORDER BY r.created_at DESC LIMIT 100`
  );
  const events = await q<{
    id: string;
    kind: string;
    detail: string;
    game_key: string | null;
    created_at: string;
    display_name: string | null;
    username: string | null;
  }>(
    `SELECT e.id, e.kind, e.detail, e.game_key, e.created_at, u.display_name, u.username
       FROM bet_game_events e LEFT JOIN users u ON u.id = e.user_id
      ORDER BY e.created_at DESC LIMIT 100`
  );
  const open = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM bet_rounds WHERE game_key = 'rocket' AND status = 'playing'`
  );

  return {
    settings: settingsRows.map(serializeSettings),
    totals: totals.map((row) => ({
      game: row.game_key,
      label: GAME_LABEL[row.game_key],
      rounds: Number(row.rounds),
      staked: Number(row.staked),
      paid: Number(row.paid),
      wins: Number(row.wins),
      net: Number(row.staked) - Number(row.paid),
    })),
    recent: recent.map((row) => ({
      ...serializeRound(row),
      player: row.display_name,
      username: row.username,
    })),
    events: events.map((row) => ({
      id: row.id,
      kind: row.kind,
      detail: row.detail,
      game: row.game_key,
      player: row.display_name ? `${row.display_name} (${row.username})` : '—',
      createdAt: row.created_at,
    })),
    openRockets: Number(open?.n ?? 0),
  };
}
