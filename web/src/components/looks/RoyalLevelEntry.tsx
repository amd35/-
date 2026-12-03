import { useId } from 'react';

/**
 * «الدخولية الملكية» — the arrival scene of one royal level (1..50).
 *
 * Every level owns its own entry (`design = 'royal-<level>'`): the tint and the
 * crown grow with the level band (bronze → emerald → sapphire → violet → neon
 * pink → imperial gold), while the level number sits in the gold medallion.
 * One vector scene, fifty looks, nothing to download.
 */
const BANDS = [
  { from: 1, tint: '#f0a04b', deep: '#5c2c08', crown: 1, label: 'برونزي' },
  { from: 10, tint: '#35d07f', deep: '#073a24', crown: 2, label: 'زمردي' },
  { from: 20, tint: '#4aa3ff', deep: '#072a4d', crown: 3, label: 'ياقوتي' },
  { from: 30, tint: '#b06bff', deep: '#2a0a4d', crown: 4, label: 'بنفسجي' },
  { from: 40, tint: '#ff5fb0', deep: '#4d0726', crown: 5, label: 'نيون' },
  { from: 50, tint: '#ffd75e', deep: '#4a3204', crown: 6, label: 'إمبراطوري' },
];

export function royalEntryBand(level: number) {
  const value = Math.min(50, Math.max(1, Math.round(Number(level) || 1)));
  return [...BANDS].reverse().find((band) => value >= band.from) ?? BANDS[0];
}

export function RoyalLevelEntry({
  level,
  name,
  label,
  className = '',
}: {
  level: number;
  name: string;
  label?: string | null;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const value = Math.min(50, Math.max(1, Math.round(Number(level) || 1)));
  const band = royalEntryBand(value);
  const points = band.crown;

  return (
    <div
      className={`royal-entry ${className}`.trim()}
      style={{ ['--entry-tint' as string]: band.tint, ['--entry-deep' as string]: band.deep }}
      role="img"
      aria-label={`دخولية المستوى الملكي ${value}`}
    >
      <svg className="royal-entry-art" viewBox="0 0 420 860" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs>
          <linearGradient id={`re-gold-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fff6d0" />
            <stop offset="45%" stopColor="#ffcf40" />
            <stop offset="100%" stopColor="#8a5206" />
          </linearGradient>
          <linearGradient id={`re-tint-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={band.tint} stopOpacity="0.95" />
            <stop offset="100%" stopColor={band.deep} stopOpacity="0.95" />
          </linearGradient>
          <radialGradient id={`re-glow-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={band.tint} stopOpacity="0.85" />
            <stop offset="100%" stopColor={band.tint} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`re-carpet-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7d0d18" />
            <stop offset="100%" stopColor="#42050c" />
          </linearGradient>
        </defs>

        {/* rotating starburst behind the arch */}
        <g className="royal-entry-rays">
          {Array.from({ length: 18 }).map((_, index) => (
            <polygon
              key={index}
              points="210,300 203,0 217,0"
              fill={band.tint}
              opacity={index % 2 ? 0.1 : 0.22}
              transform={`rotate(${index * 20} 210 300)`}
            />
          ))}
        </g>

        <circle cx="210" cy="300" r="150" fill={`url(#re-glow-${uid})`} opacity="0.55" />

        {/* floor + royal carpet */}
        <path d="M0 520 L420 520 L420 860 L0 860 Z" fill="#07040c" />
        <polygon points="96,860 324,860 254,530 166,530" fill={`url(#re-carpet-${uid})`} />
        <polygon points="96,860 112,860 170,530 166,530" fill={`url(#re-gold-${uid})`} opacity="0.7" />
        <polygon points="324,860 308,860 250,530 254,530" fill={`url(#re-gold-${uid})`} opacity="0.7" />

        {/* pillars */}
        {[44, 344].map((x, index) => (
          <g key={index} className="royal-entry-pillar">
            <rect x={x} y={330} width={32} height={420} rx={6} fill={`url(#re-gold-${uid})`} />
            <rect x={x - 8} y={314} width={48} height={18} rx={4} fill={`url(#re-tint-${uid})`} />
            <rect x={x - 10} y={732} width={52} height={18} rx={4} fill={`url(#re-tint-${uid})`} />
            <rect x={x + 7} y={330} width={5} height={420} fill="#fff6d0" opacity="0.35" />
          </g>
        ))}

        {/* the royal arch of this level */}
        <g className="royal-entry-arch">
          <path
            d="M66 330 C 66 150 354 150 354 330"
            stroke={`url(#re-gold-${uid})`}
            strokeWidth="16"
            fill="none"
            strokeLinecap="round"
          />
          <path
            d="M66 330 C 66 150 354 150 354 330"
            stroke={band.tint}
            strokeWidth="4"
            fill="none"
            strokeLinecap="round"
            opacity="0.75"
          />
        </g>

        {/* crown that grows with the band */}
        <g className="royal-entry-crown" transform="translate(210 148)">
          <ellipse cx="0" cy="6" rx="64" ry="10" fill={band.tint} opacity="0.35" />
          <path
            d={`M-52 2 L-52 -18 L${-52 + 104 / (points + 1)} -40 L-26 -22 L0 -52 L26 -22 L${52 - 104 / (points + 1)} -40 L52 -18 L52 2 Z`}
            fill={`url(#re-gold-${uid})`}
            stroke="#8a5206"
            strokeWidth="1.4"
          />
          <rect x="-54" y="2" width="108" height="12" rx="4" fill={`url(#re-tint-${uid})`} />
          {Array.from({ length: points }).map((_, index) => {
            const step = 104 / (points + 1);
            return (
              <circle
                key={index}
                cx={-52 + step * (index + 1)}
                cy={8}
                r={3.2}
                fill={index % 2 ? '#fff6d0' : band.tint}
                className="royal-entry-gem"
                style={{ animationDelay: `${index * 0.18}s` }}
              />
            );
          })}
          {points >= 4 ? (
            <>
              <path d="M-52 0 C -86 -14 -98 -40 -92 -60 C -76 -46 -64 -30 -56 -12 Z" fill={band.tint} opacity="0.85" />
              <path d="M52 0 C 86 -14 98 -40 92 -60 C 76 -46 64 -30 56 -12 Z" fill={band.tint} opacity="0.85" />
            </>
          ) : null}
          {points >= 6 ? <circle cx="0" cy="-64" r="7" fill={band.tint} className="royal-entry-gem" /> : null}
        </g>

        {/* level medallion */}
        <g className="royal-entry-medal">
          <circle cx="210" cy="330" r="66" fill="#0b0612" stroke={`url(#re-gold-${uid})`} strokeWidth="6" />
          <circle cx="210" cy="330" r="55" fill="none" stroke={band.tint} strokeWidth="2" opacity="0.8" />
          <text
            x="210"
            y="322"
            textAnchor="middle"
            fontSize="17"
            fontWeight="800"
            fill="#ffd75e"
            letterSpacing="2"
          >
            LEVEL
          </text>
          <text x="210" y="366" textAnchor="middle" fontSize="46" fontWeight="900" fill="#ffffff">
            {value}
          </text>
        </g>

        {/* sparkles */}
        <g className="royal-entry-sparks" fill={band.tint}>
          {[
            [72, 250, 3],
            [350, 232, 2.6],
            [110, 430, 2.2],
            [318, 448, 2.4],
            [40, 560, 2],
            [382, 596, 2.2],
          ].map(([cx, cy, r], index) => (
            <circle key={index} cx={cx} cy={cy} r={r} style={{ animationDelay: `${index * 0.35}s` }} />
          ))}
        </g>
      </svg>

      <div className="royal-entry-plate" style={{ borderColor: band.tint }}>
        <span className="royal-entry-band">{band.label}</span>
        <b className="royal-entry-name">{name}</b>
        {label ? <span className="royal-entry-title">{label}</span> : null}
        <span className="royal-entry-level">المستوى الملكي {value}</span>
      </div>
      <span className="royal-entry-shine" />
    </div>
  );
}
