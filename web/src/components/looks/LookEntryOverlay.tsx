/**
 * «الدخولية» — full-screen entry animation (profile or room).
 *
 * Plays the equipped look as a real video when the item is a video, as an image
 * when it is an uploaded PNG/WebP, and as the built-in vector banner for design
 * items. It always removes itself: on `ended`, after the admin-set duration, or
 * immediately when the media fails to load, so an entry can never block the
 * room or the profile.
 */
import { useEffect, useRef, useState } from 'react';
import { assetUrl } from '../../lib/api';
import { EntryBanner, LookMedia, type CosmeticInfo } from '../Cosmetics';

export interface LookEntryInfo {
  name?: string;
  slug?: string | null;
  design: string | null;
  kind: string;
  imageUrl: string | null;
  videoUrl?: string | null;
  videoPosterUrl?: string | null;
  videoDurationSeconds?: number;
  videoLoop?: boolean;
  videoSound?: boolean;
}

export interface LookEntryData {
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  title?: string | null;
  level?: number;
  royalId?: string | null;
  vipTier?: number;
  entry: LookEntryInfo;
  /** Equipped entry effect (تأثيرات دخول المستخدم), drawn over the entry. */
  effect?: CosmeticInfo | null;
}

export function LookEntryOverlay({
  data,
  onDone,
  variant = 'room',
}: {
  data: LookEntryData;
  onDone: () => void;
  variant?: 'room' | 'profile';
}) {
  const entry = data.entry;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [mediaFailed, setMediaFailed] = useState(false);
  const hasVideo = Boolean(entry.videoUrl) && !mediaFailed;
  const duration = Number(entry.videoDurationSeconds ?? 0);

  // Hard cap: a slow or broken file never keeps the room waiting.
  useEffect(() => {
    const fallback = entry.videoUrl ? 6000 : 3800;
    const ms = duration > 0 ? duration * 1000 : fallback;
    const timer = setTimeout(onDone, ms + 700);
    return () => clearTimeout(timer);
    // A different entrant replaces the overlay and restarts its timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.userId, entry.slug, entry.videoUrl, duration]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (entry.videoSound) {
      video.muted = false;
      video.volume = 0.85;
      video.play().catch(() => {
        // Browsers block autoplay with sound: fall back to a silent play.
        video.muted = true;
        video.play().catch(() => setMediaFailed(true));
      });
    } else {
      video.play().catch(() => setMediaFailed(true));
    }
  }, [entry.videoSound, entry.videoUrl]);

  return (
    <div className={`look-entry is-${variant}`} role="status" aria-live="polite">
      <div className="look-entry-media">
        {hasVideo ? (
          <video
            ref={videoRef}
            src={assetUrl(entry.videoUrl!)}
            poster={entry.videoPosterUrl ? assetUrl(entry.videoPosterUrl) : undefined}
            autoPlay
            muted={!entry.videoSound}
            loop={Boolean(entry.videoLoop)}
            playsInline
            preload="auto"
            onEnded={entry.videoLoop ? undefined : onDone}
            onError={() => setMediaFailed(true)}
          />
        ) : entry.imageUrl ? (
          <img src={assetUrl(entry.imageUrl)} alt="" onError={onDone} />
        ) : (
          <EntryBanner
            cosmetic={{
              id: entry.slug ?? data.userId,
              // The rank entry draws its own name on the arch.
              name: entry.name,
              design: entry.design,
              kind: entry.kind,
              imageUrl: null,
              rarity: 'legendary',
            }}
            name={data.displayName}
            label={data.title}
          />
        )}
      </div>

      {data.effect ? (
        <div className="look-entry-effect" aria-hidden="true">
          <LookMedia cosmetic={data.effect} className="look-entry-effect-media" />
        </div>
      ) : null}

      <div className="look-entry-caption">
        <span className="look-entry-name">{data.displayName}</span>
        {data.title ? <span className="look-entry-title">{data.title}</span> : null}
        <div className="look-entry-meta">
          {data.royalId ? (
            <span dir="ltr" className="look-entry-chip">
              #{data.royalId}
            </span>
          ) : null}
          {data.level ? <span className="look-entry-chip">LV {data.level}</span> : null}
          {data.vipTier ? <span className="look-entry-chip is-vip">VIP {data.vipTier}</span> : null}
        </div>
        <span className="look-entry-item">{entry.name ?? ''}</span>
      </div>
    </div>
  );
}
