import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import { claimGameMission, gameProgressOverview } from '../gameProgress';
import { asyncHandler } from '../utils';

const router = Router();
router.use(requireAuth());

/** «تقدّم الألعاب»: level, XP, points, missions and achievements of one game. */
router.get(
  '/:game',
  asyncHandler(async (req, res) => {
    res.json(await gameProgressOverview(reqUser(req).id, String(req.params.game)));
  })
);

/** One completed mission; the server re-reads the real progress before paying. */
router.post(
  '/:game/missions/:key/claim',
  asyncHandler(async (req, res) => {
    res
      .status(201)
      .json(await claimGameMission(reqUser(req).id, String(req.params.game), String(req.params.key)));
  })
);

export default router;
