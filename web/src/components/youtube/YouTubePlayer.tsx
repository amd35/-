import { useEffect, useRef, useState } from 'react';
import { Spinner } from '../../lib/ui';

/**
 * The official YouTube embedded player (IFrame Player API).
 *
 * Nothing is faked and nothing is downloaded: YouTube's own player is created inside
 * this box, so playback, ads, quality, captions and the "video unavailable" screen all
 * come from YouTube. The API script is loaded once per session and reused.
 */

interface PlayerLike {
  playVideo: () => void;
  pauseVideo: () => void;
  mute: () => void;
  unMute: () => void;
  setVolume: (value: number) => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  destroy: () => void;
}

interface PlayerCtor {
  new (element: HTMLElement, options: Record<string, unknown>): PlayerLike;
}

declare global {
  interface Window {
    YT?: { Player: PlayerCtor };
    onYouTubeIframeAPIReady?: () => void;
  }
}

const API_SRC = 'https://www.youtube.com/iframe_api';
let apiPromise: Promise<void> | null = null;

function loadApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      apiPromise = null;
      reject(new Error('youtube_api_timeout'));
    }, 15000);
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timer);
      previous?.();
      resolve();
    };
    const tag = document.createElement('script');
    tag.src = API_SRC;
    tag.async = true;
    tag.onerror = () => {
      window.clearTimeout(timer);
      apiPromise = null;
      reject(new Error('youtube_api_error'));
    };
    document.head.appendChild(tag);
  });
  return apiPromise;
}

/** The player's own error codes, said in plain Arabic. */
const ERROR_MESSAGES: Record<number, string> = {
  2: 'معرّف الفيديو غير صالح.',
  5: 'تعذّر تشغيل هذا الفيديو في المشغل.',
  100: 'الفيديو غير موجود أو تم حذفه من يوتيوب.',
  101: 'مالك الفيديو لا يسمح بتشغيله داخل تطبيقات أخرى.',
  150: 'مالك الفيديو لا يسمح بتشغيله داخل تطبيقات أخرى.',
};

const PLAYING = 1;

export function YouTubePlayer({
  videoId,
  onStart,
  onFail,
  sync,
  hideTransport,
  onProgress,
  onPlayingChange,
}: {
  videoId: string;
  /** Fires the first time the video really starts playing. */
  onStart?: () => void;
  onFail?: (message: string) => void;
  /**
   * «غرفة المشاهدة»: the room's own moment. Every change of `nonce` seeks the
   * player to `position` and plays or pauses it, so everybody watches together.
   */
  sync?: { position: number; playing: boolean; nonce: string | number } | null;
  /** The room's shared controls replace the player's own play/pause. */
  hideTransport?: boolean;
  /** Reports the real playback second once a second. */
  onProgress?: (seconds: number) => void;
  onPlayingChange?: (playing: boolean) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<PlayerLike | null>(null);
  const startRef = useRef(onStart);
  const failRef = useRef(onFail);
  const progressRef = useRef(onProgress);
  const playingRef = useRef(onPlayingChange);
  const syncRef = useRef(sync);
  startRef.current = onStart;
  failRef.current = onFail;
  progressRef.current = onProgress;
  playingRef.current = onPlayingChange;
  syncRef.current = sync;

  const [state, setState] = useState(-1);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [loading, setLoading] = useState(true);
  const canFullscreen = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);

  useEffect(() => {
    let cancelled = false;
    let created: PlayerLike | null = null;
    setLoading(true);
    setState(-1);
    setMuted(false);
    setVolume(100);

    loadApi()
      .then(() => {
        if (cancelled || !hostRef.current || !window.YT) return;
        created = new window.YT.Player(hostRef.current, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            rel: 0,
            playsinline: 1,
            modestbranding: 1,
            enablejsapi: 1,
          },
          events: {
            onReady: () => {
              if (cancelled) return;
              playerRef.current = created;
              setLoading(false);
              const target = syncRef.current;
              if (target) {
                try {
                  if (target.position > 0) created!.seekTo(target.position, true);
                  if (target.playing) created!.playVideo();
                  else created!.pauseVideo();
                } catch {
                  /* the player is not ready for a seek yet */
                }
              }
            },
            onStateChange: (event: { data: number }) => {
              if (cancelled) return;
              setState(event.data);
              if (event.data === PLAYING) startRef.current?.();
              playingRef.current?.(event.data === PLAYING);
            },
            onError: (event: { data: number }) => {
              if (cancelled) return;
              setLoading(false);
              failRef.current?.(ERROR_MESSAGES[event.data] ?? 'تعذّر تشغيل هذا الفيديو.');
            },
          },
        });
        playerRef.current = created;
      })
      .catch(() => {
        if (cancelled) return;
        setLoading(false);
        failRef.current?.('تعذّر تحميل مشغل يوتيوب. تحقق من اتصال الإنترنت ثم أعد المحاولة.');
      });

    return () => {
      cancelled = true;
      try {
        created?.destroy();
      } catch {
        /* the player is already gone */
      }
      playerRef.current = null;
    };
  }, [videoId]);

  const playing = state === PLAYING;

  // The room's moment wins: seek and play/pause whenever it changes.
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !sync) return;
    try {
      const current = player.getCurrentTime?.() ?? 0;
      if (Math.abs(current - sync.position) > 2) player.seekTo(sync.position, true);
      if (sync.playing) player.playVideo();
      else player.pauseVideo();
    } catch {
      /* the player is still loading; onReady applies the same moment */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sync?.nonce]);

  // Report the real playback second, so the room can follow the manager's player.
  useEffect(() => {
    if (!onProgress) return;
    const timer = window.setInterval(() => {
      const player = playerRef.current;
      if (!player) return;
      try {
        progressRef.current?.(player.getCurrentTime());
      } catch {
        /* ignore a player that is being replaced */
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [onProgress]);

  const togglePlay = () => {
    const player = playerRef.current;
    if (!player) return;
    if (playing) player.pauseVideo();
    else player.playVideo();
  };

  const toggleMute = () => {
    const player = playerRef.current;
    if (!player) return;
    if (muted) {
      player.unMute();
      setMuted(false);
    } else {
      player.mute();
      setMuted(true);
    }
  };

  const changeVolume = (value: number) => {
    setVolume(value);
    const player = playerRef.current;
    if (!player) return;
    player.setVolume(value);
    if (value > 0 && muted) {
      player.unMute();
      setMuted(false);
    }
  };

  const toggleFullscreen = () => {
    const element = frameRef.current;
    if (!element) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.();
      return;
    }
    void element.requestFullscreen?.().catch(() => undefined);
  };

  return (
    <div className="yt-stage">
      <div className="yt-frame" ref={frameRef}>
        <div className="yt-host" ref={hostRef} />
        {loading ? (
          <div className="yt-loading">
            <Spinner label="جارٍ تحميل المشغل" />
          </div>
        ) : null}
      </div>

      <div className="yt-controls">
        {hideTransport ? null : (
        <button type="button" className="yt-ctl" onClick={togglePlay} aria-label={playing ? 'إيقاف مؤقت' : 'تشغيل'}>
          {playing ? (
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <rect x="7" y="5" width="3.6" height="14" rx="1.2" fill="currentColor" />
              <rect x="13.4" y="5" width="3.6" height="14" rx="1.2" fill="currentColor" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M8 5.2v13.6L19 12z" fill="currentColor" />
            </svg>
          )}
          <span>{playing ? 'إيقاف مؤقت' : 'تشغيل'}</span>
        </button>
        )}

        <button type="button" className={`yt-ctl${muted ? ' off' : ''}`} onClick={toggleMute} aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
            <path d="M11 5 6.5 8.8H3v6.4h3.5L11 19z" />
            {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />}
          </svg>
          <span>{muted ? 'الصوت مكتوم' : 'الصوت'}</span>
        </button>

        <label className="yt-volume">
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={volume}
            onChange={(event) => changeVolume(Number(event.target.value))}
            aria-label="مستوى الصوت"
          />
        </label>

        {canFullscreen ? (
          <button type="button" className="yt-ctl" onClick={toggleFullscreen} aria-label="ملء الشاشة">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
            </svg>
            <span>ملء الشاشة</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
