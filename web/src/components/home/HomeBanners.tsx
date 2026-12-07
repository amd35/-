import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { assetUrl } from '../../lib/api';
import { visibleInterval } from '../../lib/timers';
import type { HomeBanner } from './types';

/** How long one banner stays before the rail moves on. */
const SLIDE_MS = 5200;

/**
 * «البانر الإعلاني»: the admin-published banner rail. Every slide comes from the
 * `home_banners` table, so the administration can change the artwork, the words
 * and the destination without an app update.
 */
export function HomeBanners({ banners }: { banners: HomeBanner[] }) {
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const count = banners.length;

  useEffect(() => {
    setIndex((current) => (current >= count ? 0 : current));
  }, [count]);

  useEffect(() => {
    if (count < 2) return;
    return visibleInterval(() => setIndex((current) => (current + 1) % count), SLIDE_MS);
  }, [count]);

  if (!count) return null;

  const open = (banner: HomeBanner) => {
    const link = (banner.linkUrl || '').trim();
    // In-app routes only: Android hands window.open / target="_blank" to the system chooser.
    if (link.startsWith('/')) navigate(link);
  };

  return (
    <div className="hp-banner">
      <div className="hp-banner-track" style={{ transform: `translateX(-${index * 100}%)` }}>
        {banners.map((banner) => {
          const art = assetUrl(banner.imageUrl);
          return (
            <button
              key={banner.id}
              type="button"
              className="hp-slide"
              onClick={() => open(banner)}
              aria-label={banner.title}
            >
              {art ? <img src={art} alt="" loading="lazy" decoding="async" /> : null}
              <span className="hp-slide-txt">
                {banner.badge ? <span className="hp-slide-badge">{banner.badge}</span> : null}
                <span className="hp-slide-title">{banner.title}</span>
                {banner.subtitle ? <span className="hp-slide-sub">{banner.subtitle}</span> : null}
              </span>
            </button>
          );
        })}
      </div>
      {count > 1 ? (
        <div className="hp-dots">
          {banners.map((banner, dot) => (
            <button
              key={banner.id}
              type="button"
              className={`hp-dot ${dot === index ? 'is-on' : ''}`}
              onClick={() => setIndex(dot)}
              aria-label={`إعلان ${dot + 1}`}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
