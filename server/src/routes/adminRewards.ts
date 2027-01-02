import { Router } from 'express';
import { one, q } from '../db';
import { requireAdmin } from '../auth';
import {
  adminGrantCoins,
  getRewardSettings,
  saveRewardSettings,
  type RewardSettings,
} from '../rewardCenter';
import { HttpError, asyncHandler, isUuid } from '../utils';

const router = Router();
router.use(requireAdmin());

/** The live settings plus the counters and the logs the panel shows. */
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const [settings, checkins, taskClaims, welcome, invites, rewards] = await Promise.all([
      getRewardSettings(),
      one<{ n: number }>(
        `SELECT count(*)::int AS n FROM login_reward_claims WHERE claimed_on = (now() AT TIME ZONE 'Asia/Baghdad')::date`
      ),
      one<{ n: number; coins: number }>(
        `SELECT count(*)::int AS n, COALESCE(sum(coins), 0)::int AS coins FROM reward_task_claims
          WHERE created_at >= (now() AT TIME ZONE 'Asia/Baghdad')::date`
      ),
      one<{ n: number }>('SELECT count(*)::int AS n FROM welcome_gift_claims'),
      one<{ n: number; coins: number }>(
        'SELECT count(*)::int AS n, COALESCE(sum(coins), 0)::int AS coins FROM invite_reward_log'
      ),
      one<{ n: number; coins: number }>(
        `SELECT count(*)::int AS n, COALESCE(sum(amount), 0)::int AS coins FROM transactions
          WHERE type = 'admin_reward' AND created_at >= now() - interval '30 days'`
      ),
    ]);
    res.json({
      settings,
      stats: {
        checkinsToday: Number(checkins?.n ?? 0),
        taskClaimsToday: Number(taskClaims?.n ?? 0),
        taskCoinsToday: Number(taskClaims?.coins ?? 0),
        welcomeClaims: Number(welcome?.n ?? 0),
        inviteRewards: Number(invites?.n ?? 0),
        inviteCoins: Number(invites?.coins ?? 0),
        adminRewards30d: Number(rewards?.n ?? 0),
        adminCoins30d: Number(rewards?.coins ?? 0),
      },
    });
  })
);

router.put(
  '/settings',
  asyncHandler(async (req, res) => {
    const body = req.body as Partial<RewardSettings>;
    res.json({ settings: await saveRewardSettings(body) });
  })
);

/** The newest task claims, welcome gifts, invite rewards and admin grants. */
router.get(
  '/logs',
  asyncHandler(async (_req, res) => {
    const [tasks, welcomes, invites, grants] = await Promise.all([
      q(
        `SELECT c.task_key, c.coins, c.created_at, u.display_name, u.username
           FROM reward_task_claims c JOIN users u ON u.id = c.user_id
          ORDER BY c.created_at DESC LIMIT 50`
      ),
      q(
        `SELECT w.created_at, u.display_name, u.username
           FROM welcome_gift_claims w JOIN users u ON u.id = w.user_id
          ORDER BY w.created_at DESC LIMIT 50`
      ),
      q(
        `SELECT l.kind, l.coins, l.created_at, i.display_name AS inviter, e.display_name AS invitee
           FROM invite_reward_log l
           JOIN users i ON i.id = l.inviter_id
           JOIN users e ON e.id = l.invitee_id
          ORDER BY l.created_at DESC LIMIT 50`
      ),
      q(
        `SELECT t.amount, t.created_at, t.meta, u.display_name, u.username
           FROM transactions t JOIN users u ON u.id = t.user_id
          WHERE t.type = 'admin_reward'
          ORDER BY t.created_at DESC LIMIT 50`
      ),
    ]);
    res.json({ tasks, welcomes, invites, grants });
  })
);

/** «إدارة الكوينز»: credit or debit a member, always through the wallet ledger. */
router.post(
  '/grant',
  asyncHandler(async (req, res) => {
    const userId = String(req.body?.userId ?? '').trim();
    if (!isUuid(userId)) throw new HttpError(400, 'معرّف المستخدم غير صالح', 'invalid_user');
    const coins = Number(req.body?.coins);
    const note = String(req.body?.note ?? '').trim().slice(0, 200);
    res.status(201).json(await adminGrantCoins(userId, coins, note));
  })
);

export default router;
