import { one, q } from './db';

/**
 * «غرفة البليارد» — a real 1 ضد 1 table inside a room.
 *
 * The table geometry lives here and in `web/src/lib/billiards.ts`; both use the
 * same rack so the two players start from the identical layout. A shot is
 * simulated by the player whose turn it is (real ball physics) and the finished
 * layout is sent here: the server checks that it is that player's turn, keeps
 * the authoritative scores and pushes the new table to everyone in the room.
 */

export const TABLE_WIDTH = 1000;
export const TABLE_HEIGHT = 500;
export const BALL_RADIUS = 12;
/** The cue ball always has id 0; the 15 object balls are 1..15. */
export const CUE_ID = 0;

export interface BallState {
  id: number;
  x: number;
  y: number;
}

export interface MatchState {
  balls: BallState[];
  pocketed: number[];
  scores: { challenger: number; opponent: number };
}

export type MatchStatus = 'pending' | 'playing' | 'finished' | 'declined' | 'cancelled';

export interface BilliardsMatch {
  id: string;
  roomId: string;
  status: MatchStatus;
  challenger: { id: string; displayName: string; avatarUrl: string | null };
  opponent: { id: string; displayName: string; avatarUrl: string | null };
  turnUserId: string | null;
  state: MatchState;
  winnerId: string | null;
  createdAt: string;
  finishedAt: string | null;
}

interface MatchRow {
  id: string;
  room_id: string;
  challenger_id: string;
  opponent_id: string;
  status: MatchStatus;
  state: MatchState | null;
  turn_user_id: string | null;
  winner_id: string | null;
  created_at: Date | string;
  finished_at: Date | string | null;
  challenger_name: string | null;
  challenger_avatar: string | null;
  opponent_name: string | null;
  opponent_avatar: string | null;
}

/** A full rack: the cue ball on the head spot and a triangle of 15 numbered balls. */
export function newRack(): BallState[] {
  const balls: BallState[] = [{ id: CUE_ID, x: TABLE_WIDTH * 0.25, y: TABLE_HEIGHT / 2 }];
  const startX = TABLE_WIDTH * 0.66;
  const gap = BALL_RADIUS * 2 + 0.6;
  const order = [1, 9, 2, 10, 8, 3, 11, 7, 14, 4, 5, 13, 15, 6, 12];
  let index = 0;
  for (let column = 0; column < 5; column += 1) {
    for (let row = 0; row <= column; row += 1) {
      balls.push({
        id: order[index],
        x: startX + column * gap * 0.87,
        y: TABLE_HEIGHT / 2 + (row - column / 2) * gap,
      });
      index += 1;
    }
  }
  return balls;
}

export function freshState(): MatchState {
  return { balls: newRack(), pocketed: [], scores: { challenger: 0, opponent: 0 } };
}

const SELECT = `
  SELECT m.*,
         c.display_name AS challenger_name, c.avatar_url AS challenger_avatar,
         o.display_name AS opponent_name, o.avatar_url AS opponent_avatar
  FROM billiards_matches m
  JOIN users c ON c.id = m.challenger_id
  JOIN users o ON o.id = m.opponent_id
`;

function serialize(row: MatchRow): BilliardsMatch {
  return {
    id: row.id,
    roomId: row.room_id,
    status: row.status,
    challenger: {
      id: row.challenger_id,
      displayName: row.challenger_name || '',
      avatarUrl: row.challenger_avatar,
    },
    opponent: {
      id: row.opponent_id,
      displayName: row.opponent_name || '',
      avatarUrl: row.opponent_avatar,
    },
    turnUserId: row.turn_user_id,
    state: row.state && Array.isArray(row.state.balls) ? row.state : freshState(),
    winnerId: row.winner_id,
    createdAt: new Date(row.created_at).toISOString(),
    finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null,
  };
}

/** The table on the stage right now (pending invite or a live round). */
export async function currentBilliardsMatch(roomId: string): Promise<BilliardsMatch | null> {
  const row = await one<MatchRow>(
    `${SELECT} WHERE m.room_id = $1 AND m.status IN ('pending', 'playing') ORDER BY m.created_at DESC LIMIT 1`,
    [roomId]
  );
  return row ? serialize(row) : null;
}

export async function billiardsHistory(roomId: string, limit = 10): Promise<BilliardsMatch[]> {
  const rows = await q<MatchRow>(
    `${SELECT} WHERE m.room_id = $1 AND m.status = 'finished' ORDER BY m.finished_at DESC NULLS LAST LIMIT $2`,
    [roomId, limit]
  );
  return rows.map(serialize);
}

export async function challengeBilliards(
  roomId: string,
  challengerId: string,
  opponentId: string
): Promise<BilliardsMatch> {
  if (!opponentId || opponentId === challengerId) {
    throw new Error('invalid_opponent');
  }
  const seated = await one(
    `SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2
     UNION ALL SELECT 1 FROM rooms WHERE id = $1 AND owner_id = $2`,
    [roomId, opponentId]
  );
  if (!seated) throw new Error('opponent_not_in_room');
  const live = await one(`SELECT 1 FROM billiards_matches WHERE room_id = $1 AND status IN ('pending','playing')`, [
    roomId,
  ]);
  if (live) throw new Error('match_in_progress');
  const created = await one<{ id: string }>(
    `INSERT INTO billiards_matches (room_id, challenger_id, opponent_id, status, state, turn_user_id)
     VALUES ($1, $2, $3, 'pending', $4, $2) RETURNING id`,
    [roomId, challengerId, opponentId, JSON.stringify(freshState())]
  );
  const row = await one<MatchRow>(`${SELECT} WHERE m.id = $1`, [created!.id]);
  return serialize(row!);
}

export async function respondBilliards(
  matchId: string,
  userId: string,
  accept: boolean
): Promise<BilliardsMatch> {
  const row = await one<MatchRow>(`${SELECT} WHERE m.id = $1`, [matchId]);
  if (!row) throw new Error('match_not_found');
  if (row.status !== 'pending') throw new Error('match_not_pending');
  if (row.opponent_id !== userId) throw new Error('not_your_invite');
  await q(
    `UPDATE billiards_matches
     SET status = $2, state = CASE WHEN $2 = 'playing' THEN $3::jsonb ELSE state END,
         turn_user_id = CASE WHEN $2 = 'playing' THEN challenger_id ELSE NULL END,
         finished_at = CASE WHEN $2 = 'declined' THEN now() ELSE NULL END
     WHERE id = $1`,
    [matchId, accept ? 'playing' : 'declined', JSON.stringify(freshState())]
  );
  return serialize((await one<MatchRow>(`${SELECT} WHERE m.id = $1`, [matchId]))!);
}

/** Sanity limits so a broken client can never store an impossible table. */
function cleanState(input: unknown): MatchState {
  const raw = (input ?? {}) as Partial<MatchState>;
  const balls = Array.isArray(raw.balls) ? raw.balls : [];
  const seen = new Set<number>();
  const clean: BallState[] = [];
  for (const ball of balls) {
    const id = Number((ball as BallState)?.id);
    if (!Number.isInteger(id) || id < 0 || id > 15 || seen.has(id)) continue;
    seen.add(id);
    clean.push({
      id,
      x: Math.max(0, Math.min(TABLE_WIDTH, Number((ball as BallState).x) || 0)),
      y: Math.max(0, Math.min(TABLE_HEIGHT, Number((ball as BallState).y) || 0)),
    });
  }
  const pocketed = Array.isArray(raw.pocketed)
    ? raw.pocketed.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0 && id <= 15)
    : [];
  const scores = raw.scores ?? { challenger: 0, opponent: 0 };
  return {
    balls: clean,
    pocketed: [...new Set(pocketed)],
    scores: {
      challenger: Math.max(0, Math.round(Number(scores.challenger) || 0)),
      opponent: Math.max(0, Math.round(Number(scores.opponent) || 0)),
    },
  };
}

export async function shotBilliards(
  matchId: string,
  userId: string,
  payload: { state?: unknown; turnUserId?: unknown; winnerId?: unknown }
): Promise<BilliardsMatch> {
  const row = await one<MatchRow>(`${SELECT} WHERE m.id = $1`, [matchId]);
  if (!row) throw new Error('match_not_found');
  if (row.status !== 'playing') throw new Error('match_not_playing');
  if (row.turn_user_id !== userId) throw new Error('not_your_turn');
  const state = cleanState(payload.state);
  // Nobody but the two seated players can win a table.
  const winnerId =
    payload.winnerId === row.challenger_id || payload.winnerId === row.opponent_id
      ? String(payload.winnerId)
      : null;
  const turnUserId =
    payload.turnUserId === row.challenger_id || payload.turnUserId === row.opponent_id
      ? String(payload.turnUserId)
      : userId === row.challenger_id
        ? row.opponent_id
        : row.challenger_id;
  await q(
    `UPDATE billiards_matches
     SET state = $2::jsonb, turn_user_id = $3, winner_id = $4,
         status = CASE WHEN $4::uuid IS NULL THEN 'playing' ELSE 'finished' END,
         finished_at = CASE WHEN $4::uuid IS NULL THEN NULL ELSE now() END
     WHERE id = $1`,
    [matchId, JSON.stringify(state), turnUserId, winnerId]
  );
  return serialize((await one<MatchRow>(`${SELECT} WHERE m.id = $1`, [matchId]))!);
}

export async function rematchBilliards(matchId: string, userId: string): Promise<BilliardsMatch> {
  const row = await one<MatchRow>(`${SELECT} WHERE m.id = $1`, [matchId]);
  if (!row) throw new Error('match_not_found');
  if (row.challenger_id !== userId && row.opponent_id !== userId) throw new Error('not_a_player');
  if (row.status === 'pending') throw new Error('match_not_finished');
  // The loser breaks next: the turn goes to whoever did not start the last frame.
  const starter = row.turn_user_id === row.challenger_id ? row.opponent_id : row.challenger_id;
  await q(
    `UPDATE billiards_matches
     SET status = 'playing', state = $2::jsonb, turn_user_id = $3, winner_id = NULL, finished_at = NULL
     WHERE id = $1`,
    [matchId, JSON.stringify(freshState()), starter]
  );
  return serialize((await one<MatchRow>(`${SELECT} WHERE m.id = $1`, [matchId]))!);
}

export async function cancelBilliards(matchId: string, userId: string): Promise<BilliardsMatch | null> {
  const row = await one<MatchRow>(`${SELECT} WHERE m.id = $1`, [matchId]);
  if (!row) throw new Error('match_not_found');
  if (row.challenger_id !== userId && row.opponent_id !== userId) throw new Error('not_a_player');
  if (row.status !== 'pending' && row.status !== 'playing') return serialize(row);
  const winnerId =
    row.status === 'playing' ? (row.challenger_id === userId ? row.opponent_id : row.challenger_id) : null;
  await q(
    `UPDATE billiards_matches
     SET status = CASE WHEN $2::uuid IS NULL THEN 'cancelled' ELSE 'finished' END,
         winner_id = $2, finished_at = now()
     WHERE id = $1`,
    [matchId, winnerId]
  );
  return serialize((await one<MatchRow>(`${SELECT} WHERE m.id = $1`, [matchId]))!);
}
