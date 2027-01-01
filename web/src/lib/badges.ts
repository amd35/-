/**
 * الأوسمة — shared types and the rarity ladder used by the client.
 *
 * The catalog itself lives on the server (`server/src/badgeCatalog.ts`); the
 * client only maps a rarity key to its label and its metal/glow colours, so a
 * badge always looks the same in the catalog, on a profile and in the admin tab.
 */

export interface BadgeRarityDef {
  key: string;
  label: string;
  metal: string;
  glow: string;
  order: number;
  /** Rim gems the tier adds to a badge. */
  gems: number;
  /** Whether the tier's badges carry the slow crystal sheen. */
  animated: boolean;
}

export const BADGE_RARITIES: BadgeRarityDef[] = [
  { key: 'common', label: 'عادي', metal: '#c9d5df', glow: '#e6eef5', order: 1, gems: 0, animated: false },
  { key: 'special', label: 'مميز', metal: '#dbe6ee', glow: '#f2f8fc', order: 2, gems: 1, animated: false },
  { key: 'rare', label: 'نادر', metal: '#a9ddf5', glow: '#79bde0', order: 3, gems: 1, animated: false },
  { key: 'very_rare', label: 'نادر جداً', metal: '#79bde0', glow: '#a9ddf5', order: 4, gems: 2, animated: false },
  { key: 'legendary', label: 'أسطوري', metal: '#ffd75e', glow: '#ffb703', order: 5, gems: 2, animated: true },
  { key: 'royal', label: 'ملكي', metal: '#f3c969', glow: '#ffd75e', order: 6, gems: 3, animated: true },
  { key: 'imperial', label: 'إمبراطوري', metal: '#ffe9a8', glow: '#ffd75e', order: 7, gems: 3, animated: true },
  { key: 'exclusive', label: 'حصري', metal: '#ffffff', glow: '#a9ddf5', order: 8, gems: 4, animated: true },
  { key: 'secret', label: 'أسطوري سري', metal: '#ff4d6d', glow: '#c2183b', order: 9, gems: 5, animated: true },
];

export function rarityOf(key: string): BadgeRarityDef {
  return BADGE_RARITIES.find((item) => item.key === key) ?? BADGE_RARITIES[0];
}

export interface BadgeDesign {
  shape?: string;
  emblem?: string;
  ornament?: string;
  pattern?: string;
  gems?: number;
  hue?: number;
  metal?: string;
  glow?: string;
  animated?: boolean;
  facets?: number;
}

export interface BadgeItem {
  key: string;
  nameAr: string;
  nameEn?: string | null;
  category: string;
  rarity: string;
  design: BadgeDesign;
  imageUrl?: string | null;
  condition: string;
  conditionText?: string | null;
  conditionTarget: number;
  isStaff: boolean;
  isActive?: boolean;
  isTemporary?: boolean;
  owned?: boolean;
}

export interface BadgeCategory {
  key: string;
  nameAr: string;
  icon: string;
  accent: string;
  total: number;
  owned: number;
}

export interface MyBadge {
  badge_key: string;
  source: string;
  is_primary: boolean;
  reason: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface BadgeCatalogResponse {
  total: number;
  catalogTotal: number;
  page: number;
  pageSize: number;
  categories: BadgeCategory[];
  rarities: { key: string; label: string; metal: string; glow: string; order: number }[];
  badges: BadgeItem[];
  mine: MyBadge[];
  ownedCount: number;
  primary: { key: string; nameAr: string; rarity: string; design: BadgeDesign } | null;
  positionBadge: { roleKey: string; badgeKey: string } | null;
  counters?: Record<string, number>;
}
