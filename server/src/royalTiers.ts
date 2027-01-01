/**
 * «مستوى الرويال» — ROYAL 1…5 inside the profile.
 *
 * The five tiers are presentation over the **real** royal ladder: the member's
 * tier is derived from `user_royal_state.level` (which the server keeps from the
 * paid-recharge / diamond-spend ledger), so a crown can never be handed out from
 * the client. `royal_tiers` only holds what the admin curates: the level that
 * opens each tier, its name, its privileges and whether it is shown. The artwork
 * in `web/public/royal/` is the original file, referenced — never redrawn.
 */
import { one, q } from './db';
import { royalTotals, syncRoyalLevel } from './royalLevels';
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
  minLevel: number;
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
}

const SELECT = `SELECT tier, name_ar, name_en, crown_url, min_level, privileges, is_active
                  FROM royal_tiers ORDER BY tier`;

function serialize(row: TierRecord): RoyalTierRow {
  return {
    tier: row.tier,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    crownUrl: row.crown_url,
    minLevel: row.min_level,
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
  /** The member's real royal level (1…50). */
  level: number;
  /** The crown tier the member wears (0 = ROYAL 0, no crown yet). */
  tier: number;
  tiers: RoyalTierRow[];
  current: RoyalTierRow | null;
  next: RoyalTierRow | null;
  /** Progress inside the current tier towards the next one, 0…100. */
  percent: number;
  /** Real diamonds the next tier's royal level asks for (0 when there is none). */
  nextRequiredDiamonds: number;
}

/** The tier a real royal level wears: the highest active tier it reaches. */
export function tierForLevel(tiers: RoyalTierRow[], level: number): RoyalTierRow | null {
  let found: RoyalTierRow | null = null;
  for (const tier of tiers) {
    if (tier.minLevel <= level) found = tier;
  }
  return found;
}

/**
 * SQL expression: the crown tier a member actually wears (0 = ROYAL 0 — no
 * crown yet). A brand-new account starts at ROYAL 0; the first paid recharge or
 * real diamond gift (the same ledger that raises the royal level automatically)
 * turns the crown on. `alias` is the `users` alias of the surrounding query and
 * `user_royal_state` must be joined as `s`.
 */
export const royalTierSql = (alias: string) => `COALESCE((
    SELECT max(t.tier) FROM royal_tiers t
     WHERE t.is_active
       AND t.min_level <= CASE
             WHEN COALESCE(s.level, 1) > 1 THEN COALESCE(s.level, 1)
             WHEN EXISTS (SELECT 1 FROM payment_orders po
                           WHERE po.user_id = ${alias}.id AND po.status = 'paid')
               OR EXISTS (SELECT 1 FROM transactions tr
                            JOIN gift_sends gs ON gs.id = tr.ref_id
                           WHERE tr.user_id = ${alias}.id AND tr.type = 'gift_send'
                             AND tr.amount < 0 AND gs.currency = 'diamond' AND gs.room_id IS NOT NULL)
             THEN COALESCE(s.level, 1)
             ELSE 0
           END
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
  /* Keep the level current (the ladder's own rules), but never fail the profile
     when the ledger read hiccups — fall back to the stored level. */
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
  /* ROYAL 0 — a fresh account wears no crown; the first recharge (or real
     diamond spending), which is what raises the royal level automatically,
     turns the crown on. */
  let earned = level > 1;
  if (!earned) {
    try {
      earned = (await royalTotals(userId)).total > 0;
    } catch {
      earned = false;
    }
  }
  const current = earned ? tierForLevel(tiers, level) : null;
  const next = tiers.find((tier) => tier.minLevel > level) ?? null;

  const start = current?.minLevel ?? 1;
  const end = next?.minLevel ?? start;
  const span = end - start;
  const percent = next
    ? Math.max(0, Math.min(100, Math.round(((level - start) / Math.max(1, span)) * 100)))
    : 100;

  const nextLevel = next
    ? await one<{ required_diamonds: string }>(
        `SELECT required_diamonds FROM royal_levels WHERE level = $1`,
        [next.minLevel]
      )
    : null;

  return {
    level,
    tier: current?.tier ?? 0,
    tiers,
    current,
    next,
    percent,
    nextRequiredDiamonds: Number(nextLevel?.required_diamonds ?? 0),
  };
}

export interface RoyalTierInput {
  nameAr?: unknown;
  nameEn?: unknown;
  minLevel?: unknown;
  isActive?: unknown;
  privileges?: unknown;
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

  await one(
    `UPDATE royal_tiers
        SET name_ar = $2, name_en = $3, min_level = $4, privileges = $5::jsonb,
            is_active = $6, updated_at = now()
      WHERE tier = $1
      RETURNING tier`,
    [tier, nameAr, nameEn, minLevel, JSON.stringify(privileges), isActive]
  );

  return getRoyalTiers();
}
