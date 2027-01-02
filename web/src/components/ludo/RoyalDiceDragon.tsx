/**
 * «تنين النرد الملكي» — the golden dragon of a 6.
 *
 * Pure SVG, no bitmap and no video: the celebration is drawn here so it also works
 * on a phone with no uploaded celebration file. It is **only** a celebration — the
 * number comes from the server's own throw and nothing in this file can change it.
 * `RoyalDiceSix` mounts it for a real 6 and removes it with the layer.
 */
export function RoyalDiceDragon({ size = 190 }: { size?: number }) {
  return (
    <svg
      className="rds6-dragon"
      viewBox="0 0 240 220"
      width={size}
      height={(size * 220) / 240}
      role="presentation"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="rdsDragonGold" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="#fff6d2" />
          <stop offset="34%" stopColor="#ffd75e" />
          <stop offset="70%" stopColor="#e0a327" />
          <stop offset="100%" stopColor="#8a5a10" />
        </linearGradient>
        <linearGradient id="rdsDragonDeep" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffe9a8" />
          <stop offset="55%" stopColor="#c98a1c" />
          <stop offset="100%" stopColor="#5d3a06" />
        </linearGradient>
        <radialGradient id="rdsDragonEye" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="45%" stopColor="#ffe89a" />
          <stop offset="100%" stopColor="#ff9a1f" />
        </radialGradient>
        <filter id="rdsDragonGlow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="4.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* the mane, drawn behind the head so it reads as flame */}
      <g className="rds6-dragon-mane" filter="url(#rdsDragonGlow)">
        <path
          d="M120 24 C96 12 74 16 60 30 C78 30 92 38 100 50 C86 46 72 50 62 60 C80 58 96 64 106 76 C90 74 76 82 68 96 C88 92 106 98 118 110 Z"
          fill="url(#rdsDragonDeep)"
          opacity="0.9"
        />
        <path
          d="M120 24 C144 12 166 16 180 30 C162 30 148 38 140 50 C154 46 168 50 178 60 C160 58 144 64 134 76 C150 74 164 82 172 96 C152 92 134 98 122 110 Z"
          fill="url(#rdsDragonDeep)"
          opacity="0.9"
        />
      </g>

      {/* horns */}
      <g fill="url(#rdsDragonGold)">
        <path d="M92 58 C72 40 58 22 50 6 C74 16 96 30 110 50 Z" />
        <path d="M148 58 C168 40 182 22 190 6 C166 16 144 30 130 50 Z" />
      </g>

      {/* the head */}
      <path
        d="M120 44 C152 44 176 66 180 98 C184 130 170 162 142 180 C132 187 108 187 98 180 C70 162 56 130 60 98 C64 66 88 44 120 44 Z"
        fill="url(#rdsDragonGold)"
        stroke="#ffeeb6"
        strokeWidth="2"
        filter="url(#rdsDragonGlow)"
      />

      {/* brow ridge and scales */}
      <g fill="none" stroke="#7a4c08" strokeWidth="2.4" strokeLinecap="round" opacity="0.75">
        <path d="M84 80 C96 70 110 66 120 66 C130 66 144 70 156 80" />
        <path d="M104 58 C110 66 112 74 110 82" />
        <path d="M136 58 C130 66 128 74 130 82" />
        <path d="M120 62 C124 72 124 82 120 92" />
      </g>

      {/* eyes */}
      <g>
        <ellipse cx="97" cy="104" rx="14" ry="11" fill="url(#rdsDragonEye)" />
        <ellipse cx="143" cy="104" rx="14" ry="11" fill="url(#rdsDragonEye)" />
        <ellipse cx="97" cy="104" rx="3.4" ry="9" fill="#3a2205" />
        <ellipse cx="143" cy="104" rx="3.4" ry="9" fill="#3a2205" />
      </g>

      {/* muzzle */}
      <path
        d="M120 122 C134 122 144 132 144 145 C144 160 133 170 120 170 C107 170 96 160 96 145 C96 132 106 122 120 122 Z"
        fill="url(#rdsDragonDeep)"
        stroke="#ffe7a3"
        strokeWidth="1.6"
      />
      <ellipse cx="112" cy="140" rx="3" ry="2.4" fill="#3a2205" />
      <ellipse cx="128" cy="140" rx="3" ry="2.4" fill="#3a2205" />
      <path d="M108 154 C114 160 126 160 132 154" fill="none" stroke="#ffe7a3" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M110 156 L112 166 L116 157 Z" fill="#fff6d2" />
      <path d="M130 156 L128 166 L124 157 Z" fill="#fff6d2" />

      {/* whiskers */}
      <g fill="none" stroke="url(#rdsDragonGold)" strokeWidth="3" strokeLinecap="round" filter="url(#rdsDragonGlow)">
        <path d="M84 132 C64 136 48 148 36 166" />
        <path d="M156 132 C176 136 192 148 204 166" />
        <path d="M88 148 C72 156 60 170 54 186" />
        <path d="M152 148 C168 156 180 170 186 186" />
      </g>
    </svg>
  );
}

export default RoyalDiceDragon;
