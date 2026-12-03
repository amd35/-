import { Router } from 'express';
import { requireAdmin } from '../auth';
import { q } from '../db';
import { asyncHandler } from '../utils';

/**
 * «إدارة الموسيقى» — every room's real saved music library (`room_music_tracks`)
 * and the track each stage is playing right now. Read-only: playing and deleting a
 * room's track stays with that room's management (`/rooms/:id/music`).
 */
const router = Router();

router.use(requireAdmin());

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const [rooms, tracks, totals] = await Promise.all([
      q<{
        id: string;
        name: string;
        owner_name: string | null;
        music_title: string | null;
        music_playing: boolean | null;
        track_count: number;
        last_added: string | null;
      }>(
        `SELECT r.id, r.name, u.display_name AS owner_name,
                (SELECT t2.title FROM room_music_tracks t2 WHERE t2.id = r.music_track_id) AS music_title,
                r.music_playing,
                count(t.id)::int AS track_count,
                max(t.created_at) AS last_added
           FROM rooms r
           LEFT JOIN users u ON u.id = COALESCE(r.owner_id, r.created_by)
           LEFT JOIN room_music_tracks t ON t.room_id = r.id
          GROUP BY r.id, u.display_name
          HAVING count(t.id) > 0 OR r.music_url IS NOT NULL
          ORDER BY count(t.id) DESC, max(t.created_at) DESC NULLS LAST
          LIMIT 200`
      ),
      q<{
        id: string;
        room_id: string;
        room_name: string;
        title: string;
        url: string;
        duration_seconds: number | null;
        added_by_name: string | null;
        created_at: string;
      }>(
        `SELECT t.id, t.room_id, r.name AS room_name, t.title, t.url,
                t.duration_seconds, u.display_name AS added_by_name, t.created_at
           FROM room_music_tracks t
           JOIN rooms r ON r.id = t.room_id
           LEFT JOIN users u ON u.id = t.added_by
          ORDER BY t.created_at DESC
          LIMIT 300`
      ),
      q<{ rooms: number; tracks: number }>(
        `SELECT count(DISTINCT room_id)::int AS rooms, count(*)::int AS tracks
           FROM room_music_tracks`
      ),
    ]);
    res.json({
      rooms,
      tracks,
      totals: totals[0] ?? { rooms: 0, tracks: 0 },
    });
  })
);

export default router;
