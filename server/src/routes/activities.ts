import { Router } from 'express';
import { activityRanking, listPublicActivities } from '../activities';
import { reqUser, requireAuth } from '../auth';
import { asyncHandler } from '../utils';

const router = Router();
router.use(requireAuth());

/** Active activity banners in the admin order, with their rotating artwork. */
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ activities: await listPublicActivities() });
  })
);

/** One activity's live ranking for a period: top 100 + the caller's own row. */
router.get(
  '/:kind/ranking',
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await activityRanking(req.params.kind, req.query.period, reqUser(req).id));
  })
);

export default router;
