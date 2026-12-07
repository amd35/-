/** Shapes returned by `/api/home`, `/api/leaderboards/home` and `/api/rooms`. */

export interface HomeBanner {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  imageUrl: string | null;
  linkUrl: string | null;
  isActive: boolean;
  sortOrder: number;
}

export interface HomeLayout {
  order: string[];
  hidden: string[];
}

export interface BoardEntry {
  rank: number;
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  level: number;
  value: number;
}

export interface HomeBoard {
  key: 'lovers' | 'honor' | 'players';
  label: string;
  unit: 'diamond' | 'gold';
  entries: BoardEntry[];
}

/** One room card on the home screen (a row of `GET /api/rooms`). */
export interface HomeRoom {
  id: string;
  name: string;
  code: string;
  country: string;
  coverUrl: string | null;
  avatarUrl: string | null;
  level: number;
  micCount: number;
  occupied: number;
  members: number;
  /** People with the room open right now (live websocket presence). */
  present: number;
  mine: boolean;
  member: boolean;
  saved: boolean;
  ownerName: string;
  ownerAvatarUrl: string | null;
}

export const DEFAULT_HOME_ORDER = ['banner', 'rankings', 'flags', 'rooms'] as const;
