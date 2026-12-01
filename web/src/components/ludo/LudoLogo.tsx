import { useId } from 'react';

/**
 * TON LUDO GOLD — the explosive 3D wordmark.
 *
 * Everything here is live vector + CSS animation: a gold burst behind the
 * letters, an extruded metallic wordmark, a shine that sweeps across it and
 * gold dust drifting around it. No image or video stands in for the motion.
 */
export function LudoLogo({ className = '' }: { className?: string }) {
  const raw = useId();
  const uid = raw.replace(/[^a-zA-Z0-9]/g, '');

  const rays = Array.from({ length: 18 }, (_, index) => index);
  const sparks = [
    [86, 58, 2.6], [140, 176, 1.9], [196, 40, 2.2], [250, 186, 1.6], [318, 32, 2.8],
    [372, 190, 2.1], [438, 46, 1.7], [492, 178, 2.5], [548, 62, 2], [590, 148, 1.6],
    [120, 118, 1.5], [210, 122, 2.4], [420, 116, 1.8], [520, 122, 2.2], [330, 196, 1.7],
    [70, 148, 2.1], [610, 96, 1.9], [270, 74, 1.4],
  ];

  return (
    <svg
      className={`ludo-logo ${className}`}
      viewBox="0 0 660 220"
      role="img"
      aria-label="TON LUDO GOLD"
    >
      <defs>
        <linearGradient id={`gold${uid}`} x1="0" y1="0" x2="0.25" y2="1">
          <stop offset="0%" stopColor="#fffbe6" />
          <stop offset="18%" stopColor="#ffe27a" />
          <stop offset="42%" stopColor="#f6c445" />
          <stop offset="62%" stopColor="#b9791a" />
          <stop offset="78%" stopColor="#ffd75e" />
          <stop offset="100%" stopColor="#8a5410" />
        </linearGradient>
        <linearGradient id={`edge${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffe9a8" />
          <stop offset="55%" stopColor="#a86c11" />
          <stop offset="100%" stopColor="#5d3a06" />
        </linearGradient>
        <linearGradient id={`shine${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="45%" stopColor="#ffffff" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`top${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
          <stop offset="60%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`burst${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffe9a8" stopOpacity="0.95" />
          <stop offset="38%" stopColor="#ffb733" stopOpacity="0.55" />
          <stop offset="72%" stopColor="#b45cff" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#3a0f5e" stopOpacity="0" />
        </radialGradient>
        <filter id={`glow${uid}`} x="-30%" y="-60%" width="160%" height="240%">
          <feGaussianBlur stdDeviation="6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <clipPath id={`word${uid}`}>
          <text x="330" y="132" textAnchor="middle" fontSize="66" fontWeight="900" letterSpacing="3.5">
            TON LUDO GOLD
          </text>
        </clipPath>
      </defs>

      {/* gold explosion behind the wordmark */}
      <g className="ludo-logo-rays" style={{ transformOrigin: '330px 120px' }}>
        <circle cx="330" cy="120" r="132" fill={`url(#burst${uid})`} />
        {rays.map((index) => {
          const angle = (360 / rays.length) * index;
          return (
            <rect
              key={index}
              className="ludo-logo-ray"
              x="328"
              y="4"
              width="4"
              height="70"
              rx="2"
              fill="#ffd166"
              opacity="0.55"
              style={{ animationDelay: `${(index % 6) * 0.22}s` }}
              transform={`rotate(${angle} 330 120)`}
            />
          );
        })}
      </g>

      {/* extruded 3D lettering */}
      {[8, 7, 6, 5, 4, 3, 2].map((depth) => (
        <text
          key={depth}
          x="330"
          y={132 + depth}
          textAnchor="middle"
          fontSize="66"
          fontWeight="900"
          letterSpacing="3.5"
          fill={`url(#edge${uid})`}
        >
          TON LUDO GOLD
        </text>
      ))}
      <text
        x="330"
        y="132"
        textAnchor="middle"
        fontSize="66"
        fontWeight="900"
        letterSpacing="3.5"
        fill={`url(#gold${uid})`}
        stroke="#fff4c6"
        strokeWidth="1.6"
        paintOrder="stroke"
        filter={`url(#glow${uid})`}
      >
        TON LUDO GOLD
      </text>
      <text
        x="330"
        y="132"
        textAnchor="middle"
        fontSize="66"
        fontWeight="900"
        letterSpacing="3.5"
        fill={`url(#top${uid})`}
        opacity="0.55"
      >
        TON LUDO GOLD
      </text>

      {/* light sweeping across the letters */}
      <g clipPath={`url(#word${uid})`}>
        <rect className="ludo-logo-shine" x="-160" y="60" width="120" height="90" fill={`url(#shine${uid})`} transform="skewX(-18)" />
      </g>

      {/* gold dust */}
      {sparks.map(([cx, cy, r], index) => (
        <circle
          key={index}
          className="ludo-logo-spark"
          cx={cx}
          cy={cy}
          r={r}
          fill="#ffe9a8"
          style={{ animationDelay: `${(index % 7) * 0.4}s` }}
        />
      ))}
    </svg>
  );
}
