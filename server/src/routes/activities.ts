import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import { activitiesOverview, activityPage, claimChest, sectionConfig } from '../activities';
import { roomLeaderboard, supporterLeaderboard } from '../leaderboards';
import { asyncHandler } from '../utils';

const router = Router();

/**
 * The three activities are independent: each route answers with its own section,
 * its own configuration and its own real ranking, so opening one never loads or
 * shows another one's numbers.
 */

/** «نشاط الشحن» — its ladder, this member's progress and the top confirmed recharges. */
router.get(
  '/recharge',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(await activityPage(reqUser(req).id, 'recharge'));
  })
);

/** «نشاط الاستهلاك» — its ladder, this member's progress and the top real spenders. */
router.get(
  '/consumption',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(await activityPage(reqUser(req).id, 'consumption'));
  })
);

/** «التصنيفات والترتيب» — the public boards, computed live from the real ledgers. */
router.get(
  '/leaderboards',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const section = await sectionConfig('leaderboards');
    const period = section.rules.period;
    const [supporters, rooms] = await Promise.all([
      supporterLeaderboard(period),
      roomLeaderboard(period, 'active'),
    ]);
    res.json({
      section,
      period,
      supporters: supporters.slice(0, section.rules.limit),
      rooms: rooms.slice(0, section.rules.limit),
      totals: {
        diamonds: supporters.reduce((sum, entry) => sum + entry.diamonds, 0),
        members: rooms.reduce((sum, room) => sum + room.members, 0),
      },
    });
  })
);

/** Both ladders + every section header in one read (the home row still uses it). */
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
