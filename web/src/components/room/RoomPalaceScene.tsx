import { useId } from 'react';

/**
 * «قصر يلا فون الملكي» — the room's stage, drawn as one vector scene.
 *
 * A violet-and-rose twilight sky, a golden gate with the Yalla Phone heart, rose
 * bushes on both sides, marble steps and the royal lighting. It is pure SVG, so
 * it scales to every phone size and costs no image download.
 */
export function RoomPalaceScene({ className }: { className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const sky = `palace-sky-${uid}`;
  const gold = `palace-gold-${uid}`;
  const goldSoft = `palace-gold-soft-${uid}`;
  const marble = `palace-marble-${uid}`;
  const glow = `palace-glow-${uid}`;
  const gateIn = `palace-gate-in-${uid}`;

  return (
    <svg
      className={className}
      viewBox="0 0 400 800"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2b0b48" />
          <stop offset="30%" stopColor="#5b1378" />
          <stop offset="56%" stopColor="#9b2a86" />
          <stop offset="76%" stopColor="#d4508f" />
          <stop offset="100%" stopColor="#ffa8c8" />
        </linearGradient>
        <linearGradient id={gold} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fff6cf" />
          <stop offset="35%" stopColor="#ffd75e" />
          <stop offset="70%" stopColor="#d79a22" />
          <stop offset="100%" stopColor="#8a5206" />
        </linearGradient>
        <linearGradient id={goldSoft} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffe9a8" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#c98a1d" stopOpacity="0.25" />
        </linearGradient>
        <linearGradient id={marble} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f7e6f3" />
          <stop offset="45%" stopColor="#d9b8dd" />
          <stop offset="100%" stopColor="#7a4a83" />
        </linearGradient>
        <radialGradient id={glow}>
          <stop offset="0%" stopColor="#ffd0ea" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#ff7ec4" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={gateIn} cx="0.5" cy="0.35" r="0.8">
          <stop offset="0%" stopColor="#ffd9f0" stopOpacity="0.5" />
          <stop offset="55%" stopColor="#5b1470" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#250633" stopOpacity="0.98" />
        </radialGradient>
      </defs>

      {/* Sky */}
      <rect width="400" height="800" fill={`url(#${sky})`} />
      <circle cx="200" cy="250" r="210" fill={`url(#${glow})`} opacity="0.95" />
      {Array.from({ length: 26 }).map((_, index) => (
        <circle
          key={`star-${index}`}
          cx={(index * 61) % 400}
          cy={18 + ((index * 97) % 240)}
          r={index % 5 === 0 ? 1.5 : 0.9}
          fill="#ffe6ff"
          opacity={0.35 + ((index % 4) * 0.15)}
        />
      ))}

      {/* Distant palace: domes and minarets */}
      <g fill="#2a0a3d" opacity="0.85">
        <path d="M0 420 L0 300 Q20 258 40 300 L40 420 Z" />
        <path d="M52 420 L52 320 Q74 270 96 320 L96 420 Z" />
        <path d="M304 420 L304 320 Q326 270 348 320 L348 420 Z" />
        <path d="M360 420 L360 300 Q380 258 400 300 L400 420 Z" />
        <ellipse cx="200" cy="300" rx="86" ry="34" />
        <rect x="114" y="300" width="172" height="120" />
      </g>
      <g fill={`url(#${goldSoft})`} opacity="0.5">
        <rect x="26" y="330" width="6" height="14" rx="3" />
        <rect x="76" y="348" width="6" height="14" rx="3" />
        <rect x="318" y="348" width="6" height="14" rx="3" />
        <rect x="368" y="330" width="6" height="14" rx="3" />
      </g>

      {/* Golden gate */}
      <g>
        <path
          d="M118 470 L118 300 Q200 214 282 300 L282 470 Z"
          fill={`url(#${gold})`}
          stroke="#7a4a06"
          strokeWidth="1.5"
        />
        <path d="M130 462 L130 306 Q200 232 270 306 L270 462 Z" fill={`url(#${gateIn})`} />
        {[146, 254].map((x) => (
          <g key={`col-${x}`}>
            <rect x={x - 8} y="330" width="16" height="132" rx="6" fill={`url(#${gold})`} opacity="0.9" />
            <rect x={x - 11} y="322" width="22" height="10" rx="4" fill="#ffe9a8" />
            <rect x={x - 11} y="456" width="22" height="10" rx="4" fill="#ffe9a8" />
          </g>
        ))}

        {/* The Yalla Phone heart over the gate */}
        <g transform="translate(200 268)">
          <circle r="30" fill="#2a0633" opacity="0.65" />
          <path
            d="M0 17 C -22 2 -20 -16 -8 -17 C -3 -17.5 0 -14 0 -11 C 0 -14 3 -17.5 8 -17 C 20 -16 22 2 0 17 Z"
            fill={`url(#${gold})`}
            stroke="#fff3c2"
            strokeWidth="1.2"
          />
          <circle r="4" cy="-1" fill="#ff4fa3" opacity="0.9" />
        </g>
      </g>

      {/* The wordmark sits in the sky above the palace — never between the mic rows. */}
      <text
        x="200"
        y="196"
        textAnchor="middle"
        fontSize="13"
        fontWeight="700"
        letterSpacing="2"
        fill="#ffe9a8"
        opacity="0.95"
        style={{ fontFamily: 'system-ui, sans-serif' }}
      >
        يلا فون
      </text>
      <text
        x="200"
        y="210"
        textAnchor="middle"
        fontSize="6"
        letterSpacing="2.4"
        fill="#ffd9f0"
        opacity="0.8"
        style={{ fontFamily: 'system-ui, sans-serif' }}
      >
        YALLA PHONE ROYAL
      </text>

      {/* Hanging lanterns */}
      {[70, 330].map((x, index) => (
        <g key={`lantern-${x}`} transform={`translate(${x} ${150 + index * 16})`}>
          <line x1="0" y1="-40" x2="0" y2="0" stroke="#d79a22" strokeWidth="1.4" />
          <path d="M-11 0 L11 0 L8 26 L-8 26 Z" fill={`url(#${gold})`} opacity="0.9" />
          <circle cy="12" r="5" fill="#ffd0ea" opacity="0.9" />
          <path d="M-8 26 L8 26 L4 32 L-4 32 Z" fill="#ffe9a8" />
        </g>
      ))}

      {/* Marble floor */}
      <path d="M0 470 L400 470 L400 800 L0 800 Z" fill={`url(#${marble})`} opacity="0.55" />
      <g stroke="#fff" strokeOpacity="0.18" strokeWidth="1">
        <path d="M0 520 L400 512" />
        <path d="M0 580 L400 566" />
        <path d="M0 650 L400 630" />
        <path d="M0 730 L400 704" />
        <path d="M120 470 L96 800" />
        <path d="M200 470 L200 800" />
        <path d="M280 470 L304 800" />
      </g>

      {/* Rose bushes on both sides */}
      {[
        { x: 26, y: 470, scale: 1.1 },
        { x: 366, y: 470, scale: 1.1 },
        { x: 46, y: 552, scale: 1.35 },
        { x: 348, y: 552, scale: 1.35 },
      ].map((bush, bushIndex) => (
        <g key={`bush-${bushIndex}`} transform={`translate(${bush.x} ${bush.y}) scale(${bush.scale})`}>
          <ellipse cx="0" cy="14" rx="44" ry="26" fill="#1d3a1f" opacity="0.9" />
          <ellipse cx="-14" cy="4" rx="24" ry="18" fill="#25502a" opacity="0.85" />
          <ellipse cx="16" cy="2" rx="22" ry="17" fill="#1f4423" opacity="0.9" />
          {Array.from({ length: 9 }).map((_, rose) => {
            const rx = -30 + ((rose * 23) % 62);
            const ry = -8 + ((rose * 17) % 30);
            return (
              <g key={`rose-${rose}`} transform={`translate(${rx} ${ry})`}>
                <circle r="7.5" fill="#a3132f" />
                <circle r="5" fill="#e01f45" />
                <circle r="2.6" fill="#ff6b8a" />
                <path d="M-5 1 Q0 -4 5 1" stroke="#7c0a22" strokeWidth="1" fill="none" />
              </g>
            );
          })}
        </g>
      ))}

      {/* Warm candle glow at the foot of the gate */}
      <ellipse cx="200" cy="560" rx="130" ry="40" fill="#ffd0ea" opacity="0.16" />
      <ellipse cx="200" cy="470" rx="150" ry="26" fill="#ffe9a8" opacity="0.18" />
    </svg>
  );
}
