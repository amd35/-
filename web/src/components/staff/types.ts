/** Shapes shared by the per-permission panels of «لوحة الطاقم». */

export interface StaffRankRow {
  key: string;
  nameAr: string;
  nameEn: string;
  kind: string;
  tier: number;
  power: number;
  description: string;
  dailyCoins: number;
  color: string;
  badgeImageUrl: string | null;
  permissions: string[];
  isActive: boolean;
  holders?: number;
}

export interface StaffBoxRow {
  id: string;
  rankKey: string;
  name: string;
  coins: number;
  isActive: boolean;
  extras: { type: string; amount?: number; itemId?: string }[];
}

export interface StaffOverview {
  ranks: StaffRankRow[];
  boxes: StaffBoxRow[];
  claimsToday: number;
  coinsToday: number;
}

export interface StaffMember {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  balance: number;
  banned: boolean;
  rank: { key: string; nameAr: string; color: string } | null;
}
