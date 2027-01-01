import { useId } from 'react';

/**
 * «يلا فون» — the app's own wordmark for the games stage.
 *
 * The project ships no bitmap logo, so the name is drawn as live vector (gold
 * letters, a crown, the green YALLA PHONE ribbon) instead of borrowing another
 * game's logo or freezing a screenshot into the page.
 */
export function YallaPhoneLogo({ className = '' }: { className?: string }) {
  const raw = useId();
  const uid = raw.replace(/[^a-zA-Z0-9]/g, '');
  const font = "'Noto Kufi Arabic', 'Segoe UI', Tahoma, sans-serif";

  return (
    <svg className={`gh-logo ${className}`} viewBox="0 0 360 220" role="img" aria-label="يلا فون — YALLA PHONE">
      <defs>
        <linearGradient id={`lgGold${uid}`} x1="0" y1="0" x2="0.15" y2="1">
          <stop offset="0%" stopColor="#fffdf0" />
          <stop offset="24%" stopColor="#ffe66a" />
          <stop offset="52%" stopColor="#ffc21f" />
          <stop offset="76%" stopColor="#f29a06" />
          <stop offset="100%" stopColor="#b96b04" />
        </linearGradient>
        <linearGradient id={`lgEdge${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8a4a05" />
          <stop offset="100%" stopColor="#3f2103" />
        </linearGradient>
        <linearGradient id={`lgCrown${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff8d0" />
          <stop offset="45%" stopColor="#ffd447" />
          <stop offset="100%" stopColor="#b3760a" />
        </linearGradient>
        <linearGradient id={`lgRibbon${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1fa552" />
          <stop offset="100%" stopColor="#0a6a2f" />
        </linearGradient>
        <radialGradient id={`lgGlow${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#9dffc4" stopOpacity="0.55" />
          <stop offset="55%" stopColor="#37e07a" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#0e7a3c" stopOpacity="0" />
        </radialGradient>
        <filter id={`lgSoft${uid}`} x="-40%" y="-60%" width="180%" height="240%">
          <feGaussianBlur stdDeviation="7" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* green light behind the wordmark */}
      <ellipse cx="180" cy="112" rx="172" ry="98" fill={`url(#lgGlow${uid})`} />

      {/* crown */}
      <g transform="translate(180 34)">
        <path
          d="M-44 18 -30 -22 -12 -4 0 -30 12 -4 30 -22 44 18z"
          fill={`url(#lgCrown${uid})`}
          stroke="#7d4a05"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <rect x="-44" y="14" width="88" height="15" rx="6" fill={`url(#lgCrown${uid})`} stroke="#7d4a05" strokeWidth="3" />
        <circle cx="-30" cy="-24" r="5.5" fill="#7ff3a6" stroke="#0d6c2f" strokeWidth="2" />
        <circle cx="0" cy="-33" r="6" fill="#ff6b6b" stroke="#9c1f14" strokeWidth="2" />
        <circle cx="30" cy="-24" r="5.5" fill="#7fc4ff" stroke="#12457f" strokeWidth="2" />
      </g>

      {/* extruded wordmark */}
      <g fontFamily={font} fontWeight="900" textAnchor="middle" filter={`url(#lgSoft${uid})`}>
        {[10, 8, 6, 4, 2].map((dy) => (
          <text key={dy} x="180" y={128 + dy} fontSize="86" fill={`url(#lgEdge${uid})`}>
            يلا فون
          </text>
        ))}
        <text x="180" y="128" fontSize="86" fill={`url(#lgGold${uid})`} stroke="#8a4a05" strokeWidth="2.5" paintOrder="stroke">
          يلا فون
        </text>
        <text x="180" y="128" fontSize="86" fill="none" stroke="#fffbe0" strokeWidth="0.8" opacity="0.55">
          يلا فون
        </text>
      </g>

      {/* YALLA PHONE ribbon */}
      <g>
        <path
          d="M46 152h268l-16 17 16 17H46l16-17z"
          fill={`url(#lgRibbon${uid})`}
          stroke="#ffd447"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <text
          x="180"
          y="178"
          textAnchor="middle"
          fontFamily="'Segoe UI', system-ui, sans-serif"
          fontSize="21"
          fontWeight="800"
          letterSpacing="3"
          fill="#ffffff"
        >
          YALLA PHONE
        </text>
      </g>
    </svg>
  );
}
