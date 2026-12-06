import { useId } from 'react';

/**
 * «الدخوليات الملكية» — the VIP arrival scene every official rank and
 * permission owns: a gold arch over a red carpet, velvet-rope pillars, TON VIP
 * banners and a black limousine that glides in.
 *
 * One scene, twenty names. The rank name and its stars come from the catalog
 * row (`avatar_frames.name`, design `vip-<stars>`), so no video file has to be
 * downloaded and the same look stays razor sharp on every screen size.
 */
export function VipEntryScene({
  name,
  stars = 5,
  className = '',
}: {
  name: string;
  stars?: number;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const count = Math.min(5, Math.max(1, Math.round(stars) || 5));

  return (
    <div className={`vip-entry ${className}`.trim()} role="img" aria-label={name}>
      <svg className="vip-entry-art" viewBox="0 0 420 860" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs>
          <linearGradient id={`vg-gold-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fff6d0" />
            <stop offset="45%" stopColor="#ffcf40" />
            <stop offset="100%" stopColor="#8a5206" />
          </linearGradient>
          <linearGradient id={`vg-pillar-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fff2bf" />
            <stop offset="45%" stopColor="#e8b32c" />
            <stop offset="100%" stopColor="#5f3704" />
          </linearGradient>
          <linearGradient id={`vg-carpet-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7d0d18" />
            <stop offset="55%" stopColor="#b11422" />
            <stop offset="100%" stopColor="#4d060e" />
          </linearGradient>
          <linearGradient id={`vg-glass-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#a8dcff" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#141a28" stopOpacity="0.95" />
          </linearGradient>
          <linearGradient id={`vg-body-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3a3a44" />
            <stop offset="35%" stopColor="#141418" />
            <stop offset="100%" stopColor="#050507" />
          </linearGradient>
          <radialGradient id={`vg-glow-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#bfefff" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#bfefff" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* starburst behind the arch */}
        <g className="vip-entry-rays">
          {Array.from({ length: 16 }).map((_, index) => (
            <polygon
              key={index}
              points="210,150 202,0 218,0"
              fill="#ffd979"
              opacity={index % 2 ? 0.1 : 0.2}
              transform={`rotate(${index * 22.5} 210 150)`}
            />
          ))}
        </g>

        {/* gold bokeh lights */}
        <g className="vip-entry-bokeh" fill="#ffd479">
          {[
            [52, 214, 3.4],
            [368, 196, 3],
            [96, 300, 2.4],
            [330, 316, 2.6],
            [26, 420, 2.2],
            [396, 452, 2.4],
            [150, 196, 2],
            [268, 232, 2.2],
          ].map(([cx, cy, r], index) => (
            <circle key={index} cx={cx} cy={cy} r={r} opacity={0.75} style={{ animationDelay: `${index * 0.4}s` }} />
          ))}
        </g>

        {/* palm silhouettes */}
        <g fill="#0a0510">
          <path d="M34 700 L30 470 L36 470 L40 700 Z" />
          <path d="M32 486 C 2 470 -6 442 8 424 C 18 452 28 468 34 476 Z" />
          <path d="M34 482 C 24 448 40 424 60 422 C 46 446 40 466 36 478 Z" />
          <path d="M34 476 C 62 452 84 456 92 474 C 62 474 44 478 36 482 Z" />
          <path d="M386 700 L390 470 L384 470 L380 700 Z" />
          <path d="M388 486 C 418 470 426 442 412 424 C 402 452 392 468 386 476 Z" />
          <path d="M386 482 C 396 448 380 424 360 422 C 374 446 380 466 384 478 Z" />
          <path d="M386 476 C 358 452 336 456 328 474 C 358 474 376 478 384 482 Z" />
        </g>

        {/* floor + red carpet */}
        <path d="M0 470 L420 470 L420 860 L0 860 Z" fill="#08040d" />
        <path d="M0 470 L420 470 L420 500 L0 500 Z" fill="#1b0f1e" opacity="0.8" />
        <polygon points="104,860 316,860 252,486 168,486" fill={`url(#vg-carpet-${uid})`} />
        <polygon points="104,860 120,860 172,486 168,486" fill={`url(#vg-gold-${uid})`} opacity="0.65" />
        <polygon points="316,860 300,860 248,486 252,486" fill={`url(#vg-gold-${uid})`} opacity="0.65" />

        {/* pillars */}
        {[40, 350].map((x, index) => (
          <g key={index} className="vip-entry-pillar">
            <rect x={x} y={330} width={30} height={430} rx={5} fill={`url(#vg-pillar-${uid})`} />
            <rect x={x - 8} y={314} width={46} height={18} rx={4} fill={`url(#vg-gold-${uid})`} />
            <rect x={x - 10} y={744} width={50} height={18} rx={4} fill={`url(#vg-gold-${uid})`} />
            <rect x={x + 6} y={330} width={5} height={430} fill="#fff3c4" opacity="0.35" />
          </g>
        ))}

        {/* velvet ropes */}
        <path d="M62 344 Q 130 392 204 358" stroke="#8c1020" strokeWidth="7" fill="none" strokeLinecap="round" />
        <path d="M358 344 Q 290 392 216 358" stroke="#8c1020" strokeWidth="7" fill="none" strokeLinecap="round" />
        <path d="M62 352 Q 130 400 204 366" stroke="#d24a5b" strokeWidth="2" fill="none" opacity="0.55" />
        <path d="M358 352 Q 290 400 216 366" stroke="#d24a5b" strokeWidth="2" fill="none" opacity="0.55" />

        {/* arch */}
        <g className="vip-entry-arch">
          <path
            d="M58 330 C 58 138 362 138 362 330"
            stroke={`url(#vg-gold-${uid})`}
            strokeWidth="17"
            fill="none"
            strokeLinecap="round"
          />
          <path
            d="M58 330 C 58 138 362 138 362 330"
            stroke="#fff6d0"
            strokeWidth="3"
            fill="none"
            strokeLinecap="round"
            opacity="0.55"
          />
          <path d="M64 300 C 90 190 330 190 356 300" stroke="#8a5206" strokeWidth="2" fill="none" opacity="0.5" />
        </g>

        {/* TON VIP banners */}
        {[14, 366].map((x, index) => (
          <g key={index} className="vip-entry-banner" style={{ animationDelay: `${0.35 + index * 0.1}s` }}>
            <rect
              x={x}
              y={356}
              width={40}
              height={104}
              rx={6}
              fill="#08070b"
              stroke={`url(#vg-gold-${uid})`}
              strokeWidth="1.6"
            />
            <path d="M26 378 L24 370 L30 374 L34 367 L38 374 L44 370 L42 378 Z" transform={`translate(${x - 12} 0)`} fill="#ffcf40" />
            <text x={x + 20} y={412} textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#ffd75e" letterSpacing="0.6">
              TON
            </text>
            <text x={x + 20} y={426} textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#ffd75e" letterSpacing="0.6">
              VIP
            </text>
            <circle cx={x + 20} cy={444} r="4" fill="#ffcf40" opacity="0.8" />
          </g>
        ))}

        {/* limousine */}
        <g className="vip-entry-car">
          <ellipse cx="222" cy="648" rx="96" ry="12" fill="#000" opacity="0.55" />
          <circle cx="140" cy="614" r="26" fill={`url(#vg-glow-${uid})`} />
          <path
            d="M138 642 L142 612 Q 146 598 164 594 L 190 576 Q 200 568 216 568 L 244 568 Q 260 568 270 578 L 290 596 Q 304 602 306 618 L 308 642 Z"
            fill={`url(#vg-body-${uid})`}
            stroke="#4a4a55"
            strokeWidth="1.2"
          />
          <path d="M196 590 L210 574 L242 574 L258 590 Z" fill={`url(#vg-glass-${uid})`} opacity="0.9" />
          <path d="M262 590 L274 600 L262 600 Z" fill={`url(#vg-glass-${uid})`} opacity="0.6" />
          <rect x="150" y="618" width="150" height="2" fill={`url(#vg-gold-${uid})`} opacity="0.75" />
          <ellipse cx="141" cy="614" rx="6" ry="4.5" fill="#d8fbff" />
          <ellipse cx="305" cy="616" rx="5" ry="4" fill="#ff5a5a" opacity="0.9" />
          {[176, 268].map((cx) => (
            <g key={cx}>
              <circle cx={cx} cy={642} r={16} fill="#08080b" stroke="#33333c" strokeWidth="2" />
              <circle cx={cx} cy={642} r={7} fill={`url(#vg-gold-${uid})`} />
              <circle cx={cx} cy={642} r={2.4} fill="#2a2a30" />
            </g>
          ))}
        </g>
      </svg>

      <span className="vip-entry-shine" aria-hidden="true" />

      <div className="vip-entry-plate" dir="rtl">
        <svg className="vip-entry-crown" viewBox="0 0 60 40" aria-hidden="true">
          <path
            d="M12 30 L8 12 L21 21 L30 6 L39 21 L52 12 L48 30 Z"
            fill="#ffcf40"
            stroke="#8a5206"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <rect x="11" y="30" width="38" height="7" rx="2" fill="#f0b62c" stroke="#8a5206" strokeWidth="1" />
          <circle cx="8" cy="12" r="2.4" fill="#e11d48" />
          <circle cx="30" cy="6" r="3" fill="#e11d48" />
          <circle cx="52" cy="12" r="2.4" fill="#e11d48" />
        </svg>
        <span className="vip-entry-name">{name}</span>
        <span className="vip-entry-stars" aria-hidden="true">
          {Array.from({ length: count }).map((_, index) => (
            <i key={index} style={{ animationDelay: `${0.5 + index * 0.12}s` }}>
              ★
            </i>
          ))}
        </span>
      </div>
    </div>
  );
}
