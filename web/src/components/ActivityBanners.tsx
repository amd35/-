import { useEffect, useState, type CSSProperties } from 'react';
import { assetUrl } from '../lib/api';
import { activityText, type ActivityItem } from '../lib/activities';
import { useI18n } from '../lib/i18n';
import { Icon } from '../lib/ui';
import ActivityModal from './ActivityModal';

/** Floating particles for the banner glow; fixed values keep the render stable. */
const PARTICLES = Array.from({ length: 11 }, (_, i) => ({
  x: (i * 37 + 11) % 100,
  y: (i * 53 + 7) % 100,
  duration: 5 + (i % 5) * 1.6,
  delay: (i % 7) * 0.55,
  size: 2 + (i % 3),
}));

function ActivityBanner({ activity, onOpen }: { activity: ActivityItem; onOpen: () => void }) {
  const { t, lang } = useI18n();
  const media = activity.media;
  const [index, setIndex] = useState(0);

  useEffect(() => {
    setIndex((current) => (current >= media.length ? 0 : current));
  }, [media.length]);

  useEffect(() => {
    if (media.length < 2) return;
    const every = Math.max(2000, activity.slideIntervalMs || 5000);
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      setIndex((current) => (current + 1) % media.length);
    }, every);
    return () => window.clearInterval(timer);
  }, [media.length, activity.slideIntervalMs]);

  const title = activityText(lang, activity.titleAr, activity.titleEn);
  const body = activityText(lang, activity.bodyAr, activity.bodyEn);

  return (
    <button
      type="button"
      className={`activity-banner speed-${activity.animationSpeed}`}
      onClick={onOpen}
      aria-label={title}
    >
      <span className="activity-banner-media" aria-hidden>
        {media.map((item, position) =>
          item.mediaType === 'video' ? (
            position === index ? (
              <video
                key={item.id}
                src={assetUrl(item.mediaUrl)}
                className="active"
                autoPlay
                muted
                loop
                playsInline
                preload="metadata"
              />
            ) : null
          ) : (
            <img
              key={item.id}
              src={assetUrl(item.mediaUrl)}
              className={position === index ? 'active' : ''}
              alt=""
              loading={position === 0 ? 'eager' : 'lazy'}
              decoding="async"
            />
          )
        )}
      </span>
      <span className="activity-banner-scrim" aria-hidden />
      <span className="activity-banner-shine" aria-hidden />
      <span className="activity-banner-particles" aria-hidden>
        {PARTICLES.map((particle, i) => (
          <span
            key={i}
            style={
              {
                '--x': particle.x,
                '--y': particle.y,
                '--d': particle.duration,
                '--delay': particle.delay,
                '--size': `${particle.size}px`,
              } as CSSProperties
            }
          />
        ))}
      </span>
      <span className="activity-banner-copy">
        <span className="activity-banner-kicker">
          <span className="activity-banner-pulse" aria-hidden /> {t('actLive')}
        </span>
        <strong>{title}</strong>
        {body ? <span className="activity-banner-sub">{body}</span> : null}
      </span>
      <span className="activity-banner-cta">
        {t('actViewRanking')} <Icon name="arrowLeft" size={13} />
      </span>
      {media.length > 1 ? (
        <span className="activity-banner-dots" aria-hidden>
          {media.map((item, position) => (
            <i key={item.id} className={position === index ? 'on' : ''} />
          ))}
        </span>
      ) : null}
    </button>
  );
}

/** The three interactive activity banners above the chat-rooms card. */
export default function ActivityBanners({ activities }: { activities: ActivityItem[] }) {
  const [open, setOpen] = useState<ActivityItem | null>(null);
  const visible = activities.filter((activity) => activity.isActive);
  if (!visible.length) return null;

  return (
    <>
      <section className="activity-banners">
        {visible.map((activity) => (
          <ActivityBanner key={activity.id} activity={activity} onOpen={() => setOpen(activity)} />
        ))}
      </section>
      {open ? <ActivityModal activity={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
