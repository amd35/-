/**
 * كتالوج الأوسمة — 1060 وساماً بتصميم كريستالي فريد (CRIMSON RED LUXURY CRYSTAL).
 *
 * Pure data on purpose (no imports): the boot seeder (`staffSystem.ts`), the
 * badge center, the admin badges tab and the server grant guard all read from
 * here. Every badge carries its own **design spec** — shape, emblem, ornament,
 * pattern, gems and hue — and the client (`components/badges/BadgeArt.tsx`)
 * paints that spec as a 3D crystal, so no two badges are the same drawing.
 *
 * The per-category counts follow the requested breakdown exactly
 * (80 · 60 · 60 · 60 · 100 · 50 · 60 · 60 · 50 · 70 · 60 · 40 · 60 · 50 · 50 · 50 · 100
 * = 1060). The 30 official position badges are the first 30 of the staff
 * category, keyed `badge-staff-<role key>` so the RBAC system can find them.
 */

import { STAFF_ROLES, roleBadgeKey } from './staffCatalog';

export interface BadgeCategoryDef {
  key: string;
  nameAr: string;
  icon: string;
  accent: string;
  count: number;
  /** Real counter the category's badges are earned from. */
  condition: BadgeConditionKind;
  /** Base target of the first badge of the category. */
  baseTarget: number;
  nouns: string[];
}

export type BadgeConditionKind =
  | 'manual'
  | 'messages'
  | 'calls'
  | 'gifts_sent'
  | 'rooms_created'
  | 'ludo_wins'
  | 'jackaroo_wins'
  | 'carrom_wins'
  | 'royal_level'
  | 'staff_role'
  | 'account_days';

export const BADGE_CATEGORIES: BadgeCategoryDef[] = [
  {
    key: 'users',
    nameAr: 'المستخدمون والملفات الشخصية',
    icon: 'user',
    accent: '#c2183b',
    count: 80,
    condition: 'account_days',
    baseTarget: 1,
    nouns: ['الملف', 'الاسم', 'الصورة', 'الحضور', 'الوفاء', 'النشاط', 'التميّز', 'الأثر', 'البصمة', 'الهوية', 'الرحلة', 'الصحبة'],
  },
  {
    key: 'youth',
    nameAr: 'الشباب والبنات',
    icon: 'sparkle',
    accent: '#e2375c',
    count: 60,
    condition: 'manual',
    baseTarget: 0,
    nouns: ['الشباب', 'الحماس', 'الجرأة', 'الطموح', 'الطاقة', 'الروح', 'الحلم', 'الشغف', 'الابتسامة', 'الحيوية', 'الصدق', 'الإصرار'],
  },
  {
    key: 'staff',
    nameAr: 'الموظفون والإدارة والرتب العليا',
    icon: 'shield',
    accent: '#a3122f',
    count: 60,
    condition: 'staff_role',
    baseTarget: 1,
    nouns: ['الإدارة', 'القيادة', 'الانضباط', 'الأمانة', 'الخدمة', 'الإشراف', 'التنظيم', 'الدقة', 'المسؤولية', 'المهمة', 'الجهد', 'العطاء'],
  },
  {
    key: 'agents',
    nameAr: 'الوكلاء والمشرفون',
    icon: 'briefcase',
    accent: '#8f0f2a',
    count: 60,
    condition: 'manual',
    baseTarget: 0,
    nouns: ['الوكيل', 'الشحن', 'الثقة', 'الجواهر', 'التجارة', 'الأمانة', 'السرعة', 'التغطية', 'الحساب', 'الإيصال', 'الرصيد', 'المخزون'],
  },
  {
    key: 'rooms',
    nameAr: 'الغرف الصوتية',
    icon: 'mic',
    accent: '#c2183b',
    count: 100,
    condition: 'rooms_created',
    baseTarget: 1,
    nouns: ['المايك', 'الغرفة', 'المضيف', 'الجمهور', 'الصوت', 'المجلس', 'السهرة', 'الترحيب', 'الضيافة', 'الأغنية', 'المسرح', 'الحضور'],
  },
  {
    key: 'room-owners',
    nameAr: 'إنشاء وإدارة الغرف',
    icon: 'crown',
    accent: '#b3173a',
    count: 50,
    condition: 'rooms_created',
    baseTarget: 1,
    nouns: ['المالك', 'التاج', 'الترقية', 'المقاعد', 'الحكم', 'الضبط', 'الهوية', 'الاستمرار', 'الرعاية', 'الإدارة', 'البناء', 'الازدهار'],
  },
  {
    key: 'ludo',
    nameAr: 'لودو',
    icon: 'dice',
    accent: '#c2183b',
    count: 60,
    condition: 'ludo_wins',
    baseTarget: 1,
    nouns: ['الفيل', 'الحصان', 'القلعة', 'النرد', 'الملك', 'السهم', 'الحصن', 'السباق', 'البطل', 'الميدان', 'النصر', 'الطريق'],
  },
  {
    key: 'jackaroo',
    nameAr: 'جاكارو',
    icon: 'cards',
    accent: '#c2183b',
    count: 60,
    condition: 'jackaroo_wins',
    baseTarget: 1,
    nouns: ['الكرة', 'الورقة', 'الفريق', 'الخصم', 'المسار', 'الجوكر', 'الملكة', 'الحظ', 'اليد', 'الخطة', 'الدور', 'الصدارة'],
  },
  {
    key: 'kerm',
    nameAr: 'كيرم',
    icon: 'target',
    accent: '#c2183b',
    count: 50,
    condition: 'carrom_wins',
    baseTarget: 1,
    nouns: ['الكيرم', 'الحجر', 'الضربة', 'الملكة', 'القرص', 'الهدف', 'الجيب', 'الزاوية', 'القوة', 'التركيز', 'اليد', 'النتيجة'],
  },
  {
    key: 'team-games',
    nameAr: 'الألعاب الجماعية',
    icon: 'gamepad',
    accent: '#a3122f',
    count: 70,
    condition: 'manual',
    baseTarget: 0,
    nouns: ['الفريق', 'الرهان', 'الروليت', 'الصاروخ', 'الجاكبوت', 'الحبل', 'التعاون', 'القيادة', 'الرفقة', 'القمة', 'الحسم', 'الحماس'],
  },
  {
    key: 'chat',
    nameAr: 'الدردشة والرسائل',
    icon: 'chat',
    accent: '#c2183b',
    count: 60,
    condition: 'messages',
    baseTarget: 10,
    nouns: ['الرسالة', 'الكلمة', 'الحوار', 'الهمسة', 'القلم', 'الحبر', 'الصوت', 'الود', 'التعليق', 'الإيموجي', 'السؤال', 'الجواب'],
  },
  {
    key: 'calls',
    nameAr: 'الاتصالات والمكالمات',
    icon: 'phone',
    accent: '#c2183b',
    count: 40,
    condition: 'calls',
    baseTarget: 1,
    nouns: ['المكالمة', 'الاتصال', 'الفيديو', 'النبرة', 'الإشارة', 'المدة', 'الساعة', 'الشاشة', 'الصدى', 'الوصال'],
  },
  {
    key: 'gifts',
    nameAr: 'الهدايا والتفاعلات',
    icon: 'gift',
    accent: '#e2375c',
    count: 60,
    condition: 'gifts_sent',
    baseTarget: 1,
    nouns: ['الهدية', 'الوردة', 'القلادة', 'الجوهرة', 'الماسة', 'الحظ', 'الغيمة', 'المطر', 'السلة', 'الإهداء', 'القلب', 'البسمة'],
  },
  {
    key: 'creators',
    nameAr: 'المبدعون وصناع المحتوى',
    icon: 'camera',
    accent: '#b3173a',
    count: 50,
    condition: 'manual',
    baseTarget: 0,
    nouns: ['الإبداع', 'القلم', 'الكاميرا', 'المونتاج', 'الصورة', 'الفكرة', 'الفن', 'التصميم', 'المشهد', 'الحكاية'],
  },
  {
    key: 'events',
    nameAr: 'الفعاليات والمناسبات',
    icon: 'calendar',
    accent: '#c2183b',
    count: 50,
    condition: 'manual',
    baseTarget: 0,
    nouns: ['الفعالية', 'المهرجان', 'الاحتفال', 'الموسم', 'العيد', 'الليلة', 'السهرة', 'الكرنفال', 'المناسبة', 'الحدث'],
  },
  {
    key: 'activity',
    nameAr: 'الإنجازات والنشاط',
    icon: 'trophy',
    accent: '#c2183b',
    count: 50,
    condition: 'royal_level',
    baseTarget: 1,
    nouns: ['النشاط', 'الالتزام', 'الإنجاز', 'السلسلة', 'الخطوة', 'النقاط', 'الشعلة', 'المسار', 'الهدف', 'التقدم'],
  },
  {
    key: 'legendary',
    nameAr: 'الأوسمة النادرة والأسطورية والحصرية',
    icon: 'gem',
    accent: '#ff4d6d',
    count: 100,
    condition: 'manual',
    baseTarget: 0,
    nouns: ['الأسطورة', 'الإمبراطور', 'التنين', 'الفينيق', 'النسر', 'التاج', 'العرش', 'البلورة', 'الصقر', 'النمر', 'العنقاء', 'الأبدية'],
  },
];

export const BADGE_CATEGORY_KEYS = BADGE_CATEGORIES.map((item) => item.key);

export interface BadgeRarityDef {
  key: string;
  label: string;
  /** Arabic name prefix — the crystal body's rank. */
  prefix: string;
  metal: string;
  glow: string;
  gems: number;
  animated: boolean;
  order: number;
}

export const BADGE_RARITIES: BadgeRarityDef[] = [
  { key: 'common', label: 'عادي', prefix: 'وسام', metal: '#c9d5df', glow: '#e6eef5', gems: 0, animated: false, order: 1 },
  { key: 'special', label: 'مميز', prefix: 'نجم', metal: '#dbe6ee', glow: '#f2f8fc', gems: 1, animated: false, order: 2 },
  { key: 'rare', label: 'نادر', prefix: 'درع', metal: '#a9ddf5', glow: '#79bde0', gems: 1, animated: false, order: 3 },
  { key: 'very_rare', label: 'نادر جداً', prefix: 'تاج', metal: '#79bde0', glow: '#a9ddf5', gems: 2, animated: false, order: 4 },
  { key: 'legendary', label: 'أسطوري', prefix: 'إكليل', metal: '#ffd75e', glow: '#ffb703', gems: 2, animated: true, order: 5 },
  { key: 'royal', label: 'ملكي', prefix: 'صولجان', metal: '#f3c969', glow: '#ffd75e', gems: 3, animated: true, order: 6 },
  { key: 'imperial', label: 'إمبراطوري', prefix: 'جوهرة', metal: '#ffe9a8', glow: '#ffd75e', gems: 3, animated: true, order: 7 },
  { key: 'exclusive', label: 'حصري', prefix: 'خاتم', metal: '#ffffff', glow: '#a9ddf5', gems: 4, animated: true, order: 8 },
  { key: 'secret', label: 'أسطوري سري', prefix: 'بلورة', metal: '#ff4d6d', glow: '#c2183b', gems: 5, animated: true, order: 9 },
];

export const BADGE_RARITY_KEYS = BADGE_RARITIES.map((item) => item.key);

export function badgeRarityDef(key: string): BadgeRarityDef {
  return BADGE_RARITIES.find((item) => item.key === key) ?? BADGE_RARITIES[0];
}

/** 12 crystal silhouettes — the client draws each one differently. */
export const BADGE_SHAPES = [
  'shield',
  'crown',
  'star',
  'hex',
  'round',
  'diamond',
  'laurel',
  'wing',
  'gem',
  'banner',
  'octagon',
  'crest',
] as const;

/** 9 metal frames around the crystal. */
export const BADGE_ORNAMENTS = [
  'none',
  'ring',
  'double',
  'spikes',
  'dots',
  'laurel',
  'rays',
  'chevron',
  'studs',
] as const;

/** 7 engraved backgrounds inside the crystal. */
export const BADGE_PATTERNS = ['rays', 'radial', 'grid', 'swirl', 'crystal', 'mesh', 'plain'] as const;

/** 12 name variants, used only to keep every badge's name unique. */
const VARIANTS = [
  '',
  'الملكي',
  'الأسطوري',
  'الإمبراطوري',
  'الذهبي',
  'الفضي',
  'البلوري',
  'الأبدي',
  'اللامع',
  'الرفيع',
  'الأعظم',
  'الخالد',
];

export interface BadgeDesign {
  shape: string;
  emblem: string;
  ornament: string;
  pattern: string;
  gems: number;
  hue: number;
  metal: string;
  glow: string;
  animated: boolean;
  /** Extra detail so two badges of one shape still differ. */
  facets: number;
}

export interface BadgeDef {
  key: string;
  nameAr: string;
  nameEn: string;
  category: string;
  rarity: string;
  design: BadgeDesign;
  conditionKind: BadgeConditionKind;
  conditionText: string;
  conditionTarget: number;
  isStaff: boolean;
  sortOrder: number;
}

/** The emblem a category's badges carry — every category has its own set. */
const CATEGORY_EMBLEMS: Record<string, string[]> = {
  users: ['user', 'heart', 'star', 'eye', 'sparkle', 'handshake', 'key', 'bell'],
  youth: ['fire', 'sun', 'leaf', 'sparkle', 'heart', 'rocket', 'moon', 'flower'],
  staff: ['shield', 'crown', 'medal', 'scroll', 'key', 'quill', 'scales', 'star'],
  agents: ['briefcase', 'coin', 'gem', 'truck', 'receipt', 'handshake', 'vault', 'seal'],
  rooms: ['mic', 'speaker', 'music', 'theater', 'bell', 'star', 'heart', 'globe'],
  'room-owners': ['crown', 'castle', 'flag', 'key', 'gem', 'shield', 'scepter', 'tower'],
  ludo: ['dice', 'horse', 'castle', 'pawn', 'trophy', 'flag', 'sword', 'target'],
  jackaroo: ['cards', 'ball', 'joker', 'queen', 'target', 'flag', 'sword', 'trophy'],
  kerm: ['target', 'disc', 'queen', 'pocket', 'hand', 'bolt', 'circle', 'trophy'],
  'team-games': ['trophy', 'rocket', 'roulette', 'team', 'bolt', 'flag', 'ball', 'joker'],
  chat: ['chat', 'quill', 'bell', 'heart', 'sparkle', 'book', 'eye', 'smile'],
  calls: ['phone', 'video', 'wave', 'bell', 'globe', 'clock', 'star', 'heart'],
  gifts: ['gift', 'rose', 'gem', 'heart', 'crown', 'sparkle', 'ribbon', 'box'],
  creators: ['camera', 'palette', 'quill', 'film', 'lightbulb', 'brush', 'book', 'star'],
  events: ['calendar', 'sparkle', 'mask', 'bell', 'balloon', 'cake', 'star', 'fire'],
  activity: ['trophy', 'fire', 'bolt', 'target', 'medal', 'chart', 'star', 'gem'],
  legendary: ['dragon', 'phoenix', 'eagle', 'crown', 'throne', 'gem', 'lion', 'skull', 'wings', 'flame'],
};

const RARITY_BY_ORDER = (index: number, total: number): string => {
  const ratio = total <= 1 ? 1 : index / (total - 1);
  if (ratio > 0.985) return 'secret';
  if (ratio > 0.94) return 'exclusive';
  if (ratio > 0.86) return 'imperial';
  if (ratio > 0.75) return 'royal';
  if (ratio > 0.6) return 'legendary';
  if (ratio > 0.44) return 'very_rare';
  if (ratio > 0.28) return 'rare';
  if (ratio > 0.12) return 'special';
  return 'common';
};

const CONDITION_TEXT: Record<BadgeConditionKind, (target: number) => string> = {
  manual: () => 'يُمنح من إدارة الأوسمة',
  messages: (n) => `إرسال ${n} رسالة في الدردشة`,
  calls: (n) => `إتمام ${n} مكالمة`,
  gifts_sent: (n) => `إرسال ${n} هدية`,
  rooms_created: (n) => `فتح ${n} غرفة صوتية`,
  ludo_wins: (n) => `الفوز بـ ${n} مباراة لودو`,
  jackaroo_wins: (n) => `الفوز بـ ${n} مباراة جاكارو`,
  carrom_wins: (n) => `الفوز بـ ${n} مباراة كيرم`,
  royal_level: (n) => `الوصول إلى المستوى الملكي ${n}`,
  staff_role: (n) => `الوصول إلى منصب إداري بمستوى ${n}`,
  account_days: (n) => `حساب عمره ${n} يوم`,
};

function targetFor(base: number, index: number): number {
  if (!base) return 0;
  return Math.max(1, Math.round(base * Math.pow(index + 1, 1.35)));
}

/** Builds the whole catalog deterministically — the same 1060 badges every boot. */
export function buildBadgeCatalog(): BadgeDef[] {
  const out: BadgeDef[] = [];
  const names = new Set<string>();
  const designs = new Set<string>();
  let global = 0;

  const uniqueDesign = (seed: number, categoryIndex: number, gems: number): BadgeDesign => {
    for (let step = 0; step < 64; step += 1) {
      const n = seed + step;
      const shape = BADGE_SHAPES[(n * 7 + categoryIndex * 5) % BADGE_SHAPES.length];
      const ornament = BADGE_ORNAMENTS[(n * 5 + categoryIndex * 3) % BADGE_ORNAMENTS.length];
      const pattern = BADGE_PATTERNS[(n * 3 + categoryIndex * 2) % BADGE_PATTERNS.length];
      const facets = 6 + ((n * 11 + categoryIndex) % 7);
      const signature = `${shape}|${ornament}|${pattern}|${gems}|${facets}`;
      if (designs.has(signature)) continue;
      designs.add(signature);
      return {
        shape,
        ornament,
        pattern,
        gems,
        facets,
        emblem: '',
        hue: 0,
        metal: '',
        glow: '',
        animated: false,
      };
    }
    // Unreachable in practice (12×9×7×5×7 = 26,460 combinations for 1060 badges).
    return {
      shape: 'crest',
      ornament: 'ring',
      pattern: 'plain',
      gems,
      facets: 8,
      emblem: '',
      hue: 348,
      metal: '#c9d5df',
      glow: '#e6eef5',
      animated: false,
    };
  };

  BADGE_CATEGORIES.forEach((category, categoryIndex) => {
    const emblems = CATEGORY_EMBLEMS[category.key] ?? ['star'];
    for (let i = 0; i < category.count; i += 1) {
      const isRoleBadge = category.key === 'staff' && i < STAFF_ROLES.length;
      const role = isRoleBadge ? STAFF_ROLES[i] : null;
      const rarity = role ? roleRarity(role.key, role.tier) : RARITY_BY_ORDER(i, category.count);
      const rarityDef = badgeRarityDef(rarity);
      const design = uniqueDesign(global, categoryIndex, rarityDef.gems + (i % 2));
      design.emblem = emblems[(i + categoryIndex) % emblems.length];
      design.hue = (348 + categoryIndex * 2 + ((i % 5) - 2) * 3 + 720) % 360;
      design.metal = rarityDef.metal;
      design.glow = rarityDef.glow;
      design.animated = rarityDef.animated;

      const noun = category.nouns[i % category.nouns.length];
      const variant = VARIANTS[Math.floor(i / category.nouns.length) % VARIANTS.length];
      let nameAr = role ? `وسام ${role.nameAr}` : `${rarityDef.prefix} ${noun}${variant ? ` ${variant}` : ''}`;
      if (!role) {
        let attempt = 1;
        while (names.has(nameAr)) {
          attempt += 1;
          nameAr = `${rarityDef.prefix} ${noun}${variant ? ` ${variant}` : ''} ${attempt}`;
        }
      }
      names.add(nameAr);

      const kind: BadgeConditionKind = role ? 'staff_role' : category.condition;
      const target = role ? role.level : targetFor(category.baseTarget, i);
      const key = role ? roleBadgeKey(role.key) : `badge-${category.key}-${String(i + 1).padStart(3, '0')}`;

      out.push({
        key,
        nameAr,
        nameEn: role ? role.nameEn : `${rarityDef.label} ${category.key} ${i + 1}`,
        category: category.key,
        rarity,
        design,
        conditionKind: kind,
        conditionText: role ? `وسام منصب «${role.nameAr}» — يُمنح تلقائياً مع المنصب` : CONDITION_TEXT[kind](target),
        conditionTarget: target,
        isStaff: Boolean(role),
        sortOrder: global,
      });
      global += 1;
    }
  });

  return out;
}

/** The badge a position wears — always one of the catalog's own rows. */
function roleRarity(roleKey: string, tier: string): string {
  if (roleKey === 'founder') return 'secret';
  if (tier === 'executive') return 'imperial';
  if (tier === 'manager') return 'royal';
  if (tier === 'moderator') return 'legendary';
  if (tier === 'technical') return 'rare';
  return 'very_rare';
}

export const BADGE_COUNT = BADGE_CATEGORIES.reduce((sum, category) => sum + category.count, 0);
