import { Router, type Request } from 'express';
import { requireAdmin } from '../auth';
import { one, q } from '../db';
import {
  createRoyalDiceDesign,
  deleteRoyalDiceDesign,
  publishRoyalDice,
  resetRoyalDice,
  restoreRoyalDice,
  royalDiceAdminView,
  updateRoyalDiceDesign,
  updateRoyalDiceSettings,
} from '../royalDice';
import { HttpError, asyncHandler } from '../utils';
import { royalDiceUpload } from './uploads';

/**
 * ROYAL DICE CONTROL — the general administration's panel for the luxury dice.
 *
 * Who may open it: `requireAdmin()` re-checks the request path against
 * `ADMIN_PATH_PERMISSIONS`, and `/api/admin/royal-dice` maps to the single key
 * `manage_royal_dice`. The general admin holds `*`, so every other administrator
 * (or staff member) is refused until the general admin grants them that key —
 * exactly the rule «لا يستطيع أي مشرف آخر تغيير صور النرد أو الفيديو إلا بصلاحية».
 *
 * Every write is appended to `royal_dice_history` with the acting admin's name.
 */
const router = Router();

router.use(requireAdmin());

function actorOf(req: Request): string {
  const admin = (req as Request & { admin?: { display_name?: string; username?: string } }).admin;
  return admin?.display_name || admin?.username || 'الإدارة';
}

/**
 * One audit row per change. The row carries the **published** payload, so every
 * entry is also a complete backup «استعادة التصميم السابق» can roll back to.
 */
async function logAction(req: Request, action: string): Promise<void> {
  const view = await royalDiceAdminView();
  await q('INSERT INTO royal_dice_history (action, actor, payload) VALUES ($1, $2, $3::jsonb)', [
    action,
    actorOf(req),
    JSON.stringify(view.published),
  ]);
}

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json(await royalDiceAdminView());
  })
);

router.put(
  '/settings',
  asyncHandler(async (req, res) => {
    const settings = await updateRoyalDiceSettings((req.body ?? {}) as Record<string, unknown>);
    res.json({ settings });
  })
);

router.post(
  '/designs',
  asyncHandler(async (req, res) => {
    const design = await createRoyalDiceDesign((req.body ?? {}) as Record<string, unknown>);
    await logAction(req, 'design_create');
    res.status(201).json({ design });
  })
);

router.patch(
  '/designs/:id',
  asyncHandler(async (req, res) => {
    const design = await updateRoyalDiceDesign(req.params.id, (req.body ?? {}) as Record<string, unknown>);
    await logAction(req, 'design_update');
    res.json({ design });
  })
);

router.delete(
  '/designs/:id',
  asyncHandler(async (req, res) => {
    await deleteRoyalDiceDesign(req.params.id);
    await logAction(req, 'design_delete');
    res.json({ ok: true });
  })
);

/** One file per call: a face, the full artwork, the 6 video or a sound. */
router.post(
  '/upload',
  royalDiceUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'لم يصل أي ملف', 'missing_file');
    res.status(201).json({
      url: `/uploads/${req.file.filename}`,
      name: req.file.originalname,
      size: req.file.size,
      mime: req.file.mimetype,
    });
  })
);

/** Makes the saved design live for every player, and keeps the previous one. */
router.post(
  '/publish',
  asyncHandler(async (req, res) => {
    const published = await publishRoyalDice(actorOf(req));
    res.json({ ...(await royalDiceAdminView()), published });
  })
);

router.post(
  '/restore/:id',
  asyncHandler(async (req, res) => {
    const id = Math.trunc(Number(req.params.id));
    if (!Number.isFinite(id)) throw new HttpError(400, 'رقم النسخة غير صالح', 'invalid_history');
    const published = await restoreRoyalDice(id, actorOf(req));
    res.json({ ...(await royalDiceAdminView()), published });
  })
);

router.post(
  '/reset',
  asyncHandler(async (req, res) => {
    const published = await resetRoyalDice(actorOf(req));
    res.json({ ...(await royalDiceAdminView()), published });
  })
);

/** Is anything published at all? The panel's status line reads this. */
router.get(
  '/published',
  asyncHandler(async (_req, res) => {
    const row = await one<{ published_at: string; published_by: string | null }>(
      'SELECT published_at, published_by FROM royal_dice_published WHERE id = true'
    );
    res.json({
      published: Boolean(row),
      publishedAt: row?.published_at ?? null,
      publishedBy: row?.published_by ?? null,
    });
  })
);

export default router;
