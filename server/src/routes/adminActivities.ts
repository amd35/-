import { Router } from 'express';
import { one, q } from '../db';
import { requireAdmin } from '../auth';
import {
  ACTIVITY_KEYS,
  SECTION_KEYS,
  activitySections,
  consumptionLeaders,
  normalizeRules,
  sectionConfig,
  serializeChest,
  serializeReward,
  type ChestRow,
  type RewardRow,
  type SectionKey,
} from '../activities';
import { roomLeaderboard, supporterLeaderboard } from '../leaderboards';
import { HttpError, asyncHandler } from '../utils';

const router = Router();
router.use(requireAdmin());

function text(value: unknown, max = 200): string {
  return String(value ?? '').trim().slice(0, max);
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function activityParam(value: unknown): 'recharge' | 'consumption' {
  const key = String(value ?? '');
  if (!ACTIVITY_KEYS.includes(key as 'recharge' | 'consumption')) {
    throw new HttpError(400, 'نشاط غير معروف', 'invalid_activity');
  }
  return key as 'recharge' | 'consumption';
}

const REWARD_KINDS = ['frame', 'badge', 'title', 'effect'] as const;

/** Chests, their rewards, the frames a reward can grant and the live progress lists. */
router.get(
  '/activities',
  asyncHandler(async (_req, res) => {
    const [chests, rewards, frames, rechargeProgress, consumptionProgress, leaders, sections] = await Promise.all([
      q<ChestRow>('SELECT * FROM activity_chests ORDER BY activity ASC, sort_order ASC, threshold ASC'),
      q<RewardRow>('SELECT * FROM activity_rewards ORDER BY sort_order ASC, created_at ASC'),
      q<{ id: string; name: string; image_url: string | null; kind: string }>(
        `SELECT id, name, image_url, kind FROM avatar_frames WHERE is_active = true
          ORDER BY sort_order ASC, name ASC`
      ),
      q<{ id: string; display_name: string; username: string; total: string; claims: string }>(
        `SELECT u.id, u.display_name, u.username,
                COALESCE(SUM(po.coins) FILTER (WHERE po.status = 'paid'), 0)::text AS total,
                (SELECT count(*)::text FROM activity_claims ac
                  WHERE ac.user_id = u.id AND ac.activity = 'recharge') AS claims
           FROM users u
           LEFT JOIN payment_orders po ON po.user_id = u.id
          GROUP BY u.id
          HAVING COALESCE(SUM(po.coins) FILTER (WHERE po.status = 'paid'), 0) > 0
          ORDER BY COALESCE(SUM(po.coins) FILTER (WHERE po.status = 'paid'), 0) DESC
          LIMIT 100`
      ),
      q<{ id: string; display_name: string; username: string; total: string; claims: string }>(
        `SELECT u.id, u.display_name, u.username, SUM(-t.amount)::text AS total,
                (SELECT count(*)::text FROM activity_claims ac
                  WHERE ac.user_id = u.id AND ac.activity = 'consumption') AS claims
           FROM transactions t
           JOIN gift_sends gs ON gs.id = t.ref_id
           JOIN users u ON u.id = t.user_id
          WHERE t.type = 'gift_send' AND t.amount < 0
            AND gs.currency = 'diamond' AND gs.room_id IS NOT NULL
          GROUP BY u.id
          ORDER BY SUM(-t.amount) DESC
          LIMIT 100`
      ),
      consumptionLeaders(10),
      activitySections(),
    ]);
    res.json({
      chests: chests.map((chest) => ({
        ...serializeChest(chest),
        rewards: rewards.filter((reward) => reward.chest_id === chest.id).map(serializeReward),
      })),
      frames,
      progress: {
        recharge: rechargeProgress.map((row) => ({
          userId: row.id,
          displayName: row.display_name,
          username: row.username,
          total: Number(row.total),
          claims: Number(row.claims),
        })),
        consumption: consumptionProgress.map((row) => ({
          userId: row.id,
          displayName: row.display_name,
          username: row.username,
          total: Number(row.total),
          claims: Number(row.claims),
        })),
      },
      leaders,
      sections,
      // «التصنيفات والترتيب» keeps its own live boards for the review card.
      boards: await boardsForAdmin(sections.find((section) => section.key === 'leaderboards')!.rules.period),
    });
  })
);

async function boardsForAdmin(period: string) {
  const [supporters, rooms] = await Promise.all([
    supporterLeaderboard(period),
    roomLeaderboard(period, 'active'),
  ]);
  return { supporters: supporters.slice(0, 50), rooms: rooms.slice(0, 50) };
}

function sectionParam(value: unknown): SectionKey {
  const key = String(value ?? '');
  if (!SECTION_KEYS.includes(key as SectionKey)) {
    throw new HttpError(400, 'قسم غير معروف', 'invalid_section');
  }
  return key as SectionKey;
}

/**
 * One section's own configuration: on/off, its activity window and its own ranking
 * rules. Each of the three sections stores its settings independently.
 */
router.patch(
  '/activities/sections/:section/settings',
  asyncHandler(async (req, res) => {
    const key = sectionParam(req.params.section);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rules = body.rules === undefined ? null : JSON.stringify(normalizeRules(body.rules, key));
    const row = await one<{ activity: SectionKey }>(
      `UPDATE activity_sections SET
         is_enabled = COALESCE($2, is_enabled),
         starts_at = CASE WHEN $3::boolean THEN $4::timestamptz ELSE starts_at END,
         ends_at = CASE WHEN $5::boolean THEN $6::timestamptz ELSE ends_at END,
         rules = COALESCE($7::jsonb, rules),
         updated_at = now()
       WHERE activity = $1
       RETURNING activity`,
      [
        key,
        body.isEnabled === undefined ? null : Boolean(body.isEnabled),
        body.startsAt !== undefined,
        body.startsAt ? new Date(String(body.startsAt)).toISOString() : null,
        body.endsAt !== undefined,
        body.endsAt ? new Date(String(body.endsAt)).toISOString() : null,
        rules,
      ]
    );
    if (!row) throw new HttpError(404, 'القسم غير موجود', 'section_missing');
    res.json({ section: await sectionConfig(key) });
  })
);

/** Edits the header (title, subtitle, artwork) of one of the three sections. */
router.patch(
  '/activities/sections/:activity',
  asyncHandler(async (req, res) => {
    const key = String(req.params.activity ?? '');
    if (!SECTION_KEYS.includes(key as SectionKey)) {
      throw new HttpError(400, 'قسم غير معروف', 'invalid_section');
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    // An explicit empty imageUrl clears the artwork; omitting it keeps the current one.
    const row = await one<{ activity: SectionKey; title: string; subtitle: string; image_url: string | null }>(
      `UPDATE activity_sections SET
         title = COALESCE($2, title),
         subtitle = COALESCE($3, subtitle),
         image_url = CASE WHEN $5::boolean THEN $4 ELSE image_url END,
         updated_at = now()
       WHERE activity = $1
       RETURNING activity, title, subtitle, image_url`,
      [
        key,
        body.title === undefined ? null : text(body.title, 80) || null,
        body.subtitle === undefined ? null : text(body.subtitle, 160) || null,
        text(body.imageUrl, 400) || null,
        body.imageUrl !== undefined,
      ]
    );
    if (!row) throw new HttpError(404, 'القسم غير موجود', 'section_missing');
    res.json({
      section: { key: row.activity, title: row.title, subtitle: row.subtitle, imageUrl: row.image_url },
    });
  })
);

/** Adds a chest to one of the two ladders. */
router.post(
  '/activities/chests',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const activity = activityParam(body.activity);
    const name = text(body.name, 80);
    if (!name) throw new HttpError(400, 'اسم الصندوق مطلوب', 'invalid_chest');
    const slug =
      text(body.slug, 40)
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '') || `chest-${Date.now().toString(36)}`;
    const row = await one<ChestRow>(
      `INSERT INTO activity_chests
         (activity, slug, name, name_en, subtitle, threshold, image_url, accent, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (slug) DO NOTHING
       RETURNING *`,
      [
        activity,
        slug,
        name,
        text(body.nameEn, 80) || name,
        text(body.subtitle, 160),
        num(body.threshold, 1_000_000, 1, 9_000_000_000),
        text(body.imageUrl, 400) || null,
        text(body.accent, 20) || '#ffd75e',
        body.isActive === undefined ? true : Boolean(body.isActive),
        num(body.sortOrder, 0, 0, 9999),
      ]
    );
    if (!row) throw new HttpError(409, 'هذا الصندوق موجود مسبقاً', 'chest_exists');
    res.status(201).json({ chest: serializeChest(row) });
  })
);

/** Edits a chest in place — claims already made by users are never touched. */
router.patch(
  '/activities/chests/:id',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const row = await one<ChestRow>(
      `UPDATE activity_chests SET
         name = COALESCE($2, name),
         name_en = COALESCE($3, name_en),
         subtitle = COALESCE($4, subtitle),
         threshold = COALESCE($5, threshold),
         image_url = COALESCE($6, image_url),
         accent = COALESCE($7, accent),
         is_active = COALESCE($8, is_active),
         sort_order = COALESCE($9, sort_order),
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        body.name === undefined ? null : text(body.name, 80),
        body.nameEn === undefined ? null : text(body.nameEn, 80),
        body.subtitle === undefined ? null : text(body.subtitle, 160),
        body.threshold === undefined ? null : num(body.threshold, 1, 1, 9_000_000_000),
        body.imageUrl === undefined ? null : text(body.imageUrl, 400) || null,
        body.accent === undefined ? null : text(body.accent, 20) || null,
        body.isActive === undefined ? null : Boolean(body.isActive),
        body.sortOrder === undefined ? null : num(body.sortOrder, 0, 0, 9999),
      ]
    );
    if (!row) throw new HttpError(404, 'الصندوق غير موجود', 'chest_missing');
    res.json({ chest: serializeChest(row) });
  })
);

/** Adds one reward to a chest. */
router.post(
  '/activities/chests/:id/rewards',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const kind = String(body.kind ?? '');
    if (!REWARD_KINDS.includes(kind as (typeof REWARD_KINDS)[number])) {
      throw new HttpError(400, 'نوع المكافأة غير معروف', 'invalid_reward');
    }
    const name = text(body.name, 80);
    if (!name) throw new HttpError(400, 'اسم المكافأة مطلوب', 'invalid_reward');
    const chest = await one<{ id: string }>('SELECT id FROM activity_chests WHERE id = $1', [req.params.id]);
    if (!chest) throw new HttpError(404, 'الصندوق غير موجود', 'chest_missing');
    const frameId = kind === 'frame' && body.frameId ? String(body.frameId) : null;
    const row = await one<RewardRow>(
      `INSERT INTO activity_rewards (chest_id, kind, name, image_url, frame_id, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [
        chest.id,
        kind,
        name,
        text(body.imageUrl, 400) || null,
        frameId,
        num(body.sortOrder, 0, 0, 9999),
      ]
    );
    res.status(201).json({ reward: row ? serializeReward(row) : null });
  })
);

/** Edits one reward (name, image, granted frame). */
router.patch(
  '/activities/rewards/:id',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const row = await one<RewardRow>(
      `UPDATE activity_rewards SET
         name = COALESCE($2, name),
         image_url = COALESCE($3, image_url),
         frame_id = COALESCE($4, frame_id),
         sort_order = COALESCE($5, sort_order)
       WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        body.name === undefined ? null : text(body.name, 80),
        body.imageUrl === undefined ? null : text(body.imageUrl, 400) || null,
        body.frameId === undefined ? null : String(body.frameId) || null,
        body.sortOrder === undefined ? null : num(body.sortOrder, 0, 0, 9999),
      ]
    );
    if (!row) throw new HttpError(404, 'المكافأة غير موجودة', 'reward_missing');
    res.json({ reward: serializeReward(row) });
  })
);

/** Removes one reward from its chest (already granted rewards stay on accounts). */
router.delete(
  '/activities/rewards/:id',
  asyncHandler(async (req, res) => {
    const row = await one<{ id: string }>('DELETE FROM activity_rewards WHERE id = $1 RETURNING id', [
      req.params.id,
    ]);
    if (!row) throw new HttpError(404, 'المكافأة غير موجودة', 'reward_missing');
    res.json({ ok: true });
  })
);

export default router;
