import type { CSSProperties } from 'react';

/**
 * The 3D beating heart. It is a real button: tapping it opens the explanation of
 * how the couple earns hearts (the requirement «عند الضغط على القلب تظهر التفاصيل»).
 */
/** Mixes a hex colour towards white (255) or black (0). */
function mix(hex: string, target: number, ratio: number): string {
  const raw = hex.replace('#', '');
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((char) => char + char)
          .join('')
      : raw;
  const value = Number.parseInt(full, 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  return `#${channels
    .map((channel) => Math.round(channel + (target - channel) * ratio).toString(16).padStart(2, '0'))
    .join('')}`;
}

export function LoveHeart({
  size = 132,
  onClick,
  className = '',
  label = 'كيف نجمع القلوب؟',
  color = '#ff2d75',
}: {
  size?: number;
  onClick?: () => void;
  className?: string;
  label?: string;
  /** The stage colour: every love level has its own heart tint. */
  color?: string;
}) {
  const style = {
    '--rl-size': `${size}px`,
    '--rl-c1': color,
    '--rl-c2': mix(color, 255, 0.42),
    '--rl-c3': mix(color, 0, 0.42),
  } as CSSProperties;
  return (
    <button
      type="button"
      className={`rl-heart-wrap ${className}`}
      style={style}
      onClick={onClick}
      aria-label={label}
    >
      <span className="rl-heart-gold" aria-hidden />
      <span className="rl-heart3d" aria-hidden>
        <span className="rl-heart-gloss" />
      </span>
      <span className="rl-spark" aria-hidden />
      <span className="rl-spark" aria-hidden />
      <span className="rl-spark" aria-hidden />
      <span className="rl-spark" aria-hidden />
    </button>
  );
}

/** Small inline heart used between the two avatars and in the chat chip. */
export function MiniHeart({ size = 26 }: { size?: number }) {
  return (
    <svg
      className="rl-heart-mini"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      focusable="false"
    >
      <defs>
        <linearGradient id="rl-mini-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffd75e" />
          <stop offset="45%" stopColor="#ff2d75" />
          <stop offset="100%" stopColor="#8a2be2" />
        </linearGradient>
      </defs>
      <path
        d="M12 21.1s-7.6-4.6-9.4-9.3C1.1 7.9 3.4 4.7 6.8 4.7c2 0 3.7 1.1 4.7 2.7 1-1.6 2.7-2.7 4.7-2.7 3.4 0 5.7 3.2 4.2 7.1C19.6 16.5 12 21.1 12 21.1z"
        fill="url(#rl-mini-grad)"
      />
    </svg>
  );
}
