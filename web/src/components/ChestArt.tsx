import { useId } from 'react';

/** A 3D-looking treasure chest drawn in SVG, tinted per chest. */
export function ChestArt({ color, open }: { color: string; open: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return (
    <svg
      viewBox="0 0 120 112"
      className={`chest-art${open ? ' is-open' : ''}`}
      role="img"
      aria-label={open ? 'صندوق مفتوح' : 'صندوق مقفل'}
    >
      <defs>
        <linearGradient id={`body-${uid}`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor={color} />
          <stop offset="58%" stopColor={color} stopOpacity="0.82" />
          <stop offset="100%" stopColor="#170a04" />
        </linearGradient>
        <linearGradient id={`lid-${uid}`} x1="0" y1="0" x2="0.2" y2="1">
          <stop offset="0%" stopColor="#fff4c2" stopOpacity="0.85" />
          <stop offset="34%" stopColor={color} />
          <stop offset="100%" stopColor="#2a1306" />
        </linearGradient>
        <radialGradient id={`shine-${uid}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#fff6cf" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#fff6cf" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="60" cy="103" rx="42" ry="7" fill="#000" opacity="0.45" />
      <circle className="chest-art-halo" cx="60" cy="56" r="46" fill={`url(#shine-${uid})`} />
      <g className="chest-art-lid">
        <path
          d="M20 52 Q20 26 60 26 Q100 26 100 52 Z"
          fill={`url(#lid-${uid})`}
          stroke="#f7d77a"
          strokeWidth="1.6"
        />
        <path d="M44 26 L48 14 L54 21 L60 10 L66 21 L72 14 L76 26 Z" fill="#ffd75e" stroke="#8a5a05" strokeWidth="1" />
        <circle cx="60" cy="19" r="2" fill="#fff8c9" />
      </g>
      <rect x="22" y="52" width="76" height="46" rx="9" fill={`url(#body-${uid})`} stroke="#f7d77a" strokeWidth="1.6" />
      <rect x="54" y="52" width="12" height="46" fill="#ffd75e" opacity="0.9" />
      <rect x="22" y="66" width="76" height="7" fill="#ffd75e" opacity="0.6" />
      <rect x="52" y="60" width="16" height="17" rx="3" fill="#ffd75e" stroke="#8a5a05" strokeWidth="1" />
      <circle cx="60" cy="68" r="3" fill="#3a1d05" />
      <circle cx="34" cy="84" r="3" fill="#9be7ff" opacity="0.9" />
      <circle cx="86" cy="84" r="3" fill="#ff9de2" opacity="0.9" />
      <circle cx="34" cy="60" r="2.2" fill="#9be7ff" opacity="0.75" />
      <circle cx="86" cy="60" r="2.2" fill="#ff9de2" opacity="0.75" />
    </svg>
  );
}
