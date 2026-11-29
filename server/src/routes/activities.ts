import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import { activitiesOverview, claimChest } from '../activities';
import { asyncHandler } from '../utils';

const router = Router();

/** Both activities with the user's progress, chest states and the leaders. */
router.get(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(await activitiesOverview(reqUser(req).id));
  })
);

/** Opens one chest. The server re-checks the real progress and grants once. */
router.post(
  '/chests/:id/claim',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(await claimChest(reqUser(req).id, req.params.id));
  })
);

export default router;
