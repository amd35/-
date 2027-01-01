/**
 * «سماعة الدعم» — the 3D support headset of the support bar and window.
 * Pure SVG with its own gradients and highlights, so it keeps the glossy
 * green/blue look on every screen without an image file.
 */
export function SupportHeadset({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="scBand" x1="10" y1="8" x2="54" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8ef7ff" />
          <stop offset="0.45" stopColor="#2aa8ff" />
          <stop offset="1" stopColor="#1758d8" />
        </linearGradient>
        <linearGradient id="scCup" x1="10" y1="30" x2="22" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7dff9a" />
          <stop offset="0.5" stopColor="#22c55e" />
          <stop offset="1" stopColor="#0a6b33" />
        </linearGradient>
        <linearGradient id="scCup2" x1="42" y1="30" x2="54" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7dff9a" />
          <stop offset="0.5" stopColor="#22c55e" />
          <stop offset="1" stopColor="#0a6b33" />
        </linearGradient>
        <linearGradient id="scBubble" x1="26" y1="18" x2="46" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#bfe9ff" />
        </linearGradient>
      </defs>
      <path
        d="M10 34v-3a22 22 0 0 1 44 0v3"
        stroke="url(#scBand)"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path d="M13 26a19 19 0 0 1 38 0" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" />
      <rect x="4" y="30" width="14" height="21" rx="7" fill="url(#scCup)" stroke="#063d1d" strokeWidth="1.4" />
      <rect x="46" y="30" width="14" height="21" rx="7" fill="url(#scCup2)" stroke="#063d1d" strokeWidth="1.4" />
      <rect x="7" y="34" width="5" height="10" rx="2.5" fill="#ffffff" fillOpacity="0.45" />
      <rect x="49" y="34" width="5" height="10" rx="2.5" fill="#ffffff" fillOpacity="0.45" />
      <path
        d="M11 47c0 6 5 9 12 9"
        stroke="#0f7a3b"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <circle cx="25" cy="56" r="3.6" fill="#0f7a3b" />
      <circle cx="25" cy="56" r="1.6" fill="#8ef7ff" />
      <path
        d="M24 26h14a7 7 0 0 1 7 7v1a7 7 0 0 1-7 7H32l-5 4v-4h-3a6 6 0 0 1-6-6v-3a6 6 0 0 1 6-6Z"
        fill="url(#scBubble)"
        stroke="#0d4d8c"
        strokeWidth="1.4"
      />
      <circle cx="29" cy="33" r="1.9" fill="#1a6fd4" />
      <circle cx="34" cy="33" r="1.9" fill="#1a6fd4" />
      <circle cx="39" cy="33" r="1.9" fill="#1a6fd4" />
    </svg>
  );
}

/** The arrow that opens the support window (a chevron in a glossy disc). */
export function SupportArrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M6 3l5 5-5 5" stroke="#0b3d21" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
