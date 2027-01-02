/**
 * «قسم الألعاب» — the hub's real data, in one read.
 *
 * Everything here is computed from the games' own tables: the open tables and the
 * seated members, the members searching for a match right now, the rooms still
 * waiting for players, the entry fee each game really charges, and the caller's
 * own missions and achievements from `gameProgress`. Nothing is stored twice and
 * nothing is invented: a game without an engine has no counters at all, and the
 * client draws it as «قريباً».
 */
import { one, q } from './db';
import { GAME_KEYS, GAME_META, gameProgressOverview, type GameAchievement, type GameKey } from './gameProgress';
import { getGamesHubConfig, type GamesHubCard, type GamesHubConfig } from './gamesHubSettings';
import { ludoQueueCounts } from './ludoMatchmaking';
import { getLudoSettings } from './ludo';
import { rewardOverview } from './rewardCenter';

export interface GameCount {
  rooms: number;
  players: number;
}

export type GameCounts = Partial<Record<GameKey, GameCount>>;

/** A waiting table a member can walk into from the hub. */
export interface HubRoom {
  id: string;
  game: 'ludo' | 'jackaroo';
  name: string;
  mode: 'public' | 'private';
  code: string | null;
  maxPlayers: number;
  seated: number;
  /** Seats still free, so «المقاعد المتاحة» is a real number. */
  seats: number;
  fee: number;
  status: 'waiting';
  hostName: string | null;
  hostAvatar: string | null;
}

/** One row of «المهام والجوائز»: a reward-center task or a game mission. */
export interface HubTask {
  /** `reward:<key>` or `<game>:<mission>` — the claim route is chosen from this. */
  id: string;
  source: 'reward' | 'mission';
  game: GameKey | null;
  gameName: string;
  title: string;
  hint: string;
  period: 'daily' | 'weekly';
  progress: number;
  target: number;
  reward: number;
  currency: 'diamonds' | 'gold';
  completed: boolean;
  claimed: boolean;
}

export interface HubAchievement extends GameAchievement {
  id: string;
  game: GameKey;
  gameName: string;
  percent: number;
}

export interface HubGameCard extends GamesHubCard {
  /** What the server really charges to open a table of this game. */
  entryFee: number;
  currency: 'gold';
  rooms: number;
  players: number;
  /** `ready` = the engine exists; `soon` = the card is drawn as «قريباً». */
  status: 'ready' | 'soon';
}

export interface GamesHubOverview {
  config: Omit<GamesHubConfig, 'cards'> & { cards: GamesHubCard[] };
  games: HubGameCard[];
  sizes: { waiting: Record<string, number>; total: number };
  rooms: HubRoom[];
  tasks: { daily: HubTask[]; weekly: HubTask[]; dice: HubTask[]; wins: HubTask[] };
  login: {
    canClaim: boolean;
    todayClaimed: boolean;
    day: number;
    weekName: string;
    resetsAt: string;
    days: { day: number; claimed: boolean; isToday: boolean; coins: number; label: string }[];
  };
  achievements: HubAchievement[];
  stats: { played: number; wins: number; points: number; level: number };
  claimable: number;
}

/** Open tables and the distinct members seated in them, for one game's tables. */
async function liveCount(matches: string, players: string): Promise<GameCount> {
  const rows = await q<{ rooms: number; players: number }>(
    `SELECT COUNT(DISTINCT m.id)::int AS rooms, COUNT(DISTINCT p.user_id)::int AS players
       FROM ${matches} m
       LEFT JOIN ${players} p ON p.match_id = m.id
      WHERE m.status IN ('waiting', 'playing')`
  );
  const first = rows[0];
  return { rooms: Number(first?.rooms ?? 0), players: Number(first?.players ?? 0) };
}

/** `{ ludo: { rooms, players }, jackaroo: …, carrom: … }` — live, never cached. */
export async function liveGameCounts(): Promise<GameCounts> {
  const [ludo, jackaroo, carrom] = await Promise.all([
    liveCount('ludo_matches', 'ludo_players'),
    liveCount('jackaroo_matches', 'jackaroo_players'),
    liveCount('game_matches', 'game_players'),
  ]);
  return { ludo, jackaroo, carrom };
}

/** Every public table still waiting for players, newest first, both games. */
export async function openHubRooms(userId: string): Promise<HubRoom[]> {
  const [ludoRows, jackarooRows] = await Promise.all([
    q<{
      id: string;
      mode: 'public' | 'private';
      code: string | null;
      max_players: number;
      entry_fee: number;
      seated: number;
      host_name: string | null;
      host_avatar: string | null;
    }>(
      `SELECT m.id, m.mode, m.code, m.max_players, m.entry_fee,
              (SELECT count(*)::int FROM ludo_players p WHERE p.match_id = m.id) AS seated,
              u.display_name AS host_name, u.avatar_url AS host_avatar
         FROM ludo_matches m LEFT JOIN users u ON u.id = m.host_id
        WHERE m.status = 'waiting' AND m.mode = 'public'
          AND NOT EXISTS (SELECT 1 FROM ludo_players p WHERE p.match_id = m.id AND p.user_id = $1)
        ORDER BY m.created_at DESC
        LIMIT 8`,
      [userId]
    ),
    q<{
      id: string;
      code: string | null;
      max_players: number;
      seated: number;
      host_name: string | null;
      host_avatar: string | null;
    }>(
      `SELECT m.id, m.code, 4 AS max_players,
              (SELECT count(*)::int FROM jackaroo_players p WHERE p.match_id = m.id) AS seated,
              u.display_name AS host_name, u.avatar_url AS host_avatar
         FROM jackaroo_matches m JOIN users u ON u.id = m.host_id
        WHERE m.status = 'waiting' AND m.mode = 'public'
          AND NOT EXISTS (SELECT 1 FROM jackaroo_players p WHERE p.match_id = m.id AND p.user_id = $1)
        ORDER BY m.created_at DESC
        LIMIT 8`,
      [userId]
    ),
  ]);

  const rooms: HubRoom[] = [
    ...ludoRows.map((row) => ({
      id: row.id,
      game: 'ludo' as const,
      name: 'لودو',
      mode: row.mode,
      code: row.code,
      maxPlayers: Number(row.max_players),
      seated: Number(row.seated),
      seats: Math.max(0, Number(row.max_players) - Number(row.seated)),
      fee: Number(row.entry_fee),
      status: 'waiting' as const,
      hostName: row.host_name,
      hostAvatar: row.host_avatar,
    })),
    ...jackarooRows.map((row) => ({
      id: row.id,
      game: 'jackaroo' as const,
      name: 'جاكارو',
      mode: 'public' as const,
      code: row.code,
      maxPlayers: Number(row.max_players),
      seated: Number(row.seated),
      seats: Math.max(0, Number(row.max_players) - Number(row.seated)),
      fee: 0,
      status: 'waiting' as const,
      hostName: row.host_name,
      hostAvatar: row.host_avatar,
    })),
  ];
  return rooms.slice(0, 12);
}

/** The fee the games really charge today (never a hub-only number). */
async function gameFees(): Promise<Record<GameKey, number>> {
  const [ludo, carrom] = await Promise.all([
    getLudoSettings().catch(() => null),
    one<{ entry_fee: number }>('SELECT entry_fee FROM game_settings WHERE id = true').catch(() => null),
  ]);
  return {
    ludo: Number(ludo?.entryFee ?? 0),
    jackaroo: 0,
    carrom: Number(carrom?.entry_fee ?? 0),
  };
}

const GAME_CARD_KEYS: Record<string, GameKey | null> = {
  ludo: 'ludo',
  jackaroo: 'jackaroo',
  kerm: 'carrom',
  carrom: 'carrom',
};

function taskFromMission(game: GameKey, mission: {
  key: string;
  title: string;
  hint: string;
  period: 'day' | 'week';
  target: number;
  progress: number;
  reward: number;
  claimed: boolean;
}): HubTask {
  return {
    id: `${game}:${mission.key}`,
    source: 'mission',
    game,
    gameName: GAME_META[game].name,
    title: mission.title,
    hint: mission.hint,
    period: mission.period === 'week' ? 'weekly' : 'daily',
    progress: mission.progress,
    target: mission.target,
    reward: mission.reward,
    currency: 'gold',
    completed: mission.progress >= mission.target,
    claimed: mission.claimed,
  };
}

/**
 * The whole hub for one member. `tasks` merges the reward center's own tasks with
 * the three games' missions (the dice re-roll and the win missions included), and
 * every claim route the client uses already exists — the hub adds no money path.
 */
export async function gamesHubOverview(userId: string): Promise<GamesHubOverview> {
  // The three per-game reads run beside the hub's own, so one screen costs one round.
  const progressRead = Promise.all(GAME_KEYS.map((key) => gameProgressOverview(userId, key)));
  const [config, counts, fees, waiting, rooms, rewards] = await Promise.all([
    getGamesHubConfig(),
    liveGameCounts(),
    gameFees(),
    ludoQueueCounts(),
    openHubRooms(userId),
    rewardOverview(userId),
  ]);
  const progress = await progressRead;

  const games: HubGameCard[] = config.cards.map((card) => {
    const gameKey = GAME_CARD_KEYS[card.key] ?? null;
    const live = gameKey ? counts[gameKey] : undefined;
    return {
      ...card,
      entryFee: gameKey ? fees[gameKey] : 0,
      currency: 'gold',
      rooms: Number(live?.rooms ?? 0),
      players: Number(live?.players ?? 0),
      status: card.to ? 'ready' : 'soon',
    };
  });

  const missions = progress.flatMap((overview) => overview.missions.map((mission) => taskFromMission(overview.game, mission)));
  const achievements: HubAchievement[] = progress.flatMap((overview) =>
    overview.achievements.map((achievement) => ({
      ...achievement,
      id: `${overview.game}:${achievement.key}`,
      game: overview.game,
      gameName: GAME_META[overview.game].name,
      percent: achievement.target > 0 ? Math.min(100, Math.round((achievement.progress / achievement.target) * 100)) : 0,
    }))
  );

  const rewardTasks: HubTask[] = rewards.tasks.map((task) => ({
    id: `reward:${task.key}`,
    source: 'reward',
    game: null,
    gameName: 'مركز المكافآت',
    title: task.title,
    hint: task.description,
    period: task.kind,
    progress: task.progress,
    target: task.target,
    reward: task.coins,
    currency: 'diamonds',
    completed: task.completed,
    claimed: task.claimed,
  }));

  const daily = [...rewardTasks.filter((task) => task.period === 'daily'), ...missions.filter((task) => task.period === 'daily')];
  const weekly = [...rewardTasks.filter((task) => task.period === 'weekly'), ...missions.filter((task) => task.period === 'weekly')];
  const dice = missions.filter((task) => task.game === 'ludo' && task.id.endsWith(':reroll_1'));
  const wins = missions.filter((task) => /:win_/.test(task.id));

  const totalWaiting = Object.values(waiting).reduce((sum, value) => sum + Number(value || 0), 0);
  const played = progress.reduce((sum, overview) => sum + overview.played, 0);
  const won = progress.reduce((sum, overview) => sum + overview.won, 0);
  const points = progress.reduce((sum, overview) => sum + overview.points, 0);
  const level = progress.reduce((best, overview) => Math.max(best, overview.level), 1);

  return {
    config,
    games,
    sizes: { waiting: waiting as Record<string, number>, total: totalWaiting },
    rooms,
    tasks: { daily, weekly, dice, wins },
    login: {
      canClaim: rewards.checkin.canClaim,
      todayClaimed: rewards.checkin.todayClaimed,
      day: rewards.checkin.day,
      weekName: rewards.checkin.weekName,
      resetsAt: rewards.checkin.resetsAt,
      days: rewards.checkin.days.map((day) => ({
        day: day.day,
        claimed: day.claimed,
        isToday: day.isToday,
        coins: day.items.reduce((sum, item) => sum + Number(item.amount ?? 0), 0),
        label: day.items
          .map((item) => (item.kind === 'coins' ? `${item.amount ?? 0} ماس` : (item.name ?? '')))
          .filter(Boolean)
          .join(' + '),
      })),
    },
    achievements,
    stats: { played, wins: won, points, level },
    claimable: [...daily, ...weekly].filter((task) => task.completed && !task.claimed).length,
  };
}

/** Cancels a table that has not started yet. No money is ever charged before start. */
export async function cancelWaitingRoom(game: string, matchId: string): Promise<{ cancelled: boolean }> {
  const table = game === 'jackaroo' ? 'jackaroo_matches' : game === 'ludo' ? 'ludo_matches' : null;
  if (!table) return { cancelled: false };
  const rows = await q(
    `UPDATE ${table} SET status = 'cancelled'
      WHERE id = $1 AND status = 'waiting'
      RETURNING id`,
    [matchId]
  );
  return { cancelled: rows.length > 0 };
}
