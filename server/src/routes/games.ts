import { Router } from 'express';
import { requireAuth } from '../auth';
import { q } from '../db';
import { asyncHandler } from '../utils';

/**
 * «قسم الألعاب» — the live numbers of the games hub.
 *
 * The hub only ever prints what the tables really hold: how many tables are open and
 * how many members are seated in them right now for each game that has an engine.
 * A game without an engine is simply absent, so the client can show it as «قريباً»
 * instead of inventing players for it.
 */

const router = Router();
router.use(requireAuth());

interface GameCount {
  rooms: number;
  players: number;
}

/** Open tables and the distinct members seated in them, for one game's tables. */
async function liveCount(matches: string, players: string): Promise<GameCount> {
  const rows = await q<{ rooms: number; players: number }>(
    `SELECT COUNT(DISTINCT m.id)::int AS rooms, COUNT(DISTINCT p.user_id)::int AS players
       FROM ${matches} m
       LEFT JOIN ${players} p ON p.match_id = m.id
      WHERE m.status IN ('waiting', 'playing')`
  );
  const first = rows[0];
  return { rooms: Number(first?.rooms ?? 0), players: Number(first?.players ?? 0) };
}

/** `{ ludo: { rooms, players }, jackaroo: …, carrom: … }` — live, never cached. */
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const [ludo, jackaroo, carrom] = await Promise.all([
      liveCount('ludo_matches', 'ludo_players'),
      liveCount('jackaroo_matches', 'jackaroo_players'),
      liveCount('game_matches', 'game_players'),
    ]);
    res.set('Cache-Control', 'no-store');
    res.json({ ludo, jackaroo, carrom });
  })
);

export default router;
