import { useEffect, useMemo } from 'react';
import { formatCoinsCompact } from '../../lib/ui';

/**
 * «مؤثر الكريستال» — the ICE TOPUP success effect.
 *
 * A real, pure-CSS/DOM effect (no images, no video): crystal shards burst out of
 * the card while diamonds fly away from the centre. Its size follows the amount:
 * a small top-up gets a modest sparkle, a large one fills the screen. It always
 * removes itself, and it respects `prefers-reduced-motion` (see `topup.css`).
 */
export type BurstTier = 'small' | 'medium' | 'large';

export function burstTier(diamonds: number): BurstTier {
  if (diamonds >= 50_000) return 'large';
  if (diamonds >= 5_000) return 'medium';
  return 'small';
}

export function CrystalBurst({
  diamonds,
  onDone,
}: {
  diamonds: number;
  onDone: () => void;
}) {
  const tier = burstTier(diamonds);
  const gems = tier === 'large' ? 26 : tier === 'medium' ? 16 : 9;
  const shards = tier === 'large' ? 18 : tier === 'medium' ? 12 : 7;

  useEffect(() => {
    const timer = window.setTimeout(onDone, 3000);
    return () => window.clearTimeout(timer);
  }, [onDone]);

  const pieces = useMemo(
    () =>
      Array.from({ length: gems }, (_, index) => {
        const angle = (Math.PI * 2 * index) / gems + Math.random() * 0.4;
        const distance = 90 + Math.random() * (tier === 'large' ? 170 : 110);
        return {
          dx: `${Math.cos(angle) * distance}px`,
          dy: `${Math.sin(angle) * distance}px`,
          delay: `${Math.random() * 0.35}s`,
          size: 8 + Math.random() * 8,
        };
      }),
    [gems, tier]
  );

  return (
    <div className="tp-burst" role="status" aria-live="polite">
      <span className="tp-shard" aria-hidden="true">
        {Array.from({ length: shards }, (_, index) => (
          <i
            key={index}
            style={{
              ['--rot' as string]: `${(360 / shards) * index}deg`,
              animationDelay: `${Math.random() * 0.3}s`,
            }}
          />
        ))}
      </span>
      <div className="tp-burst-card">
        {pieces.map((piece, index) => (
          <span
            key={index}
            className="tp-gem"
            aria-hidden="true"
            style={{
              ['--dx' as string]: piece.dx,
              ['--dy' as string]: piece.dy,
              animationDelay: piece.delay,
              width: piece.size,
              height: piece.size,
            }}
          />
        ))}
        <b>+{formatCoinsCompact(diamonds)}</b>
        <span>وصلت جواهرك إلى محفظتك ❄️</span>
      </div>
    </div>
  );
}
