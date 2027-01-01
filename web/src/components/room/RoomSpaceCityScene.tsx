import { useId } from 'react';

/**
 * «مدينة يلا فون الليلية» — the voice room's stage backdrop: a violet space sky
 * full of stars over a glowing night skyline with its reflection on the water.
 * Pure SVG (no image download), deterministic, and it keeps its own painted
 * palette on purpose: the room design is artwork, not the app's theme tokens.
 */

/** Deterministic pseudo-random: the same stars and windows on every render. */
function seeded(seed: number) {
  let value = seed;
  return () => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

const random = seeded(20270101);

const STARS = Array.from({ length: 128 }, () => ({
  x: Math.round(random() * 5120) / 10,
  y: Math.round(random() * 8100) / 10,
  r: Math.round((0.45 + random() * 1.35) * 100) / 100,
  o: Math.round((0.2 + random() * 0.8) * 100) / 100,
}));

/** Brighter stars with a cross sparkle, as in the reference sky. */
const SPARKLES = [
  { x: 74, y: 126, s: 7 },
  { x: 318, y: 214, s: 5 },
  { x: 430, y: 96, s: 6 },
  { x: 196, y: 372, s: 5 },
  { x: 468, y: 470, s: 4 },
];

const WATER_Y = 902;

type Building = { x: number; w: number; h: number };

/** The skyline, left to right; heights grow towards the two landmark towers. */
const BUILDINGS: Building[] = [
  { x: -16, w: 30, h: 96 },
  { x: 16, w: 34, h: 142 },
  { x: 52, w: 24, h: 88 },
  { x: 78, w: 38, h: 178 },
  { x: 118, w: 26, h: 116 },
  { x: 146, w: 30, h: 214 },
  { x: 178, w: 22, h: 146 },
  { x: 202, w: 36, h: 120 },
  { x: 240, w: 26, h: 198 },
  { x: 268, w: 32, h: 252 },
  { x: 302, w: 22, h: 158 },
  { x: 326, w: 42, h: 322 },
  { x: 370, w: 26, h: 188 },
  { x: 398, w: 34, h: 130 },
  { x: 434, w: 24, h: 224 },
  { x: 460, w: 38, h: 166 },
  { x: 500, w: 26, h: 118 },
];

const WINDOW_COLORS = ['#ffd9a0', '#c9a7ff', '#9be7ff', '#fff0c9'];

const WINDOWS = BUILDINGS.flatMap((building, index) => {
  const cells: { x: number; y: number; fill: string; o: number }[] = [];
  const top = WATER_Y - building.h + 9;
  for (let y = top; y < WATER_Y - 16; y += 12) {
    for (let x = building.x + 5; x < building.x + building.w - 5; x += 8) {
      if (random() > 0.46) continue;
      cells.push({
        x,
        y,
        fill: WINDOW_COLORS[Math.floor(random() * WINDOW_COLORS.length) % WINDOW_COLORS.length],
        o: Math.round((0.3 + random() * 0.65) * 100) / 100,
      });
    }
  }
  // One bright crown light on top of every third tower.
  if (index % 3 === 0) {
    cells.push({
      x: building.x + building.w / 2 - 1.5,
      y: WATER_Y - building.h - 3,
      fill: '#ffffff',
      o: 0.9,
    });
  }
  return cells;
});

export function RoomSpaceCityScene({ className }: { className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  return (
    <svg
      className={className}
      viewBox="0 0 512 1024"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`rsc-sky-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#140530" />
          <stop offset="34%" stopColor="#280a53" />
          <stop offset="58%" stopColor="#43127f" />
          <stop offset="76%" stopColor="#7120ad" />
          <stop offset="88%" stopColor="#9c2ed0" />
          <stop offset="100%" stopColor="#4b0f76" />
        </linearGradient>

        <radialGradient id={`rsc-haze-${uid}`} cx="0.5" cy="1" r="0.78">
          <stop offset="0%" stopColor="#e07bff" stopOpacity="0.62" />
          <stop offset="48%" stopColor="#9a2fdd" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#2b0b57" stopOpacity="0" />
        </radialGradient>

        <linearGradient id={`rsc-tower-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#33135f" />
          <stop offset="60%" stopColor="#200a41" />
          <stop offset="100%" stopColor="#120428" />
        </linearGradient>

        <linearGradient id={`rsc-tower-lit-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4a1c86" />
          <stop offset="100%" stopColor="#1a0733" />
        </linearGradient>

        <linearGradient id={`rsc-water-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#621fa0" />
          <stop offset="22%" stopColor="#38106a" />
          <stop offset="100%" stopColor="#0e0320" />
        </linearGradient>

        <linearGradient id={`rsc-beam-${uid}`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#f0c8ff" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#f0c8ff" stopOpacity="0" />
        </linearGradient>

        <linearGradient id={`rsc-reflect-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffd7ff" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#ffd7ff" stopOpacity="0" />
        </linearGradient>

        <filter id={`rsc-glow-${uid}`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
      </defs>

      <rect width="512" height="1024" fill={`url(#rsc-sky-${uid})`} />
      <rect y="470" width="512" height="470" fill={`url(#rsc-haze-${uid})`} />

      {STARS.map((star, index) => (
        <circle
          key={`star-${index}`}
          cx={star.x}
          cy={star.y}
          r={star.r}
          fill="#ffffff"
          opacity={star.o}
        />
      ))}

      {SPARKLES.map((spark, index) => (
        <g key={`spark-${index}`} opacity="0.85">
          <path
            d={`M${spark.x} ${spark.y - spark.s} L${spark.x} ${spark.y + spark.s} M${spark.x - spark.s} ${spark.y} L${spark.x + spark.s} ${spark.y}`}
            stroke="#ffffff"
            strokeWidth="0.8"
            strokeLinecap="round"
            opacity="0.75"
          />
        </g>
      ))}

      {/* Searchlights climbing out of the skyline. */}
      <polygon
        points="344,586 352,586 392,262 300,262"
        fill={`url(#rsc-beam-${uid})`}
        opacity="0.5"
      />
      <polygon
        points="158,690 164,690 188,452 128,452"
        fill={`url(#rsc-beam-${uid})`}
        opacity="0.32"
      />
      <polygon
        points="446,672 452,672 470,470 424,470"
        fill={`url(#rsc-beam-${uid})`}
        opacity="0.26"
      />

      {/* The horizon glow behind the towers. */}
      <ellipse
        cx="256"
        cy={WATER_Y - 20}
        rx="290"
        ry="118"
        fill="#b44bff"
        opacity="0.4"
        filter={`url(#rsc-glow-${uid})`}
      />

      <g>
        {BUILDINGS.map((building, index) => (
          <g key={`b-${index}`}>
            <rect
              x={building.x}
              y={WATER_Y - building.h}
              width={building.w}
              height={building.h}
              fill={`url(#${index % 4 === 0 ? `rsc-tower-lit-${uid}` : `rsc-tower-${uid}`})`}
            />
            <rect
              x={building.x}
              y={WATER_Y - building.h}
              width={building.w}
              height="1.6"
              fill="#d6b4ff"
              opacity="0.6"
            />
          </g>
        ))}

        {WINDOWS.map((cell, index) => (
          <rect
            key={`w-${index}`}
            x={cell.x}
            y={cell.y}
            width="3"
            height="4.6"
            rx="0.6"
            fill={cell.fill}
            opacity={cell.o}
          />
        ))}

        {/* The landmark tower: spire, beacon and the brightest band of light. */}
        <rect x="342" y={WATER_Y - 360} width="10" height="42" fill="#3d1472" />
        <rect x="346" y={WATER_Y - 404} width="2" height="46" fill="#e8c6ff" opacity="0.85" />
        <circle cx="347" cy={WATER_Y - 406} r="4" fill="#ffffff" opacity="0.9" />
        <circle
          cx="347"
          cy={WATER_Y - 406}
          r="11"
          fill="#e0a8ff"
          opacity="0.55"
          filter={`url(#rsc-glow-${uid})`}
        />
        <rect x="344" y={WATER_Y - 318} width="6" height="318" fill="#f4d9ff" opacity="0.16" />
      </g>

      {/* Waterline and its reflection of the lit towers. */}
      <rect x="0" y={WATER_Y} width="512" height={1024 - WATER_Y} fill={`url(#rsc-water-${uid})`} />
      <rect x="0" y={WATER_Y - 1} width="512" height="3" fill="#ffc9ff" opacity="0.55" />
      {BUILDINGS.filter((_, index) => index % 2 === 0).map((building, index) => (
        <rect
          key={`r-${index}`}
          x={building.x + building.w / 2 - 2}
          y={WATER_Y + 4}
          width="4"
          height={60 + (index % 4) * 26}
          fill={`url(#rsc-reflect-${uid})`}
          opacity="0.45"
        />
      ))}
      <ellipse
        cx="347"
        cy={WATER_Y + 26}
        rx="26"
        ry="70"
        fill={`url(#rsc-reflect-${uid})`}
        opacity="0.55"
      />
    </svg>
  );
}
