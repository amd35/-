import { useEffect, useRef } from 'react';

/**
 * Painted portrait of an AI companion, drawn as inline SVG from the persona's
 * `look` (deterministic, so the same persona always has the same face).
 *
 * Passing a `motion` object turns the portrait live: a request-animation-frame
 * loop reads { mouth, blink, emotion, sway } every frame and moves the lips,
 * eyelids, brows and head — that is what makes the call a real animated avatar
 * instead of a frozen picture.
 */

export interface PersonaLook {
  skin?: string;
  hair?: string;
  hairStyle?: number;
  eyes?: string;
  lips?: string;
  outfit?: string;
  bg1?: string;
  bg2?: string;
  accessory?: number;
  blush?: number;
  seed?: number;
}

export type AiEmotion = 'happy' | 'love' | 'shy' | 'sad' | 'excited' | 'neutral';

export interface MotionState {
  mouth: number; // 0..1
  blink: number; // 0..1
  emotion: AiEmotion;
  sway: number; // radians
}

interface Props {
  look: PersonaLook;
  size?: number;
  motion?: { current: MotionState };
  rounded?: boolean;
  className?: string;
}

const FALLBACK: Required<PersonaLook> = {
  skin: '#f1c9ab',
  hair: '#3b2416',
  hairStyle: 1,
  eyes: '#3a2a1f',
  lips: '#c2557a',
  outfit: '#7c3aed',
  bg1: '#2a1140',
  bg2: '#0f0a18',
  accessory: 1,
  blush: 0.2,
  seed: 0,
};

function shade(hex: string, amount: number): string {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  const num = parseInt(full, 16);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 255) + amount));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 255) + amount));
  const b = Math.min(255, Math.max(0, (num & 255) + amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

/** Hair silhouettes behind the head, one per style index. */
function HairBack({ color, style }: { color: string; style: number }) {
  const fill = color;
  if (style === 0) {
    return (
      <path
        d="M100 34c-34 0-56 24-56 58 0 30 4 54 10 78h92c6-24 10-48 10-78 0-34-22-58-56-58Z"
        fill={fill}
      />
    );
  }
  if (style === 1) {
    return <path d="M100 34c-30 0-50 22-50 54 0 26 3 44 7 60h86c4-16 7-34 7-60 0-32-20-54-50-54Z" fill={fill} />;
  }
  if (style === 2) {
    return (
      <>
        <circle cx="100" cy="30" r="20" fill={fill} />
        <path d="M100 40c-28 0-48 20-48 50 0 18 2 30 5 42h86c3-12 5-24 5-42 0-30-20-50-48-50Z" fill={fill} />
      </>
    );
  }
  if (style === 3) {
    return (
      <path
        d="M100 34c-32 0-52 22-52 54 0 24 2 40 6 56 10 8 18 10 26 6-4-16-6-30-6-44 0-16 10-26 26-26s26 10 26 26c0 14-2 28-6 44 8 4 16 2 26-6 4-16 6-32 6-56 0-32-20-54-52-54Z"
        fill={fill}
      />
    );
  }
  if (style === 4) {
    return <path d="M100 36c-33 0-55 24-55 56 0 34 5 62 12 86 14-8 22-22 24-40 2-20-2-40 4-52 6-12 15-18 15-18s9 6 15 18c6 12 2 32 4 52 2 18 10 32 24 40 7-24 12-52 12-86 0-32-22-56-55-56Z" fill={fill} />;
  }
  return (
    <path
      d="M100 34c-31 0-52 23-52 55 0 20 2 34 5 46 6-2 10-8 12-18 2-12 0-26 6-34 7-9 18-12 29-12s22 3 29 12c6 8 4 22 6 34 2 10 6 16 12 18 3-12 5-26 5-46 0-32-21-55-52-55Z"
      fill={fill}
    />
  );
}

/** Fringe in front of the forehead. */
function HairFront({ color, style }: { color: string; style: number }) {
  if (style === 2) {
    return (
      <path
        d="M100 46c-24 0-38 14-40 34 6-12 16-18 26-20 6 8 12 10 14 10s8-2 14-10c10 2 20 8 26 20-2-20-16-34-40-34Z"
        fill={color}
      />
    );
  }
  if (style === 3) {
    return (
      <path
        d="M100 46c-26 0-42 16-42 36 0 6 1 12 3 18 2-14 8-22 16-26 8 6 18 8 23 8s15-2 23-8c8 4 14 12 16 26 2-6 3-12 3-18 0-20-16-36-42-36Z"
        fill={color}
      />
    );
  }
  return (
    <path
      d="M100 45c-27 0-44 17-44 38 0 5 1 10 2 14 4-16 12-24 22-27 8 7 15 9 20 9s12-2 20-9c10 3 18 11 22 27 1-4 2-9 2-14 0-21-17-38-44-38Z"
      fill={color}
    />
  );
}

export function AiPortrait({ look, size = 220, motion, rounded = true, className }: Props) {
  const merged = { ...FALLBACK, ...look };
  const seed = merged.seed ?? 0;
  const headRef = useRef<SVGGElement | null>(null);
  const browsRef = useRef<SVGGElement | null>(null);
  const lidsRef = useRef<SVGGElement | null>(null);
  const mouthRef = useRef<SVGGElement | null>(null);
  const innerMouthRef = useRef<SVGEllipseElement | null>(null);
  const blushRef = useRef<SVGGElement | null>(null);
  const irisRef = useRef<SVGGElement | null>(null);
  const gradId = `ai-bg-${seed}-${size}`;
  const skinShade = shade(merged.skin, -26);
  const skinLight = shade(merged.skin, 14);
  const hairDark = shade(merged.hair, -18);
  const hairLight = shade(merged.hair, 22);
  const lipDark = shade(merged.lips, -26);

  useEffect(() => {
    if (!motion) return;
    let frame = 0;
    const apply = () => {
      const state = motion.current;
      const open = Math.max(0, Math.min(1, state.mouth));
      const blink = Math.max(0, Math.min(1, state.blink));
      const emotion = state.emotion;
      const head = headRef.current;
      if (head) {
        const tilt = Math.sin(state.sway) * 2.4;
        const lift = Math.abs(Math.cos(state.sway)) * -1.5;
        head.setAttribute('transform', `rotate(${tilt.toFixed(2)} 100 150) translate(0 ${lift.toFixed(2)})`);
      }
      if (browsRef.current) {
        const browY =
          emotion === 'sad' ? 2.5 : emotion === 'excited' ? -4 : emotion === 'love' || emotion === 'shy' ? -2 : -1;
        browsRef.current.setAttribute('transform', `translate(0 ${browY})`);
      }
      if (lidsRef.current) {
        const squint = emotion === 'love' ? 0.35 : emotion === 'happy' ? 0.15 : 0;
        lidsRef.current.setAttribute('transform', `translate(0 0) scale(1 ${(1 - Math.max(blink, squint)).toFixed(3)})`);
      }
      if (mouthRef.current) {
        const curve = emotion === 'sad' ? -2.5 : emotion === 'happy' || emotion === 'excited' || emotion === 'love' ? 2.6 : 0.6;
        const widen = 1 + open * 0.06;
        mouthRef.current.setAttribute(
          'transform',
          `translate(100 160) scale(${widen.toFixed(3)} ${(1 + open * 0.35).toFixed(3)}) translate(-100 -160) translate(0 ${(open * 3 - curve).toFixed(2)})`
        );
      }
      if (innerMouthRef.current) {
        innerMouthRef.current.setAttribute('ry', (2 + open * 11).toFixed(2));
        innerMouthRef.current.setAttribute('opacity', open > 0.02 ? '1' : '0');
      }
      if (blushRef.current) {
        const base = merged.blush ?? 0.2;
        const boost = emotion === 'shy' ? 2.6 : emotion === 'love' ? 2.1 : emotion === 'excited' ? 1.5 : 1;
        blushRef.current.setAttribute('opacity', Math.min(0.85, base * boost).toFixed(2));
      }
      if (irisRef.current) {
        const shift = emotion === 'shy' ? 2.5 : emotion === 'sad' ? -1.5 : Math.sin(state.sway * 0.7) * 1.4;
        irisRef.current.setAttribute('transform', `translate(${shift.toFixed(2)} 0)`);
      }
      frame = requestAnimationFrame(apply);
    };
    frame = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(frame);
  }, [motion, merged.blush]);

  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 200 200"
      style={{ borderRadius: rounded ? '50%' : 18, display: 'block' }}
      role="img"
      aria-label="AI companion portrait"
    >
      <defs>
        <radialGradient id={gradId} cx="50%" cy="35%" r="80%">
          <stop offset="0%" stopColor={merged.bg1} />
          <stop offset="100%" stopColor={merged.bg2} />
        </radialGradient>
        <linearGradient id={`${gradId}-skin`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={skinLight} />
          <stop offset="100%" stopColor={merged.skin} />
        </linearGradient>
        <linearGradient id={`${gradId}-hair`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={hairLight} />
          <stop offset="100%" stopColor={hairDark} />
        </linearGradient>
      </defs>

      <rect width="200" height="200" fill={`url(#${gradId})`} />
      <circle cx="34" cy="40" r="26" fill={merged.outfit} opacity="0.18" />
      <circle cx="168" cy="150" r="34" fill="#ffffff" opacity="0.05" />
      <circle cx="150" cy="26" r="12" fill="#ffffff" opacity="0.07" />

      <g ref={headRef}>
        {/* shoulders / outfit */}
        <path d="M40 200c4-26 20-38 60-38s56 12 60 38Z" fill={merged.outfit} />
        <path d="M92 148h16v18H92z" fill={skinShade} opacity="0.55" />
        {/* neck */}
        <rect x="88" y="132" width="24" height="26" rx="10" fill={merged.skin} />
        <path d="M88 150c4 5 20 5 24 0v8h-24z" fill={skinShade} opacity="0.35" />
        {/* hair behind */}
        <HairBack color={`url(#${gradId}-hair)`} style={merged.hairStyle} />
        {/* ears */}
        <ellipse cx="57" cy="108" rx="7" ry="10" fill={merged.skin} />
        <ellipse cx="143" cy="108" rx="7" ry="10" fill={merged.skin} />
        {merged.accessory === 1 ? (
          <>
            <circle cx="56" cy="118" r="3.2" fill="#f6c453" />
            <circle cx="144" cy="118" r="3.2" fill="#f6c453" />
          </>
        ) : null}
        {/* face */}
        <path
          d="M100 56c-24 0-39 17-39 41 0 24 15 45 39 45s39-21 39-45c0-24-15-41-39-41Z"
          fill={`url(#${gradId}-skin)`}
        />
        <path d="M100 56c-24 0-39 17-39 41 0 6 1 12 3 17 3-20 16-33 36-33s33 13 36 33c2-5 3-11 3-17 0-24-15-41-39-41Z" fill="#ffffff" opacity="0.1" />
        <ellipse cx="63" cy="102" rx="7" ry="18" fill={skinShade} opacity="0.18" />

        {/* brows */}
        <g ref={browsRef}>
          <path d="M74 88c6-4 14-4 19-1" stroke={hairDark} strokeWidth="3.4" strokeLinecap="round" fill="none" />
          <path d="M107 87c5-3 13-3 19 1" stroke={hairDark} strokeWidth="3.4" strokeLinecap="round" fill="none" />
        </g>

        {/* eyes */}
        <g ref={irisRef}>
          <ellipse cx="83" cy="103" rx="10" ry="7" fill="#fdfdfd" />
          <ellipse cx="117" cy="103" rx="10" ry="7" fill="#fdfdfd" />
          <circle cx="84" cy="103" r="5.4" fill={merged.eyes} />
          <circle cx="118" cy="103" r="5.4" fill={merged.eyes} />
          <circle cx="84" cy="103" r="2.4" fill="#141014" />
          <circle cx="118" cy="103" r="2.4" fill="#141014" />
          <circle cx="86" cy="101" r="1.5" fill="#ffffff" opacity="0.9" />
          <circle cx="120" cy="101" r="1.5" fill="#ffffff" opacity="0.9" />
        </g>
        {/* eyelids: scaled down to blink */}
        <g ref={lidsRef} style={{ transformOrigin: '100px 103px' }}>
          <path d="M73 96c4-4 16-4 20 0-4 3-16 3-20 0Z" fill={merged.skin} />
          <path d="M107 96c4-4 16-4 20 0-4 3-16 3-20 0Z" fill={merged.skin} />
          <path d="M73 99c6 4 14 4 20 0" stroke={hairDark} strokeWidth="1.6" fill="none" strokeLinecap="round" />
          <path d="M107 99c6 4 14 4 20 0" stroke={hairDark} strokeWidth="1.6" fill="none" strokeLinecap="round" />
        </g>

        {/* nose */}
        <path d="M100 108c-2 6-3 9 1 11" stroke={skinShade} strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.7" />

        {/* mouth */}
        <g ref={mouthRef}>
          <ellipse ref={innerMouthRef} cx="100" cy="161" rx="11" ry="2" fill="#4a1526" opacity="0" />
          <path d="M89 158c4-3 8-4 11-4s7 1 11 4c-4 2-7 3-11 3s-7-1-11-3Z" fill={merged.lips} />
          <path d="M89 159c4 3 8 4 11 4s7-1 11-4c-3 6-7 8-11 8s-8-2-11-8Z" fill={lipDark} />
        </g>

        {/* blush */}
        <g ref={blushRef} opacity={merged.blush ?? 0.2}>
          <ellipse cx="71" cy="123" rx="9" ry="5" fill="#ff6b8b" />
          <ellipse cx="129" cy="123" rx="9" ry="5" fill="#ff6b8b" />
        </g>

        {/* fringe */}
        <HairFront color={`url(#${gradId}-hair)`} style={merged.hairStyle} />

        {merged.accessory === 2 ? (
          <path d="M86 150c4 6 24 6 28 0" stroke="#f6c453" strokeWidth="2" fill="none" strokeLinecap="round" />
        ) : null}
      </g>
    </svg>
  );
}

export default AiPortrait;
