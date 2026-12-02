import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import { playGame, roomGameState } from '../roomGames';
import { q } from '../db';
import { assertRoomNotMuted } from '../roomPeople';
import { asyncHandler } from '../utils';

const router = Router();

/** The room's betting sheet: games, live rounds, recent results and my balance. */
router.get(
  '/:roomId',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    res.json(await roomGameState(req.params.roomId, me));
  })
);

/** Join the open round (or open a new one) with this bet and pick. */
router.post(
  '/:roomId/:game/play',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    await assertRoomNotMuted(req.params.roomId, me);
    const outcome = await playGame({
      roomId: req.params.roomId,
      userId: me,
      game: req.params.game,
      bet: Number(req.body?.bet),
      pick: String(req.body?.pick ?? ''),
    });
    res.status(201).json(outcome);
  })
);

/** My own participation history inside this room (bets, results, payouts). */
router.get(
  '/:roomId/history',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const rows = await q<{
      id: string;
      game_key: string;
      bet: number;
      pick: string;
      outcome: string;
      payout: number;
      created_at: string;
      result: Record<string, unknown>;
    }>(
      `SELECT b.id, b.game_key, b.bet, b.pick, b.outcome, b.payout, b.created_at, r.result
         FROM room_game_bets b
         JOIN room_game_rounds r ON r.id = b.round_id
        WHERE b.room_id = $1 AND b.user_id = $2
        ORDER BY b.created_at DESC
        LIMIT 40`,
      [req.params.roomId, me]
    );
    res.json({
      bets: rows.map((row) => ({
        id: row.id,
        game: row.game_key,
        bet: Number(row.bet),
        pick: row.pick,
        outcome: row.outcome,
        payout: Number(row.payout),
        result: row.result,
        createdAt: row.created_at,
      })),
    });
  })
);

export default router;
