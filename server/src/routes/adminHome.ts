import { Router, type Request } from 'express';
import { q } from '../db';
import { requireAdmin } from '../auth';
import {
  HomeBannerRow,
  homeLayout,
  listHomeBanners,
  saveHomeLayout,
  serializeHomeBanner,
} from '../homeBanners';
import { HttpError, asyncHandler, isUuid } from '../utils';
import { imageUpload } from './uploads';

const router = Router();
router.use(requireAdmin());

function readBanner(body: Record<string, unknown>) {
  const title = String(body?.title ?? '').trim().slice(0, 80);
  if (!title) throw new HttpError(400, 'Banner title is required', 'missing_title');
  return {
    title,
    subtitle: String(body?.subtitle ?? '').trim().slice(0, 160),
    badge: String(body?.badge ?? '').trim().slice(0, 30),
    imageUrl: body?.imageUrl ? String(body.imageUrl).trim().slice(0, 500) : null,
    linkUrl: body?.linkUrl ? String(body.linkUrl).trim().slice(0, 300) : null,
    isActive: body?.isActive === undefined ? true : Boolean(body.isActive),
    sortOrder: Math.trunc(Number(body?.sortOrder ?? 0)) || 0,
  };
}

function bannerId(value: string): string {
  if (!isUuid(value)) throw new HttpError(404, 'Banner not found', 'banner_not_found');
  return value;
}

/** Every banner, active or hidden, so the admin sees exactly what members get. */
router.get(
  '/home-banners',
  asyncHandler(async (_req, res) => {
    res.json({ banners: await listHomeBanners(false) });
  })
);

router.post(
  '/home-banners',
  asyncHandler(async (req, res) => {
    const fields = readBanner((req.body ?? {}) as Record<string, unknown>);
    const rows = await q<HomeBannerRow>(
      `INSERT INTO home_banners (title, subtitle, badge, image_url, link_url, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [fields.title, fields.subtitle, fields.badge, fields.imageUrl, fields.linkUrl, fields.isActive, fields.sortOrder]
    );
    res.status(201).json({ banner: serializeHomeBanner(rows[0]) });
  })
);

router.patch(
  '/home-banners/:id',
  asyncHandler(async (req, res) => {
    const id = bannerId(req.params.id);
    const fields = readBanner((req.body ?? {}) as Record<string, unknown>);
    const rows = await q<HomeBannerRow>(
      `UPDATE home_banners
          SET title = $2, subtitle = $3, badge = $4, image_url = $5, link_url = $6,
              is_active = $7, sort_order = $8, updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [id, fields.title, fields.subtitle, fields.badge, fields.imageUrl, fields.linkUrl, fields.isActive, fields.sortOrder]
    );
    if (!rows[0]) throw new HttpError(404, 'Banner not found', 'banner_not_found');
    res.json({ banner: serializeHomeBanner(rows[0]) });
  })
);

router.delete(
  '/home-banners/:id',
  asyncHandler(async (req, res) => {
    const id = bannerId(req.params.id);
    const rows = await q<{ id: string }>('DELETE FROM home_banners WHERE id = $1 RETURNING id', [id]);
    if (!rows.length) throw new HttpError(404, 'Banner not found', 'banner_not_found');
    res.json({ ok: true });
  })
);

/** Banner artwork goes into the same uploads volume as every other admin image. */
router.post(
  '/home-banners/upload',
  imageUpload.single('file'),
  asyncHandler(async (req, res) => {
    const file = (req as Request & { file?: { filename: string } }).file;
    if (!file) throw new HttpError(400, 'No file received', 'missing_file');
    res.status(201).json({ url: `/uploads/${file.filename}` });
  })
);

router.get(
  '/home-layout',
  asyncHandler(async (_req, res) => {
    res.json(await homeLayout());
  })
);

router.patch(
  '/home-layout',
  asyncHandler(async (req, res) => {
    res.json(await saveHomeLayout(req.body));
  })
);

export default router;
