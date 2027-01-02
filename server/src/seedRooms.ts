import { one, q } from './db';
import { broadcast } from './realtime';
import { roomMessageById } from './rooms';
import { seedReply } from './seedChat';

/**
 * «الغرف مليانة» — the seeded member accounts really sit in the rooms.
 *
 * `room_presence` is the room's real join ledger (the five-member strip and the eye
 * list read it), so a crowd is written there like any member walking in: every
 * active room keeps `SEED_ROOM_CROWD` (default 350) seeded members inside, and the
 * same accounts are written into `room_members` so the room lists show them too.
 * When a real member talks in a room, a seeded member answers with `seedReply()`.
 *
 * Nothing here touches money: a seeded account never sends a gift, never takes a
 * mic and never writes a ledger row.
 */

const SEED_LIKE = 'seed.%@yalaphone.app';
const CROWD = Number(process.env.SEED_ROOM_CROWD || 350);
const CROWD_MS = Number(process.env.SEED_ROOM_CROWD_MS || 120_000);
const REPLY_MS = Number(process.env.SEED_ROOM_REPLY_MS || 7_000);
const MAX_ROOMS = Number(process.env.SEED_ROOM_MAX || 12);

const firstName = (name: string | null): string => String(name || '').split(' ')[0] || '';

/** Tops one room up to the crowd size, writing real presence rows. */
async function fillRoom(roomId: string): Promise<number> {
  const current = await one<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM room_presence p
       JOIN users u ON u.id = p.user_id
      WHERE p.room_id = $1 AND p.left_at IS NULL AND u.email LIKE $2`,
    [roomId, SEED_LIKE]
  );
  const need = CROWD - Number(current?.n ?? 0);
  if (need <= 0) return 0;

  const added = await q<{ user_id: string }>(
    `INSERT INTO room_presence (room_id, user_id, joined_at)
     SELECT $1, u.id, now() - (random() * interval '40 minutes')
       FROM users u
      WHERE u.email LIKE $2 AND u.is_banned = false
        AND NOT EXISTS (
          SELECT 1 FROM room_presence p
           WHERE p.room_id = $1 AND p.user_id = u.id AND p.left_at IS NULL
        )
      ORDER BY random()
      LIMIT $3
     ON CONFLICT DO NOTHING
     RETURNING user_id`,
    [roomId, SEED_LIKE, need]
  );

  // Presence only: `room_members` is the capacity-limited membership list
  // (`roomCapacity` refuses a real member once it passes the room's limit), so the
  // crowd must never be written there — a seeded account would fill the room.
  return added.length;
}

/** Every active room keeps its crowd. */
export async function ensureRoomCrowds(): Promise<number> {
  const rooms = await q<{ id: string }>(
    'SELECT id FROM rooms WHERE is_active = true ORDER BY sort_order, created_at LIMIT $1',
    [MAX_ROOMS]
  );
  let filled = 0;
  for (const room of rooms) {
    try {
      filled += await fillRoom(room.id);
    } catch (error) {
      console.error('[members] room crowd failed', (error as Error).message);
    }
  }
  return filled;
}

interface PendingRoomLine {
  id: string;
  room_id: string;
  body: string;
  display_name: string | null;
}

/**
 * Answers the newest messages a real member wrote in a room with the crowd inside:
 * one seeded member replies to every message that no seeded member answered yet.
 */
async function replyInRooms(limit = 3): Promise<number> {
  const rows = await q<PendingRoomLine>(
    `SELECT rm.id, rm.room_id, rm.body, u.display_name
       FROM room_messages rm
       JOIN users u ON u.id = rm.user_id
      WHERE rm.created_at > now() - interval '10 minutes'
        AND COALESCE(u.email, '') NOT LIKE $1
        AND rm.type IS DISTINCT FROM 'join'
        AND NOT EXISTS (
          SELECT 1 FROM room_messages r2
            JOIN users u2 ON u2.id = r2.user_id
           WHERE r2.room_id = rm.room_id AND r2.created_at > rm.created_at
             AND u2.email LIKE $1
        )
      ORDER BY rm.created_at DESC
      LIMIT $2`,
    [SEED_LIKE, limit]
  );

  let answered = 0;
  for (const row of rows) {
    try {
      const speaker = await one<{ id: string; display_name: string | null }>(
        `SELECT u.id, u.display_name
           FROM room_presence p
           JOIN users u ON u.id = p.user_id
          WHERE p.room_id = $1 AND p.left_at IS NULL AND u.email LIKE $2
          ORDER BY random() LIMIT 1`,
        [row.room_id, SEED_LIKE]
      );
      if (!speaker) continue;

      const recent = await q<{ body: string }>(
        `SELECT rm.body
           FROM room_messages rm
           JOIN users u ON u.id = rm.user_id
          WHERE rm.room_id = $1 AND u.email LIKE $2
          ORDER BY rm.created_at DESC LIMIT 12`,
        [row.room_id, SEED_LIKE]
      );
      const body = seedReply(row.body, {
        name: firstName(row.display_name),
        recent: recent.map((line) => line.body),
      });
      const inserted = await q<{ id: string }>(
        'INSERT INTO room_messages (room_id, user_id, body) VALUES ($1, $2, $3) RETURNING id',
        [row.room_id, speaker.id, body]
      );
      const message = await roomMessageById(inserted[0].id);
      broadcast('room_message', { roomId: row.room_id, message });
      await q('UPDATE users SET last_seen_at = now() WHERE id = $1', [speaker.id]);
      answered += 1;
    } catch (error) {
      console.error('[members] room reply failed', (error as Error).message);
    }
  }
  return answered;
}

let replyTimer: NodeJS.Timeout | null = null;
let crowdTimer: NodeJS.Timeout | null = null;

/** Starts the room crowd + room chat loops once. `SEED_ACTIVITY=off` disables them. */
export function startSeedRoomLoop(): void {
  if (process.env.SEED_ACTIVITY === 'off') return;
  if (replyTimer) return;
  void ensureRoomCrowds().catch((error) =>
    console.error('[members] room crowd failed', (error as Error).message)
  );
  replyTimer = setInterval(() => void replyInRooms(), REPLY_MS);
  replyTimer.unref?.();
  crowdTimer = setInterval(() => void ensureRoomCrowds(), CROWD_MS);
  crowdTimer.unref?.();
  console.log(`[members] room crowd ${CROWD} members per room started`);
}

/** Used by the tests: answers the pending room messages right away. */
export async function seedRoomRepliesNow(): Promise<number> {
  return replyInRooms(6);
}

/** Kept so the tick can nudge the crowd without waiting for the slow timer. */
export async function seedRoomCrowdNow(): Promise<number> {
  return ensureRoomCrowds();
}
