import { useEffect, useMemo, useRef, useState } from 'react';
import { formatCoinsCompact } from '../../lib/ui';

/**
 * «لحظة نجاح الشحن» — the ICE TOPUP celebration.
 *
 * A frozen scene with a crystal box that opens, gems that fly out and a counter that
 * rises to the amount actually credited. The tier follows the admin's thresholds:
 * small (a quick sparkle), medium (floating crystals), large (the animated ice box),
 * epic (the full crystal ceremony). It never blocks the app: a skip button and a
 * self-dismiss timer are always there, and `prefers-reduced-motion` renders it still.
 */
export type CelebrationTier = 'small' | 'medium' | 'large' | 'epic';

export function celebrationTier(
  diamonds: number,
  thresholds: { medium: number; large: number; epic: number }
): CelebrationTier {
  if (diamonds >= thresholds.epic) return 'epic';
  if (diamonds >= thresholds.large) return 'large';
  if (diamonds >= thresholds.medium) return 'medium';
  return 'small';
}

const TIER_LABEL: Record<CelebrationTier, string> = {
  small: 'وميض بلوري',
  medium: 'بلورات متطايرة',
  large: 'صندوق جليدي متحرك',
  epic: 'احتفال كريستالي فاخر',
};

function chime(): void {
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    const now = ctx.currentTime;
    [660, 880, 1180].forEach((frequency, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, now + index * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.18, now + index * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.12 + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + index * 0.12);
      osc.stop(now + index * 0.12 + 0.55);
    });
    window.setTimeout(() => void ctx.close().catch(() => undefined), 1400);
  } catch {
    // A browser that refuses audio simply stays silent.
  }
}

export function CelebrationOverlay({
  diamonds,
  name,
  tier,
  sound = true,
  vibration = true,
  onDone,
}: {
  diamonds: number;
  name: string;
  tier: CelebrationTier;
  sound?: boolean;
  vibration?: boolean;
  onDone: () => void;
}) {
  const [shown, setShown] = useState(0);
  const done = useRef(false);

  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone();
  };

  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setShown(diamonds);
      return;
    }
    const start = performance.now();
    const duration = 1200;
    let frame = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      setShown(Math.round(diamonds * progress));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [diamonds]);

  useEffect(() => {
    if (sound) chime();
    if (vibration && typeof navigator.vibrate === 'function') navigator.vibrate([0, 40, 60, 40]);
    const timer = window.setTimeout(finish, 5000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const gems = useMemo(
    () =>
      Array.from({ length: tier === 'epic' ? 26 : tier === 'large' ? 18 : tier === 'medium' ? 12 : 7 }, (_, index) => {
        const angle = (Math.PI * 2 * index) / 14 + Math.random();
        const distance = 70 + Math.random() * (tier === 'epic' ? 170 : 100);
        return {
          dx: `${Math.cos(angle) * distance}px`,
          dy: `${Math.sin(angle) * distance}px`,
          delay: `${0.7 + Math.random() * 0.5}s`,
          size: 7 + Math.random() * 9,
        };
      }),
    [tier]
  );

  return (
    <div className={`tp-celebrate tier-${tier}`} role="dialog" aria-live="polite">
      <button type="button" className="tp-celeb-skip" onClick={finish}>
        تخطي
      </button>
      <div className="tp-celeb-inner">
        <div className="tp-celeb-box" aria-hidden="true">
          {gems.map((gem, index) => (
            <span
              key={index}
              className="tp-gem"
              style={{
                ['--dx' as string]: gem.dx,
                ['--dy' as string]: gem.dy,
                animationDelay: gem.delay,
                width: gem.size,
                height: gem.size,
              }}
            />
          ))}
        </div>
        <span className="tp-celeb-tier">{TIER_LABEL[tier]}</span>
        <span className="tp-celeb-count">+{formatCoinsCompact(shown)} 💎</span>
        <span className="tp-celeb-title">مبروك! وصلت جواهرك بنجاح</span>
        <span className="tp-celeb-name">{name}</span>
      </div>
    </div>
  );
}
