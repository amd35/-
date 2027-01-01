/**
 * «مستوى الرويال» — ROYAL 1…5 inside the profile.
 *
 * ROYAL is earned by **recharge only**: every 1,000,000 diamonds of paid recharge
 * add 250 royal points, and every 7,000 points open the next tier (`royalPoints`),
 * so an account that never recharged wears nothing. `royal_tiers` only holds what
 * the admin curates: each tier's name, its privileges and whether it is shown.
 * The artwork in `web/public/royal/` is the original file, referenced — never
 * redrawn.
 */
import { one, q } from './db';
import { syncRoyalLevel } from './royalLevels';
import {
  pointsViewFor,
  royalPointsTierSql,
  syncRoyalPoints,
  tierPoints,
  tierRewardDiamonds,
  type RoyalPointsView,
  type RoyalTierUnlock,
} from './royalPoints';
import { HttpError } from './utils';

export const ROYAL_TIER_CROWNS = [
  '/royal/royal-1.webp',
  '/royal/royal-2.webp',
  '/royal/royal-3.webp',
  '/royal/royal-4.webp',
  '/royal/royal-5.webp',
];

export interface RoyalTierRow {
  tier: number;
  nameAr: string;
  nameEn: string;
  crownUrl: string;
  /** Kept for the admin board; the points ladder is what opens a tier. */
  minLevel: number;
  /** Royal points that open this tier (7,000 × tier). */
  points: number;
  /** The diamonds the tier pays once. */
  rewardDiamonds: number;
  privileges: string[];
  isActive: boolean;
}

interface TierRecord {
  tier: number;
  name_ar: string;
  name_en: string;
  crown_url: string;
  min_level: number;
  privileges: unknown;
  is_active: boolean;
  reward_diamonds: string | number;
}

const SELECT = `SELECT tier, name_ar, name_en, crown_url, min_level, privileges, is_active, reward_diamonds
                  FROM royal_tiers ORDER BY tier`;

function serialize(row: TierRecord): RoyalTierRow {
  return {
    tier: row.tier,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    crownUrl: row.crown_url,
    minLevel: row.min_level,
    points: tierPoints(row.tier),
    /* «مكافأة كل رويال» — the admin's own number, `tier × 100,000` only as a fallback. */
    rewardDiamonds: Number(row.reward_diamonds ?? tierRewardDiamonds(row.tier)),
    privileges: Array.isArray(row.privileges)
      ? row.privileges.filter((line): line is string => typeof line === 'string' && line.trim() !== '')
      : [],
    isActive: row.is_active,
  };
}

export async function getRoyalTiers(): Promise<RoyalTierRow[]> {
  const rows = await q<TierRecord>(SELECT);
  return rows.map(serialize);
}

export interface RoyalTierView {
  /** The member's royal level on the legacy 50-level ladder (display only). */
  level: number;
  /** The crown tier the member wears (0 = ROYAL 0, no crown yet). */
  tier: number;
  tiers: RoyalTierRow[];
  current: RoyalTierRow | null;
  next: RoyalTierRow | null;
  /** Progress inside the current tier towards the next one, 0…100. */
  percent: number;
  /** The recharge points ladder: what the member has and what is still missing. */
  points: RoyalPointsView;
  /** Tiers this very read opened (each already paid once) — for the celebration. */
  unlocked: RoyalTierUnlock[];
}

/** The tier those royal points wear: the highest active tier they reach. */
export function tierForPoints(tiers: RoyalTierRow[], points: number): RoyalTierRow | null {
  let found: RoyalTierRow | null = null;
  for (const tier of tiers) {
    if (tier.points <= points) found = tier;
  }
  return found;
}

/**
 * SQL expression: the crown tier a member actually wears (0 = ROYAL 0 — no
 * crown yet). It is read from the paid-recharge points, so an account that never
 * recharged can never wear a crown. `alias` is the `users` alias of the
 * surrounding query; no join is needed any more (an existing
 * `LEFT JOIN user_royal_state s` is simply unused).
 */
export const royalTierSql = (alias: string) => `COALESCE((
    SELECT max(t.tier) FROM royal_tiers t
     WHERE t.is_active AND t.tier <= ${royalPointsTierSql(alias)}
  ), 0)::int`;

/** The crown tier of several members in one read (0 = ROYAL 0). */
export async function royalTierForUsers(userIds: string[]): Promise<Map<string, number>> {
  const ids = userIds.filter((id) => typeof id === 'string' && id !== '');
  if (ids.length === 0) return new Map();
  const rows = await q<{ id: string; royal_tier: number }>(
    `SELECT u.id, ${royalTierSql('u')} AS royal_tier
       FROM users u
       LEFT JOIN user_royal_state s ON s.user_id = u.id
      WHERE u.id = ANY($1::uuid[])`,
    [ids]
  );
  return new Map(rows.map((row) => [row.id, Number(row.royal_tier ?? 0)]));
}

export async function royalTierView(userId: string): Promise<RoyalTierView> {
  /* ROYAL is earned by recharge: the sync pays every tier the member has just
     opened (exactly once) and announces it. A ledger hiccup must never fail the
     profile, so the ladder falls back to ROYAL 0. */
  let points: RoyalPointsView;
  let unlocked: RoyalTierUnlock[] = [];
  try {
    const result = await syncRoyalPoints(userId);
    points = result.view;
    unlocked = result.unlocked;
  } catch {
    points = pointsViewFor(0);
  }

  /* The legacy 50-level ladder keeps its own rewards; the tier is not derived
     from it any more, it is only reported for the pages that still show it. */
  let level = 1;
  try {
    level = (await syncRoyalLevel(userId)).level;
  } catch {
    const stored = await one<{ level: number }>(
      `SELECT level FROM user_royal_state WHERE user_id = $1`,
      [userId]
    );
    level = stored?.level ?? 1;
  }

  const tiers = (await getRoyalTiers()).filter((tier) => tier.isActive);
  const current = tierForPoints(tiers, points.points);
  const next = tiers.find((tier) => tier.points > points.points) ?? null;

  return {
    level,
    tier: current?.tier ?? 0,
    tiers,
    current,
    next,
    percent: points.percent,
    points,
    unlocked,
  };
}

export interface RoyalTierInput {
  nameAr?: unknown;
  nameEn?: unknown;
  minLevel?: unknown;
  isActive?: unknown;
  privileges?: unknown;
  /** «مكافأة كل رويال» — the diamonds the tier pays once. */
  rewardDiamonds?: unknown;
}

const MAX_PRIVILEGES = 12;

/** The admin's board: rename, re-level, switch off and rewrite the privileges. */
export async function updateRoyalTier(tier: number, input: RoyalTierInput): Promise<RoyalTierRow[]> {
  if (!Number.isInteger(tier) || tier < 1 || tier > 5) {
    throw new HttpError(404, 'Unknown royal tier', 'tier_not_found');
  }
  const rows = await q<TierRecord>(SELECT);
  const row = rows.find((item) => item.tier === tier);
  if (!row) throw new HttpError(404, 'Unknown royal tier', 'tier_not_found');

  const nameAr =
    input.nameAr === undefined ? row.name_ar : String(input.nameAr).trim().slice(0, 40);
  const nameEn =
    input.nameEn === undefined ? row.name_en : String(input.nameEn).trim().slice(0, 40);
  if (!nameAr) throw new HttpError(400, 'The tier needs a name', 'name_required');

  let minLevel = row.min_level;
  if (input.minLevel !== undefined) {
    const parsed = Number(input.minLevel);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
      throw new HttpError(400, 'The level must be between 1 and 50', 'invalid_level');
    }
    /* The ladder must stay ascending, otherwise two crowns would claim the same
       level and the derived tier would be ambiguous. */
    const previous = rows.find((item) => item.tier === tier - 1);
    const following = rows.find((item) => item.tier === tier + 1);
    if (previous && parsed < previous.min_level) {
      throw new HttpError(400, 'This level is below the previous tier', 'tier_level_order');
    }
    if (following && parsed > following.min_level) {
      throw new HttpError(400, 'This level is above the next tier', 'tier_level_order');
    }
    minLevel = parsed;
  }

  const privileges = Array.isArray(input.privileges)
    ? input.privileges
        .map((line) => String(line).trim().slice(0, 160))
        .filter((line) => line !== '')
        .slice(0, MAX_PRIVILEGES)
    : row.privileges;

  const isActive = input.isActive === undefined ? row.is_active : Boolean(input.isActive);

  /* «مكافأة كل رويال» — the diamonds this tier pays once when it opens. */
  let rewardDiamonds = Number(row.reward_diamonds ?? 0);
  if (input.rewardDiamonds !== undefined) {
    const parsed = Number(input.rewardDiamonds);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1_000_000_000) {
      throw new HttpError(400, 'The reward must be between 0 and 1,000,000,000', 'invalid_reward');
    }
    rewardDiamonds = Math.floor(parsed);
  }

  await one(
    `UPDATE royal_tiers
        SET name_ar = $2, name_en = $3, min_level = $4, privileges = $5::jsonb,
            is_active = $6, reward_diamonds = $7, updated_at = now()
      WHERE tier = $1
      RETURNING tier`,
    [tier, nameAr, nameEn, minLevel, JSON.stringify(privileges), isActive, rewardDiamonds]
  );

  return getRoyalTiers();
}
