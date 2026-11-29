import { Router } from 'express';
import { requireAuth, reqUser } from '../auth';
import { rankingPeriod, roomRankSort, roomRanking, supporterRanking } from '../rankings';
import { asyncHandler } from '../utils';

const router = Router();

/**
 * «التصنيفات والترتيب» — read-only, always recomputed from the ledgers, so the
 * client can never post a ranking. `period` is daily | weekly | monthly | total.
 */
router.get(
  '/supporters',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const period = rankingPeriod(req.query.period);
    res.json(await supporterRanking(period, reqUser(req).id));
  })
);

/** Rooms ranking; `sort` is activity | members | gifts. */
router.get(
  '/rooms',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const period = rankingPeriod(req.query.period);
    const sort = roomRankSort(req.query.sort);
    res.json(await roomRanking(period, sort));
  })
);

export default router;
