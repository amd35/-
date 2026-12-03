import { one, q } from './db';
import { parseVideoId } from './youtube';

/**
 * «غرفة مشاهدة يوتيوب» — one video per room, watched together.
 *
 * The room's management picks the link; everybody inside the room sees the same
 * video at the same moment. The stored row is only the anchor: while it plays,
 * the position is `position_seconds` plus the time elapsed since `updated_at`,
 * so a member who reconnects (or walks in late) joins at the right second
 * instead of at the start.
 */

export interface RoomWatch {
  videoId: string | null;
  title: string | null;
  playing: boolean;
  /** Seconds from the start, already advanced while playing. */
  position: number;
  updatedAt: string;
  setBy: string | null;
  setByName: string | null;
}

interface Row {
  room_id: string;
  video_id: string | null;
  title: string | null;
  playing: boolean;
  position_seconds: number;
  set_by: string | null;
  updated_at: Date | string;
  set_by_name: string | null;
}

const SELECT = `
  SELECT w.room_id, w.video_id, w.title, w.playing, w.position_seconds, w.set_by, w.updated_at,
         u.display_name AS set_by_name
  FROM room_watch_state w
  LEFT JOIN users u ON u.id = w.set_by
`;

function livePosition(row: Row): number {
  const base = Math.max(0, Number(row.position_seconds) || 0);
  if (!row.playing) return base;
  const since = (Date.now() - new Date(row.updated_at).getTime()) / 1000;
  return Math.max(0, Math.round(base + (Number.isFinite(since) ? Math.max(0, since) : 0)));
}

function serialize(row: Row): RoomWatch {
  return {
    videoId: row.video_id,
    title: row.title,
    playing: Boolean(row.video_id) && row.playing,
    position: livePosition(row),
    updatedAt: new Date(row.updated_at).toISOString(),
    setBy: row.set_by,
    setByName: row.set_by_name,
  };
}

const EMPTY: RoomWatch = {
  videoId: null,
  title: null,
  playing: false,
  position: 0,
  updatedAt: new Date(0).toISOString(),
  setBy: null,
  setByName: null,
};

export async function getRoomWatch(roomId: string): Promise<RoomWatch> {
  const row = await one<Row>(`${SELECT} WHERE w.room_id = $1`, [roomId]);
  return row ? serialize(row) : EMPTY;
}

/** Thrown when the pasted link is not a YouTube video; the route turns it into a 400. */
export class InvalidVideoError extends Error {
  constructor() {
    super('invalid_video');
  }
}

/**
 * Sets (or clears, with an empty link) the room's video. Management only — the
 * route enforces that before calling here.
 */
export async function setRoomWatch(
  roomId: string,
  userId: string,
  input: { url?: unknown; title?: unknown }
): Promise<RoomWatch> {
  const raw = String(input.url ?? '').trim();
  if (!raw) {
    await q(
      `INSERT INTO room_watch_state (room_id, video_id, title, playing, position_seconds, set_by, updated_at)
       VALUES ($1, NULL, NULL, false, 0, $2, now())
       ON CONFLICT (room_id) DO UPDATE
         SET video_id = NULL, title = NULL, playing = false, position_seconds = 0,
             set_by = $2, updated_at = now()`,
      [roomId, userId]
    );
    return getRoomWatch(roomId);
  }
  const videoId = parseVideoId(raw);
  if (!videoId) throw new InvalidVideoError();
  const title = String(input.title ?? '').trim().slice(0, 200) || null;
  await q(
    `INSERT INTO room_watch_state (room_id, video_id, title, playing, position_seconds, set_by, updated_at)
     VALUES ($1, $2, $3, true, 0, $4, now())
     ON CONFLICT (room_id) DO UPDATE
       SET video_id = $2, title = $3, playing = true, position_seconds = 0,
           set_by = $4, updated_at = now()`,
    [roomId, videoId, title, userId]
  );
  return getRoomWatch(roomId);
}

/** Play / pause / seek, written by management only. */
export async function setRoomWatchState(
  roomId: string,
  input: { position?: unknown; playing?: unknown }
): Promise<RoomWatch> {
  const position = Math.max(0, Math.round(Number(input.position) || 0));
  const playing = input.playing === undefined ? null : Boolean(input.playing);
  await q(
    `INSERT INTO room_watch_state (room_id, playing, position_seconds, updated_at)
     VALUES ($1, COALESCE($3, false), $2, now())
     ON CONFLICT (room_id) DO UPDATE
       SET playing = COALESCE($3, room_watch_state.playing),
           position_seconds = $2,
           updated_at = now()`,
    [roomId, position, playing]
  );
  return getRoomWatch(roomId);
}
