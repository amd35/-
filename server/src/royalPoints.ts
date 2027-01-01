/**
 * «نقاط الرويال» — ROYAL is earned by **recharge only**.
 *
 * Every 1,000,000 diamonds of paid recharge (`payment_orders.status = 'paid'`)
 * adds 250 royal points, and every 7,000 points open the next ROYAL tier:
 * ROYAL 1 = 7,000 · ROYAL 2 = 14,000 · … · ROYAL 5 = 35,000.
 *
 * An account that never recharged has 0 points, so it wears no crown and no
 * ROYAL badge anywhere — the tier is always derived from the real ledger, never
 * from anything the client sends. Each tier is paid once (a real diamond reward
 * through the wallet ledger, guarded by `royal_tier_claims`) and announced with
 * «مبروك رويال n».
 */
import { one, q, tx } from './db';
import { notify } from './notify';
import { emitToUser } from './realtime';
import { moveCoins } from './wallet';

/** Points granted by each full million diamonds of paid recharge. */
export const POINTS_PER_MILLION = 250;
/** Points that open one ROYAL tier (1 → 7,000, 2 → 14,000 …). */
export const POINTS_PER_TIER = 7000;
/** ROYAL 1…5. */
export const MAX_ROYAL_POINTS_TIER = 5;

/**
 * The default diamonds a tier pays once — the same scale as the royal level
 * rewards. The admin edits the real number per tier (`royal_tiers.reward_diamonds`,
 * «مكافأة كل رويال»), and this is only the fallback for a tier without a row.
 */
export const tierRewardDiamonds = (tier: number): number => Math.max(0, Math.floor(tier)) * 100_000;

/** The admin's per-tier rewards, read once per sync/read (`royal_tiers.reward_diamonds`). */
export async function tierRewards(): Promise<Map<number, number>> {
  const rows = await q<{ tier: number; reward_diamonds: string | number }>(
    `SELECT tier, reward_diamonds FROM royal_tiers`
  );
  return new Map(
    rows.map((row) => [Number(row.tier), Math.max(0, Number(row.reward_diamonds ?? 0))] as const)
  );
}
/** Cumulative points a tier opens at. */
export const tierPoints = (tier: number): number => Math.max(0, Math.floor(tier)) * POINTS_PER_TIER;

/** Points a lifetime recharge total earns (one step per full million). */
export function pointsForRecharge(recharged: number): number {
  if (!Number.isFinite(recharged) || recharged <= 0) return 0;
  return Math.floor(recharged / 1_000_000) * POINTS_PER_MILLION;
}

/** The tier those points open (0 = ROYAL 0 — no crown yet). */
export function tierForPoints(points: number): number {
  if (!Number.isFinite(points) || points <= 0) return 0;
  return Math.max(0, Math.min(MAX_ROYAL_POINTS_TIER, Math.floor(points / POINTS_PER_TIER)));
}

/** Lifetime paid recharge in diamonds — the only input of the royal points. */
export async function royalRechargeTotal(userId: string): Promise<number> {
  const row = await one<{ total: string }>(
    `SELECT COALESCE(SUM(coins), 0)::text AS total
       FROM payment_orders WHERE user_id = $1 AND status = 'paid'`,
    [userId]
  );
  return Number(row?.total ?? 0);
}

export interface RoyalPointsView {
  /** Lifetime paid recharge (diamonds). */
  recharged: number;
  /** Royal points it earned. */
  points: number;
  /** ROYAL 1…5, or 0 while nothing is open yet. */
  tier: number;
  maxTier: number;
  /** 250 — points per 1,000,000 recharged diamonds. */
  perMillion: number;
  /** 7,000 — points one tier asks for. */
  perTier: number;
  /** Cumulative points that opened the current tier. */
  tierStart: number;
  nextTier: number | null;
  /** Cumulative points the next tier needs (0 when the ladder is finished). */
  nextPoints: number;
  pointsToNext: number;
  /** Progress inside the current tier towards the next one, 0…100. */
  percent: number;
  /** The diamonds the current tier paid. */
  rewardDiamonds: number;
  /** The diamonds the next tier pays. */
  nextRewardDiamonds: number;
}

/** The pure shape of the ladder for one recharge total. */
export function pointsViewFor(recharged: number, rewards?: Map<number, number>): RoyalPointsView {
  const rewardOf = (tier: number): number => rewards?.get(tier) ?? tierRewardDiamonds(tier);
  const points = pointsForRecharge(recharged);
  const tier = tierForPoints(points);
  const tierStart = tierPoints(tier);
  const nextTier = tier < MAX_ROYAL_POINTS_TIER ? tier + 1 : null;
  const nextPoints = nextTier ? tierPoints(nextTier) : 0;
  const span = nextTier ? nextPoints - tierStart : 0;
  const percent = nextTier
    ? Math.max(0, Math.min(100, Math.round(((points - tierStart) / Math.max(1, span)) * 100)))
    : 100;
  return {
    recharged: Math.max(0, recharged),
    points,
    tier,
    maxTier: MAX_ROYAL_POINTS_TIER,
    perMillion: POINTS_PER_MILLION,
    perTier: POINTS_PER_TIER,
    tierStart,
    nextTier,
    nextPoints,
    pointsToNext: nextTier ? Math.max(0, nextPoints - points) : 0,
    percent,
    rewardDiamonds: rewardOf(tier),
    nextRewardDiamonds: nextTier ? rewardOf(nextTier) : 0,
  };
}

export async function royalPointsView(userId: string): Promise<RoyalPointsView> {
  return pointsViewFor(await royalRechargeTotal(userId), await tierRewards());
}

export interface RoyalTierUnlock {
  tier: number;
  nameAr: string;
  crownUrl: string;
  rewardDiamonds: number;
}

const diamonds = (amount: number): string => amount.toLocaleString('en-US');

/**
 * Brings the stored tier up to the points tier and pays every tier that has
 * just opened, exactly once. Safe to call on every read: without new recharge
 * it does nothing.
 */
export async function syncRoyalPoints(
  userId: string
): Promise<{ view: RoyalPointsView; unlocked: RoyalTierUnlock[] }> {
  const view = await royalPointsView(userId);

  const crossed = await tx(async (c) => {
    const { rows } = await c.query<{ points_tier: number }>(
      `INSERT INTO user_royal_state (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO UPDATE SET user_id = user_royal_state.user_id
       RETURNING points_tier`,
      [userId]
    );
    const previous = Number(rows[0]?.points_tier ?? 0);
    if (view.tier <= previous) return [] as { tier: number; reward: number }[];

    await c.query(
      `UPDATE user_royal_state SET points_tier = $2, updated_at = now() WHERE user_id = $1`,
      [userId, view.tier]
    );

    /* «مكافأة كل رويال» is the admin's own number per tier. */
    const { rows: rewardRows } = await c.query<{ tier: number; reward_diamonds: string | number }>(
      `SELECT tier, reward_diamonds FROM royal_tiers`
    );
    const rewards = new Map(
      rewardRows.map((row) => [Number(row.tier), Math.max(0, Number(row.reward_diamonds ?? 0))] as const)
    );

    const paid: { tier: number; reward: number }[] = [];
    for (let tier = previous + 1; tier <= view.tier; tier += 1) {
      const reward = rewards.get(tier) ?? tierRewardDiamonds(tier);
      // The claim row is the idempotency guard: a second payout cannot happen.
      const claimed = await c.query(
        `INSERT INTO royal_tier_claims (user_id, tier, reward_diamonds)
         VALUES ($1, $2, $3) ON CONFLICT (user_id, tier) DO NOTHING RETURNING tier`,
        [userId, tier, reward]
      );
      if (!claimed.rowCount) continue;
      if (reward > 0) {
        await moveCoins(c, {
          userId,
          amount: reward,
          type: 'royal_tier_reward',
          refType: 'royal_tier',
          refId: null,
          meta: { tier, source: 'royal_points' },
        });
      }
      paid.push({ tier, reward });
    }
    return paid;
  });

  const unlocked: RoyalTierUnlock[] = [];
  if (!crossed.length) return { view, unlocked };

  const rows = await q<{ tier: number; name_ar: string; crown_url: string }>(
    `SELECT tier, name_ar, crown_url FROM royal_tiers WHERE tier = ANY($1::int[])`,
    [crossed.map((entry) => entry.tier)]
  );
  for (const entry of crossed) {
    const tier = entry.tier;
    const row = rows.find((item) => Number(item.tier) === tier);
    const unlock: RoyalTierUnlock = {
      tier,
      nameAr: row?.name_ar ?? `رويال ${tier}`,
      crownUrl: row?.crown_url ?? `/royal/royal-${tier}.webp`,
      rewardDiamonds: entry.reward,
    };
    unlocked.push(unlock);
    const reward = unlock.rewardDiamonds;
    await notify(
      userId,
      'royal_tier',
      `مبروك ${unlock.nameAr} 👑`,
      reward > 0
        ? `وصلت إلى ${unlock.nameAr} بمكافأة ${diamonds(reward)} ماسة`
        : `وصلت إلى ${unlock.nameAr}`,
      { tier, rewardDiamonds: reward, crownUrl: unlock.crownUrl }
    ).catch(() => undefined);
    emitToUser(userId, 'royal:tier', unlock);
  }

  return { view, unlocked };
}

/**
 * SQL expression: the ROYAL tier a member wears (0 = ROYAL 0 — no crown yet),
 * read straight from the paid-recharge ledger, so a list can show the real tier
 * of every row in one query. `alias` is the `users` alias of the query.
 *
 * `SUM(coins)` resolves to numeric, whose `/` keeps the fraction and whose
 * `::int` cast rounds — so both steps are floored explicitly, and the result is
 * exactly `pointsForRecharge()` + `tierForPoints()` of this file.
 */
export const royalPointsTierSql = (alias: string) => `LEAST(${MAX_ROYAL_POINTS_TIER}, GREATEST(0,
    floor(
      floor(COALESCE((SELECT SUM(po.coins) FROM payment_orders po
                       WHERE po.user_id = ${alias}.id AND po.status = 'paid'), 0)::numeric / 1000000)
      * ${POINTS_PER_MILLION} / ${POINTS_PER_TIER}
    )))::int`;
