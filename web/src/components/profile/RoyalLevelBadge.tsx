/**
 * Badge of one royal level (1..50). Pure inline SVG, so every level owns a
 * distinct medallion without shipping 50 images: the ornament grows with the
 * tier band (dots → laurel → wings → wings + crown → crown + rays → emperor
 * crown), the level's own colour tints the ring and the number sits in the
 * middle. Same artwork at every size, from the levels list to the profile.
 */
import { useId } from 'react';

export function royalLevelBand(level: number): number {
  if (level >= 50) return 5;
  if (level >= 40) return 4;
  if (level >= 30) return 3;
  if (level >= 20) return 2;
  if (level >= 10) return 1;
  return 0;
}

const BAND_TINT = ['#9aa7bb', '#5ec8f2', '#8bb0fa', '#7cbcea', '#408bc0', '#4693b9'];

interface RoyalLevelBadgeProps {
  level: number;
  color?: string | null;
  size?: number;
  /** Draws the badge greyed out: the level is not reached yet. */
  locked?: boolean;
  className?: string;
}

export function RoyalLevelBadge({ level, color, size = 40, locked = false, className }: RoyalLevelBadgeProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const band = royalLevelBand(level);
  const tint = color || BAND_TINT[band];
  const gradId = `rlb-fill-${uid}`;
  const digits = String(level);

  return (
    <svg
      className={`royal-level-badge${locked ? ' is-locked' : ''} ${className ?? ''}`}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={`المستوى الملكي ${level}`}
      style={locked ? undefined : { filter: `drop-shadow(0 0 ${Math.max(3, size / 8)}px ${tint}66)` }}
    >
      <defs>
        <radialGradient id={gradId} cx="50%" cy="30%" r="75%">
          <stop offset="0%" stopColor={tint} stopOpacity="0.6" />
          <stop offset="60%" stopColor="#122838" />
          <stop offset="100%" stopColor="#050d12" />
        </radialGradient>
      </defs>

      {/* Rays: the highest bands glow like a sun. */}
      {band >= 4 ? (
        <g stroke={tint} strokeWidth="1.7" strokeLinecap="round" opacity="0.8">
          {Array.from({ length: 12 }, (_, index) => {
            const angle = (index * Math.PI) / 6;
            return (
              <line
                key={index}
                x1={32 + Math.cos(angle) * 26}
                y1={32 + Math.sin(angle) * 26}
                x2={32 + Math.cos(angle) * 31}
                y2={32 + Math.sin(angle) * 31}
              />
            );
          })}
        </g>
      ) : null}

      {/* Wings from level 20 up (inner ends sit behind the medallion). */}
      {band >= 2 ? (
        <g fill={tint} opacity="0.9">
          <path d="M8 34c-4-2-6-6-6-11 4 1 7 3 9 6 1 2 0 4-3 5Z" />
          <path d="M56 34c4-2 6-6 6-11-4 1-7 3-9 6-1 2 0 4 3 5Z" />
        </g>
      ) : null}

      <circle cx="32" cy="32" r="25" fill={`url(#${gradId})`} stroke={tint} strokeWidth="2.4" />
      <circle cx="32" cy="32" r="20.5" fill="rgba(3, 8, 12, 0.62)" stroke="#8abbd3" strokeWidth="0.9" opacity="0.85" />

      {/* Laurel: first band above the base. */}
      {band === 1 ? (
        <g stroke="#99bdd2" strokeWidth="1.5" strokeLinecap="round" fill="none" opacity="0.9">
          <path d="M15 44c-4-4-5-9-4-14" />
          <path d="M49 44c4-4 5-9 4-14" />
        </g>
      ) : null}

      {/* Dotted ring: base band. */}
      {band === 0 ? (
        <g fill="#8abbd3" opacity="0.7">
          {[0, 90, 180, 270].map((deg) => (
            <circle
              key={deg}
              cx={32 + Math.cos((deg * Math.PI) / 180) * 22}
              cy={32 + Math.sin((deg * Math.PI) / 180) * 22}
              r="1.5"
            />
          ))}
        </g>
      ) : null}

      <text
        x="32"
        y={band >= 3 ? 38 : 34}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={digits.length > 1 ? 17 : 20}
        fontWeight="900"
        fill="#ffffff"
        style={{ fontFamily: 'Segoe UI, system-ui, sans-serif' }}
      >
        {digits}
      </text>

      {/* Crown from level 30 up; the emperor level gets the tall one. */}
      {band >= 3 ? (
        <path
          d={
            band === 5
              ? 'M20 12 23 2l4 5 5-7 5 7 4-5 3 10Z'
              : 'M23 11 25.5 3l3.5 4 3-5 3 5 3.5-4L42 11Z'
          }
          fill="#8abbd3"
          stroke="#1f4560"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
      ) : null}

      {band === 5 ? (
        <g fill="#dae9f1">
          <circle cx="12" cy="16" r="1.8" />
          <circle cx="52" cy="16" r="1.8" />
          <circle cx="32" cy="56" r="1.8" />
        </g>
      ) : null}
    </svg>
  );
}
