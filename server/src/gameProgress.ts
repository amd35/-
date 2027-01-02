/**
 * «تقدّم الألعاب» — per-game levels, missions and achievement points for the three
 * games of the games section: لودو (ludo), جاكارو (jackaroo) and كيرم (carrom).
 *
 * Everything is derived from real rows. A match only counts once it is `finished`
 * in its own table (`ludo_players`/`jackaroo_players`/`game_players` joined to
 * their match), and the game-specific mission metric uses a ledger the game
 * already writes: the paid Ludo re-rolls (`transactions.type = 'ludo_reroll'`)
 * and the carrom points stored on `game_players.score`.
 *
 * XP and points only ever enter through `game_xp_events`, whose unique
 * (user, game, kind, ref) key makes a retried request, a replayed socket event or
 * a repeated read count exactly once. Mission rewards are GOLD (the games
 * currency) and the claim row's primary key is the idempotency guard, exactly like
 * `reward_task_claims` in the reward center.
 */

import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { progressOverrides } from './gamesHubSettings';
import { requestRef } from './progression';
import { moveGold } from './wallet';
import { HttpError, iraqDateStr } from './utils';

export const GAME_KEYS = ['ludo', 'jackaroo', 'carrom'] as const;
export type GameKey = (typeof GAME_KEYS)[number];

/** Arabic name and accent colour of each game (the client paints from these). */
export const GAME_META: Record<GameKey, { name: string; accent: string }> = {
  ludo: { name: 'لودو', accent: '#f2b544' },
  jackaroo: { name: 'جاكارو', accent: '#3fbf8f' },
  carrom: { name: 'كيرم', accent: '#7b6cf6' },
};

/** The ladder tops out at 50 game levels, however much XP is earned. */
export const GAME_MAX_LEVEL = 50;

/** A finished table pays the winner 60 and every other seat 20 XP. */
export const GAME_WIN_XP = 60;
export const GAME_PLAY_XP = 20;

export interface GameMission {
  key: string;
  title: string;
  hint: string;
  period: 'day' | 'week';
  target: number;
  progress: number;
  reward: number;
  currency: 'gold';
  claimed: boolean;
}

export interface GameAchievement {
  key: string;
  title: string;
  hint: string;
  target: number;
  progress: number;
  points: number;
  unlocked: boolean;
}

export interface GameProgress {
  game: GameKey;
  name: string;
  accent: string;
  level: number;
  xp: number;
  levelStartXp: number;
  nextLevelXp: number | null;
  points: number;
  played: number;
  won: number;
  missions: GameMission[];
  achievements: GameAchievement[];
}

/** Total XP needed to *reach* a game level (level 1 starts at 0). */
export function xpForGameLevel(level: number): number {
  const n = Math.min(GAME_MAX_LEVEL, Math.max(1, Math.trunc(Number(level) || 1)));
  return 80 * (n - 1) + 12 * (n - 1) ** 2;
}

/** Pure: maps total game XP onto the 1..50 ladder. */
export function gameLevelForXp(xp: number): number {
  const total = Math.max(0, Math.trunc(Number(xp) || 0));
  let level = 1;
  while (level < GAME_MAX_LEVEL && total >= xpForGameLevel(level + 1)) level += 1;
  return level;
}

export function isGameKey(value: unknown): value is GameKey {
  return (GAME_KEYS as readonly string[]).includes(String(value ?? '').trim().toLowerCase());
}

/** Router-facing guard: an unknown game is a clean 404, never a SQL error. */
export function parseGameKey(raw: unknown): GameKey {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!isGameKey(value)) throw new HttpError(404, 'اللعبة غير معروفة', 'unknown_game');
  return value as GameKey;
}

/* ------------------------------------------------------------- achievements */

interface AchievementDef {
  key: string;
  title: string;
  hint: string;
  metric: 'played' | 'won';
  target: number;
  points: number;
}

/** Six per game: three played milestones, three won milestones. */
function achievementSet(): AchievementDef[] {
  return [
    { key: 'play_1', title: 'أول مباراة', hint: 'العب أول مباراة', metric: 'played', target: 1, points: 10 },
    { key: 'play_10', title: 'لاعب منتظم', hint: 'العب 10 مباريات', metric: 'played', target: 10, points: 30 },
    { key: 'play_50', title: 'محترف', hint: 'العب 50 مباراة', metric: 'played', target: 50, points: 100 },
    { key: 'win_1', title: 'أول فوز', hint: 'اربح أول مباراة', metric: 'won', target: 1, points: 10 },
    { key: 'win_5', title: 'خمسة انتصارات', hint: 'اربح 5 مباريات', metric: 'won', target: 5, points: 30 },
    { key: 'win_25', title: 'أسطورة اللعبة', hint: 'اربح 25 مباراة', metric: 'won', target: 25, points: 100 },
  ];
}

function achievementsFor(_game: GameKey): AchievementDef[] {
  return achievementSet();
}

/* ----------------------------------------------------------------- missions */

interface MissionDef {
  key: string;
  title: string;
  hint: string;
  period: 'day' | 'week';
  target: number;
  reward: number;
  points: number;
  metric: 'played' | 'won' | 'extra';
}

/** Three daily missions plus one weekly mission, per game. */
const MISSIONS: Record<GameKey, MissionDef[]> = {
  ludo: [
    { key: 'play_1', title: 'العب مباراة لودو', hint: 'مباراة لودو مكتملة اليوم', period: 'day', target: 1, reward: 100, points: 10, metric: 'played' },
    { key: 'win_1', title: 'اربح مباراة لودو', hint: 'فوز واحد في لودو اليوم', period: 'day', target: 1, reward: 200, points: 15, metric: 'won' },
    { key: 'reroll_1', title: 'أعد رمي النرد', hint: 'إعادة رمي مدفوعة واحدة اليوم', period: 'day', target: 1, reward: 150, points: 10, metric: 'extra' },
    { key: 'play_5', title: 'العب 5 مباريات لودو', hint: 'خمس مباريات لودو هذا الأسبوع', period: 'week', target: 5, reward: 1000, points: 40, metric: 'played' },
  ],
  jackaroo: [
    { key: 'play_1', title: 'العب مباراة جاكارو', hint: 'مباراة جاكارو مكتملة اليوم', period: 'day', target: 1, reward: 100, points: 10, metric: 'played' },
    { key: 'win_1', title: 'اربح مباراة جاكارو', hint: 'فوز واحد في جاكارو اليوم', period: 'day', target: 1, reward: 200, points: 15, metric: 'won' },
    { key: 'win_2', title: 'اربح مباراتين اليوم', hint: 'فوزان في جاكارو اليوم', period: 'day', target: 2, reward: 150, points: 10, metric: 'won' },
    { key: 'play_5', title: 'العب 5 مباريات جاكارو', hint: 'خمس مباريات جاكارو هذا الأسبوع', period: 'week', target: 5, reward: 1000, points: 40, metric: 'played' },
  ],
  carrom: [
    { key: 'play_1', title: 'العب مباراة كيرم', hint: 'مباراة كيرم مكتملة اليوم', period: 'day', target: 1, reward: 100, points: 10, metric: 'played' },
    { key: 'win_1', title: 'اربح مباراة كيرم', hint: 'فوز واحد في كيرم اليوم', period: 'day', target: 1, reward: 200, points: 15, metric: 'won' },
    { key: 'score_10', title: 'اجمع 10 نقاط في الكيرم', hint: 'مجموع نقاطك في مباريات اليوم', period: 'day', target: 10, reward: 150, points: 10, metric: 'extra' },
    { key: 'play_5', title: 'العب 5 مباريات كيرم', hint: 'خمس مباريات كيرم هذا الأسبوع', period: 'week', target: 5, reward: 1000, points: 40, metric: 'played' },
  ],
};

function missionsFor(game: GameKey): MissionDef[] {
  return MISSIONS[game];
}

/**
 * The code's own missions and achievements, for the games panel: the admin edits a
 * reward against these keys, and the claim reads the published override. Nothing is
 * duplicated in the client.
 */
export function missionCatalog() {
  return GAME_KEYS.flatMap((game) =>
    missionsFor(game).map((mission) => ({
      game,
      gameName: GAME_META[game].name,
      key: mission.key,
      title: mission.title,
      period: mission.period,
      target: mission.target,
      reward: mission.reward,
      points: mission.points,
    }))
  );
}

export function achievementCatalog() {
  return GAME_KEYS.flatMap((game) =>
    achievementsFor(game).map((achievement) => ({
      game,
      gameName: GAME_META[game].name,
      key: achievement.key,
      title: achievement.title,
      target: achievement.target,
      points: achievement.points,
    }))
  );
}

/* ------------------------------------------------------------------ periods */

const DAY_MS = 86_400_000;

/** The Monday-based Baghdad week key, so «أسبوعي» resets once a week, not daily. */
function baghdadWeekStart(day = iraqDateStr()): string {
  const [year, month, date] = day.split('-').map(Number);
  const utc = Date.UTC(year, month - 1, date);
  const weekday = (new Date(utc).getUTCDay() + 6) % 7;
  return new Date(utc - weekday * DAY_MS).toISOString().slice(0, 10);
}

function periodKey(period: 'day' | 'week', day: string, week: string): string {
  return period === 'week' ? `w:${week}` : `d:${day}`;
}

/* ----------------------------------------------------------------- counters */

interface GameCounters {
  /** Lifetime finished matches the member took part in, and how many they won. */
  played: number;
  won: number;
  playedToday: number;
  wonToday: number;
  playedWeek: number;
  wonWeek: number;
  /** Game-specific metric of the third daily mission (today / this week). */
  extraToday: number;
  extraWeek: number;
}

interface CounterRow {
  played: number;
  won: number;
  played_today: number;
  won_today: number;
  played_week: number;
  won_week: number;
  extra_today: number;
  extra_week: number;
}

/** The Baghdad date a match really finished (falls back to its creation time). */
const finishedAt = `(COALESCE(m.ended_at, m.created_at) AT TIME ZONE 'Asia/Baghdad')::date`;
const ledgerDay = `(created_at AT TIME ZONE 'Asia/Baghdad')::date`;

function toCounters(row: CounterRow | null): GameCounters {
  return {
    played: Number(row?.played ?? 0),
    won: Number(row?.won ?? 0),
    playedToday: Number(row?.played_today ?? 0),
    wonToday: Number(row?.won_today ?? 0),
    playedWeek: Number(row?.played_week ?? 0),
    wonWeek: Number(row?.won_week ?? 0),
    extraToday: Number(row?.extra_today ?? 0),
    extraWeek: Number(row?.extra_week ?? 0),
  };
}

/**
 * Ludo: a finished round counts once per seated player (`ludo_players.result`),
 * and the third daily mission reads the paid re-rolls the match charged in the
 * diamond ledger (`transactions.type = 'ludo_reroll'`, `six_out` rows excluded
 * exactly like `rerollSpent()` in `ludo.ts`).
 */
async function ludoCounters(userId: string, day: string, week: string): Promise<GameCounters> {
  const row = await one<CounterRow>(
    `SELECT
       (count(*))::int AS played,
       (count(*) FILTER (WHERE p.result = 'win'))::int AS won,
       (count(*) FILTER (WHERE ${finishedAt} = $2::date))::int AS played_today,
       (count(*) FILTER (WHERE p.result = 'win' AND ${finishedAt} = $2::date))::int AS won_today,
       (count(*) FILTER (WHERE ${finishedAt} >= $3::date))::int AS played_week,
       (count(*) FILTER (WHERE p.result = 'win' AND ${finishedAt} >= $3::date))::int AS won_week,
       (count(*) FILTER (WHERE ${finishedAt} = $2::date))::int AS extra_today,
       (count(*) FILTER (WHERE ${finishedAt} >= $3::date))::int AS extra_week
     FROM ludo_players p JOIN ludo_matches m ON m.id = p.match_id
     WHERE p.user_id = $1 AND m.status = 'finished'`,
    [userId, day, week]
  );
  const rerolls = await one<{ today: number; week: number }>(
    `SELECT
       (count(*) FILTER (WHERE ${ledgerDay} = $2::date))::int AS today,
       (count(*) FILTER (WHERE ${ledgerDay} >= $3::date))::int AS week
     FROM transactions
     WHERE user_id = $1 AND type = 'ludo_reroll' AND COALESCE(meta->>'kind', '') <> 'six_out'`,
    [userId, day, week]
  );
  const counters = toCounters(row);
  counters.extraToday = Number(rerolls?.today ?? 0);
  counters.extraWeek = Number(rerolls?.week ?? 0);
  return counters;
}

/**
 * Jackaroo: teams of two, so a seat won when its team is the match's winner team
 * (`jackaroo_players.team = jackaroo_matches.winner_team`, which every finish path
 * — marble, leave, expired turn — writes together with `result = 'win'`).
 */
async function jackarooCounters(userId: string, day: string, week: string): Promise<GameCounters> {
  const won = `(p.result = 'win' OR (m.winner_team IS NOT NULL AND p.team = m.winner_team))`;
  const row = await one<CounterRow>(
    `SELECT
       (count(*))::int AS played,
       (count(*) FILTER (WHERE ${won}))::int AS won,
       (count(*) FILTER (WHERE ${finishedAt} = $2::date))::int AS played_today,
       (count(*) FILTER (WHERE ${won} AND ${finishedAt} = $2::date))::int AS won_today,
       (count(*) FILTER (WHERE ${finishedAt} >= $3::date))::int AS played_week,
       (count(*) FILTER (WHERE ${won} AND ${finishedAt} >= $3::date))::int AS won_week,
       (count(*) FILTER (WHERE ${finishedAt} = $2::date))::int AS extra_today,
       (count(*) FILTER (WHERE ${finishedAt} >= $3::date))::int AS extra_week
     FROM jackaroo_players p JOIN jackaroo_matches m ON m.id = p.match_id
     WHERE p.user_id = $1 AND m.status = 'finished'`,
    [userId, day, week]
  );
  return toCounters(row);
}

/**
 * Carrom: `game_matches.winner_id` is the winner, and the third daily mission adds
 * up the coins the member pocketed, which the engine keeps on `game_players.score`.
 */
async function carromCounters(userId: string, day: string, week: string): Promise<GameCounters> {
  const row = await one<CounterRow>(
    `SELECT
       (count(*))::int AS played,
       (count(*) FILTER (WHERE m.winner_id = p.user_id))::int AS won,
       (count(*) FILTER (WHERE ${finishedAt} = $2::date))::int AS played_today,
       (count(*) FILTER (WHERE m.winner_id = p.user_id AND ${finishedAt} = $2::date))::int AS won_today,
       (count(*) FILTER (WHERE ${finishedAt} >= $3::date))::int AS played_week,
       (count(*) FILTER (WHERE m.winner_id = p.user_id AND ${finishedAt} >= $3::date))::int AS won_week,
       (COALESCE(SUM(p.score) FILTER (WHERE ${finishedAt} = $2::date), 0))::int AS extra_today,
       (COALESCE(SUM(p.score) FILTER (WHERE ${finishedAt} >= $3::date), 0))::int AS extra_week
     FROM game_players p JOIN game_matches m ON m.id = p.match_id
     WHERE p.user_id = $1 AND m.status = 'finished'`,
    [userId, day, week]
  );
  return toCounters(row);
}

async function gameCounters(userId: string, game: GameKey, day: string, week: string): Promise<GameCounters> {
  if (game === 'ludo') return ludoCounters(userId, day, week);
  if (game === 'jackaroo') return jackarooCounters(userId, day, week);
  return carromCounters(userId, day, week);
}

function metricValue(counters: GameCounters, metric: MissionDef['metric'], period: 'day' | 'week'): number {
  if (metric === 'played') return period === 'day' ? counters.playedToday : counters.playedWeek;
  if (metric === 'won') return period === 'day' ? counters.wonToday : counters.wonWeek;
  return period === 'day' ? counters.extraToday : counters.extraWeek;
}

/* ------------------------------------------------------------------- awards */

export interface GameAwardResult {
  awarded: boolean;
  levelUp: number | null;
}

/**
 * Writes one game award inside the caller's transaction: the event row (the
 * idempotency guard) and the per-game totals. A reference that was already used
 * awards nothing, so a retried request can never count twice.
 */
async function awardGameProgressTx(
  c: PoolClient,
  userId: string,
  game: GameKey,
  kind: string,
  refId: string,
  xp: number,
  points: number
): Promise<GameAwardResult> {
  const gainXp = Math.max(0, Math.trunc(Number(xp) || 0));
  const gainPoints = Math.max(0, Math.trunc(Number(points) || 0));
  const inserted = await c.query(
    `INSERT INTO game_xp_events (user_id, game, kind, ref_id, xp, points)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id, game, kind, ref_id) DO NOTHING
     RETURNING id`,
    [userId, game, kind, refId, gainXp, gainPoints]
  );
  if (!inserted.rowCount) return { awarded: false, levelUp: null };

  const updated = await c.query<{ xp: number }>(
    `INSERT INTO game_progress (user_id, game, xp, points)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, game) DO UPDATE
       SET xp = game_progress.xp + EXCLUDED.xp,
           points = game_progress.points + EXCLUDED.points
     RETURNING xp`,
    [userId, game, gainXp, gainPoints]
  );
  const totalXp = Number(updated.rows[0]?.xp ?? 0);
  const level = gameLevelForXp(totalXp);
  const previous = gameLevelForXp(totalXp - gainXp);
  return { awarded: true, levelUp: level > previous ? level : null };
}

/**
 * One award for a member's game progress. The game paths call it fire-and-forget
 * (`void awardGameProgress(...).catch(() => {})`), and the event table's unique
 * key makes a replay a no-op.
 */
export async function awardGameProgress(
  userId: string,
  game: GameKey,
  kind: string,
  refId: string,
  xp: number,
  points = 0
): Promise<GameAwardResult> {
  return tx((c) => awardGameProgressTx(c, userId, game, kind, refId, xp, points));
}

async function unlockedAchievementKeys(userId: string, game: GameKey): Promise<Set<string>> {
  const rows = await q<{ ref_id: string }>(
    `SELECT ref_id FROM game_xp_events
      WHERE user_id = $1 AND game = $2 AND kind = 'achievement'`,
    [userId, game]
  );
  return new Set(rows.map((row) => row.ref_id));
}

/**
 * Unlocks every achievement the member already deserves. The points are paid once
 * (the `game_xp_events` unique key is the guard), so a read path can safely do it
 * and no background loop is needed.
 */
async function unlockAchievements(
  userId: string,
  game: GameKey,
  counters: GameCounters,
  points: Record<string, number> = {}
): Promise<Set<string>> {
  const unlocked = await unlockedAchievementKeys(userId, game);
  for (const achievement of achievementsFor(game)) {
    if (unlocked.has(achievement.key)) continue;
    const value = achievement.metric === 'played' ? counters.played : counters.won;
    if (value < achievement.target) continue;
    try {
      // The administration can re-price an achievement from the games panel; the
      // override is read here so the points paid are the published ones.
      const worth = points[`${game}:${achievement.key}`] ?? achievement.points;
      await awardGameProgress(userId, game, 'achievement', achievement.key, 0, worth);
      unlocked.add(achievement.key);
    } catch (error) {
      console.error('[game-progress] achievement award failed', achievement.key, (error as Error).message);
    }
  }
  return unlocked;
}

/* ----------------------------------------------------------------- overview */

/** Everything the game-progress screen renders for one member and one game. */
export async function gameProgressOverview(userId: string, game: string): Promise<GameProgress> {
  const key = parseGameKey(game);
  const day = iraqDateStr();
  const week = baghdadWeekStart(day);
  const counters = await gameCounters(userId, key, day, week);
  const overrides = await progressOverrides();
  const unlocked = await unlockAchievements(userId, key, counters, overrides.points);

  const [progressRow, claims] = await Promise.all([
    one<{ xp: number; points: number }>(
      'SELECT xp, points FROM game_progress WHERE user_id = $1 AND game = $2',
      [userId, key]
    ),
    q<{ mission_key: string; period_key: string }>(
      'SELECT mission_key, period_key FROM game_mission_claims WHERE user_id = $1 AND game = $2',
      [userId, key]
    ),
  ]);

  const claimedSet = new Set(claims.map((row) => `${row.mission_key}|${row.period_key}`));
  const missions: GameMission[] = missionsFor(key).map((mission) => {
    const progress = metricValue(counters, mission.metric, mission.period);
    return {
      key: mission.key,
      title: mission.title,
      hint: mission.hint,
      period: mission.period,
      target: mission.target,
      progress: Math.min(progress, mission.target),
      reward: overrides.rewards[`${key}:${mission.key}`] ?? mission.reward,
      currency: 'gold',
      claimed: claimedSet.has(`${mission.key}|${periodKey(mission.period, day, week)}`),
    };
  });

  const achievements: GameAchievement[] = achievementsFor(key).map((achievement) => {
    const progress = achievement.metric === 'played' ? counters.played : counters.won;
    return {
      key: achievement.key,
      title: achievement.title,
      hint: achievement.hint,
      target: achievement.target,
      progress: Math.min(progress, achievement.target),
      points: overrides.points[`${key}:${achievement.key}`] ?? achievement.points,
      unlocked: unlocked.has(achievement.key),
    };
  });

  const xp = Number(progressRow?.xp ?? 0);
  const level = gameLevelForXp(xp);
  return {
    game: key,
    name: GAME_META[key].name,
    accent: GAME_META[key].accent,
    level,
    xp,
    levelStartXp: xpForGameLevel(level),
    nextLevelXp: level >= GAME_MAX_LEVEL ? null : xpForGameLevel(level + 1),
    points: Number(progressRow?.points ?? 0),
    played: counters.played,
    won: counters.won,
    missions,
    achievements,
  };
}

/* -------------------------------------------------------------------- claim */

/**
 * Claims one completed mission: the progress is recomputed from the real rows, the
 * claim row is the idempotency guard, and the gold reward plus the mission points
 * land in the same transaction. Returns the fresh overview.
 */
export async function claimGameMission(
  userId: string,
  game: string,
  missionKey: string
): Promise<GameProgress & { goldBalance: number }> {
  const key = parseGameKey(game);
  const mission = missionsFor(key).find((item) => item.key === missionKey);
  if (!mission) throw new HttpError(404, 'المهمة غير موجودة', 'mission_not_found');

  const day = iraqDateStr();
  const week = baghdadWeekStart(day);
  const counters = await gameCounters(userId, key, day, week);
  const progress = metricValue(counters, mission.metric, mission.period);
  if (progress < mission.target) {
    throw new HttpError(409, 'لم تُكمل هذه المهمة بعد', 'mission_locked', {
      progress,
      target: mission.target,
    });
  }

  const period = periodKey(mission.period, day, week);
  // The published reward wins, so the claim pays exactly what the hub showed.
  const overrides = await progressOverrides();
  const reward = overrides.rewards[`${key}:${mission.key}`] ?? mission.reward;
  const points = overrides.points[`${key}:${mission.key}`] ?? mission.points;
  await tx(async (c) => {
    const inserted = await c.query(
      `INSERT INTO game_mission_claims (user_id, game, mission_key, period_key, gold, points)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, game, mission_key, period_key) DO NOTHING
       RETURNING user_id`,
      [userId, key, mission.key, period, reward, points]
    );
    if (!inserted.rowCount) {
      throw new HttpError(409, 'تم استلام مكافأة هذه المهمة', 'mission_claimed');
    }
    await moveGold(c, {
      userId,
      amount: reward,
      type: 'game_mission',
      refType: 'game_mission',
      // A stable reference per (member, game, mission, period): even a replayed
      // credit can only ever pay this mission once.
      refId: requestRef(`game-mission:${userId}:${key}:${mission.key}:${period}`),
      meta: { game: key, mission: mission.key, period, title: mission.title },
    });
    await awardGameProgressTx(c, userId, key, 'mission', `${mission.key}:${period}`, 0, points);
  });

  const overview = await gameProgressOverview(userId, key);
  const wallet = await one<{ gold: number }>('SELECT gold FROM wallets WHERE user_id = $1', [userId]);
  return { ...overview, goldBalance: Number(wallet?.gold ?? 0) };
}
