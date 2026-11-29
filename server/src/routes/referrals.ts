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
    const row = await one<{ username: string }>('SELECT username FROM users WHERE id = $1', [me]);
    res.json({ code: row?.username ?? '', ...(await referralStats(me)) });
  })
);

export default router;
