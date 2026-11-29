import { Router } from 'express';
import { requireAuth, reqUser } from '../auth';
import { claimSpendChest, spendActivityFor } from '../spendChests';
import { HttpError, asyncHandler, isUuid } from '../utils';

const router = Router();

/**
 * «نشاط دعم الاستهلاك» for the signed-in member: the consumed diamond total,
 * every chest with its progress and rewards, and the top supporters.
 */
router.get(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(await spendActivityFor(reqUser(req).id));
  })
);

/** Claims one reached chest; the server re-checks the real total before paying. */
router.post(
  '/:chestId/claim',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const chestId = String(req.params.chestId || '');
    if (!isUuid(chestId)) throw new HttpError(404, 'Chest not found', 'chest_not_found');
    const me = reqUser(req).id;
    const claimed = await claimSpendChest(me, chestId);
    res.status(201).json({ ...claimed, activity: await spendActivityFor(me) });
  })
);

export default router;
