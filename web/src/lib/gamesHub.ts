/**
 * «قسم الألعاب» — the client side of the hub payload.
 *
 * The server computes every number (`GET /api/games/hub`): the cards, the live
 * counters, the waiting tables, the member's own missions and achievements and the
 * login ladder. Nothing here invents a value or a result, and every claim goes to
 * the route that already owns that reward, so the hub adds no money path of its own.
 */
import { api } from './api';

export type GameKey = 'ludo' | 'jackaroo' | 'carrom';

export interface HubGameCard {
  key: string;
  nameAr: string;
  nameEn: string;
  desc: string;
  cover: string;
  to: string | null;
  enabled: boolean;
  hot: boolean;
  entryFee: number;
  currency: 'gold';
  rooms: number;
  players: number;
  status: 'ready' | 'soon';
}

export interface HubRoom {
  id: string;
  game: 'ludo' | 'jackaroo';
  name: string;
  mode: 'public' | 'private';
  code: string | null;
  maxPlayers: number;
  seated: number;
  seats: number;
  fee: number;
  status: 'waiting';
  hostName: string | null;
  hostAvatar: string | null;
}

export interface HubTask {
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

export interface HubAchievement {
  id: string;
  key: string;
  title: string;
  hint: string;
  target: number;
  progress: number;
  points: number;
  unlocked: boolean;
  game: GameKey;
  gameName: string;
  percent: number;
}

export interface GamesHubOverview {
  config: {
    version: number;
    publishedAt: string | null;
    tasks: { daily: boolean; weekly: boolean; login: boolean; dice: boolean; wins: boolean };
    achievements: { enabled: boolean };
    rooms: { enabled: boolean; quickJoin: boolean; createRoom: boolean; search: boolean };
    effects: { snow: boolean; stars: boolean };
  };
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

export interface GamesLive {
  ludo?: { rooms: number; players: number };
  jackaroo?: { rooms: number; players: number };
  carrom?: { rooms: number; players: number };
  rooms: HubRoom[];
}

/** The whole hub for the signed-in member (one read; the live counters poll separately). */
export function loadGamesHub(): Promise<GamesHubOverview> {
  return api<GamesHubOverview>('/games/hub', { fresh: true });
}

/** Only what changes every few seconds: open tables, seated members and waiting rooms. */
export function loadGamesLive(): Promise<GamesLive> {
  return api<GamesLive>('/games', { fresh: true });
}

/** Claims one completed task on the route that owns it (the server re-checks progress). */
export function claimHubTask(task: HubTask): Promise<unknown> {
  if (task.source === 'reward') {
    return api(`/rewards/tasks/${task.id.replace(/^reward:/, '')}/claim`, { method: 'POST' });
  }
  const [game, ...rest] = task.id.split(':');
  return api(`/game-progress/${game}/missions/${rest.join(':')}/claim`, { method: 'POST' });
}

/** Today's login reward (once per Baghdad day, the server owns the date). */
export function claimLoginReward(): Promise<unknown> {
  return api('/login-rewards/claim', { method: 'POST' });
}
