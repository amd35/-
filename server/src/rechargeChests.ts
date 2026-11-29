import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { notifyWith } from './notify';

/**
 * «نشاط الشحن والصناديق الملكية».
 *
 * Progress is never stored as a mutable counter: it is always recomputed from the
 * real money ledgers — `payment_orders` rows an administrator/provider confirmed
 * as paid, plus `agent_recharges` rows an official agent completed in diamonds.
 * Cancelled or still-pending orders are therefore excluded by construction.
 *
 * Opening is automatic: `syncRechargeChests` grants every active chest whose
 * threshold is met, and the `user_recharge_chests` primary key makes the grant
 * exactly-once even under concurrent requests or a replayed confirmation.
 */

export const REWARD_KINDS = ['frame', 'entry', 'badge', 'title'] as const;
export type RewardKind = (typeof REWARD_KINDS)[number];

export interface ChestRow {
  id: string;
  slug: string;
  name_ar: string;
  name_en: string;
  subtitle_ar: string;
  threshold_diamonds: number;
  chest_image_url: string | null;
  color: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

interface RewardRow {
  id: string;
  chest_id: string;
  seed_key: string | null;
  kind: RewardKind;
  title_ar: string;
  item_id: string | null;
  image_url: string | null;
  sort_order: number;
  is_active: boolean;
  frame_name: string | null;
  frame_design: string | null;
  frame_kind: string | null;
  frame_image_url: string | null;
}

export interface RewardPreview {
  kind: RewardKind;
  title: string;
  imageUrl: string | null;
  frame: { id: string; design: string | null; kind: string; imageUrl: string | null; rarity: string } | null;
}

const REWARD_SELECT = `
  SELECT r.*, f.name AS frame_name, f.design AS frame_design,
         f.kind AS frame_kind, f.image_url AS frame_image_url
  FROM recharge_chest_rewards r
  LEFT JOIN avatar_frames f ON f.id = r.item_id`;

function rewardPreview(row: RewardRow): RewardPreview {
  return {
    kind: row.kind,
    title: row.title_ar || row.frame_name || '',
    imageUrl: row.image_url || row.frame_image_url || null,
    frame: row.item_id
      ? {
          id: row.item_id,
          design: row.frame_design,
          kind: row.frame_kind || 'design',
          imageUrl: row.frame_image_url,
          rarity: 'vip',
        }
      : null,
  };
}

/**
 * Confirmed recharge total in diamonds: paid orders + completed diamond agent
 * recharges. Gold recharges and every non-confirmed order are excluded.
 */
async function rechargeTotalWith(client: PoolClient, userId: string): Promise<number> {
  const { rows } = await client.query<{ total: number }>(
    `SELECT (
       COALESCE((SELECT SUM(coins) FROM payment_orders WHERE user_id = $1 AND status = 'paid'), 0)
       + COALESCE((SELECT SUM(amount) FROM agent_recharges
                    WHERE user_id = $1 AND status = 'completed' AND currency = 'coins'), 0)
     )::bigint AS total`,
    [userId]
  );
  return Number(rows[0]?.total ?? 0);
}

/** Writes each reward into the member's own account, once. */
async function grantRewards(
  client: PoolClient,
  userId: string,
  rewards: RewardRow[]
): Promise<RewardPreview[]> {
  const granted: RewardPreview[] = [];
  for (const reward of rewards) {
    if (reward.kind === 'frame' && reward.item_id) {
      await client.query(
        `INSERT INTO user_avatar_frames (user_id, frame_id, expires_at) VALUES ($1, $2, NULL)
         ON CONFLICT (user_id, frame_id) DO UPDATE SET expires_at = NULL`,
        [userId, reward.item_id]
      );
      await client.query('UPDATE users SET avatar_frame_id = $2 WHERE id = $1', [userId, reward.item_id]);
    } else if (reward.kind === 'entry' && reward.item_id) {
      await client.query(
        `INSERT INTO user_avatar_frames (user_id, frame_id, expires_at) VALUES ($1, $2, NULL)
         ON CONFLICT (user_id, frame_id) DO UPDATE SET expires_at = NULL`,
        [userId, reward.item_id]
      );
      await client.query(
        `INSERT INTO user_cosmetics (user_id, category, item_id)
         VALUES ($1, 'entry', $2)
         ON CONFLICT (user_id, category) DO UPDATE SET item_id = EXCLUDED.item_id, equipped_at = now()`,
        [userId, reward.item_id]
      );
    } else if (reward.kind === 'badge') {
      await client.query(
        'UPDATE users SET chest_badge_url = $2, chest_badge_label = $3 WHERE id = $1',
        [userId, reward.image_url, reward.title_ar || null]
      );
    } else if (reward.kind === 'title' && reward.title_ar) {
      await client.query('UPDATE users SET active_title = $2 WHERE id = $1', [userId, reward.title_ar]);
    }
    granted.push(rewardPreview(reward));
  }
  return granted;
}

/**
 * Opens every reached chest for one member and grants its rewards. Runs on the
 * caller's connection so it can share the recharge transaction; the unique
 * (user_id, chest_id) insert is what makes it exactly-once.
 */
export async function syncRechargeChestsWith(
  client: PoolClient,
  userId: string
): Promise<{ total: number; newlyUnlocked: string[] }> {
  const total = await rechargeTotalWith(client, userId);
  const { rows: chests } = await client.query<ChestRow>(
    `SELECT * FROM recharge_chests
     WHERE is_active = true AND threshold_diamonds <= $1
     ORDER BY threshold_diamonds, sort_order`,
    [total]
  );
  const newlyUnlocked: string[] = [];
  for (const chest of chests) {
    const claim = await client.query(
      `INSERT INTO user_recharge_chests (user_id, chest_id, threshold_diamonds)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, chest_id) DO NOTHING
       RETURNING user_id`,
      [userId, chest.id, chest.threshold_diamonds]
    );
    if (!claim.rowCount) continue;
    const { rows: rewards } = await client.query<RewardRow>(
      `${REWARD_SELECT} WHERE r.chest_id = $1 AND r.is_active = true
       ORDER BY r.sort_order, r.created_at`,
      [chest.id]
    );
    const granted = await grantRewards(client, userId, rewards);
    await client.query(
      'UPDATE user_recharge_chests SET rewards = $3::jsonb WHERE user_id = $1 AND chest_id = $2',
      [userId, chest.id, JSON.stringify(granted)]
    );
    await notifyWith(
      client,
      userId,
      'recharge_chest',
      'تم فتح صندوق الشحن',
      `بلغ شحنك المؤكد حدّ «${chest.name_ar}» — تم استلام مكافآته في حسابك`,
      { chestId: chest.id, chestName: chest.name_ar }
    );
    newlyUnlocked.push(chest.id);
  }
  return { total, newlyUnlocked };
}

export async function syncRechargeChests(userId: string): Promise<{ total: number; newlyUnlocked: string[] }> {
  return tx((client) => syncRechargeChestsWith(client, userId));
}

export interface ActivityChest {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  subtitleAr: string;
  thresholdDiamonds: number;
  chestImageUrl: string | null;
  color: string;
  sortOrder: number;
  unlocked: boolean;
  unlockedAt: string | null;
  progress: number;
  rewards: RewardPreview[];
}

/** The member's own activity screen: confirmed total, chests and progress. */
export async function rechargeActivityFor(userId: string) {
  const { total, newlyUnlocked } = await syncRechargeChests(userId);
  const chests = await q<ChestRow>(
    'SELECT * FROM recharge_chests WHERE is_active = true ORDER BY threshold_diamonds, sort_order'
  );
  const claims = await q<{ chest_id: string; unlocked_at: string; rewards: RewardPreview[] }>(
    'SELECT chest_id, unlocked_at, rewards FROM user_recharge_chests WHERE user_id = $1',
    [userId]
  );
  const claimByChest = new Map(claims.map((claim) => [claim.chest_id, claim]));
  const rewards = await q<RewardRow>(
    `${REWARD_SELECT} WHERE r.is_active = true ORDER BY r.sort_order, r.created_at`
  );
  const rewardsByChest = new Map<string, RewardRow[]>();
  for (const row of rewards) {
    const list = rewardsByChest.get(row.chest_id) ?? [];
    list.push(row);
    rewardsByChest.set(row.chest_id, list);
  }

  const items: ActivityChest[] = chests.map((chest) => {
    const claim = claimByChest.get(chest.id);
    const threshold = Number(chest.threshold_diamonds);
    return {
      id: chest.id,
      slug: chest.slug,
      nameAr: chest.name_ar,
      nameEn: chest.name_en,
      subtitleAr: chest.subtitle_ar,
      thresholdDiamonds: threshold,
      chestImageUrl: chest.chest_image_url,
      color: chest.color,
      sortOrder: Number(chest.sort_order),
      unlocked: Boolean(claim),
      unlockedAt: claim?.unlocked_at ?? null,
      progress: threshold > 0 ? Math.min(1, total / threshold) : 0,
      rewards: claim ? claim.rewards : (rewardsByChest.get(chest.id) ?? []).map(rewardPreview),
    };
  });
  const next = items.find((chest) => !chest.unlocked) ?? null;
  return {
    total,
    chests: items,
    newlyUnlocked,
    nextChestId: next?.id ?? null,
    remainingToNext: next ? Math.max(0, next.thresholdDiamonds - total) : 0,
  };
}

/** Admin: every chest with its rewards and how many members unlocked it. */
export async function adminChests() {
  const chests = await q<ChestRow & { unlocked_count: number }>(
    `SELECT c.*, (SELECT count(*)::int FROM user_recharge_chests u WHERE u.chest_id = c.id) AS unlocked_count
     FROM recharge_chests c ORDER BY c.threshold_diamonds, c.sort_order`
  );
  const rewards = await q<RewardRow>(`${REWARD_SELECT} ORDER BY r.sort_order, r.created_at`);
  return chests.map((chest) => ({
    id: chest.id,
    slug: chest.slug,
    nameAr: chest.name_ar,
    nameEn: chest.name_en,
    subtitleAr: chest.subtitle_ar,
    thresholdDiamonds: Number(chest.threshold_diamonds),
    chestImageUrl: chest.chest_image_url,
    color: chest.color,
    sortOrder: Number(chest.sort_order),
    isActive: Boolean(chest.is_active),
    unlockedCount: Number(chest.unlocked_count || 0),
    rewards: rewards
      .filter((reward) => reward.chest_id === chest.id && reward.is_active)
      .map((reward) => ({ id: reward.id, ...rewardPreview(reward) })),
  }));
}

/** Admin: each member's confirmed recharge total and how many chests opened. */
export async function adminRechargeProgress(search: string, limit = 100) {
  const term = search.trim();
  const rows = await q<{
    id: string;
    username: string;
    display_name: string;
    total: number;
    unlocked: number;
    last_unlock: string | null;
  }>(
    `SELECT u.id, u.username, u.display_name,
            (COALESCE(o.total, 0) + COALESCE(a.total, 0))::bigint AS total,
            (SELECT count(*)::int FROM user_recharge_chests c WHERE c.user_id = u.id) AS unlocked,
            (SELECT max(c.unlocked_at) FROM user_recharge_chests c WHERE c.user_id = u.id) AS last_unlock
     FROM users u
     LEFT JOIN (SELECT user_id, SUM(coins)::bigint AS total FROM payment_orders
                 WHERE status = 'paid' GROUP BY user_id) o ON o.user_id = u.id
     LEFT JOIN (SELECT user_id, SUM(amount)::bigint AS total FROM agent_recharges
                 WHERE status = 'completed' AND currency = 'coins' GROUP BY user_id) a ON a.user_id = u.id
     WHERE u.is_bot = false
       AND ($1 = '' OR u.username ILIKE $2 OR u.display_name ILIKE $2 OR u.id::text = $1)
     ORDER BY total DESC, u.created_at DESC
     LIMIT ${Math.min(200, Math.max(1, Math.trunc(limit)))}`,
    [term, `%${term}%`]
  );
  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    total: Number(row.total || 0),
    unlocked: Number(row.unlocked || 0),
    lastUnlock: row.last_unlock,
  }));
}

/** Admin: one chest row by id (used after an edit). */
export async function chestById(id: string): Promise<ChestRow | null> {
  return one<ChestRow>('SELECT * FROM recharge_chests WHERE id = $1', [id]);
}
