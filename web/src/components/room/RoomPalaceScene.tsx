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
          <stop offset="0%" stopColor="#0c2e47" />
          <stop offset="30%" stopColor="#134e78" />
          <stop offset="56%" stopColor="#2a6c9b" />
          <stop offset="76%" stopColor="#509dd4" />
          <stop offset="100%" stopColor="#b4d9f3" />
        </linearGradient>
        <linearGradient id={gold} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#dcebf2" />
          <stop offset="35%" stopColor="#8abbd3" />
          <stop offset="70%" stopColor="#4b85ae" />
          <stop offset="100%" stopColor="#244e6c" />
        </linearGradient>
        <linearGradient id={goldSoft} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#bcd7eb" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#447ba2" stopOpacity="0.25" />
        </linearGradient>
        <linearGradient id={marble} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e6f0f7" />
          <stop offset="45%" stopColor="#b8cedd" />
          <stop offset="100%" stopColor="#4a6b83" />
        </linearGradient>
        <radialGradient id={glow}>
          <stop offset="0%" stopColor="#d7eaf8" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#90c6ed" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={gateIn} cx="0.5" cy="0.35" r="0.8">
          <stop offset="0%" stopColor="#deeefa" stopOpacity="0.5" />
          <stop offset="55%" stopColor="#144a70" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#082031" stopOpacity="0.98" />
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
          fill="#eaf4fc"
          opacity={0.35 + ((index % 4) * 0.15)}
        />
      ))}

      {/* Distant palace: domes and minarets */}
      <g fill="#0a283d" opacity="0.85">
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
          stroke="#204560"
          strokeWidth="1.5"
        />
        <path d="M130 462 L130 306 Q200 232 270 306 L270 462 Z" fill={`url(#${gateIn})`} />
        {[146, 254].map((x) => (
          <g key={`col-${x}`}>
            <rect x={x - 8} y="330" width="16" height="132" rx="6" fill={`url(#${gold})`} opacity="0.9" />
            <rect x={x - 11} y="322" width="22" height="10" rx="4" fill="#bcd7eb" />
            <rect x={x - 11} y="456" width="22" height="10" rx="4" fill="#bcd7eb" />
          </g>
        ))}

        {/* The Yalla Phone heart over the gate */}
        <g transform="translate(200 268)">
          <circle r="30" fill="#082031" opacity="0.65" />
          <path
            d="M0 17 C -22 2 -20 -16 -8 -17 C -3 -17.5 0 -14 0 -11 C 0 -14 3 -17.5 8 -17 C 20 -16 22 2 0 17 Z"
            fill={`url(#${gold})`}
            stroke="#d3e5ee"
            strokeWidth="1.2"
          />
          <circle r="4" cy="-1" fill="#68b2e6" opacity="0.9" />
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
        fill="#bcd7eb"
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
        fill="#deeefa"
        opacity="0.8"
        style={{ fontFamily: 'system-ui, sans-serif' }}
      >
        YALLA PHONE ROYAL
      </text>

      {/* Hanging lanterns */}
      {[70, 330].map((x, index) => (
        <g key={`lantern-${x}`} transform={`translate(${x} ${150 + index * 16})`}>
          <line x1="0" y1="-40" x2="0" y2="0" stroke="#4b85ae" strokeWidth="1.4" />
          <path d="M-11 0 L11 0 L8 26 L-8 26 Z" fill={`url(#${gold})`} opacity="0.9" />
          <circle cy="12" r="5" fill="#d7eaf8" opacity="0.9" />
          <path d="M-8 26 L8 26 L4 32 L-4 32 Z" fill="#bcd7eb" />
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
          <ellipse cx="0" cy="14" rx="44" ry="26" fill="#222e35" opacity="0.9" />
          <ellipse cx="-14" cy="4" rx="24" ry="18" fill="#2c3e49" opacity="0.85" />
          <ellipse cx="16" cy="2" rx="22" ry="17" fill="#26353d" opacity="0.9" />
          {Array.from({ length: 9 }).map((_, rose) => {
            const rx = -30 + ((rose * 23) % 62);
            const ry = -8 + ((rose * 17) % 30);
            return (
              <g key={`rose-${rose}`} transform={`translate(${rx} ${ry})`}>
                <circle r="7.5" fill="#932332" />
                <circle r="5" fill="#cf3046" />
                <circle r="2.6" fill="#e38793" />
                <path d="M-5 1 Q0 -4 5 1" stroke="#6d1925" strokeWidth="1" fill="none" />
              </g>
            );
          })}
        </g>
      ))}

      {/* Warm candle glow at the foot of the gate */}
      <ellipse cx="200" cy="560" rx="130" ry="40" fill="#d7eaf8" opacity="0.16" />
      <ellipse cx="200" cy="470" rx="150" ry="26" fill="#bcd7eb" opacity="0.18" />
    </svg>
  );
}
