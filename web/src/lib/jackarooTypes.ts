export type JackarooColor = 'blue' | 'yellow' | 'green' | 'red';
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
  hand: JackarooCard[];
  handCounts: Record<JackarooColor, number>;
  deckCount: number;
  discardTop: JackarooCard | null;
  discardCount: number;
  pending: { color: JackarooColor; card: JackarooCard | null } | null;
  last: JackarooLastMove | null;
  winnerTeam: number | null;
}

export interface JackarooPlayer {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  color: JackarooColor;
  seat: number;
  team: number;
  isBot: boolean;
  isHost: boolean;
  result: string | null;
  home: number;
  /** The crown tier the player wears (0 = ROYAL 0 — no crown). */
  royalTier?: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface JackarooBoardGeo {
  path: string;
  ring: Point[];
  homes: Record<JackarooColor, Point[]>;
  bases: Record<JackarooColor, Point[]>;
  badges: Record<JackarooColor, Point>;
  start: Record<JackarooColor, number>;
  suits: Record<JackarooColor, JackarooSuit>;
  colors: Record<JackarooColor, string>;
  teams: Record<JackarooColor, number>;
}

export interface JackarooMatchInfo {
  id: string;
  mode: 'public' | 'private';
  code: string | null;
  status: 'waiting' | 'playing' | 'finished' | 'cancelled';
  hostId: string | null;
  winnerTeam: number | null;
  turnUserId: string | null;
  turnDeadline: string | null;
  turnSeconds: number;
  startedAt: string | null;
  endedAt: string | null;
}

export interface JackarooDetail {
  match: JackarooMatchInfo;
  players: JackarooPlayer[];
  myColor: JackarooColor | null;
  state: JackarooState | null;
  board: JackarooBoardGeo;
}

export interface JackarooLobby {
  active: { id: string; status: string; mode: string; code: string | null } | null;
  stats: { played: number; wins: number };
  live: number;
  rooms: { id: string; code: string | null; hostName: string | null; hostAvatar: string | null; players: number }[];
  history: { id: string; winnerTeam: number | null; endedAt: string | null }[];
  board: JackarooBoardGeo;
}

export const JACKAROO_COLORS: JackarooColor[] = ['blue', 'yellow', 'green', 'red'];

export const JACKAROO_COLOR_HEX: Record<JackarooColor, string> = {
  blue: '#2f7cf6',
  yellow: '#f5b312',
  green: '#2fbf5b',
  red: '#e8402f',
};

export const JACKAROO_COLOR_NAME: Record<JackarooColor, string> = {
  blue: 'الأزرق',
  yellow: 'الأصفر',
  green: 'الأخضر',
  red: 'الأحمر',
};

export const SUIT_GLYPH: Record<JackarooSuit, string> = {
  clubs: '♣',
  diamonds: '♦',
  spades: '♠',
  hearts: '♥',
};

export const SUIT_RED: Record<JackarooSuit, boolean> = {
  clubs: false,
  diamonds: true,
  spades: false,
  hearts: true,
};

/** Steps every card moves — mirrors `CARD_STEPS` on the server. */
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

export const MAX_STEP = 65;
export const RING = 60;

/** Client-side preview of the marbles a card may move; the server is the real judge. */
export function legalMarbles(
  marbles: Record<JackarooColor, number[]>,
  color: JackarooColor,
  card: JackarooCard
): number[] {
  const steps = CARD_STEPS[card.rank];
  const fromBase = card.rank === 'A' || card.rank === 'K';
  const list: number[] = [];
  (marbles[color] ?? []).forEach((position, index) => {
    if (position === MAX_STEP) return;
    if (position < 0) {
      if (fromBase) list.push(index);
      return;
    }
    if (position + steps <= MAX_STEP) list.push(index);
  });
  return list;
}

export const teamLabel = (team: number) => (team === 0 ? 'فريق الأزرق والأخضر' : 'فريق الأصفر والأحمر');
