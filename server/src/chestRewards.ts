import type { PoolClient } from 'pg';

/**
 * Reward plumbing shared by both activities («نشاط الشحن» and «نشاط دعم الاستهلاك»).
 *
 * Each activity keeps its own chest/reward/claim tables, but the way a reward is
 * previewed and written into the member's own account is identical: a frame is added
 * to the owned frames (and equipped), an entry effect is owned + equipped, a badge
 * replaces the chest badge on the profile, and a title becomes the active title.
 */

export const REWARD_KINDS = ['frame', 'entry', 'badge', 'title'] as const;
export type RewardKind = (typeof REWARD_KINDS)[number];

export interface RewardRow {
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

const REWARD_TABLES = ['recharge_chest_rewards', 'spend_chest_rewards'] as const;
export type RewardTable = (typeof REWARD_TABLES)[number];

/** Selects reward rows joined with their frame artwork (table name is an internal constant). */
export function rewardSelect(table: RewardTable): string {
  return `
  SELECT r.*, f.name AS frame_name, f.design AS frame_design,
         f.kind AS frame_kind, f.image_url AS frame_image_url
  FROM ${table} r
  LEFT JOIN avatar_frames f ON f.id = r.item_id`;
}

export function rewardPreview(row: RewardRow): RewardPreview {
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

/** Writes each reward into the member's own account, once. */
export async function grantChestRewards(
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
