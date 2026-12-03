import { Router } from 'express';
import { requireAuth } from '../auth';
import { roomLeaderboard, supporterLeaderboard } from '../leaderboards';
import { asyncHandler } from '../utils';

const router = Router();

const PERIODS = new Set(['day', 'week', 'month', 'all']);
const ROOM_SORTS = new Set(['active', 'members', 'interaction']);

function periodOf(value: unknown): string {
  const period = String(value ?? 'all');
  return PERIODS.has(period) ? period : 'all';
}

/**
 * «التصنيفات والترتيب»: both boards are computed from the real ledgers on every
 * request, so they are always current and nobody can write a rank by hand.
 */
router.get(
  '/supporters',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const period = periodOf(req.query.period);
    const supporters = await supporterLeaderboard(period);
    res.json({
      period,
      total: supporters.length,
      totalDiamonds: supporters.reduce((sum, entry) => sum + entry.diamonds, 0),
      supporters,
    });
  })
);

router.get(
  '/rooms',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const period = periodOf(req.query.period);
    const sort = ROOM_SORTS.has(String(req.query.sort)) ? String(req.query.sort) : 'active';
    const rooms = await roomLeaderboard(period, sort);
    res.json({
      period,
      sort,
      total: rooms.length,
      totalMembers: rooms.reduce((sum, room) => sum + room.members, 0),
      rooms,
    });
  })
);

export default router;
