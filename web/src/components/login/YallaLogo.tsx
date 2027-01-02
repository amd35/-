/**
 * «شعار YALLA PHONE» — the crystal-lit wordmark of the login screen: a silver ring, an
 * ice-blue headphone band with cups, a frosted crown, equalizer bars and two extruded
 * words in the app's DEEP ICE BLUE palette.
 *
 * It is inline SVG (no bitmap asset), so it stays crisp on every phone width and
 * scales with the screen instead of blurring.
 */
export default function YallaLogo() {
  return (
    <svg className="yl-logo" viewBox="0 0 360 240" role="img" aria-label="Yalla Phone">
      <defs>
        <linearGradient id="ylBlueG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f8fcff" />
          <stop offset="30%" stopColor="#a9ddf5" />
          <stop offset="68%" stopColor="#79bde0" />
          <stop offset="100%" stopColor="#367fa8" />
        </linearGradient>
        <linearGradient id="ylSilverG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="38%" stopColor="#f8fcff" />
          <stop offset="72%" stopColor="#dbe7ef" />
          <stop offset="100%" stopColor="#a9bcca" />
        </linearGradient>
        <linearGradient id="ylCrownG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor="#c9d5df" />
          <stop offset="100%" stopColor="#8faec0" />
        </linearGradient>
        <linearGradient id="ylRingG" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f8fcff" />
          <stop offset="45%" stopColor="#a9ddf5" />
          <stop offset="100%" stopColor="#c9d5df" />
        </linearGradient>
        <linearGradient id="ylCupG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a9ddf5" />
          <stop offset="55%" stopColor="#79bde0" />
          <stop offset="100%" stopColor="#367fa8" />
        </linearGradient>
        <linearGradient id="ylBarG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f8fcff" />
          <stop offset="100%" stopColor="#79bde0" />
        </linearGradient>
        <radialGradient id="ylHalo" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor="#ddf4ff" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#ddf4ff" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse cx="180" cy="122" rx="156" ry="108" fill="url(#ylHalo)" />

      {/* equalizer bars */}
      <g fill="url(#ylBarG)" stroke="#2c6e92" strokeWidth="3">
        <rect x="300" y="76" width="11" height="32" rx="5" />
        <rect x="315" y="52" width="11" height="56" rx="5" />
        <rect x="330" y="84" width="11" height="24" rx="5" />
        <rect x="345" y="62" width="11" height="46" rx="5" />
      </g>

      {/* silver ring behind the words */}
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
        stroke="#ffffff"
        strokeWidth="3"
        strokeOpacity="0.75"
        transform="rotate(-9 180 134)"
      />

      {/* headphone band + cups */}
      <path d="M52 112C52 18 308 18 308 112" fill="none" stroke="#2c6e92" strokeWidth="24" strokeLinecap="round" />
      <path d="M52 112C52 18 308 18 308 112" fill="none" stroke="#79bde0" strokeWidth="14" strokeLinecap="round" />
      <ellipse cx="52" cy="112" rx="26" ry="34" fill="#2c6e92" />
      <ellipse cx="52" cy="112" rx="19" ry="27" fill="url(#ylCupG)" />
      <ellipse cx="308" cy="112" rx="26" ry="34" fill="#2c6e92" />
      <ellipse cx="308" cy="112" rx="19" ry="27" fill="url(#ylCupG)" />

      {/* frosted crown */}
      <g transform="translate(180 40)">
        <path
          d="M-35 10-27-24-10 2 0-32 10 2 27-24 35 10Z"
          fill="url(#ylCrownG)"
          stroke="#2c6e92"
          strokeWidth="4"
          strokeLinejoin="round"
        />
        <rect x="-35" y="8" width="70" height="13" rx="6" fill="url(#ylCrownG)" stroke="#2c6e92" strokeWidth="4" />
        <circle cx="0" cy="-26" r="4.6" fill="#ffffff" />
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
        fill="#0b2a3c"
        stroke="#0b2a3c"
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
        stroke="#123a52"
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
        fill="#0b2a3c"
        stroke="#0b2a3c"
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
        fill="url(#ylSilverG)"
        stroke="#123a52"
        strokeWidth="10"
        strokeLinejoin="round"
        paintOrder="stroke"
      >
        PHONE
      </text>

      {/* crystal sparkles */}
      <g fill="#ffffff">
        <path d="M42 62 45 70 53 73 45 76 42 84 39 76 31 73 39 70Z" />
        <path d="M320 116 322 122 328 124 322 126 320 132 318 126 312 124 318 122Z" opacity="0.9" />
        <path d="M96 34 98 40 104 42 98 44 96 50 94 44 88 42 94 40Z" opacity="0.85" />
        <path d="M262 26 264 32 270 34 264 36 262 42 260 36 254 34 260 32Z" opacity="0.8" />
      </g>
    </svg>
  );
}
