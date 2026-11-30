import { Router } from 'express';
import {
  addActivityMedia,
  adminActivitiesOverview,
  deleteActivityMedia,
  moveActivityMedia,
  setActivityPrizes,
  updateActivity,
} from '../activities';
import { requireAdmin } from '../auth';
import { asyncHandler } from '../utils';

const router = Router();
router.use(requireAdmin());

router.get(
  '/activities',
  asyncHandler(async (_req, res) => {
    res.json(await adminActivitiesOverview());
  })
);

router.patch(
  '/activities/:kind',
  asyncHandler(async (req, res) => {
    const row = await updateActivity(req.params.kind, req.body ?? {});
    res.json({ kind: row.kind });
  })
);

router.post(
  '/activities/:kind/media',
  asyncHandler(async (req, res) => {
    const row = await addActivityMedia(req.params.kind, req.body ?? {});
    res.status(201).json({ id: row.id });
  })
);

router.delete(
  '/activities/media/:id',
  asyncHandler(async (req, res) => {
    await deleteActivityMedia(req.params.id);
    res.json({ deleted: true });
  })
);

router.post(
  '/activities/media/:id/move',
  asyncHandler(async (req, res) => {
    await moveActivityMedia(req.params.id, req.body?.direction);
    res.json({ moved: true });
  })
);

router.put(
  '/activities/:kind/prizes',
  asyncHandler(async (req, res) => {
    await setActivityPrizes(req.params.kind, req.body?.prizes ?? []);
    res.json({ saved: true });
  })
);

export default router;
