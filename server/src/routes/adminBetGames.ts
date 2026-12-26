import { Router } from 'express';
import { requireAdmin } from '../auth';
import {
  BET_GAMES,
  adminBetOverview,
  updateBetGameSettings,
  type BetGame,
} from '../bettingGames';
import { HttpError, asyncHandler } from '../utils';

const router = Router();

router.use(requireAdmin());

/** Settings, per-game totals, the round ledger and the refused-attempt log. */
router.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    res.json(await adminBetOverview());
  })
);

/**
 * Limits, the on/off switch and the published odds. There is deliberately no
 * route that touches a round: a round that started can never be re-drawn,
 * re-priced or refunded by the administration.
 */
router.patch(
  '/settings/:game',
  asyncHandler(async (req, res) => {
    const game = String(req.params.game) as BetGame;
    if (!(BET_GAMES as readonly string[]).includes(game)) {
      throw new HttpError(404, 'اللعبة غير موجودة', 'not_found');
    }
    res.json({ settings: await updateBetGameSettings(game, req.body ?? {}) });
  })
);

export default router;
