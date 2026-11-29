import { Router } from 'express';
import { requireAuth, reqUser } from '../auth';
import { asyncHandler } from '../utils';
import { playWager, wagerCatalog } from '../wager';
import { emitToRoomUsers } from '../wsHandlers';

const router = Router();

/** The games catalog and the room's recent results. */
router.get(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const roomId = String(req.query.roomId || '');
    res.json(await wagerCatalog(roomId, reqUser(req).id));
  })
);

/** One participation: the server draws the result and pays the win. */
router.post(
  '/:slug/play',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const userId = reqUser(req).id;
    const roomId = String(req.body?.roomId || '');
    const result = await playWager({
      userId,
      slug: String(req.params.slug),
      roomId,
      requestId: String(req.body?.requestId || ''),
    });
    // Everyone in the room sees the result live; the player already has it in the response.
    emitToRoomUsers(roomId, 'room_wager', {
      id: result.id,
      userId,
      gameSlug: result.gameSlug,
      gameNameAr: result.gameNameAr,
      playerName: result.playerName ?? '',
      outcome: result.outcome,
      multiplier: result.multiplier,
      payout: result.payout,
      entryFee: result.entryFee,
      detail: result.detail,
      jackpot: result.jackpot,
      createdAt: result.createdAt,
    });
    res.json(result);
  })
);

export default router;
