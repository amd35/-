/**
 * «شاشة تسجيل الدخول» artwork — every icon and the royal phone scene are drawn as
 * SVG so they stay sharp on every Android screen size and follow the reference art
 * (gold crown, violet gems, neon icons) without shipping heavy images.
 */

import type { ReactNode } from 'react';

function Gem({ x, y, size = 16, rotate = 0 }: { x: number; y: number; size?: number; rotate?: number }) {
  const half = size / 2;
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate})`}>
      <path
        d={`M0 ${-half} L${half} 0 L0 ${half} L${-half} 0 Z`}
        fill="url(#lg-gem)"
        stroke="#f3e8ff"
        strokeWidth="1"
        strokeOpacity="0.75"
      />
      <path
        d={`M0 ${-half} L0 ${half} M${-half} 0 L${half} 0`}
        stroke="#fdf4ff"
        strokeWidth="0.8"
        strokeOpacity="0.5"
      />
      <path
        d={`M${-half * 0.42} ${-half * 0.42} L${half * 0.42} ${-half * 0.42} L0 ${half * 0.18} Z`}
        fill="#ffffff"
        opacity="0.32"
      />
    </g>
  );
}

/** The royal 3D phone with its gold crown, ring and floating diamonds. */
export function RoyalPhoneScene() {
  return (
    <svg className="lg-hero" viewBox="0 0 360 300" aria-hidden="true">
      <defs>
        <radialGradient id="lg-glow" cx="50%" cy="48%" r="58%">
          <stop offset="0%" stopColor="#a855f7" stopOpacity="0.6" />
          <stop offset="45%" stopColor="#6d28d9" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#2a0a3d" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="lg-gold" x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0%" stopColor="#fff8d8" />
          <stop offset="26%" stopColor="#ffd75e" />
          <stop offset="62%" stopColor="#e2a41c" />
          <stop offset="100%" stopColor="#9c6708" />
        </linearGradient>
        <linearGradient id="lg-phone" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5b21b6" />
          <stop offset="48%" stopColor="#3b0d63" />
          <stop offset="100%" stopColor="#190523" />
        </linearGradient>
        <linearGradient id="lg-screen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#d8b4fe" />
          <stop offset="45%" stopColor="#8b5cf6" />
          <stop offset="100%" stopColor="#4c1d95" />
        </linearGradient>
        <linearGradient id="lg-gem" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f5d0fe" />
          <stop offset="42%" stopColor="#c084fc" />
          <stop offset="100%" stopColor="#6b21a8" />
        </linearGradient>
        <filter id="lg-soft" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
      </defs>

      <ellipse cx="180" cy="168" rx="150" ry="86" fill="url(#lg-glow)" />
      <ellipse cx="180" cy="196" rx="104" ry="22" fill="#7c3aed" opacity="0.35" filter="url(#lg-soft)" />

      {/* The gold orbit ring the phone sits in. */}
      <g transform="rotate(-9 180 168)">
        <ellipse cx="180" cy="168" rx="128" ry="45" fill="none" stroke="url(#lg-gold)" strokeWidth="9" />
        <ellipse cx="180" cy="168" rx="128" ry="45" fill="none" stroke="#fff6cf" strokeWidth="1.6" opacity="0.55" />
        <ellipse cx="180" cy="176" rx="112" ry="35" fill="none" stroke="#7a4a08" strokeWidth="3" opacity="0.4" />
      </g>

      {/* Phone */}
      <g transform="rotate(-13 180 150)">
        <rect x="139" y="72" width="86" height="136" rx="17" fill="#12031c" opacity="0.85" filter="url(#lg-soft)" />
        <rect x="139" y="72" width="86" height="136" rx="17" fill="url(#lg-phone)" stroke="url(#lg-gold)" strokeWidth="3" />
        <rect x="147" y="82" width="70" height="116" rx="11" fill="url(#lg-screen)" />
        <rect x="147" y="82" width="70" height="116" rx="11" fill="url(#lg-gold)" opacity="0.07" />
        <rect x="169" y="77" width="26" height="4" rx="2" fill="#f9ecc0" opacity="0.6" />
        <g transform="translate(157 108) scale(2.05)" fill="#ffffff">
          <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.24 11.4 11.4 0 0 0 3.6.58 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1 11.4 11.4 0 0 0 .58 3.6 1 1 0 0 1-.25 1Z" />
        </g>
      </g>

      {/* Gold crown on the phone */}
      <g transform="translate(155 34) scale(1.18)">
        <path
          d="M4 26 8 12l8 7 8-13 8 13 8-7 4 14Z"
          fill="url(#lg-gold)"
          stroke="#8a5a06"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        <rect x="6" y="27" width="36" height="6" rx="3" fill="url(#lg-gold)" stroke="#8a5a06" strokeWidth="1.1" />
        <circle cx="8" cy="11" r="2.6" fill="#fffbe8" />
        <circle cx="24" cy="5" r="3" fill="#fffbe8" />
        <circle cx="40" cy="11" r="2.6" fill="#fffbe8" />
        <circle cx="24" cy="30" r="2" fill="#c084fc" />
      </g>

      {/* Floating diamonds */}
      <Gem x={72} y={112} size={30} rotate={-12} />
      <Gem x={288} y={96} size={34} rotate={14} />
      <Gem x={54} y={168} size={20} rotate={22} />
      <Gem x={302} y={170} size={22} rotate={-18} />
      <Gem x={118} y={62} size={16} rotate={8} />
      <Gem x={246} y={54} size={14} rotate={-6} />
      <Gem x={92} y={214} size={13} rotate={30} />

      {/* Sparkles */}
      <g fill="#fdf4ff">
        <path d="M126 96l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" opacity="0.85" />
        <path d="M252 132l1.6 4.6 4.6 1.6-4.6 1.6-1.6 4.6-1.6-4.6-4.6-1.6 4.6-1.6z" opacity="0.7" />
        <path d="M198 44l1.4 4 4 1.4-4 1.4-1.4 4-1.4-4-4-1.4 4-1.4z" opacity="0.6" />
      </g>
    </svg>
  );
}

/** Small crown used above the wordmark. */
export function CrownMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id="lg-crown" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="#fff6cf" />
          <stop offset="55%" stopColor="#ffd75e" />
          <stop offset="100%" stopColor="#b47b0d" />
        </linearGradient>
      </defs>
      <path d="M2.5 7.5 6.4 10l5.6-6.4L17.6 10l3.9-2.5-1.9 9.3a1.4 1.4 0 0 1-1.4 1.1H5.8a1.4 1.4 0 0 1-1.4-1.1z" fill="url(#lg-crown)" />
    </svg>
  );
}

function IconShell({ children, tone }: { children: ReactNode; tone: 'violet' | 'blue' | 'gold' }) {
  return (
    <span className={`lg-ico lg-ico-${tone}`}>
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <rect
          x="1"
          y="1"
          width="42"
          height="42"
          rx="13"
          fill="rgba(255,255,255,0.13)"
          stroke="currentColor"
          strokeOpacity="0.55"
        />
        {children}
      </svg>
    </span>
  );
}

export function MailIcon() {
  return (
    <IconShell tone="violet">
      <rect x="9" y="13" width="26" height="18" rx="4" fill="currentColor" opacity="0.9" />
      <path d="M10.5 15.5 22 24l11.5-8.5" fill="none" stroke="#2a0a3d" strokeWidth="2.2" strokeLinecap="round" />
    </IconShell>
  );
}

export function GuestIcon() {
  return (
    <IconShell tone="violet">
      <path d="M13 17h18l-2 6H15z" fill="currentColor" opacity="0.85" />
      <path d="M9.5 16.5c2-3.5 6.8-5.5 12.5-5.5s10.5 2 12.5 5.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M15 23h14l-1.6 5.5H16.6z" fill="currentColor" opacity="0.65" />
      <circle cx="18.5" cy="27" r="1.6" fill="#1a0526" />
      <circle cx="25.5" cy="27" r="1.6" fill="#1a0526" />
    </IconShell>
  );
}

export function FingerIcon() {
  return (
    <IconShell tone="blue">
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M22 12.5c-5.2 0-9.4 4.2-9.4 9.4v4.3" />
        <path d="M22 16.2c-3.2 0-5.8 2.6-5.8 5.8v6.4" />
        <path d="M22 20c-1.1 0-2 .9-2 2v6.6" />
        <path d="M26 19.6c2 .9 3.4 2.9 3.4 5.2v3.4" />
        <path d="M30 15.4c1.6 1.8 2.6 4.1 2.6 6.7v5.4" />
        <path d="M15.6 22.9c.3-3.4 3.1-6.1 6.4-6.1" opacity="0.6" />
      </g>
    </IconShell>
  );
}

export function LockIcon() {
  return (
    <IconShell tone="violet">
      <rect x="13" y="20" width="18" height="14" rx="4" fill="currentColor" opacity="0.9" />
      <path d="M17 20v-3.5a5 5 0 0 1 10 0V20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="22" cy="26" r="2.2" fill="#1a0526" />
      <rect x="21" y="26.5" width="2" height="4" rx="1" fill="#1a0526" />
    </IconShell>
  );
}

export function ChevronIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" className="lg-chev-svg">
      <path d="M15 5 8 12l7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function GlobeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" />
      </g>
    </svg>
  );
}

export function HelpIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.7.3-1 .9-1 1.6v.4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="12" cy="16.6" r="1" fill="currentColor" />
    </svg>
  );
}

export function KeyHelpIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M9.8 9.7a2.3 2.3 0 1 1 3.2 2.2c-.6.3-.9.8-.9 1.4v.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="12" cy="16.4" r="1" fill="currentColor" />
    </svg>
  );
}

/** The «موصى به» gold star badge on the email option. */
export function RecommendedBadge({ label }: { label: string }) {
  return (
    <span className="lg-badge">
      <svg viewBox="0 0 24 24" width="11" height="11" aria-hidden="true">
        <path d="m12 2.6 2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.2-5.9 3.2 1.2-6.5L2.5 9.5l6.6-.9z" fill="#3a1a00" />
      </svg>
      {label}
    </span>
  );
}

/** The violet diamonds that flank the «تسجيل الدخول» divider. */
export function DiamondDivider() {
  return (
    <svg className="lg-divider-gem" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path d="M12 2 22 12 12 22 2 12Z" fill="url(#lg-gem)" stroke="#f3e8ff" strokeWidth="1" strokeOpacity="0.7" />
    </svg>
  );
}
