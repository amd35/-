import { useState } from 'react';
import { Icon } from '../../lib/ui';
import { YouTubeIcon } from '../youtube/YouTubeIcon';
import { YouTubePlayer } from '../youtube/YouTubePlayer';

/**
 * «يوتيوب فوق المايكات» — the video the member is watching, sitting on the stage
 * right above the mic seats, so they can stay on the mic while it plays.
 *
 * It is the member's own screen (the link they pasted); the room's voice, music and
 * calls keep running behind it.
 */
export function RoomYouTubeStage({
  video,
  onChange,
  onClose,
}: {
  video: { videoId: string; title: string | null };
  /** Opens the YouTube section again to paste another link or pick from the history. */
  onChange: () => void;
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);

  return (
    <section className="room-yt-stage" aria-label="فيديو يوتيوب">
      <header className="room-yt-head">
        <YouTubeIcon size={18} />
        <span className="room-yt-title">{video.title ?? 'فيديو يوتيوب'}</span>
        <button type="button" className="room-yt-btn" onClick={onChange}>
          تغيير
        </button>
        <button type="button" className="room-yt-close" onClick={onClose} aria-label="إغلاق الفيديو">
          <Icon name="x" size={14} />
        </button>
      </header>
      <YouTubePlayer videoId={video.videoId} onFail={setError} />
      {error ? <p className="room-yt-error">{error}</p> : null}
    </section>
  );
}
