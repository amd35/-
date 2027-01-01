/**
 * اللعب الآلي الذكي — Smart Auto Player.
 *
 * One shared switch for every game: the member's own client says «أنا غائب» (after 5 s
 * without a touch, when the page is hidden or when the app goes to the background) and
 * the server then plays **that member's own turn** until they come back and touch the
 * screen. Nothing here invents a move: each game's own bot plays through its normal
 * `autoPlay`/`autoShoot` path, which locks the match row, checks whose turn it is and
 * writes through the same tables and realtime events a real client uses.
 *
 * Rules kept on purpose:
 * - Only the turn's own player can be played for (the queries join on `turn_user_id`),
 *   so the bot never touches an opponent's turn and never plays two moves at once.
 * - The flag is stored on the server, so a dropped connection resumes from the last
 *   confirmed state instead of guessing.
 * - The per-game loops skip a match whose on-turn player has auto play on, so exactly
 *   one driver plays it (no duplicated or conflicting moves).
 */
import { q } from './db';
import { autoPlay as jackarooAutoPlay } from './jackaroo';
import { autoShoot } from './game';
import { autoPlay as ludoAutoPlay } from './ludo';
import { HttpError, isUuid } from './utils';

export const AUTO_PLAY_GAMES = ['ludo', 'jackaroo', 'carrom'] as const;
export type AutoPlayGame = (typeof AUTO_PLAY_GAMES)[number];

/** How long the member must be away before the bot takes over (the client uses the same value). */
export const AUTO_PLAY_IDLE_MS = 5000;

export function isAutoPlayGame(value: unknown): value is AutoPlayGame {
  return typeof value === 'string' && (AUTO_PLAY_GAMES as readonly string[]).includes(value);
}

const PLAYERS_TABLE: Record<AutoPlayGame, string> = {
  ludo: 'ludo_players',
  jackaroo: 'jackaroo_players',
  carrom: 'game_players',
};

const MATCHES_TABLE: Record<AutoPlayGame, string> = {
  ludo: 'ludo_matches',
  jackaroo: 'jackaroo_matches',
  carrom: 'game_matches',
};

/** The auto play flag of one member in one match. */
export async function autoPlayEnabled(
  game: AutoPlayGame,
  matchId: string,
  userId: string
): Promise<boolean> {
  const rows = await q<{ enabled: boolean }>(
    'SELECT enabled FROM game_auto_play WHERE match_id = $1 AND user_id = $2 AND game = $3',
    [matchId, userId, game]
  );
  return Boolean(rows[0]?.enabled);
}

/**
 * Turns the bot on or off for the calling member. Only a player of a live match may do
 * it, so nobody can drive somebody else's seat.
 */
export async function setAutoPlay(
  userId: string,
  rawGame: unknown,
  rawMatchId: unknown,
  rawEnabled: unknown
): Promise<{ enabled: boolean }> {
  if (!isAutoPlayGame(rawGame)) throw new HttpError(404, 'اللعبة غير معروفة', 'unknown_game');
  const game = rawGame;
  if (!isUuid(rawMatchId)) throw new HttpError(404, 'المباراة غير موجودة', 'match_not_found');
  const matchId = rawMatchId;
  const enabled = rawEnabled !== false && rawEnabled !== 'false';
  const matches = MATCHES_TABLE[game];
  const players = PLAYERS_TABLE[game];

  const match = await q<{ status: string }>(`SELECT status FROM ${matches} WHERE id = $1`, [matchId]);
  if (!match[0]) throw new HttpError(404, 'المباراة غير موجودة', 'match_not_found');
  const mine = await q<{ user_id: string }>(
    `SELECT user_id FROM ${players} WHERE match_id = $1 AND user_id = $2`,
    [matchId, userId]
  );
  if (!mine[0]) throw new HttpError(403, 'أنت لست لاعباً في هذه المباراة', 'not_a_player');

  if (!enabled) {
    await q(
      `UPDATE game_auto_play SET enabled = false, updated_at = now()
        WHERE match_id = $1 AND user_id = $2 AND game = $3`,
      [matchId, userId, game]
    );
    return { enabled: false };
  }
  if (match[0].status !== 'playing') {
    // Nothing to play yet: a waiting or finished table stays untouched.
    return { enabled: false };
  }
  await q(
    `INSERT INTO game_auto_play (game, match_id, user_id, enabled)
     VALUES ($1, $2, $3, true)
     ON CONFLICT (match_id, user_id)
     DO UPDATE SET enabled = true, game = EXCLUDED.game, updated_at = now()`,
    [game, matchId, userId]
  );
  return { enabled: true };
}

/**
 * Plays one turn for every member whose bot is on and whose turn has come. Runs often so
 * a match never stalls; each game's own auto play is idempotent behind its row lock.
 */
async function tick(): Promise<void> {
  const ludo = await q<{ id: string }>(
    `SELECT m.id FROM ludo_matches m
       JOIN game_auto_play a ON a.match_id = m.id AND a.user_id = m.turn_user_id AND a.enabled
      WHERE m.status = 'playing'
      LIMIT 20`
  );
  for (const row of ludo) {
    try {
      await ludoAutoPlay(row.id);
    } catch (error) {
      console.error('[auto-play] ludo failed', (error as Error).message);
    }
  }

  const jackaroo = await q<{ id: string }>(
    `SELECT m.id FROM jackaroo_matches m
       JOIN game_auto_play a ON a.match_id = m.id AND a.user_id = m.turn_user_id AND a.enabled
      WHERE m.status = 'playing'
      LIMIT 20`
  );
  for (const row of jackaroo) {
    try {
      await jackarooAutoPlay(row.id);
    } catch (error) {
      console.error('[auto-play] jackaroo failed', (error as Error).message);
    }
  }

  const carrom = await q<{ id: string }>(
    `SELECT m.id FROM game_matches m
       JOIN game_auto_play a ON a.match_id = m.id AND a.user_id = m.turn_user_id AND a.enabled
      WHERE m.status = 'playing'
      LIMIT 20`
  );
  for (const row of carrom) {
    try {
      await autoShoot(row.id);
    } catch (error) {
      console.error('[auto-play] carrom failed', (error as Error).message);
    }
  }
}

export function startSmartAutoLoop(): ReturnType<typeof setInterval> {
  let running = false;
  return setInterval(() => {
    if (running) return;
    running = true;
    void (async () => {
      try {
        await tick();
      } catch (error) {
        console.error('[auto-play] loop failed', (error as Error).message);
      } finally {
        running = false;
      }
    })();
  }, 1500);
}
