import { one, q, tx } from './db';
import { periodStart } from './leaderboards';
import { notify } from './notify';
import { HttpError } from './utils';

/**
 * Activities: «نشاط الشحن» and «نشاط دعم الاستهلاك».
 *
 * Both ladders are admin-defined rows in `activity_chests`. A user's progress is
 * always read from the real ledger, never from a stored counter:
 *
 *   recharge    → SUM(payment_orders.coins) where status = 'paid'
 *   consumption → SUM(-transactions.amount) of the diamond gift sends made in a
 *                 voice room (a bag send writes no ledger row, so it never counts,
 *                 and gold gifts are excluded)
 *
 * A chest is claimed at most once per user (`activity_claims` unique row), and
 * every granted reward is copied to `user_activity_rewards` so it stays on the
 * account even if the chest is edited or disabled later.
 */

export type ActivityKey = 'recharge' | 'consumption';

export const ACTIVITY_KEYS: ActivityKey[] = ['recharge', 'consumption'];

export const ACTIVITY_META: Record<ActivityKey, { title: string; subtitle: string; unit: string }> = {
  recharge: {
    title: 'نشاط الشحن',
    subtitle: 'الشحن أكثر .. واحصل على مكافآت مميزة',
    unit: 'ماسة مشحونة',
  },
  consumption: {
    title: 'نشاط دعم الاستهلاك',
    subtitle: 'استهلك أكثر .. واحصل على مكافآت أروع',
    unit: 'ماسة مستهلكة',
  },
};

export interface ChestRow {
  id: string;
  activity: ActivityKey;
  slug: string;
  name: string;
  name_en: string;
  subtitle: string;
  threshold: string | number;
  image_url: string | null;
  accent: string;
  is_active: boolean;
  sort_order: number;
}

export interface RewardRow {
  id: string;
  chest_id: string;
  kind: 'frame' | 'badge' | 'title' | 'effect';
  name: string;
  image_url: string | null;
  frame_id: string | null;
  sort_order: number;
}

export function serializeReward(row: RewardRow) {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    imageUrl: row.image_url,
    frameId: row.frame_id,
  };
}

export function serializeChest(row: ChestRow) {
  return {
    id: row.id,
    activity: row.activity,
    slug: row.slug,
    name: row.name,
    nameEn: row.name_en,
    subtitle: row.subtitle,
    threshold: Number(row.threshold),
    imageUrl: row.image_url,
    accent: row.accent,
    isActive: row.is_active,
    sortOrder: Number(row.sort_order),
  };
}

/** Diamonds this user really paid for, or really spent on room gifts. */
export async function activityProgress(userId: string, activity: ActivityKey): Promise<number> {
  if (activity === 'recharge') {
    const row = await one<{ total: string }>(
      `SELECT COALESCE(SUM(coins), 0)::text AS total
         FROM payment_orders
        WHERE user_id = $1 AND status = 'paid'`,
      [userId]
    );
    return Number(row?.total ?? 0);
  }
  const row = await one<{ total: string }>(
    `SELECT COALESCE(SUM(-t.amount), 0)::text AS total
       FROM transactions t
       JOIN gift_sends gs ON gs.id = t.ref_id
      WHERE t.user_id = $1 AND t.type = 'gift_send' AND t.amount < 0
        AND gs.currency = 'diamond' AND gs.room_id IS NOT NULL`,
    [userId]
  );
  return Number(row?.total ?? 0);
}

export interface ActivityChestView {
  id: string;
  slug: string;
  name: string;
  nameEn: string;
  subtitle: string;
  threshold: number;
  imageUrl: string | null;
  accent: string;
  sortOrder: number;
  progress: number;
  percent: number;
  claimed: boolean;
  claimable: boolean;
  remaining: number;
  rewards: ReturnType<typeof serializeReward>[];
}

export interface ActivityState {
  key: ActivityKey;
  title: string;
  subtitle: string;
  unit: string;
  progress: number;
  claimedCount: number;
  chests: ActivityChestView[];
  /** Titles/badges this user already earned from this activity. */
  myRewards: { id: string; kind: string; name: string; imageUrl: string | null }[];
}

export async function activityState(userId: string, activity: ActivityKey): Promise<ActivityState> {
  const [progress, chests, rewards, claims, mine] = await Promise.all([
    activityProgress(userId, activity),
    q<ChestRow>(
      'SELECT * FROM activity_chests WHERE activity = $1 AND is_active = true ORDER BY sort_order ASC, threshold ASC',
      [activity]
    ),
    q<RewardRow>(
      `SELECT ar.* FROM activity_rewards ar
         JOIN activity_chests c ON c.id = ar.chest_id
        WHERE c.activity = $1 AND c.is_active = true
        ORDER BY ar.sort_order ASC, ar.created_at ASC`,
      [activity]
    ),
    q<{ chest_id: string }>('SELECT chest_id FROM activity_claims WHERE user_id = $1 AND activity = $2', [
      userId,
      activity,
    ]),
    q<{ id: string; kind: string; name: string; image_url: string | null }>(
      `SELECT id, kind, name, image_url FROM user_activity_rewards
        WHERE user_id = $1 AND activity = $2 ORDER BY created_at DESC`,
      [userId, activity]
    ),
  ]);
  const claimed = new Set(claims.map((row) => row.chest_id));
  const views: ActivityChestView[] = chests.map((chest) => {
    const threshold = Number(chest.threshold);
    const percent = threshold > 0 ? Math.min(1, progress / threshold) : 1;
    const isClaimed = claimed.has(chest.id);
    return {
      ...serializeChest(chest),
      progress,
      percent: Number(percent.toFixed(4)),
      claimed: isClaimed,
      claimable: !isClaimed && progress >= threshold,
      remaining: Math.max(0, threshold - progress),
      rewards: rewards.filter((reward) => reward.chest_id === chest.id).map(serializeReward),
    };
  });
  const meta = ACTIVITY_META[activity];
  return {
    key: activity,
    title: meta.title,
    subtitle: meta.subtitle,
    unit: meta.unit,
    progress,
    claimedCount: views.filter((chest) => chest.claimed).length,
    chests: views,
    myRewards: mine.map((row) => ({
      id: row.id,
      kind: row.kind,
      name: row.name,
      imageUrl: row.image_url,
    })),
  };
}

/** Top spenders of the consumption activity (confirmed diamond room gifts only). */
export async function consumptionLeaders(limit = 10, period: RankingPeriod = 'all') {
  const rows = await q<{
    id: string;
    display_name: string;
    username: string;
    avatar_url: string | null;
    total: string;
  }>(
    `SELECT u.id, u.display_name, u.username, u.avatar_url, SUM(-t.amount)::text AS total
       FROM transactions t
       JOIN gift_sends gs ON gs.id = t.ref_id
       JOIN users u ON u.id = t.user_id
      WHERE t.type = 'gift_send' AND t.amount < 0
        AND gs.currency = 'diamond' AND gs.room_id IS NOT NULL
        AND ($2::timestamptz IS NULL OR t.created_at >= $2::timestamptz)
      GROUP BY u.id
      ORDER BY SUM(-t.amount) DESC
      LIMIT $1`,
    [limit, periodStart(period)]
  );
  return rows.map((row, index) => ({
    rank: index + 1,
    userId: row.id,
    displayName: row.display_name,
    username: row.username,
    avatarUrl: row.avatar_url,
    total: Number(row.total),
  }));
}

/** Top members by confirmed recharge — the same ledger the recharge progress reads. */
export async function rechargeLeaders(limit = 3, period: RankingPeriod = 'all') {
  const rows = await q<{
    id: string;
    display_name: string;
    username: string;
    avatar_url: string | null;
    total: string;
  }>(
    `SELECT u.id, u.display_name, u.username, u.avatar_url, SUM(po.coins)::text AS total
       FROM payment_orders po
       JOIN users u ON u.id = po.user_id
      WHERE po.status = 'paid'
        AND ($2::timestamptz IS NULL OR COALESCE(po.paid_at, po.created_at) >= $2::timestamptz)
      GROUP BY u.id
      ORDER BY SUM(po.coins) DESC
      LIMIT $1`,
    [limit, periodStart(period)]
  );
  return rows.map((row, index) => ({
    rank: index + 1,
    userId: row.id,
    displayName: row.display_name,
    username: row.username,
    avatarUrl: row.avatar_url,
    total: Number(row.total),
  }));
}

/**
 * Claims one chest. The unique (user, chest) row is the idempotency guard, so a
 * double tap can never grant the rewards twice. Frame rewards are added to the
 * user's collection (and worn when no frame is equipped yet); a title reward
 * becomes the account title shown in the rooms; badges/effects are kept on the
 * account and listed on the activity page.
 */
export async function claimChest(userId: string, chestId: string) {
  const chest = await one<ChestRow>('SELECT * FROM activity_chests WHERE id = $1', [chestId]);
  if (!chest || !chest.is_active) throw new HttpError(404, 'الصندوق غير متاح', 'chest_missing');
  const progress = await activityProgress(userId, chest.activity);
  if (progress < Number(chest.threshold)) {
    throw new HttpError(409, 'لم تصل إلى شرط هذا الصندوق بعد', 'chest_locked');
  }
  const rewards = await q<RewardRow>(
    'SELECT * FROM activity_rewards WHERE chest_id = $1 ORDER BY sort_order ASC, created_at ASC',
    [chestId]
  );

  const granted = await tx(async (c) => {
    const inserted = await c.query(
      `INSERT INTO activity_claims (user_id, chest_id, activity, threshold, progress, rewards)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       ON CONFLICT (user_id, chest_id) DO NOTHING
       RETURNING id`,
      [userId, chestId, chest.activity, chest.threshold, progress, JSON.stringify(rewards.map(serializeReward))]
    );
    if (!inserted.rowCount) {
      throw new HttpError(409, 'تم استلام هذه المكافأة مسبقاً', 'already_claimed');
    }
    for (const reward of rewards) {
      if (reward.kind === 'frame' && reward.frame_id) {
        await c.query(
          'INSERT INTO user_avatar_frames (user_id, frame_id) VALUES ($1, $2) ON CONFLICT (user_id, frame_id) DO NOTHING',
          [userId, reward.frame_id]
        );
        await c.query('UPDATE users SET avatar_frame_id = COALESCE(avatar_frame_id, $2) WHERE id = $1', [
          userId,
          reward.frame_id,
        ]);
      }
      if (reward.kind === 'title') {
        await c.query('UPDATE users SET title = $2 WHERE id = $1', [userId, reward.name]);
      }
      await c.query(
        `INSERT INTO user_activity_rewards (user_id, chest_id, activity, kind, name, image_url, frame_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [userId, chestId, chest.activity, reward.kind, reward.name, reward.image_url, reward.frame_id]
      );
    }
    return rewards;
  });

  await notify(
    userId,
    'activity_reward',
    `فتح ${chest.name} 🎁`,
    granted.length
      ? `حصلت على: ${granted.map((reward) => reward.name).join(' • ')}`
      : 'تم استلام مكافأة النشاط',
    { chestId, activity: chest.activity }
  );

  return {
    chest: serializeChest(chest),
    granted: granted.map(serializeReward),
    state: await activityState(userId, chest.activity),
  };
}

/** The three sections shown on the activities screen, in display order. */
export type SectionKey = ActivityKey | 'leaderboards';

export const SECTION_KEYS: SectionKey[] = ['recharge', 'leaderboards', 'consumption'];

export const SECTION_DEFAULTS: Record<SectionKey, { title: string; subtitle: string }> = {
  recharge: ACTIVITY_META.recharge,
  leaderboards: { title: 'التصنيفات والترتيب', subtitle: 'أفضل الداعمين وأقوى الغرف' },
  consumption: ACTIVITY_META.consumption,
};

export type RankingPeriod = 'day' | 'week' | 'month' | 'all';

export const RANKING_PERIODS: RankingPeriod[] = ['day', 'week', 'month', 'all'];

/** One section's own ranking rules — never shared with the other two. */
export interface SectionRules {
  period: RankingPeriod;
  /** How many places the podium lists (3 by default). */
  limit: number;
}

export const DEFAULT_SECTION_RULES: Record<SectionKey, SectionRules> = {
  recharge: { period: 'all', limit: 3 },
  consumption: { period: 'all', limit: 3 },
  leaderboards: { period: 'all', limit: 3 },
};

export function normalizeRules(raw: unknown, key: SectionKey): SectionRules {
  const fallback = DEFAULT_SECTION_RULES[key];
  const body = (raw ?? {}) as Record<string, unknown>;
  const period = RANKING_PERIODS.includes(String(body.period) as RankingPeriod)
    ? (String(body.period) as RankingPeriod)
    : fallback.period;
  const parsed = Number(body.limit);
  const limit = Number.isFinite(parsed) ? Math.min(50, Math.max(1, Math.trunc(parsed))) : fallback.limit;
  return { period, limit };
}

export interface ActivitySection {
  key: SectionKey;
  title: string;
  subtitle: string;
  imageUrl: string | null;
  enabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
  rules: SectionRules;
  /** Switched on AND inside its own date window right now. */
  active: boolean;
}

/** Admin-edited header + configuration of each section (falls back to defaults). */
export async function activitySections(): Promise<ActivitySection[]> {
  const rows = await q<{
    activity: SectionKey;
    title: string;
    subtitle: string;
    image_url: string | null;
    is_enabled: boolean;
    starts_at: string | null;
    ends_at: string | null;
    rules: unknown;
  }>('SELECT activity, title, subtitle, image_url, is_enabled, starts_at, ends_at, rules FROM activity_sections');
  const byKey = new Map(rows.map((row) => [row.activity, row]));
  const now = Date.now();
  return SECTION_KEYS.map((key) => {
    const row = byKey.get(key);
    const fallback = SECTION_DEFAULTS[key];
    const startsAt = row?.starts_at ? new Date(row.starts_at).toISOString() : null;
    const endsAt = row?.ends_at ? new Date(row.ends_at).toISOString() : null;
    const enabled = row?.is_enabled !== false;
    const started = !startsAt || new Date(startsAt).getTime() <= now;
    const notEnded = !endsAt || new Date(endsAt).getTime() >= now;
    return {
      key,
      title: row?.title || fallback.title,
      subtitle: row?.subtitle || fallback.subtitle,
      imageUrl: row?.image_url ?? null,
      enabled,
      startsAt,
      endsAt,
      rules: normalizeRules(row?.rules, key),
      active: enabled && started && notEnded,
    };
  });
}

export async function sectionConfig(key: SectionKey): Promise<ActivitySection> {
  const sections = await activitySections();
  return sections.find((section) => section.key === key)!;
}

/** One activity page: only its own section, its own ladder and its own ranking. */
export async function activityPage(userId: string, key: ActivityKey) {
  const section = await sectionConfig(key);
  const [activity, leaders] = await Promise.all([
    activityState(userId, key),
    key === 'recharge'
      ? rechargeLeaders(section.rules.limit, section.rules.period)
      : consumptionLeaders(section.rules.limit, section.rules.period),
  ]);
  return { section, activity, leaders };
}

/** Everything the home row needs, in one read (kept for the existing callers). */
export async function activitiesOverview(userId: string) {
  const [recharge, consumption, sections] = await Promise.all([
    activityState(userId, 'recharge'),
    activityState(userId, 'consumption'),
    activitySections(),
  ]);
  const rechargeSection = sections.find((section) => section.key === 'recharge')!;
  const consumptionSection = sections.find((section) => section.key === 'consumption')!;
  // Each activity keeps its own ranking rules — never mixed with the other one.
  const [topRecharge, topConsumption, leaders] = await Promise.all([
    rechargeLeaders(rechargeSection.rules.limit, rechargeSection.rules.period),
    consumptionLeaders(consumptionSection.rules.limit, consumptionSection.rules.period),
    consumptionLeaders(10),
  ]);
  return { recharge, consumption, leaders, sections, topRecharge, topConsumption };
}
