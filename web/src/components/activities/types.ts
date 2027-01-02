/** Shared shapes of the three independent activity sections. */

export type ActivitySectionKey = 'recharge' | 'consumption' | 'leaderboards';
export type RankingPeriod = 'day' | 'week' | 'month' | 'all';

export interface ActivitySectionInfo {
  key: ActivitySectionKey;
  title: string;
  subtitle: string;
  imageUrl: string | null;
  enabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
  rules: { period: RankingPeriod; limit: number };
  active: boolean;
}

export interface ActivityReward {
  id: string;
  kind: 'frame' | 'badge' | 'title' | 'effect';
  name: string;
  imageUrl: string | null;
  frameId?: string | null;
}

export interface ActivityChest {
  id: string;
  slug: string;
  name: string;
  nameEn: string;
  subtitle: string;
  threshold: number;
  imageUrl: string | null;
  accent: string;
  progress: number;
  percent: number;
  claimed: boolean;
  claimable: boolean;
  remaining: number;
  rewards: ActivityReward[];
}

export interface ActivityState {
  key: 'recharge' | 'consumption';
  title: string;
  subtitle: string;
  unit: string;
  progress: number;
  claimedCount: number;
  chests: ActivityChest[];
  myRewards: { id: string; kind: string; name: string; imageUrl: string | null }[];
}

export interface LeaderRow {
  rank: number;
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  total: number;
}

export interface ActivityPageResponse {
  section: ActivitySectionInfo;
  activity: ActivityState;
  leaders: LeaderRow[];
}

export interface SupporterRow {
  rank: number;
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  diamonds: number;
}

export interface RoomRow {
  rank: number;
  id: string;
  name: string;
  coverUrl: string | null;
  avatarUrl: string | null;
  members: number;
  diamonds: number;
}

export interface LeaderboardsResponse {
  section: ActivitySectionInfo;
  period: RankingPeriod;
  supporters: SupporterRow[];
  rooms: RoomRow[];
  totals: { diamonds: number; members: number };
}
