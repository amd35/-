import { Router } from 'express';
import { requireAuth, reqUser } from '../auth';
import { rechargeActivityFor } from '../rechargeChests';
import { asyncHandler } from '../utils';

const router = Router();

/**
 * «نشاط الشحن» for the signed-in member: the confirmed recharge total, every
 * active chest with its progress and rewards, and the ids opened by this call
 * (so the client can play the opening animation exactly once).
 */
router.get(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(await rechargeActivityFor(reqUser(req).id));
  })
);

export default router;
