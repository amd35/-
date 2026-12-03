import { one, q } from './db';
import type { FrameInfo } from './serializers';

export const FRAME_RARITIES = ['common', 'rare', 'epic', 'legendary', 'vip'] as const;
export type FrameRarity = (typeof FRAME_RARITIES)[number];

/**
 * Every slot of the «مركز المظاهر والدخوليات». One catalog serves them all;
 * `category` says where the item is worn.
 */
export const COSMETIC_CATEGORIES = [
  'frame',        // إطارات الصور الشخصية
  'royal_frame',  // إطارات الأيدي والملكية
  'id',           // معرّفات الحساب
  'namecard',     // البطاقات الشخصية
  'bubble',       // فقاعات المحادثة
  'profile_entry',// دخوليات الملف الشخصي
  'entry',        // دخوليات الغرف
  'title',        // ألقاب المستخدمين
  'name_style',   // ألوان وأشكال الأسماء
  'profile_bg',   // خلفيات الملف الشخصي
  'card_bg',      // خلفيات البطاقات
  'entry_effect', // تأثيرات دخول المستخدم
  'gift_effect',  // تأثيرات إرسال الهدايا
  'visual_effect',// مؤثرات بصرية متحركة
  'badge',        // شارات وأوسمة VIP
  'crown',        // تيجان وإكسسوارات ملكية
] as const;
export type CosmeticCategoryKey = (typeof COSMETIC_CATEGORIES)[number];

export interface FrameRow {
  id: string;
  slug: string;
  name: string;
  name_en: string;
  kind: string;
  design: string | null;
  image_url: string | null;
  price: number;
  /** Wallet that pays for the item: diamonds (gifts) or gold (games). */
  currency: 'diamond' | 'gold';
  rarity: string;
  duration_days: number;
  is_rare: boolean;
  is_active: boolean;
  sort_order: number;
  category: string;
  /** 0 = anyone, 1..5 = an active VIP of that tier is required. */
  min_vip: number;
  /** Admin-only designs are never sold in the store; the General Admin grants them. */
  admin_only?: boolean;
  admin_rank?: string | null;
  description?: string;
  video_url?: string | null;
  video_poster_url?: string | null;
  video_duration_seconds?: number;
  video_loop?: boolean;
  video_sound?: boolean;
  tier?: string;
  /** Royal level that unlocks an exclusive entry (null for every other item). */
  royal_level?: number | null;
}

export interface FrameCatalogItem {
  id: string;
  slug: string;
  name: string;
  nameEn: string;
  kind: string;
  design: string | null;
  imageUrl: string | null;
  price: number;
  currency: 'diamond' | 'gold';
  rarity: string;
  durationDays: number;
  isRare: boolean;
  isActive: boolean;
  sortOrder: number;
  category: string;
  minVip: number;
  adminOnly: boolean;
  adminRank: string | null;
  description: string;
  tier: string;
  royalLevel: number | null;
  mediaType: 'design' | 'image' | 'video';
  videoUrl: string | null;
  videoPosterUrl: string | null;
  videoDurationSeconds: number;
  videoLoop: boolean;
  videoSound: boolean;
  owned: boolean;
  expiresAt: string | null;
  equipped: boolean;
}

export function serializeFrame(row: FrameRow): Omit<FrameCatalogItem, 'owned' | 'expiresAt' | 'equipped'> {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    nameEn: row.name_en,
    kind: row.kind,
    design: row.design,
    imageUrl: row.image_url,
    price: Number(row.price),
    currency: row.currency === 'gold' ? 'gold' : 'diamond',
    rarity: row.rarity,
    durationDays: Number(row.duration_days),
    isRare: Boolean(row.is_rare),
    isActive: Boolean(row.is_active),
    sortOrder: Number(row.sort_order),
    category: row.category,
    minVip: Number(row.min_vip ?? 0),
    adminOnly: Boolean(row.admin_only),
    adminRank: row.admin_rank ?? null,
    description: row.description ?? '',
    tier: row.tier ?? (Number(row.price) > 0 ? 'purchasable' : 'free'),
    royalLevel: row.royal_level === undefined || row.royal_level === null ? null : Number(row.royal_level),
    mediaType: row.kind === 'video' ? 'video' : row.kind === 'image' ? 'image' : 'design',
    videoUrl: row.video_url ?? null,
    videoPosterUrl: row.video_poster_url ?? null,
    videoDurationSeconds: Number(row.video_duration_seconds ?? 0),
    videoLoop: Boolean(row.video_loop),
    videoSound: Boolean(row.video_sound),
  };
}

export function frameInfo(row: FrameRow): FrameInfo {
  return {
    id: row.id,
    design: row.design,
    kind: row.kind,
    imageUrl: row.image_url,
    rarity: row.rarity,
    name: row.name,
    videoUrl: row.video_url ?? null,
    videoPosterUrl: row.video_poster_url ?? null,
    videoDurationSeconds: Number(row.video_duration_seconds ?? 0),
    videoLoop: Boolean(row.video_loop),
    videoSound: Boolean(row.video_sound),
  };
}

/** True when the user owns the frame right now (permanent or not yet expired). */
export async function ownsFrame(userId: string, frameId: string): Promise<boolean> {
  const row = await one(
    `SELECT 1 FROM user_avatar_frames
     WHERE user_id = $1 AND frame_id = $2 AND (expires_at IS NULL OR expires_at > now())`,
    [userId, frameId]
  );
  return Boolean(row);
}

const CATALOG_SELECT = `
  SELECT f.id, f.slug, f.name, f.name_en, f.kind, f.design, f.image_url, f.price, f.currency, f.rarity,
         f.duration_days, f.is_rare, f.is_active, f.sort_order, f.category, f.min_vip,
         f.admin_only, f.admin_rank, f.description, f.tier, f.royal_level,
         f.video_url, f.video_poster_url, f.video_duration_seconds, f.video_loop, f.video_sound,
         (uaf.user_id IS NOT NULL) AS owned,
         uaf.expires_at AS owned_expires_at,
         CASE WHEN f.category = 'frame'
           THEN (u.avatar_frame_id = f.id AND uaf.user_id IS NOT NULL)
           ELSE EXISTS (SELECT 1 FROM user_cosmetics uc
                        WHERE uc.user_id = $1 AND uc.category = f.category AND uc.item_id = f.id)
         END AS equipped
  FROM avatar_frames f
  JOIN users u ON u.id = $1
  LEFT JOIN user_avatar_frames uaf ON uaf.user_id = $1 AND uaf.frame_id = f.id
    AND (uaf.expires_at IS NULL OR uaf.expires_at > now())`;

/** The frame a user wears right now, or null when none is equipped / it expired. */
export async function equippedFrameInfo(userId: string): Promise<FrameInfo | null> {
  const row = await one<FrameRow>(
    `SELECT f.id, f.name, f.design, f.kind, f.image_url, f.rarity,
            f.video_url, f.video_poster_url, f.video_duration_seconds, f.video_loop, f.video_sound
     FROM users u
     JOIN avatar_frames f ON f.id = u.avatar_frame_id AND f.is_active = true
     JOIN user_avatar_frames uaf ON uaf.user_id = u.id AND uaf.frame_id = f.id
       AND (uaf.expires_at IS NULL OR uaf.expires_at > now())
     WHERE u.id = $1`,
    [userId]
  );
  return row ? frameInfo(row) : null;
}

/** Active catalog with the caller's ownership state, ordered for the store. */
export async function listFrames(userId: string): Promise<FrameCatalogItem[]> {
  const rows = await q<FrameRow & { owned: boolean; owned_expires_at: string | null; equipped: boolean }>(
    `${CATALOG_SELECT} WHERE f.is_active = true AND f.admin_only = false
     ORDER BY f.sort_order, f.price, f.created_at`,
    [userId]
  );
  return rows.map((row) => ({
    ...serializeFrame(row),
    owned: row.owned,
    expiresAt: row.owned_expires_at ? new Date(row.owned_expires_at).toISOString() : null,
    equipped: row.equipped,
  }));
}

/** The non-frame cosmetic the user wears in each category, keyed by category. */
export async function equippedCosmetics(userId: string): Promise<Record<string, FrameInfo>> {
  const rows = await q<FrameRow>(
    `SELECT f.id, f.name, f.category, f.design, f.kind, f.image_url, f.rarity,
            f.video_url, f.video_poster_url, f.video_duration_seconds, f.video_loop, f.video_sound
     FROM user_cosmetics uc
     JOIN avatar_frames f ON f.id = uc.item_id AND f.is_active = true
     JOIN user_avatar_frames uaf ON uaf.user_id = uc.user_id AND uaf.frame_id = uc.item_id
       AND (uaf.expires_at IS NULL OR uaf.expires_at > now())
     WHERE uc.user_id = $1`,
    [userId]
  );
  const map: Record<string, FrameInfo> = {};
  for (const row of rows) map[row.category] = frameInfo(row);
  return map;
}

/** One catalog entry with the caller's ownership state (used after buy/equip). */
export async function getFrameForUser(userId: string, frameId: string): Promise<FrameCatalogItem | null> {
  const row = await one<FrameRow & { owned: boolean; owned_expires_at: string | null; equipped: boolean }>(
    `${CATALOG_SELECT} WHERE f.id = $2`,
    [userId, frameId]
  );
  if (!row) return null;
  return {
    ...serializeFrame(row),
    owned: row.owned,
    expiresAt: row.owned_expires_at ? new Date(row.owned_expires_at).toISOString() : null,
    equipped: row.equipped,
  };
}
