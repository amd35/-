import crypto from 'node:crypto';
import { Router } from 'express';
import { one, q } from '../db';
import { requireAdmin } from '../auth';
import {
  REWARD_KINDS,
  adminChests,
  adminRechargeProgress,
  chestById,
  type RewardKind,
} from '../rechargeChests';
import { imageUpload } from './uploads';
import { HttpError, asyncHandler, isUuid } from '../utils';

const router = Router();
router.use(requireAdmin());

const KIND_SET = new Set<string>(REWARD_KINDS);

function text(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

function positiveInt(value: unknown): number {
  const parsed = Math.trunc(Number(value));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new HttpError(400, 'Enter a valid diamond amount', 'invalid_threshold');
  }
  return parsed;
}

interface FrameOption {
  id: string;
  name: string;
  category: string;
  kind: string;
  design: string | null;
  imageUrl: string | null;
}

/** Catalog the reward form picks from: avatar frames and room-entry effects. */
async function frameOptions(): Promise<FrameOption[]> {
  const rows = await q<{
    id: string;
    name: string;
    category: string;
    kind: string;
    design: string | null;
    image_url: string | null;
  }>(
    `SELECT id, name, category, kind, design, image_url FROM avatar_frames
     WHERE is_active = true AND category IN ('frame', 'entry')
     ORDER BY category, sort_order, name`
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    category: row.category,
    kind: row.kind,
    design: row.design,
    imageUrl: row.image_url,
  }));
}

router.get(
  '/recharge-chests',
  asyncHandler(async (_req, res) => {
    res.json({ chests: await adminChests(), frames: await frameOptions() });
  })
);

router.get(
  '/recharge-chests/progress',
  asyncHandler(async (req, res) => {
    const search = text(req.query.q, 80);
    res.json({ users: await adminRechargeProgress(search) });
  })
);

/** Chest artwork upload (the 3D chest picture on the activity page). */
router.post(
  '/recharge-chests/upload',
  imageUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'No file received', 'missing_file');
    res.status(201).json({ url: `/uploads/${req.file.filename}`, name: req.file.originalname });
  })
);

/**
 * Upload a chest-exclusive frame/entry artwork. It becomes an admin-only image
 * item in the shared cosmetics catalog, so the normal frame renderer can draw it
 * around the member's avatar without any client change.
 */
router.post(
  '/recharge-chests/frames',
  imageUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'No file received', 'missing_file');
    const category = String(req.body?.category || 'frame') === 'entry' ? 'entry' : 'frame';
    const name =
      text(req.body?.name, 80) || (category === 'entry' ? 'تأثير دخول حصري' : 'إطار دخول حصري');
    const slug = `chest-${category}-${crypto.randomBytes(4).toString('hex')}`;
    const created = await one<{ id: string; name: string; category: string; image_url: string | null }>(
      `INSERT INTO avatar_frames
         (slug, name, name_en, kind, image_url, price, rarity, duration_days, is_rare,
          is_active, sort_order, category, admin_only)
       VALUES ($1, $2, $2, 'image', $3, 0, 'legendary', 0, true, true, 999, $4, true)
       RETURNING id, name, category, image_url`,
      [slug, name, `/uploads/${req.file.filename}`, category]
    );
    res.status(201).json({
      item: created
        ? {
            id: created.id,
            name: created.name,
            category: created.category,
            kind: 'image',
            design: null,
            imageUrl: created.image_url,
          }
        : null,
    });
  })
);

router.post(
  '/recharge-chests',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const nameAr = text(body.nameAr, 120);
    if (!nameAr) throw new HttpError(400, 'Chest name is required', 'invalid_chest');
    const slug =
      text(body.slug, 50)
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '') || `chest-${crypto.randomBytes(3).toString('hex')}`;
    const created = await one<{ id: string }>(
      `INSERT INTO recharge_chests
         (slug, name_ar, name_en, subtitle_ar, threshold_diamonds, chest_image_url, color, sort_order, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (slug) DO NOTHING
       RETURNING id`,
      [
        slug,
        nameAr,
        text(body.nameEn, 120),
        text(body.subtitleAr, 160),
        positiveInt(body.thresholdDiamonds),
        text(body.chestImageUrl, 500) || null,
        text(body.color, 20) || '#d4af37',
        Math.trunc(Number(body.sortOrder) || 0),
        body.isActive === undefined ? true : Boolean(body.isActive),
      ]
    );
    if (!created) throw new HttpError(409, 'A chest with this slug already exists', 'chest_slug_taken');
    res.status(201).json({ id: created.id });
  })
);

router.patch(
  '/recharge-chests/:id',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'Chest not found', 'chest_not_found');
    const current = await chestById(req.params.id);
    if (!current) throw new HttpError(404, 'Chest not found', 'chest_not_found');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const nameAr = body.nameAr === undefined ? current.name_ar : text(body.nameAr, 120);
    if (!nameAr) throw new HttpError(400, 'Chest name is required', 'invalid_chest');
    await q(
      `UPDATE recharge_chests SET
         name_ar = $2, name_en = $3, subtitle_ar = $4, threshold_diamonds = $5,
         chest_image_url = $6, color = $7, sort_order = $8, is_active = $9, updated_at = now()
       WHERE id = $1`,
      [
        current.id,
        nameAr,
        body.nameEn === undefined ? current.name_en : text(body.nameEn, 120),
        body.subtitleAr === undefined ? current.subtitle_ar : text(body.subtitleAr, 160),
        body.thresholdDiamonds === undefined
          ? Number(current.threshold_diamonds)
          : positiveInt(body.thresholdDiamonds),
        body.chestImageUrl === undefined
          ? current.chest_image_url
          : text(body.chestImageUrl, 500) || null,
        body.color === undefined ? current.color : text(body.color, 20) || '#d4af37',
        body.sortOrder === undefined ? Number(current.sort_order) : Math.trunc(Number(body.sortOrder) || 0),
        body.isActive === undefined ? Boolean(current.is_active) : Boolean(body.isActive),
      ]
    );
    res.json({ saved: true });
  })
);

router.post(
  '/recharge-chests/:id/rewards',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'Chest not found', 'chest_not_found');
    const chest = await chestById(req.params.id);
    if (!chest) throw new HttpError(404, 'Chest not found', 'chest_not_found');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const kind = text(body.kind, 20) as RewardKind;
    if (!KIND_SET.has(kind)) throw new HttpError(400, 'Unknown reward kind', 'invalid_reward');
    const titleAr = text(body.titleAr, 80);
    const imageUrl = text(body.imageUrl, 500) || null;
    let itemId: string | null = null;

    if (kind === 'frame' || kind === 'entry') {
      itemId = text(body.itemId, 60);
      if (!isUuid(itemId)) throw new HttpError(400, 'Choose a frame design', 'missing_item');
      const item = await one<{ id: string; category: string }>(
        'SELECT id, category FROM avatar_frames WHERE id = $1 AND is_active = true',
        [itemId]
      );
      if (!item) throw new HttpError(404, 'Frame not found', 'frame_not_found');
      if (item.category !== kind) {
        throw new HttpError(400, 'This design is not in the chosen category', 'wrong_category');
      }
    }
    if (kind === 'badge' && !imageUrl && !titleAr) {
      throw new HttpError(400, 'Upload a badge image or write its label', 'invalid_reward');
    }
    if (kind === 'title' && !titleAr) {
      throw new HttpError(400, 'Write the title text', 'invalid_reward');
    }

    const created = await one<{ id: string }>(
      `INSERT INTO recharge_chest_rewards (chest_id, kind, title_ar, item_id, image_url, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [chest.id, kind, titleAr, itemId, imageUrl, Math.trunc(Number(body.sortOrder) || 0)]
    );
    res.status(201).json({ id: created?.id });
  })
);

router.delete(
  '/recharge-chests/:id/rewards/:rewardId',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id) || !isUuid(req.params.rewardId)) {
      throw new HttpError(404, 'Reward not found', 'reward_not_found');
    }
    // Soft delete: a member who already received this reward keeps it.
    const row = await one(
      'UPDATE recharge_chest_rewards SET is_active = false WHERE id = $1 AND chest_id = $2 RETURNING id',
      [req.params.rewardId, req.params.id]
    );
    if (!row) throw new HttpError(404, 'Reward not found', 'reward_not_found');
    res.json({ ok: true });
  })
);

export default router;
