/**
 * ROYAL REWARDS (مكافآت المستويات الملكية).
 *
 * A reward row never "displays" a prize: granting it writes a claim row and
 * moves the real value into the system that already owns it —
 *   diamonds → wallets.balance (ledger type `royal_reward`)
 *   gold     → wallets.gold    (ledger type `royal_reward_gold`)
 *   gift     → gift_bag        (sendable like any owned gift)
 *   frame/card/bubble/entry → user_avatar_frames (the cosmetic collection)
 *   title/badge/crown/background/effect/sticker/sound/color/box/privilege
 *            → user_royal_items (خزانة الامتيازات)
 *
 * `royal_reward_claims` is the idempotency ledger: a unique (user, reward) row
 * makes a second payout impossible, and the claim + the delivery share one
 * transaction, so a failure can never pay half a reward.
 */
import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { notify } from './notify';
import { moveCoins, moveGold } from './wallet';
import { HttpError } from './utils';

export interface RoyalRewardRow {
  id: string;
  level: number;
  kind: string;
  name: string;
  amount: string;
  frame_slug: string | null;
  gift_slug: string | null;
  privilege_key: string | null;
  meta: Record<string, unknown>;
  sort_order: number;
  is_active: boolean;
}

export interface RoyalClaimRow {
  id: string;
  level: number;
  kind: string;
  name: string;
  amount: string;
  granted_by: string;
  created_at: string;
}

export interface RoyalItemRow {
  id: string;
  kind: string;
  item_key: string;
  name: string;
  level: number;
  source: string;
  equipped: boolean;
  meta: Record<string, unknown>;
  created_at: string;
}

export function serializeRoyalReward(row: RoyalRewardRow) {
  return {
    id: row.id,
    level: Number(row.level),
    kind: row.kind,
    name: row.name,
    amount: Number(row.amount),
    frameSlug: row.frame_slug,
    giftSlug: row.gift_slug,
    privilegeKey: row.privilege_key,
    sortOrder: Number(row.sort_order),
    isActive: row.is_active,
  };
}

export function serializeClaim(row: RoyalClaimRow) {
  return {
    id: row.id,
    level: Number(row.level),
    kind: row.kind,
    name: row.name,
    amount: Number(row.amount),
    grantedBy: row.granted_by,
    createdAt: row.created_at,
  };
}

export function serializeItem(row: RoyalItemRow) {
  return {
    id: row.id,
    kind: row.kind,
    key: row.item_key,
    name: row.name,
    level: Number(row.level),
    source: row.source,
    equipped: row.equipped,
    meta: row.meta ?? {},
    createdAt: row.created_at,
  };
}

/** Active rewards of one level, in display order. */
export async function levelRewards(level: number): Promise<RoyalRewardRow[]> {
  return q<RoyalRewardRow>(
    `SELECT * FROM royal_rewards WHERE level = $1 AND is_active = true
      ORDER BY sort_order, created_at`,
    [level]
  );
}

/** The cosmetic catalog row a frame/card/bubble/entry reward delivers. */
async function resolveCosmetic(
  c: PoolClient,
  kind: string,
  slug: string | null
): Promise<{ id: string; name: string; category: string; slug: string } | null> {
  const category = kind === 'card' ? 'namecard' : kind;
  const bySlug = slug
    ? await c.query<{ id: string; name: string; category: string; slug: string }>(
        `SELECT id, name, category, slug FROM avatar_frames
          WHERE slug = $1 AND is_active = true LIMIT 1`,
        [slug]
      )
    : null;
  if (bySlug?.rows[0]) return bySlug.rows[0];
  const fallback = await c.query<{ id: string; name: string; category: string; slug: string }>(
    `SELECT id, name, category, slug FROM avatar_frames
      WHERE category = $1 AND is_active = true ORDER BY sort_order, price LIMIT 1`,
    [category]
  );
  return fallback.rows[0] ?? null;
}

/** Adds one copy of a gift to the member's real gift bag. */
async function addGiftToBag(c: PoolClient, userId: string, giftId: string): Promise<void> {
  await c.query(
    `INSERT INTO gift_bag (user_id, gift_id, quantity) VALUES ($1, $2, 1)
     ON CONFLICT (user_id, gift_id)
     DO UPDATE SET quantity = gift_bag.quantity + 1, updated_at = now()`,
    [userId, giftId]
  );
}

async function resolveGift(
  c: PoolClient,
  slug: string | null
): Promise<{ id: string; name: string } | null> {
  const bySlug = slug
    ? await c.query<{ id: string; name: string }>(
        'SELECT id, name FROM gifts WHERE slug = $1 AND is_active = true LIMIT 1',
        [slug]
      )
    : null;
  if (bySlug?.rows[0]) return bySlug.rows[0];
  const any = await c.query<{ id: string; name: string }>(
    'SELECT id, name FROM gifts WHERE is_active = true ORDER BY sort_order, price LIMIT 1'
  );
  return any.rows[0] ?? null;
}

/**
 * Delivers one reward inside the caller's transaction. Returns the claim row, or
 * null when this reward was already paid to this member.
 */
export async function deliverReward(
  c: PoolClient,
  userId: string,
  reward: RoyalRewardRow,
  grantedBy: string
): Promise<RoyalClaimRow | null> {
  const claim = await c.query<RoyalClaimRow>(
    `INSERT INTO royal_reward_claims (user_id, level, reward_id, kind, name, amount, granted_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id, reward_id) DO NOTHING
     RETURNING id, level, kind, name, amount, granted_by, created_at`,
    [userId, reward.level, reward.id, reward.kind, reward.name, reward.amount, grantedBy]
  );
  if (!claim.rowCount) return null;
  const row = claim.rows[0];

  switch (reward.kind) {
    case 'diamonds': {
      const amount = Number(reward.amount);
      if (amount > 0) {
        await moveCoins(c, {
          userId,
          amount,
          type: 'royal_reward',
          refType: 'royal_reward',
          refId: reward.id,
          meta: { level: Number(reward.level), name: reward.name },
        });
      }
      break;
    }
    case 'gold': {
      const amount = Number(reward.amount);
      if (amount > 0) {
        await moveGold(c, {
          userId,
          amount,
          type: 'royal_reward_gold',
          refType: 'royal_reward',
          refId: reward.id,
          meta: { level: Number(reward.level), name: reward.name },
        });
      }
      break;
    }
    case 'gift': {
      const gift = await resolveGift(c, reward.gift_slug);
      if (!gift) throw new HttpError(409, 'Gift reward has no active gift', 'reward_gift_missing');
      await addGiftToBag(c, userId, gift.id);
      await c.query(
        `UPDATE royal_reward_claims SET snapshot = $2::jsonb WHERE id = $1`,
        [row.id, JSON.stringify({ giftId: gift.id, giftName: gift.name })]
      );
      break;
    }
    case 'frame':
    case 'card':
    case 'bubble':
    case 'entry': {
      const cosmetic = await resolveCosmetic(c, reward.kind, reward.frame_slug);
      if (!cosmetic) {
        throw new HttpError(409, 'Cosmetic reward has no catalog item', 'reward_cosmetic_missing');
      }
      await c.query(
        `INSERT INTO user_avatar_frames (user_id, frame_id) VALUES ($1, $2)
         ON CONFLICT (user_id, frame_id) DO NOTHING`,
        [userId, cosmetic.id]
      );
      if (cosmetic.category === 'frame') {
        await c.query('UPDATE users SET avatar_frame_id = COALESCE(avatar_frame_id, $2) WHERE id = $1', [
          userId,
          cosmetic.id,
        ]);
      } else {
        await c.query(
          `INSERT INTO user_cosmetics (user_id, category, item_id) VALUES ($1, $2, $3)
           ON CONFLICT (user_id, category) DO NOTHING`,
          [userId, cosmetic.category, cosmetic.id]
        );
      }
      await c.query(
        `UPDATE royal_reward_claims SET snapshot = $2::jsonb WHERE id = $1`,
        [
          row.id,
          JSON.stringify({ frameId: cosmetic.id, slug: cosmetic.slug, category: cosmetic.category }),
        ]
      );
      break;
    }
    case 'box': {
      // A box is a real mystery gift: one active gift goes straight to the bag.
      const gift = await resolveGift(c, null);
      if (!gift) throw new HttpError(409, 'Gift box has no active gift', 'reward_gift_missing');
      await addGiftToBag(c, userId, gift.id);
      await c.query(
        `INSERT INTO user_royal_items (user_id, kind, item_key, name, level, source, meta)
         VALUES ($1, 'box', $2, $3, $4, $5, $6::jsonb)
         ON CONFLICT (user_id, kind, item_key) DO NOTHING`,
        [
          userId,
          `box-${reward.id}`,
          reward.name,
          reward.level,
          grantedBy,
          JSON.stringify({ giftId: gift.id, giftName: gift.name }),
        ]
      );
      await c.query(
        `UPDATE royal_reward_claims SET snapshot = $2::jsonb WHERE id = $1`,
        [row.id, JSON.stringify({ giftId: gift.id, giftName: gift.name })]
      );
      break;
    }
    default: {
      // title / badge / crown / background / effect / sticker / sound / color / privilege
      const key = reward.privilege_key || `${reward.kind}-${reward.level}-${reward.id}`;
      const inserted = await c.query<{ id: string }>(
        `INSERT INTO user_royal_items (user_id, kind, item_key, name, level, source, meta)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
         ON CONFLICT (user_id, kind, item_key) DO NOTHING
         RETURNING id`,
        [
          userId,
          reward.kind,
          key,
          reward.name,
          reward.level,
          grantedBy,
          JSON.stringify({ rewardId: reward.id, frameSlug: reward.frame_slug ?? null }),
        ]
      );
      // A cosmetic that was not owned yet is worn only when that slot is empty,
      // so a reward never replaces a look the member chose.
      if (inserted.rowCount && ['badge', 'crown', 'title', 'background', 'effect'].includes(reward.kind)) {
        const worn = await c.query(
          'SELECT 1 FROM user_royal_items WHERE user_id = $1 AND kind = $2 AND equipped = true LIMIT 1',
          [userId, reward.kind]
        );
        if (!worn.rowCount) {
          await c.query('UPDATE user_royal_items SET equipped = true WHERE id = $1', [inserted.rows[0].id]);
          if (reward.kind === 'title') {
            await c.query('UPDATE users SET title = COALESCE(title, $2) WHERE id = $1', [userId, reward.name]);
          }
        }
      }
      break;
    }
  }
  return row;
}

/** Every privilege opened between two levels is kept in the vault. */
async function grantPrivilegeItems(
  c: PoolClient,
  userId: string,
  fromLevel: number,
  toLevel: number
): Promise<void> {
  const privileges = await c.query<{ key: string; name_ar: string; level: number; kind: string }>(
    `SELECT key, name_ar, level, kind FROM royal_privileges
      WHERE is_active = true AND level BETWEEN $1 AND $2`,
    [fromLevel, toLevel]
  );
  for (const privilege of privileges.rows) {
    await c.query(
      `INSERT INTO user_royal_items (user_id, kind, item_key, name, level, source, meta)
       VALUES ($1, 'privilege', $2, $3, $4, 'level_reward', $5::jsonb)
       ON CONFLICT (user_id, kind, item_key) DO NOTHING`,
      [
        userId,
        privilege.key,
        privilege.name_ar,
        privilege.level,
        JSON.stringify({ icon: 'star', privilegeKind: privilege.kind }),
      ]
    );
  }
}

/**
 * Grants every reward from the level after the last delivered one through
 * `targetLevel`. Idempotent: a repeat call delivers nothing and returns [].
 */
export async function grantRewardsThrough(
  userId: string,
  targetLevel: number,
  grantedBy = 'auto'
): Promise<RoyalClaimRow[]> {
  const state = await one<{ rewards_level: number }>(
    'SELECT rewards_level FROM user_royal_state WHERE user_id = $1',
    [userId]
  );
  const from = Math.max(1, Number(state?.rewards_level ?? 0) + 1);
  const to = Math.min(50, Math.max(1, Math.round(targetLevel)));
  if (from > to) return [];

  return tx(async (c) => {
    const rewards = await c.query<RoyalRewardRow>(
      `SELECT * FROM royal_rewards
        WHERE level BETWEEN $1 AND $2 AND is_active = true
        ORDER BY level, sort_order, created_at`,
      [from, to]
    );
    const granted: RoyalClaimRow[] = [];
    for (const reward of rewards.rows) {
      const claim = await deliverReward(c, userId, reward, grantedBy);
      if (claim) granted.push(claim);
    }
    await grantPrivilegeItems(c, userId, from, to);
    await c.query(
      'UPDATE user_royal_state SET rewards_level = GREATEST(rewards_level, $2) WHERE user_id = $1',
      [userId, to]
    );
    return granted;
  });
}

/** The member's vault: royal collectibles plus the owned cosmetic collection. */
export async function royalVault(userId: string) {
  const [items, frames] = await Promise.all([
    q<RoyalItemRow>(
      `SELECT id, kind, item_key, name, level, source, equipped, meta, created_at
         FROM user_royal_items WHERE user_id = $1
        ORDER BY equipped DESC, level DESC, created_at DESC`,
      [userId]
    ),
    q<{
      id: string;
      slug: string;
      name: string;
      category: string;
      design: string | null;
      art_kind: string;
      image_url: string | null;
      equipped: boolean;
      expires_at: string | null;
    }>(
      `SELECT f.id, f.slug, f.name, f.category, f.design, f.kind AS art_kind, f.image_url,
              CASE WHEN f.category = 'frame'
                THEN u.avatar_frame_id = f.id
                ELSE EXISTS (SELECT 1 FROM user_cosmetics uc
                              WHERE uc.user_id = $1 AND uc.category = f.category AND uc.item_id = f.id)
              END AS equipped,
              uaf.expires_at
         FROM user_avatar_frames uaf
         JOIN avatar_frames f ON f.id = uaf.frame_id AND f.is_active = true
         JOIN users u ON u.id = $1
        WHERE uaf.user_id = $1 AND (uaf.expires_at IS NULL OR uaf.expires_at > now())
        ORDER BY f.category, f.sort_order, f.price`,
      [userId]
    ),
  ]);
  return {
    items: items.map(serializeItem),
    cosmetics: frames.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      category: row.category,
      design: row.design,
      kind: row.art_kind,
      imageUrl: row.image_url,
      equipped: row.equipped,
      expiresAt: row.expires_at,
    })),
  };
}

/** Item kinds the member can switch on and off from the vault. */
const EQUIPPABLE = new Set(['badge', 'crown', 'title', 'background', 'effect', 'sticker', 'sound', 'color']);

export async function equipRoyalItem(userId: string, itemId: string, equipped: boolean) {
  const item = await one<RoyalItemRow>(
    'SELECT * FROM user_royal_items WHERE id = $1 AND user_id = $2',
    [itemId, userId]
  );
  if (!item) throw new HttpError(404, 'Item not found', 'item_not_found');
  if (!EQUIPPABLE.has(item.kind)) {
    throw new HttpError(400, 'This item is a collectible, not a wearable', 'not_equippable');
  }
  await tx(async (c) => {
    if (equipped) {
      await c.query(
        'UPDATE user_royal_items SET equipped = false WHERE user_id = $1 AND kind = $2 AND id <> $3',
        [userId, item.kind, itemId]
      );
      await c.query('UPDATE user_royal_items SET equipped = true WHERE id = $1 AND user_id = $2', [
        itemId,
        userId,
      ]);
      if (item.kind === 'title') {
        await c.query('UPDATE users SET title = $2 WHERE id = $1', [userId, item.name]);
      }
    } else {
      await c.query('UPDATE user_royal_items SET equipped = false WHERE id = $1 AND user_id = $2', [
        itemId,
        userId,
      ]);
      if (item.kind === 'title') {
        await c.query('UPDATE users SET title = NULL WHERE id = $1 AND title = $2', [userId, item.name]);
      }
    }
  });
  return royalVault(userId);
}

/**
 * What a room shows when this member walks in: their equipped entry animation
 * (from the cosmetic collection), name, title and royal identity. Null when no
 * entry animation is equipped, so a room never shows an effect nobody owns.
 */
export async function royalEntryFor(userId: string) {
  const row = await one<{
    display_name: string | null;
    title: string | null;
    avatar_url: string | null;
    level: number | null;
    royal_id: string | null;
    entry_name: string | null;
    entry_slug: string | null;
    entry_design: string | null;
    entry_kind: string | null;
    entry_image: string | null;
    entry_video: string | null;
    entry_poster: string | null;
    entry_duration: number | null;
    entry_loop: boolean | null;
    entry_sound: boolean | null;
    vip_tier: number | null;
  }>(
    `SELECT u.display_name, u.title, u.avatar_url, s.level, s.royal_id, v.tier AS vip_tier,
            f.name AS entry_name, f.slug AS entry_slug, f.design AS entry_design,
            f.kind AS entry_kind, f.image_url AS entry_image,
            f.video_url AS entry_video, f.video_poster_url AS entry_poster,
            f.video_duration_seconds AS entry_duration, f.video_loop AS entry_loop,
            f.video_sound AS entry_sound
       FROM users u
       LEFT JOIN user_royal_state s ON s.user_id = u.id
       LEFT JOIN user_cosmetics uc ON uc.user_id = u.id AND uc.category = 'entry'
       LEFT JOIN user_avatar_frames uaf ON uaf.user_id = u.id AND uaf.frame_id = uc.item_id
         AND (uaf.expires_at IS NULL OR uaf.expires_at > now())
       LEFT JOIN avatar_frames f ON f.id = uc.item_id AND f.is_active = true
       LEFT JOIN LATERAL (
         SELECT uv.tier FROM user_vips uv
          WHERE uv.user_id = u.id AND uv.is_active
            AND (uv.expires_at IS NULL OR uv.expires_at > now())
          ORDER BY uv.tier DESC LIMIT 1
       ) v ON true
      WHERE u.id = $1`,
    [userId]
  );
  if (!row?.entry_name) return null;
  return {
    userId,
    displayName: row.display_name || '',
    avatarUrl: row.avatar_url,
    title: row.title,
    level: row.level === null ? 1 : Number(row.level),
    royalId: row.royal_id,
    vipTier: row.vip_tier === null ? 0 : Number(row.vip_tier),
    entry: {
      name: row.entry_name,
      slug: row.entry_slug,
      design: row.entry_design,
      kind: row.entry_kind,
      imageUrl: row.entry_image,
      videoUrl: row.entry_video,
      videoPosterUrl: row.entry_poster,
      videoDurationSeconds: Number(row.entry_duration ?? 0),
      videoLoop: Boolean(row.entry_loop),
      videoSound: Boolean(row.entry_sound),
    },
  };
}

/* ------------------------------------------------------------------ admin side */

export async function logRoyalAdmin(input: {
  adminId: string;
  adminName: string;
  action: string;
  targetUser?: string | null;
  targetName?: string | null;
  oldValue?: string | null;
  newValue?: string | null;
  reason?: string | null;
}): Promise<void> {
  await q(
    `INSERT INTO royal_admin_logs
       (admin_id, admin_name, action, target_user, target_name, old_value, new_value, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      input.adminId,
      input.adminName,
      input.action,
      input.targetUser ?? null,
      input.targetName ?? null,
      input.oldValue ?? null,
      input.newValue ?? null,
      input.reason ?? null,
    ]
  );
}

/** Manual, exceptional reward: recorded, delivered and audited in one step. */
export async function adminGrantReward(input: {
  userId: string;
  kind: string;
  name: string;
  amount: number;
  frameSlug?: string | null;
  giftSlug?: string | null;
  reason: string;
  adminId: string;
  adminName: string;
}) {
  const target = await one<{ id: string; display_name: string | null; is_bot: boolean }>(
    'SELECT id, display_name, is_bot FROM users WHERE id = $1',
    [input.userId]
  );
  if (!target || target.is_bot) throw new HttpError(404, 'User not found', 'user_not_found');
  const state = await one<{ level: number }>('SELECT level FROM user_royal_state WHERE user_id = $1', [
    input.userId,
  ]);
  const level = Number(state?.level ?? 1);
  const reward = await one<RoyalRewardRow>(
    `INSERT INTO royal_rewards
       (level, kind, name, amount, frame_slug, gift_slug, meta, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, '{"manual":true}'::jsonb, false)
     RETURNING *`,
    [
      level,
      input.kind,
      input.name,
      Math.max(0, Math.round(input.amount || 0)),
      input.frameSlug || null,
      input.giftSlug || null,
    ]
  );
  if (!reward) throw new HttpError(500, 'Reward could not be created', 'reward_failed');
  const claim = await tx(async (c) => deliverReward(c, input.userId, reward, 'admin'));
  await logRoyalAdmin({
    adminId: input.adminId,
    adminName: input.adminName,
    action: 'grant_reward',
    targetUser: input.userId,
    targetName: target.display_name,
    newValue: `${input.kind}:${input.name}`,
    reason: input.reason,
  });
  await notify(
    input.userId,
    'royal_reward',
    'مكافأة ملكية استثنائية 🎁',
    `${input.name} — ${input.reason}`,
    { level, kind: input.kind, name: input.name }
  );
  return { claim: claim ? serializeClaim(claim) : null, reward: serializeRoyalReward(reward) };
}

/** Removes one vault item or one owned cosmetic, with a written reason. */
export async function adminRevokeRoyalItem(input: {
  userId: string;
  itemId: string;
  source: 'item' | 'frame';
  reason: string;
  adminId: string;
  adminName: string;
}) {
  const target = await one<{ display_name: string | null }>('SELECT display_name FROM users WHERE id = $1', [
    input.userId,
  ]);
  if (!target) throw new HttpError(404, 'User not found', 'user_not_found');

  if (input.source === 'frame') {
    const frame = await one<{ name: string }>('SELECT name FROM avatar_frames WHERE id = $1', [input.itemId]);
    if (!frame) throw new HttpError(404, 'Item not found', 'item_not_found');
    await tx(async (c) => {
      await c.query('DELETE FROM user_avatar_frames WHERE user_id = $1 AND frame_id = $2', [
        input.userId,
        input.itemId,
      ]);
      await c.query('DELETE FROM user_cosmetics WHERE user_id = $1 AND item_id = $2', [
        input.userId,
        input.itemId,
      ]);
      await c.query('UPDATE users SET avatar_frame_id = NULL WHERE id = $1 AND avatar_frame_id = $2', [
        input.userId,
        input.itemId,
      ]);
    });
    await logRoyalAdmin({
      adminId: input.adminId,
      adminName: input.adminName,
      action: 'revoke_cosmetic',
      targetUser: input.userId,
      targetName: target.display_name,
      oldValue: frame.name,
      reason: input.reason,
    });
    return { revoked: frame.name };
  }

  const item = await one<RoyalItemRow>(
    'SELECT * FROM user_royal_items WHERE id = $1 AND user_id = $2',
    [input.itemId, input.userId]
  );
  if (!item) throw new HttpError(404, 'Item not found', 'item_not_found');
  await q('DELETE FROM user_royal_items WHERE id = $1 AND user_id = $2', [input.itemId, input.userId]);
  if (item.kind === 'title') {
    await q('UPDATE users SET title = NULL WHERE id = $1 AND title = $2', [input.userId, item.name]);
  }
  await logRoyalAdmin({
    adminId: input.adminId,
    adminName: input.adminName,
    action: 'revoke_item',
    targetUser: input.userId,
    targetName: target.display_name,
    oldValue: `${item.kind}:${item.name}`,
    reason: input.reason,
  });
  await notify(input.userId, 'royal_reward', 'تعديل على خزانتك الملكية', `تم سحب «${item.name}» — ${input.reason}`, {
    kind: item.kind,
    name: item.name,
  });
  return { revoked: item.name };
}

export async function royalClaims(userId: string, limit = 40): Promise<RoyalClaimRow[]> {
  return q<RoyalClaimRow>(
    `SELECT id, level, kind, name, amount, granted_by, created_at
       FROM royal_reward_claims WHERE user_id = $1
      ORDER BY created_at DESC LIMIT $2`,
    [userId, limit]
  );
}
