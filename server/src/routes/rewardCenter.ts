import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import {
  claimRewardTask,
  claimWelcomeGift,
  inviteOverview,
  rewardOverview,
  welcomeGiftState,
} from '../rewardCenter';
import { asyncHandler } from '../utils';

const router = Router();
router.use(requireAuth());

/** Everything «مركز المزايا» renders: calendar, tasks, benefits, cards and history. */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await rewardOverview(reqUser(req).id));
  })
);

/** «استمتع بالهدية» — the welcome popup, once per account. */
router.get(
  '/welcome-gift',
  asyncHandler(async (req, res) => {
    res.json(await welcomeGiftState(reqUser(req).id));
  })
);

router.post(
  '/welcome-gift/claim',
  asyncHandler(async (req, res) => {
    res.status(201).json(await claimWelcomeGift(reqUser(req).id));
  })
);

/** One completed task; the server re-reads the progress before paying. */
router.post(
  '/tasks/:key/claim',
  asyncHandler(async (req, res) => {
    res.status(201).json(await claimRewardTask(reqUser(req).id, String(req.params.key)));
  })
);

/** «دعوة الأصدقاء»: code, who joined, the rewards and the inviter leaderboard. */
router.get(
  '/invite',
  asyncHandler(async (req, res) => {
    res.json(await inviteOverview(reqUser(req).id));
  })
);

export default router;
