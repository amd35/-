import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import {
  BET_GAMES,
  betGamesSnapshot,
  betHistory,
  cashoutRocket,
  playJackpot,
  playRoulette,
  rocketRound,
  startRocket,
  type BetGame,
} from '../bettingGames';
import { asyncHandler, intParam, uuidParam } from '../utils';

const router = Router();

router.use(requireAuth());

/** Hub: the three games (limits + published odds), gold balance, history and stats. */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await betGamesSnapshot(reqUser(req).id));
  })
);

router.post(
  '/jackpot/spin',
  asyncHandler(async (req, res) => {
    res.json(await playJackpot(reqUser(req).id, req.body ?? {}));
  })
);

router.post(
  '/roulette/spin',
  asyncHandler(async (req, res) => {
    res.json(await playRoulette(reqUser(req).id, req.body ?? {}));
  })
);

router.post(
  '/rocket/start',
  asyncHandler(async (req, res) => {
    res.json(await startRocket(reqUser(req).id, req.body ?? {}));
  })
);

router.get(
  '/rocket/:id',
  uuidParam(),
  asyncHandler(async (req, res) => {
    res.json(await rocketRound(reqUser(req).id, req.params.id));
  })
);

router.post(
  '/rocket/:id/cashout',
  uuidParam(),
  asyncHandler(async (req, res) => {
    res.json(await cashoutRocket(reqUser(req).id, req.params.id));
  })
);

router.get(
  '/history',
  asyncHandler(async (req, res) => {
    const limit = intParam(req.query.limit, 50, 1, 200);
    const raw = String(req.query.game ?? '');
    const game = (BET_GAMES as readonly string[]).includes(raw) ? (raw as BetGame) : null;
    res.json({ rounds: await betHistory(reqUser(req).id, game, limit) });
  })
);

export default router;
