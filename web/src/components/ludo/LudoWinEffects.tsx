import type { LudoArt } from '../../lib/ludoTypes';

/**
 * Victory celebration: a golden explosion, fireworks and gold dust behind the
 * result card. The look follows the player's equipped «تأثير الفوز» cosmetic,
 * and every piece of it is CSS animation — no images or video.
 */
export function LudoWinEffects({ art }: { art?: LudoArt }) {
  const style = art?.style ?? 'gold';
  const glow = art?.glow ?? '#ffd166';
  const light = art?.light ?? '#ffe9a8';

  return (
    <div
      className={`ludo-win-fx variant-${style}`}
      aria-hidden="true"
      style={{ ['--fx-glow' as string]: glow, ['--fx-light' as string]: light }}
    >
      <span className="ludo-win-burst" />
      <span className="ludo-win-ring" />
      <span className="ludo-win-beam" />
      {[0, 1, 2].map((group) => (
        <span key={group} className={`ludo-win-firework fw-${group}`}>
          {Array.from({ length: 14 }, (_, index) => {
            const angle = ((Math.PI * 2) / 14) * index;
            const distance = 46 + (index % 4) * 12;
            return (
              <i
                key={index}
                style={{
                  ['--dx' as string]: `${Math.cos(angle) * distance}px`,
                  ['--dy' as string]: `${Math.sin(angle) * distance}px`,
                  ['--delay' as string]: `${group * 0.42 + (index % 5) * 0.04}s`,
                }}
              />
            );
          })}
        </span>
      ))}
      {Array.from({ length: 26 }, (_, index) => {
        const left = (index * 37) % 100;
        const delay = (index % 9) * 0.18;
        const size = 3 + (index % 4);
        return (
          <span
            key={index}
            className="ludo-win-dust"
            style={{
              left: `${left}%`,
              width: `${size}px`,
              height: `${size}px`,
              ['--delay' as string]: `${delay}s`,
            }}
          />
        );
      })}
    </div>
  );
}
