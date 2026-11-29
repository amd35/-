import { Router } from 'express';
import { requireAdmin } from '../auth';
import { asyncHandler } from '../utils';
import { adminWagerGames, adminWagerRounds, updateWagerGame } from '../wager';

const router = Router();
router.use(requireAdmin());

/** Every game with how often it was played, and the latest diamond movements. */
router.get(
  '/wager-games',
  asyncHandler(async (_req, res) => {
    res.json({ games: await adminWagerGames(), rounds: await adminWagerRounds() });
  })
);

/** Entry fee, jackpot pool, pool share, name and availability. */
router.patch(
  '/wager-games/:id',
  asyncHandler(async (req, res) => {
    res.json(
      await updateWagerGame(req.params.id, {
        entryFee: req.body?.entryFee !== undefined ? Number(req.body.entryFee) : undefined,
        jackpot: req.body?.jackpot !== undefined ? Number(req.body.jackpot) : undefined,
        jackpotShare: req.body?.jackpotShare !== undefined ? Number(req.body.jackpotShare) : undefined,
        isActive: req.body?.isActive !== undefined ? Boolean(req.body.isActive) : undefined,
        nameAr: req.body?.nameAr !== undefined ? String(req.body.nameAr) : undefined,
        subtitleAr: req.body?.subtitleAr !== undefined ? String(req.body.subtitleAr) : undefined,
        sortOrder: req.body?.sortOrder !== undefined ? Number(req.body.sortOrder) : undefined,
      })
    );
  })
);

export default router;
