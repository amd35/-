/** Shared shapes for the TON LUDO GOLD stage (server is the only source of truth). */

export type LudoColor = 'green' | 'red' | 'blue' | 'yellow';
export type Cell = [number, number];

export interface LudoBoardGeometry {
  ring: Cell[];
  home: Record<LudoColor, Cell[]>;
  bases: Record<LudoColor, Cell[]>;
  stars: Cell[];
  start: Record<LudoColor, number>;
  pathLength: number;
  homeStep: number;
}

export interface LudoLastMove {
  color: LudoColor;
  piece: number;
  from: number;
  to: number;
  dice: number;
  captured: { color: LudoColor; piece: number }[];
}

export interface LudoState {
  v: number;
  pieces: Record<LudoColor, number[]>;
  turn: LudoColor;
  dice: number | null;
  sixes: number;
  finished: LudoColor[];
  last: LudoLastMove | null;
}

export interface LudoSkin {
  dice?: { light?: string; dark?: string; glow?: string };
  piece?: { light?: string; dark?: string; glow?: string };
}

export interface LudoPlayer {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  color: LudoColor;
  seat: number;
  piecesHome: number;
  result: string | null;
  isHost: boolean;
  skin: LudoSkin;
}

export interface LudoMatchDetail {
  match: {
    id: string;
    mode: 'public' | 'private';
    code: string | null;
    status: 'waiting' | 'playing' | 'finished' | 'cancelled';
    maxPlayers: number;
    entryFee: number;
    pot: number;
    appCut: number;
    prize: number;
    winnerId: string | null;
    turnUserId: string | null;
    turnDeadline: string | null;
    turnSeconds: number;
    state: LudoState | Record<string, never>;
    startedAt: string | null;
    endedAt: string | null;
  };
  players: LudoPlayer[];
  myColor: LudoColor | null;
  messages: LudoMessage[];
  gold: number;
  diamonds: number;
  board: LudoBoardGeometry;
}

export interface LudoMessage {
  id: string;
  userId: string;
  kind: string;
  body: string;
  createdAt: string;
}

export interface LudoCosmetic {
  id: string;
  slug: string;
  name: string;
  kind: 'dice' | 'piece';
  price: number;
  art: { light?: string; dark?: string; glow?: string };
  owned: boolean;
  equipped: boolean;
}

export interface LudoSettings {
  enabled: boolean;
  entryFee: number;
  minEntry: number;
  maxEntry: number;
  appPercent: number;
  turnSeconds: number;
}

export interface LudoLobby {
  settings: LudoSettings;
  gold: number;
  diamonds: number;
  online: number;
  appOnline: number;
  stats: { played: number; wins: number; losses: number };
  active: {
    matchId: string;
    status: 'waiting' | 'playing';
    mode: 'public' | 'private';
    code: string | null;
    fee: number;
    maxPlayers: number;
  } | null;
  history: { id: string; entryFee: number; prize: number; won: boolean; players: number; endedAt: string | null }[];
  leaderboard: {
    rank: number;
    userId: string;
    displayName: string;
    avatarUrl: string | null;
    wins: number;
    played: number;
  }[];
  openRooms: {
    id: string;
    entryFee: number;
    maxPlayers: number;
    players: number;
    hostName: string;
    hostAvatar: string | null;
  }[];
  shop: { cosmetics: LudoCosmetic[]; diamonds: number };
  board: LudoBoardGeometry;
}

export const LUDO_COLOR_HEX: Record<LudoColor, string> = {
  green: '#22b14c',
  red: '#ed1c24',
  blue: '#00a2e8',
  yellow: '#f5c518',
};

export const LUDO_COLOR_NAME: Record<LudoColor, string> = {
  green: 'أخضر',
  red: 'أحمر',
  blue: 'أزرق',
  yellow: 'أصفر',
};

/** Grid cell of a piece at `step` on its own path (null for base/home). */
export function cellFor(board: LudoBoardGeometry, color: LudoColor, step: number): Cell | null {
  if (step < 0) return null;
  if (step >= 51 && step <= 55) return board.home[color][step - 51];
  if (step > 55) return null;
  return board.ring[(board.start[color] + step) % board.ring.length];
}
