import { Router } from 'express';
import { one } from '../db';
import { reqUser, requireAuth } from '../auth';
import { referralStats } from '../referrals';
import { asyncHandler } from '../utils';

const router = Router();

/** The caller's «رابط الحالة» counters: joins through the link and the diamonds it paid. */
router.get(
  '/me',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const row = await one<{ referral_code: string | null; username: string }>(
      'SELECT referral_code, username FROM users WHERE id = $1',
      [me]
    );
    // The short code (4 letters + 4 digits); the numeric account ID is only a fallback.
    res.json({ code: row?.referral_code || row?.username || '', ...(await referralStats(me)) });
  })
);

export default router;
