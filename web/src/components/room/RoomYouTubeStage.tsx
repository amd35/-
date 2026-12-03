import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../../lib/ui';
import { YouTubeIcon } from '../youtube/YouTubeIcon';
import { YouTubePlayer } from '../youtube/YouTubePlayer';

/**
 * «غرفة مشاهدة يوتيوب» — one video watched by the whole room.
 *
 * The owner / room management picks the link and controls play, pause and the
 * second; everybody inside the room sees the same video at the same moment, and
 * a member who reconnects joins at the room's current second instead of at the
 * start. Chat, gifts and the mics keep working while it plays.
 */
export interface RoomWatch {
  videoId: string | null;
  title: string | null;
  playing: boolean;
  position: number;
  updatedAt: string;
  setBy?: string | null;
  setByName?: string | null;
}

export function RoomYouTubeStage({
  watch,
  canControl,
  onPick,
  onSync,
  onClose,
}: {
  watch: RoomWatch;
  canControl: boolean;
  /** Opens the YouTube section to paste another link. */
  onPick: () => void;
  /** Writes the new moment for everybody (management only). */
  onSync: (position: number, playing: boolean) => void;
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [reported, setReported] = useState<number | null>(null);

  // The room's live moment: the stored second plus the time since it was written.
  const target = useMemo(() => {
    const base = Math.max(0, Number(watch.position) || 0);
    if (!watch.playing) return base;
    const since = (Date.now() - new Date(watch.updatedAt).getTime()) / 1000;
    return base + (Number.isFinite(since) ? Math.max(0, since) : 0);
  }, [watch.position, watch.playing, watch.updatedAt]);

  // Keep the manager's own player on the room's second, and let members resync
  // if their connection drifted (a phone that slept while the video played).
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    setNonce((value) => value + 1);
  }, [watch.updatedAt, watch.videoId]);

  useEffect(() => {
    if (canControl) return;
    const timer = window.setInterval(() => setNonce((value) => value + 1), 15000);
    return () => window.clearInterval(timer);
  }, [canControl]);

  const step = (seconds: number) => {
    const next = Math.max(0, Math.round((reported ?? target) + seconds));
    onSync(next, watch.playing);
  };

  return (
    <section className="room-yt-stage" aria-label="غرفة مشاهدة يوتيوب">
      <header className="room-yt-head">
        <YouTubeIcon size={18} />
        <span className="room-yt-title">{watch.title ?? 'فيديو يوتيوب'}</span>
        <span className="room-yt-live">مشاهدة جماعية</span>
        <button type="button" className="room-yt-btn" onClick={onPick}>
          {canControl ? 'تغيير' : 'المكتبة'}
        </button>
        <button type="button" className="room-yt-close" onClick={onClose} aria-label="إغلاق الفيديو">
          <Icon name="x" size={14} />
        </button>
      </header>

      {watch.videoId ? (
        <>
          <YouTubePlayer
            key={watch.videoId}
            videoId={watch.videoId}
            onFail={setError}
            hideTransport
            onProgress={canControl ? setReported : undefined}
            sync={{ position: Math.round(target), playing: watch.playing, nonce }}
          />
          <div className="room-yt-shared">
            <span className={`room-yt-state${watch.playing ? ' playing' : ''}`}>
              {watch.playing ? 'يُعرض الآن للجميع' : 'متوقف مؤقتاً'}
              {watch.setByName ? ` • ${watch.setByName}` : ''}
            </span>
            {canControl ? (
              <div className="room-yt-controls">
                <button type="button" onClick={() => step(-10)} aria-label="إرجاع 10 ثوانٍ">
                  <Icon name="arrowLeft" size={14} /> 10
                </button>
                <button
                  type="button"
                  className="main"
                  onClick={() => onSync(Math.round(reported ?? target), !watch.playing)}
                >
                  <Icon name={watch.playing ? 'x' : 'play'} size={14} />
                  {watch.playing ? 'إيقاف' : 'تشغيل'}
                </button>
                <button type="button" onClick={() => step(10)} aria-label="تقديم 10 ثوانٍ">
                  10 <Icon name="arrowRight" size={14} />
                </button>
              </div>
            ) : (
              <span className="room-yt-follow">المالك والأدمن يتحكمان بالمشاهدة</span>
            )}
          </div>
        </>
      ) : (
        <p className="room-yt-empty">لم يُختر فيديو بعد — الإدارة تضيف رابط يوتيوب ليبدأ الجميع المشاهدة.</p>
      )}
      {error ? <p className="room-yt-error">{error}</p> : null}
    </section>
  );
}
