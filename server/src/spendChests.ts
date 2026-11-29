import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { notifyWith } from './notify';
import {
  grantChestRewards,
  rewardPreview,
  rewardSelect,
  type RewardPreview,
  type RewardRow,
} from './chestRewards';
import { HttpError } from './utils';

/**
 * «نشاط دعم الاستهلاك».
 *
 * Progress is never stored as a mutable counter: it is always recomputed from the
 * real money ledger — diamond room gifts that were actually charged. Gifts taken
 * from the bag (no charge), gold gifts (another ledger), private-chat gifts and
 * transfers between members never enter this total. The ledger's unique
 * (user, type, reference) index means one send can never count twice.
 *
 * Claiming is explicit and exactly-once: `user_spend_chests` has the
 * (user_id, chest_id) primary key and the server re-checks the real total, so a
 * replayed claim can neither pay twice nor unlock a chest that was not reached.
 */

export interface SpendChestRow {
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

const REWARD_SELECT = rewardSelect('spend_chest_rewards');

const SPEND_TOTAL_SQL = `
  SELECT COALESCE(SUM(-t.amount), 0)::bigint AS total
  FROM transactions t
  JOIN gift_sends gs ON gs.id = t.ref_id
  WHERE t.user_id = $1 AND t.type = 'gift_send' AND t.amount < 0 AND gs.room_id IS NOT NULL`;

async function spendTotalWith(client: PoolClient, userId: string): Promise<number> {
  const { rows } = await client.query<{ total: number }>(SPEND_TOTAL_SQL, [userId]);
  return Number(rows[0]?.total ?? 0);
}

async function spendTotal(userId: string): Promise<number> {
  const rows = await q<{ total: number }>(SPEND_TOTAL_SQL, [userId]);
  return Number(rows[0]?.total ?? 0);
}

export interface SpendActivityChest {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  subtitleAr: string;
  thresholdDiamonds: number;
  chestImageUrl: string | null;
  color: string;
  sortOrder: number;
  reached: boolean;
  claimed: boolean;
  claimedAt: string | null;
  progress: number;
  rewards: RewardPreview[];
}

export interface SpendLeader {
  rank: number;
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  total: number;
  isMe: boolean;
}

const LEADERS_SQL = `
  WITH totals AS (
    SELECT t.user_id, SUM(-t.amount)::bigint AS total
    FROM transactions t
    JOIN gift_sends gs ON gs.id = t.ref_id
    WHERE t.type = 'gift_send' AND t.amount < 0 AND gs.room_id IS NOT NULL
    GROUP BY t.user_id
  ), ranked AS (
    SELECT u.id, u.username, u.display_name, u.avatar_url, totals.total,
           row_number() OVER (ORDER BY totals.total DESC, u.created_at) AS rank
    FROM totals
    JOIN users u ON u.id = totals.user_id
    WHERE u.is_bot = false
  )
  SELECT * FROM ranked WHERE rank <= 20 OR id = $1 ORDER BY rank`;

async function leadersFor(userId: string): Promise<{ leaders: SpendLeader[]; myRank: number | null }> {
  const rows = await q<{
    id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
    total: number;
    rank: number;
  }>(LEADERS_SQL, [userId]);
  const leaders: SpendLeader[] = rows.map((row) => ({
    rank: Number(row.rank),
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    avatarUrl: row.avatar_url,
    total: Number(row.total || 0),
    isMe: row.id === userId,
  }));
  return {
    leaders: leaders.filter((leader) => leader.rank <= 20),
    myRank: leaders.find((leader) => leader.isMe)?.rank ?? null,
  };
}

/** The member's own activity screen: consumed total, chests, progress and top supporters. */
export async function spendActivityFor(userId: string) {
  const [total, chests, claims, rewards, board] = await Promise.all([
    spendTotal(userId),
    q<SpendChestRow>(
      'SELECT * FROM spend_chests WHERE is_active = true ORDER BY threshold_diamonds, sort_order'
    ),
    q<{ chest_id: string; unlocked_at: string; rewards: RewardPreview[] }>(
      'SELECT chest_id, unlocked_at, rewards FROM user_spend_chests WHERE user_id = $1',
      [userId]
    ),
    q<RewardRow>(`${REWARD_SELECT} WHERE r.is_active = true ORDER BY r.sort_order, r.created_at`),
    leadersFor(userId),
  ]);

  const claimByChest = new Map(claims.map((claim) => [claim.chest_id, claim]));
  const rewardsByChest = new Map<string, RewardRow[]>();
  for (const row of rewards) {
    const list = rewardsByChest.get(row.chest_id) ?? [];
    list.push(row);
    rewardsByChest.set(row.chest_id, list);
  }

  const items: SpendActivityChest[] = chests.map((chest) => {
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
      reached: total >= threshold,
      claimed: Boolean(claim),
      claimedAt: claim?.unlocked_at ?? null,
      progress: threshold > 0 ? Math.min(1, total / threshold) : 0,
      rewards: claim ? claim.rewards : (rewardsByChest.get(chest.id) ?? []).map(rewardPreview),
    };
  });
  const next = items.find((chest) => !chest.claimed) ?? null;
  return {
    total,
    chests: items,
    nextChestId: next?.id ?? null,
    remainingToNext: next ? Math.max(0, next.thresholdDiamonds - total) : 0,
    leaders: board.leaders,
    myRank: board.myRank,
  };
}

/** Claims one reached chest. Re-checks the real total server-side, then grants once. */
export async function claimSpendChest(userId: string, chestId: string) {
  return tx(async (client) => {
    const { rows } = await client.query<SpendChestRow>(
      'SELECT * FROM spend_chests WHERE id = $1 AND is_active = true',
      [chestId]
    );
    const chest = rows[0];
    if (!chest) throw new HttpError(404, 'Chest not found', 'chest_not_found');
    const total = await spendTotalWith(client, userId);
    if (total < Number(chest.threshold_diamonds)) {
      throw new HttpError(403, 'Chest not reached yet', 'chest_locked', {
        total,
        threshold: Number(chest.threshold_diamonds),
      });
    }
    const claim = await client.query(
      `INSERT INTO user_spend_chests (user_id, chest_id, threshold_diamonds)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, chest_id) DO NOTHING
       RETURNING user_id`,
      [userId, chest.id, chest.threshold_diamonds]
    );
    if (!claim.rowCount) {
      throw new HttpError(409, 'This chest was already claimed', 'already_claimed');
    }
    const { rows: rewardRows } = await client.query<RewardRow>(
      `${REWARD_SELECT} WHERE r.chest_id = $1 AND r.is_active = true
       ORDER BY r.sort_order, r.created_at`,
      [chest.id]
    );
    const granted = await grantChestRewards(client, userId, rewardRows);
    await client.query(
      'UPDATE user_spend_chests SET rewards = $3::jsonb WHERE user_id = $1 AND chest_id = $2',
      [userId, chest.id, JSON.stringify(granted)]
    );
    await notifyWith(
      client,
      userId,
      'spend_chest',
      'تم استلام مكافأة الدعم 🎁',
      `استلمت مكافآت «${chest.name_ar}» — الإطار واللقب والشارة صارت في حسابك`,
      { chestId: chest.id, chestName: chest.name_ar }
    );
    return { chestId: chest.id, chestName: chest.name_ar, rewards: granted };
  });
}

/**
 * Called inside the room-gift transaction after a paid diamond send commits: tells
 * the member about every chest this exact send just reached.
 */
export async function notifySpendChestsReachedWith(
  client: PoolClient,
  userId: string,
  justSpent: number
): Promise<string[]> {
  if (justSpent <= 0) return [];
  const total = await spendTotalWith(client, userId);
  const before = total - justSpent;
  const { rows } = await client.query<SpendChestRow>(
    `SELECT c.* FROM spend_chests c
     WHERE c.is_active = true AND c.threshold_diamonds <= $1 AND c.threshold_diamonds > $2
       AND NOT EXISTS (
         SELECT 1 FROM user_spend_chests u WHERE u.user_id = $3 AND u.chest_id = c.id
       )
     ORDER BY c.threshold_diamonds`,
    [total, before, userId]
  );
  for (const chest of rows) {
    await notifyWith(
      client,
      userId,
      'spend_chest_ready',
      'صندوق دعم جاهز للاستلام 🎁',
      `وصل استهلاكك إلى «${chest.name_ar}» — افتح نشاط دعم الاستهلاك واستلم مكافأتك`,
      { chestId: chest.id, chestName: chest.name_ar }
    );
  }
  return rows.map((chest) => chest.id);
}

/** Admin: every chest with its rewards and how many members claimed it. */
export async function adminSpendChests() {
  const chests = await q<SpendChestRow & { unlocked_count: number }>(
    `SELECT c.*, (SELECT count(*)::int FROM user_spend_chests u WHERE u.chest_id = c.id) AS unlocked_count
     FROM spend_chests c ORDER BY c.threshold_diamonds, c.sort_order`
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

/** Admin: each member's consumed total and how many chests were claimed. */
export async function adminSpendProgress(search: string, limit = 100) {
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
            COALESCE(s.total, 0)::bigint AS total,
            (SELECT count(*)::int FROM user_spend_chests c WHERE c.user_id = u.id) AS unlocked,
            (SELECT max(c.unlocked_at) FROM user_spend_chests c WHERE c.user_id = u.id) AS last_unlock
     FROM users u
     LEFT JOIN (
       SELECT t.user_id, SUM(-t.amount)::bigint AS total
       FROM transactions t
       JOIN gift_sends gs ON gs.id = t.ref_id
       WHERE t.type = 'gift_send' AND t.amount < 0 AND gs.room_id IS NOT NULL
       GROUP BY t.user_id
     ) s ON s.user_id = u.id
     WHERE u.is_bot = false
       AND ($1 = '' OR u.username ILIKE $2 OR u.display_name ILIKE $2 OR u.id::text = $1)
     ORDER BY total DESC, u.created_at DESC
     LIMIT ${Math.min(200, Math.max(1, Math.trunc(limit)))}`,
    [term, `%${term}%`]
  ).then((rows) =>
    rows.map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      total: Number(row.total || 0),
      unlocked: Number(row.unlocked || 0),
      lastUnlock: row.last_unlock,
    }))
  );
  return rows;
}

/** Admin: one chest row by id (used after an edit). */
export async function spendChestById(id: string): Promise<SpendChestRow | null> {
  return one<SpendChestRow>('SELECT * FROM spend_chests WHERE id = $1', [id]);
}
