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
  /** How many throws the table has seen; every change re-animates the die. */
  rolls?: number;
  /** Colour that threw last, so each seat's die shows only its own throw. */
  rollBy?: LudoColor | null;
  /**
   * Three sixes in a row: the turn is frozen until `endsAt` (server epoch ms) so the
   * player can pay diamonds for a fresh throw; otherwise the turn passes.
   */
  sixOut?: {
    color: LudoColor;
    endsAt: number;
    token: string;
    used: boolean;
  } | null;
  finished: LudoColor[];
  last: LudoLastMove | null;
}

export interface LudoArt {
  light?: string;
  dark?: string;
  glow?: string;
  /** Visual treatment of the cosmetic: classic | gold | crystal | rare | royal | neon | legendary … */
  style?: string;
  /** Artwork of a board cover or table background (a real image in /public). */
  image?: string;
  /** Piece sprite; `{color}` is replaced with the player's own colour. */
  sprite?: string;
  /** Piece artwork uploaded per colour by the admin (wins over `sprite`). */
  spriteGreen?: string;
  spriteRed?: string;
  spriteBlue?: string;
  spriteYellow?: string;
}

export type LudoCosmeticKind = 'dice' | 'piece' | 'effect' | 'board' | 'table' | 'roll' | 'entry';

export interface LudoSkin {
  dice?: LudoArt;
  piece?: LudoArt;
  effect?: LudoArt;
  /** Board frame cover. */
  board?: LudoArt;
  /** Full-screen table background behind the board. */
  table?: LudoArt;
  /** Dice-throw effect. */
  roll?: LudoArt;
  /** Burst when a piece leaves the base and enters the path. */
  entry?: LudoArt;
}

/** Piece colours sit at the four corners of the board (green TL, yellow TR, blue BR, red BL). */
export const LUDO_BASE_ORIGIN: Record<LudoColor, Cell> = {
  green: [0, 0],
  yellow: [9, 0],
  blue: [9, 9],
  red: [0, 9],
};

/** Where a piece sits inside its colour's centre triangle once it reached home. */
export const LUDO_HOME_SPOT: Record<LudoColor, Cell> = {
  green: [6.55, 7.5],
  yellow: [7.5, 6.55],
  blue: [8.45, 7.5],
  red: [7.5, 8.45],
};

export interface LudoPlayer {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  color: LudoColor;
  seat: number;
  piecesHome: number;
  result: string | null;
  /** Computer player (a free practice table). */
  isBot: boolean;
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
    /** Diamonds charged for a paid re-roll of the current dice. */
    rerollCost: number;
    /** Diamonds this player already spent on re-rolls in this match. */
    rerollSpent: number;
    /** Diamonds a player may spend on re-rolls in one match before the button locks. */
    rerollCap: number;
    /** Seconds of the «ثلاث ستات» re-roll window. */
    sixOutSeconds?: number;
    /** The server's clock (epoch ms), so countdowns never run on the device's own time. */
    serverNow?: number;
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
  /** People with the table open right now (players + spectators). */
  watchers?: number;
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
  kind: LudoCosmeticKind;
  price: number;
  currency: 'diamond' | 'gold';
  art: LudoArt;
  owned: boolean;
  equipped: boolean;
}

/** Live matchmaking state (البحث التلقائي عن منافسين). */
export interface LudoQueueStatus {
  /** This member is sitting in the queue right now. */
  searching: boolean;
  /** The matchmaker already seated this member. */
  matched: boolean;
  matchId: string | null;
  status: 'waiting' | 'playing' | null;
  maxPlayers: number;
  fee: number;
  /** Real searching members of this exact table size, this member included. */
  waiting: number;
  /** Seats still missing before the table starts. */
  needed: number;
  /** Members searching across every table size. */
  total: number;
  waitedMs: number;
  bySize: Record<string, number>;
}

export interface LudoSettings {
  enabled: boolean;
  entryFee: number;
  minEntry: number;
  maxEntry: number;
  appPercent: number;
  turnSeconds: number;
  /** Diamonds a paid re-roll costs. */
  rerollCost?: number;
  /** Seconds of the «ثلاث ستات» window. */
  sixOutSeconds?: number;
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
  shop: { cosmetics: LudoCosmetic[]; diamonds: number; gold: number };
  board: LudoBoardGeometry;
  /** Members searching for a table right now, per table size. */
  matchmaking?: { waiting: Record<string, number>; total: number };
}

/** The four base colours, read from the reference table artwork. */
export const LUDO_COLOR_HEX: Record<LudoColor, string> = {
  green: '#0dbb4b',
  red: '#ef3b2a',
  blue: '#1a8df5',
  yellow: '#f5bd09',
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
