/**
 * «ألعاب يلا فون» — the six games of the reference board.
 *
 * `to` is the real screen of the game. A game whose engine does not exist yet keeps
 * `to: null`, so its card shows «قريباً» instead of a play button that goes nowhere.
 * `countKey` is the live counter the server publishes for that game (`GET /api/games`).
 */
export interface HubGame {
  key: string;
  /** English name, drawn on the card exactly as the reference board shows it. */
  name: string;
  /** Arabic name, used by the «All Games» list. */
  ar: string;
  cover: string;
  to: string | null;
  countKey?: 'ludo' | 'jackaroo' | 'carrom';
}

export const HUB_GAMES: HubGame[] = [
  { key: 'ludo', name: 'Ludo', ar: 'لودو', cover: '/games/covers/ludo.jpg', to: '/ludo', countKey: 'ludo' },
  {
    key: 'cards',
    name: 'Yalla Cards',
    ar: 'يلا كاردز',
    cover: '/games/covers/yalla-cards.jpg',
    to: null,
  },
  {
    key: 'jackaroo',
    name: 'Jackaroo',
    ar: 'جاكارو',
    cover: '/games/covers/jackaroo.jpg',
    to: '/jackaroo',
    countKey: 'jackaroo',
  },
  { key: 'kerm', name: 'Kerm', ar: 'كيرم', cover: '/games/covers/kerm.jpg', to: '/game', countKey: 'carrom' },
  {
    key: 'umalhajar',
    name: 'Um Alhajar',
    ar: 'أم الحجار',
    cover: '/games/covers/um-alhajar.jpg',
    to: null,
  },
  { key: 'tavla', name: 'Tavla', ar: 'طاولة', cover: '/games/covers/tavla.jpg', to: null },
];

export interface GameCount {
  rooms: number;
  players: number;
}

export type GameCounts = Partial<Record<'ludo' | 'jackaroo' | 'carrom', GameCount>>;
