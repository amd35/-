import { q } from './db';

/**
 * «مشاهدة يوتيوب» — the member's own watch history and favourites.
 *
 * Only the public video id and its title are stored; the video itself is played by
 * YouTube's own embedded player inside the app. Nothing is downloaded, proxied or
 * re-hosted, and no YouTube account is ever requested.
 */

/** A YouTube video id is always 11 characters from the URL-safe alphabet. */
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export interface YouTubeEntry {
  videoId: string;
  title: string | null;
  favorite: boolean;
  watchCount: number;
  watchedAt: string;
}

export interface YouTubeLibrary {
  history: YouTubeEntry[];
  favorites: YouTubeEntry[];
}

interface Row {
  video_id: string;
  title: string | null;
  favorite: boolean;
  watch_count: number;
  watched_at: Date | string;
}

function toEntry(row: Row): YouTubeEntry {
  return {
    videoId: row.video_id,
    title: row.title,
    favorite: row.favorite,
    watchCount: row.watch_count,
    watchedAt: new Date(row.watched_at).toISOString(),
  };
}

/**
 * Reads the video id out of every link shape YouTube hands out — youtube.com/watch?v=…,
 * youtu.be/…, /shorts/…, /embed/…, /live/… and music.youtube.com — and out of a bare id.
 * Returns null for anything else, so an invalid link is refused before it reaches the
 * player or the database.
 */
export function parseVideoId(input: unknown): string | null {
  const raw = String(input ?? '').trim();
  if (!raw || raw.length > 2048) return null;
  if (VIDEO_ID_RE.test(raw)) return raw;
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0] ?? '';
    return VIDEO_ID_RE.test(id) ? id : null;
  }
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
  const direct = url.searchParams.get('v') ?? '';
  if (VIDEO_ID_RE.test(direct)) return direct;
  const [first, second] = url.pathname.split('/').filter(Boolean);
  if (['embed', 'shorts', 'live', 'v'].includes(first ?? '') && VIDEO_ID_RE.test(second ?? '')) {
    return second;
  }
  return null;
}

/** Public thumbnail YouTube serves for every video (no download, just the poster). */
export function thumbnailFor(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}

type Lookup = { title: string | null; available: boolean | null };

/**
 * Asks YouTube's public oEmbed endpoint for the title. It also tells a deleted or
 * private video (400/401/403/404) apart from a network hiccup, which is what lets the
 * app show a clear message instead of a black player.
 */
async function lookupTitle(videoId: string): Promise<Lookup> {
  const target = `https://www.youtube.com/oembed?url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${videoId}`
  )}&format=json`;
  try {
    const res = await fetch(target, { signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const data = (await res.json()) as { title?: unknown };
      const title = typeof data.title === 'string' ? data.title.trim().slice(0, 200) : '';
      return { title: title || null, available: true };
    }
    // YouTube answers 400 for a video that does not exist (a malformed link never
    // reaches here — the id is validated first) and 401/403/404 for a private or
    // removed one. All of them mean "cannot be watched".
    if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) {
      return { title: null, available: false };
    }
    return { title: null, available: null };
  } catch {
    // Offline or blocked: unknown, not "deleted" — the embedded player decides.
    return { title: null, available: null };
  }
}

export async function listYouTubeLibrary(userId: string): Promise<YouTubeLibrary> {
  const rows = await q<Row>(
    `SELECT video_id, title, favorite, watch_count, watched_at
       FROM youtube_videos
      WHERE user_id = $1
      ORDER BY watched_at DESC
      LIMIT 100`,
    [userId]
  );
  const history = rows.map(toEntry);
  return { history, favorites: history.filter((entry) => entry.favorite) };
}

/**
 * Records one watch. A video YouTube reports as private or deleted is refused before
 * it is stored, so the history only ever holds videos that could actually play.
 */
export async function recordYouTubeWatch(
  userId: string,
  videoId: string
): Promise<{ available: boolean | null; entry: YouTubeEntry | null }> {
  const known = await q<{ title: string | null }>(
    `SELECT title FROM youtube_videos WHERE user_id = $1 AND video_id = $2`,
    [userId, videoId]
  );
  const existingTitle = known[0]?.title ?? null;
  const lookup: Lookup = existingTitle
    ? { title: existingTitle, available: true }
    : await lookupTitle(videoId);
  if (lookup.available === false) return { available: false, entry: null };

  const rows = await q<Row>(
    `INSERT INTO youtube_videos (user_id, video_id, title)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, video_id) DO UPDATE
        SET watch_count = youtube_videos.watch_count + 1,
            watched_at = now(),
            title = COALESCE(youtube_videos.title, EXCLUDED.title)
     RETURNING video_id, title, favorite, watch_count, watched_at`,
    [userId, videoId, lookup.title]
  );
  return { available: true, entry: toEntry(rows[0]) };
}

/** Adds or removes a favourite; a video can be favourited without watching it first. */
export async function setYouTubeFavorite(
  userId: string,
  videoId: string,
  favorite: boolean
): Promise<YouTubeEntry> {
  const known = await q<{ title: string | null }>(
    `SELECT title FROM youtube_videos WHERE user_id = $1 AND video_id = $2`,
    [userId, videoId]
  );
  const title = known.length ? known[0].title : (await lookupTitle(videoId)).title;
  const rows = await q<Row>(
    `INSERT INTO youtube_videos (user_id, video_id, title, favorite)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, video_id) DO UPDATE
        SET favorite = EXCLUDED.favorite,
            title = COALESCE(youtube_videos.title, EXCLUDED.title)
     RETURNING video_id, title, favorite, watch_count, watched_at`,
    [userId, videoId, title, favorite]
  );
  return toEntry(rows[0]);
}

/** Removes one video from the caller's own history and favourites. */
export async function removeYouTubeVideo(userId: string, videoId: string): Promise<boolean> {
  const rows = await q<{ video_id: string }>(
    `DELETE FROM youtube_videos WHERE user_id = $1 AND video_id = $2 RETURNING video_id`,
    [userId, videoId]
  );
  return rows.length > 0;
}
