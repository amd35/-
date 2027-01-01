/**
 * «شعار YALLA PHONE» — the big 3D wordmark of the login screen: a gold ring, a blue
 * headphone band with cups, a crown, equalizer bars and two extruded words.
 *
 * It is inline SVG (no bitmap asset), so it stays crisp on every phone width and
 * scales with the screen instead of blurring.
 */
export default function YallaLogo() {
  return (
    <svg className="yl-logo" viewBox="0 0 360 240" role="img" aria-label="Yalla Phone">
      <defs>
        <linearGradient id="ylBlueG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#b5f1ff" />
          <stop offset="34%" stopColor="#49c6f9" />
          <stop offset="68%" stopColor="#1a8bdc" />
          <stop offset="100%" stopColor="#0e5fa8" />
        </linearGradient>
        <linearGradient id="ylGoldG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff6c0" />
          <stop offset="32%" stopColor="#ffd447" />
          <stop offset="68%" stopColor="#ffb01a" />
          <stop offset="100%" stopColor="#ee8300" />
        </linearGradient>
        <linearGradient id="ylCrownG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff0a6" />
          <stop offset="55%" stopColor="#ffc61c" />
          <stop offset="100%" stopColor="#e07c00" />
        </linearGradient>
        <linearGradient id="ylRingG" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fff3ad" />
          <stop offset="45%" stopColor="#ffb300" />
          <stop offset="100%" stopColor="#ffe98a" />
        </linearGradient>
        <linearGradient id="ylCupG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#6fd6ff" />
          <stop offset="55%" stopColor="#2b9ae4" />
          <stop offset="100%" stopColor="#125a9e" />
        </linearGradient>
        <linearGradient id="ylBarG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#c6ff8a" />
          <stop offset="100%" stopColor="#3fbf2a" />
        </linearGradient>
        <radialGradient id="ylHalo" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor="#c9ffb4" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#c9ffb4" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse cx="180" cy="122" rx="156" ry="108" fill="url(#ylHalo)" />

      {/* equalizer bars */}
      <g fill="url(#ylBarG)" stroke="#0d6b1f" strokeWidth="3">
        <rect x="300" y="76" width="11" height="32" rx="5" />
        <rect x="315" y="52" width="11" height="56" rx="5" />
        <rect x="330" y="84" width="11" height="24" rx="5" />
        <rect x="345" y="62" width="11" height="46" rx="5" />
      </g>

      {/* gold ring behind the words */}
      <ellipse
        cx="180"
        cy="134"
        rx="152"
        ry="45"
        fill="none"
        stroke="url(#ylRingG)"
        strokeWidth="12"
        strokeLinecap="round"
        transform="rotate(-9 180 134)"
      />
      <ellipse
        cx="180"
        cy="134"
        rx="152"
        ry="45"
        fill="none"
        stroke="#fffbd0"
        strokeWidth="3"
        strokeOpacity="0.75"
        transform="rotate(-9 180 134)"
      />

      {/* headphone band + cups */}
      <path d="M52 112C52 18 308 18 308 112" fill="none" stroke="#0b4a8c" strokeWidth="24" strokeLinecap="round" />
      <path d="M52 112C52 18 308 18 308 112" fill="none" stroke="#2f9be8" strokeWidth="14" strokeLinecap="round" />
      <ellipse cx="52" cy="112" rx="26" ry="34" fill="#0b4a8c" />
      <ellipse cx="52" cy="112" rx="19" ry="27" fill="url(#ylCupG)" />
      <ellipse cx="308" cy="112" rx="26" ry="34" fill="#0b4a8c" />
      <ellipse cx="308" cy="112" rx="19" ry="27" fill="url(#ylCupG)" />

      {/* crown */}
      <g transform="translate(180 40)">
        <path
          d="M-35 10-27-24-10 2 0-32 10 2 27-24 35 10Z"
          fill="url(#ylCrownG)"
          stroke="#8a4a00"
          strokeWidth="4"
          strokeLinejoin="round"
        />
        <rect x="-35" y="8" width="70" height="13" rx="6" fill="url(#ylCrownG)" stroke="#8a4a00" strokeWidth="4" />
        <circle cx="0" cy="-26" r="4.6" fill="#fffbe0" />
      </g>

      {/* YALLA — extruded then painted */}
      <text
        x="180"
        y="140"
        textAnchor="middle"
        fontFamily="'Arial Black', 'Segoe UI', 'Helvetica Neue', sans-serif"
        fontWeight="900"
        fontSize="76"
        textLength="272"
        lengthAdjust="spacingAndGlyphs"
        fill="#083a68"
        stroke="#083a68"
        strokeWidth="17"
        strokeLinejoin="round"
      >
        YALLA
      </text>
      <text
        x="180"
        y="134"
        textAnchor="middle"
        fontFamily="'Arial Black', 'Segoe UI', 'Helvetica Neue', sans-serif"
        fontWeight="900"
        fontSize="76"
        textLength="272"
        lengthAdjust="spacingAndGlyphs"
        fill="url(#ylBlueG)"
        stroke="#0b3f74"
        strokeWidth="11"
        strokeLinejoin="round"
        paintOrder="stroke"
      >
        YALLA
      </text>

      {/* PHONE — extruded then painted */}
      <text
        x="180"
        y="212"
        textAnchor="middle"
        fontFamily="'Arial Black', 'Segoe UI', 'Helvetica Neue', sans-serif"
        fontWeight="900"
        fontSize="68"
        textLength="252"
        lengthAdjust="spacingAndGlyphs"
        fill="#7a3a00"
        stroke="#7a3a00"
        strokeWidth="16"
        strokeLinejoin="round"
      >
        PHONE
      </text>
      <text
        x="180"
        y="206"
        textAnchor="middle"
        fontFamily="'Arial Black', 'Segoe UI', 'Helvetica Neue', sans-serif"
        fontWeight="900"
        fontSize="68"
        textLength="252"
        lengthAdjust="spacingAndGlyphs"
        fill="url(#ylGoldG)"
        stroke="#8a3f00"
        strokeWidth="10"
        strokeLinejoin="round"
        paintOrder="stroke"
      >
        PHONE
      </text>

      {/* sparkles */}
      <g fill="#ffffff">
        <path d="M42 62 45 70 53 73 45 76 42 84 39 76 31 73 39 70Z" />
        <path d="M320 116 322 122 328 124 322 126 320 132 318 126 312 124 318 122Z" opacity="0.9" />
        <path d="M96 34 98 40 104 42 98 44 96 50 94 44 88 42 94 40Z" opacity="0.85" />
        <path d="M262 26 264 32 270 34 264 36 262 42 260 36 254 34 260 32Z" opacity="0.8" />
      </g>
    </svg>
  );
}
