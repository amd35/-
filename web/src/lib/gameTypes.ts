/** Shared «كيرم» (CARROM) client types (mirrors the server payloads). */

export type StoneColor = 'white' | 'black';
export type StoneTone = StoneColor | 'queen';

export interface StoneState {
  id: string;
  color: StoneTone;
  x: number;
  y: number;
}

export type QueenState = 'board' | 'pending' | 'taken';

export interface MatchState {
  stones: StoneState[];
  striker: { x: number; y: number };
  turn: StoneColor;
  scores: Record<StoneColor, number>;
  shots: Record<StoneColor, number>;
  pocketed: Record<StoneColor, number>;
  queenState: QueenState;
  queenPendingBy: StoneColor | null;
  queenOwner: StoneColor | null;
}

export interface GamePlayer {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  color: StoneColor;
  score: number;
  shots: number;
  level: number;
}

export interface GameMessage {
  id: string;
  userId: string;
  kind: 'text' | 'emoji' | 'system';
  body: string;
  createdAt: string;
}

export interface GameMatchInfo {
  id: string;
  mode: 'quick' | 'private';
  code: string | null;
  status: 'waiting' | 'playing' | 'finished' | 'cancelled';
  entryFee: number;
  pot: number;
  appCut: number;
  prize: number;
  winnerId: string | null;
  turnUserId: string | null;
  state: MatchState | Record<string, never>;
  startedAt: string | null;
  endedAt: string | null;
}

export interface MatchDetail {
  match: GameMatchInfo;
  players: GamePlayer[];
  myColor: StoneColor | null;
  messages: GameMessage[];
  gold: number;
}

export interface GameSettingsInfo {
  enabled: boolean;
  entryFee: number;
  minEntry: number;
  maxEntry: number;
  appPercent: number;
}

export interface GameSnapshot {
  settings: GameSettingsInfo;
  gold: number;
  online: number;
  stats: { played: number; wins: number; losses: number };
  active: { matchId: string; status: string; mode: string; code: string | null; fee: number } | null;
  history: {
    id: string;
    entryFee: number;
    prize: number;
    won: boolean;
    endedAt: string | null;
    opponent: { displayName: string; avatarUrl: string | null };
  }[];
  leaderboard: {
    rank: number;
    userId: string;
    displayName: string;
    avatarUrl: string | null;
    wins: number;
    played: number;
  }[];
  openRooms: { id: string; code: string; entryFee: number; hostName: string; hostAvatar: string | null }[];
}

export const BOARD_SIZE = 1000;
export const RAIL = 70;
export const PLAY_MIN = RAIL;
export const PLAY_MAX = BOARD_SIZE - RAIL;
export const STONE_RADIUS = 21;
export const STRIKER_RADIUS = 33;
export const POCKET_RADIUS = 46;
export const MAX_SHOTS = 30;
export const STONES_PER_SIDE = 9;

/** Base lines of the bottom half; the top half mirrors them. */
export const BASE_LINE_NEAR = 806;
export const BASE_LINE_FAR = 918;

const POCKET_OFFSET = 108;

export const POCKETS = [
  { x: POCKET_OFFSET, y: POCKET_OFFSET },
  { x: BOARD_SIZE - POCKET_OFFSET, y: POCKET_OFFSET },
  { x: POCKET_OFFSET, y: BOARD_SIZE - POCKET_OFFSET },
  { x: BOARD_SIZE - POCKET_OFFSET, y: BOARD_SIZE - POCKET_OFFSET },
];

export function baselineFor(color: StoneColor): number {
  const middle = (BASE_LINE_NEAR + BASE_LINE_FAR) / 2;
  return color === 'white' ? middle : BOARD_SIZE - middle;
}

export const GAME_EMOJIS = ['❤️', '🌹', '😂', '👏', '🔥', '👑', '😮', '😡', '👍', '💪', '🎉', '😎'];
