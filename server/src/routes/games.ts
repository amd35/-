import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import { gamesHubOverview, liveGameCounts, openHubRooms } from '../gamesHub';
import { asyncHandler } from '../utils';

/**
 * «قسم الألعاب» — the live numbers of the games hub and the one payload the hub
 * screen renders.
 *
 * The hub only ever prints what the tables really hold: how many tables are open,
 * how many members are seated in them and which tables are still waiting for a
 * player. A game without an engine is simply absent, so the client can show it as
 * «قريباً» instead of inventing players for it.
 */

const router = Router();
router.use(requireAuth());

/** `{ ludo: { rooms, players }, jackaroo: …, carrom: …, rooms: [...] }` — live, never cached. */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const [counts, rooms] = await Promise.all([liveGameCounts(), openHubRooms(reqUser(req).id)]);
    res.set('Cache-Control', 'no-store');
    res.json({ ...counts, rooms });
  })
);

/** Everything the hub renders: cards, live counters, rooms, tasks, achievements, login. */
router.get(
  '/hub',
  asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await gamesHubOverview(reqUser(req).id));
  })
);

export default router;
