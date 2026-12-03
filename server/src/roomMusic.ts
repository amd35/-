import { one, q } from './db';
import type { RoomRow } from './rooms';

/**
 * The room's saved music library (الموسيقى المحفوظة).
 *
 * Every track a room plays is stored in `room_music_tracks`, so the list survives the
 * app being closed, a sign-out, a server restart and everyone leaving the room. Only the
 * library row is ever removed — the audio file in `/uploads` (or the remote URL) is never
 * touched. `(room_id, url)` is unique, so adding the same song again refreshes it instead
 * of duplicating it.
 */
export interface RoomMusicTrackRow {
  id: string;
  room_id: string;
  title: string;
  url: string;
  cover_url: string | null;
  duration_seconds: number;
  added_by: string | null;
  created_at: string;
}

export interface RoomMusicTrack {
  id: string;
  title: string;
  url: string;
  coverUrl: string | null;
  durationSeconds: number;
  addedBy: string | null;
  createdAt: string;
}

/** What the room plays right now, and where it stopped (restored on the next entry). */
export interface RoomMusicState {
  trackId: string | null;
  url: string | null;
  position: number;
  playing: boolean;
  updatedAt: string | null;
}

export function serializeTrack(row: RoomMusicTrackRow): RoomMusicTrack {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    coverUrl: row.cover_url,
    durationSeconds: Number(row.duration_seconds) || 0,
    addedBy: row.added_by,
    createdAt: row.created_at,
  };
}

export function musicState(room: RoomRow): RoomMusicState {
  return {
    trackId: room.music_track_id ?? null,
    url: room.music_url ?? null,
    position: Number(room.music_position_seconds) || 0,
    playing: Boolean(room.music_playing),
    updatedAt: room.music_updated_at ?? null,
  };
}

export async function listRoomMusic(roomId: string): Promise<RoomMusicTrack[]> {
  const rows = await q<RoomMusicTrackRow>(
    'SELECT * FROM room_music_tracks WHERE room_id = $1 ORDER BY created_at DESC',
    [roomId]
  );
  return rows.map(serializeTrack);
}

/** «track.mp3» → «track» — the title a song gets when the member only picked a file. */
export function titleFromUrl(url: string): string {
  try {
    const clean = url.split('?')[0].split('#')[0];
    const name = decodeURIComponent(clean.slice(clean.lastIndexOf('/') + 1));
    return name.replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 120) || 'أغنية';
  } catch {
    return 'أغنية';
  }
}

export interface RoomMusicInput {
  title?: string;
  url: string;
  coverUrl?: string | null;
  durationSeconds?: number;
}

/** Saves a song in the room library; the same URL never creates a second row. */
export async function saveRoomTrack(
  roomId: string,
  input: RoomMusicInput,
  addedBy: string
): Promise<RoomMusicTrack> {
  const provided = String(input.title || '').trim().slice(0, 120);
  const title = provided || titleFromUrl(input.url);
  const coverUrl = input.coverUrl ? String(input.coverUrl).trim().slice(0, 500) : null;
  const duration = Math.max(0, Math.min(24 * 3600, Math.round(Number(input.durationSeconds) || 0)));

  // A name the member typed wins; playing the same file again without a name keeps the
  // title the library already has instead of replacing it with the file name.
  const row = await one<RoomMusicTrackRow>(
    `INSERT INTO room_music_tracks (room_id, title, url, cover_url, duration_seconds, added_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (room_id, url) DO UPDATE SET
       title = CASE WHEN $7 THEN EXCLUDED.title ELSE room_music_tracks.title END,
       cover_url = COALESCE(EXCLUDED.cover_url, room_music_tracks.cover_url),
       duration_seconds = CASE WHEN EXCLUDED.duration_seconds > 0
                               THEN EXCLUDED.duration_seconds
                               ELSE room_music_tracks.duration_seconds END
     RETURNING *`,
    [roomId, title, input.url, coverUrl, duration, addedBy, Boolean(provided)]
  );
  return serializeTrack(row!);
}

/** Only http(s) files and this app's own uploads may enter a room library. */
export function isPlayableMusicUrl(url: string): boolean {
  return /^(https?:\/\/|\/uploads\/)/i.test(url);
}
