import { memo, useId } from 'react';
import type { BadgeDesign, BadgeRarityDef } from '../../lib/badges';
import { rarityOf } from '../../lib/badges';

/**
 * BadgeArt — the CRIMSON RED LUXURY CRYSTAL renderer.
 *
 * Every badge is drawn from its own server-side design spec (shape · emblem ·
 * ornament · pattern · gems · hue · metal). Nothing is a bitmap, so the same
 * badge stays crisp in a 22px chip beside a name and in a 120px catalog card,
 * and 1060 badges really are 1060 different drawings.
 */

const EMBLEMS: Record<string, string> = {
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-4 0-7 2-7 5v1h14v-1c0-3-3-5-7-5Z',
  heart: 'M12 20s-7-4.4-7-9a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 4.6-7 9-7 9Z',
  star: 'M12 3l2.6 5.6 6.1.8-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.4l6.1-.8Z',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Zm10 2.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  sparkle: 'M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8Z',
  handshake: 'M3 12l3-3 4 2 2-2 4 3 3-2v6l-4 3-4-3-4 2-4-4Z',
  key: 'M15 4a5 5 0 1 0 3 8l3 3v3h-3v3h-4l-2-2 3-3a5 5 0 0 1 0-12Z',
  bell: 'M12 3a5 5 0 0 0-5 5v4l-2 4h14l-2-4V8a5 5 0 0 0-5-5Zm0 18a3 3 0 0 0 3-3H9a3 3 0 0 0 3 3Z',
  fire: 'M12 2c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3-1-4 1-7 1-9Z',
  flame: 'M12 2c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3-1-4 1-7 1-9Z',
  sun: 'M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm0-4v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19',
  leaf: 'M20 4C10 4 4 9 4 16c0 2 1 4 1 4s3-9 15-11c-1 3-4 5-8 6 4 1 8-2 8-11Z',
  rocket: 'M12 2c4 3 5 8 3 13l-3 3-3-3C7 10 8 5 12 2Zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM8 17l-2 5 5-2m5-3 2 5-5-2',
  moon: 'M15 3a9 9 0 1 0 6 15A7 7 0 0 1 15 3Z',
  flower: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0-6c2 0 3 2 3 4s-1 3-3 3-3-1-3-3 1-4 3-4Zm0 18c-2 0-3-2-3-4s1-3 3-3 3 1 3 3-1 4-3 4Z',
  shield: 'M12 2l8 3v6c0 5-3 9-8 11-5-2-8-6-8-11V5Z',
  crown: 'M3 8l4 4 5-7 5 7 4-4v10H3Z',
  medal: 'M8 2h8l-2 6h-4ZM12 9a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z',
  scroll: 'M5 4h12a3 3 0 0 1 3 3v11H7a2 2 0 0 0-2 2V4Zm3 4h9M8 12h9',
  quill: 'M20 3c-6 1-10 5-11 11l-2 5 5-2C18 16 20 9 20 3Z',
  scales: 'M12 3v18M5 7l7-2 7 2M5 7l-3 7h6Zm14 0 3 7h-6Z',
  briefcase: 'M4 8h16v11H4Zm5 0V5h6v3',
  coin: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm1 4v2c2 0 3 1 3 2s-1 2-3 2v2m-1-8v2c-2 0-3 1-3 2s1 2 3 2v2',
  gem: 'M8 4h8l4 6-8 10L4 10Z',
  truck: 'M2 8h10v8H2Zm10 3h4l3 3v2h-7Z',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2Z',
  vault: 'M4 4h16v16H4Zm8 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  seal: 'M12 2l3 2 3-1 1 3 3 2-2 3 2 3-3 2-1 3-3-1-3 2-3-2-3 1-1-3-3-2 2-3-2-3 3-2 1-3 3 1Z',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3Zm-6 9a6 6 0 0 0 12 0M12 18v3',
  speaker: 'M4 9h4l5-4v14l-5-4H4Z',
  music: 'M9 18V6l10-2v12M9 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm10-2a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  theater: 'M4 4h16v10a8 8 0 0 1-16 0Z',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 0c3 3 3 15 0 18M3 12h18',
  castle: 'M4 20V9l3 2 3-2 2 2 2-2 3 2 3-2v11Z',
  flag: 'M6 3v18M6 4h12l-3 4 3 4H6',
  scepter: 'M12 3v10m0 0-3 8m3-8 3 8M9 3h6',
  tower: 'M7 21V8l5-4 5 4v13Zm3-9h4v4h-4Z',
  dice: 'M5 5h14v14H5Z',
  horse: 'M5 20l2-6 4-3-1-4 3-3 3 2 1 4 3 2-1 8h-3l-1-4-3 1-2 3Z',
  pawn: 'M12 3a3 3 0 0 1 2 5l2 6H8l2-6a3 3 0 0 1 2-5Zm-5 13h10l2 4H5Z',
  trophy: 'M7 4h10v4a5 5 0 0 1-10 0Zm-2 1h2v4H5Zm14 0h-2v4h2ZM11 13h2v5h4v3H7v-3h4Z',
  sword: 'M14 3l7 0-1 7-9 9-4-4Z',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z',
  cards: 'M6 4h9v12H6Zm3 3v9h9V7',
  ball: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v10M7 7l10 10M17 7L7 17',
  joker: 'M12 3l4 4-1 3 4 3-4 3 1 3-4 2-4-2 1-3-4-3 4-3-1-3Z',
  queen: 'M6 20l2-10 4 4 4-4 2 10Z',
  disc: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  pocket: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  hand: 'M8 20V9a2 2 0 0 1 4 0v5-7a2 2 0 0 1 4 0v7-5a2 2 0 0 1 4 0v8l-3 4Z',
  bolt: 'M13 2 4 14h6l-1 8 9-12h-6Z',
  circle: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z',
  roulette: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v14M4 12h16M6 6l12 12M18 6L6 18',
  team: 'M9 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm9 1a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM3 20v-2c0-3 3-4 6-4s6 1 6 4v2Zm14 0v-2c0-2-1-3-2-3.5 3 .2 6 1.2 6 3.5v2Z',
  chat: 'M3 5h18v11H9l-6 5Z',
  book: 'M4 4h7v16H4Zm9 0h7v16h-7Z',
  smile: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM8 10h.01M16 10h.01M8 14c1 2 7 2 8 0',
  video: 'M3 6h11v12H3Zm13 4 5-3v10l-5-3Z',
  phone: 'M6 3h4l2 5-3 2a10 10 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2Z',
  wave: 'M2 12c2-4 4 4 6 0s4 4 6 0 4 4 6 0',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l4 3',
  gift: 'M3 9h18v4H3Zm2 6h14v6H5ZM12 9V5a2 2 0 1 1 2 2h-2Zm0 0a2 2 0 1 0-2-2h2Z',
  rose: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 8v9m0-5 4-3m-4 6-4-3',
  ribbon: 'M9 3h6l-2 6 4 3-5 9-5-9 4-3Z',
  box: 'M4 8l8-4 8 4v9l-8 4-8-4Z',
  camera: 'M3 8h5l2-3h4l2 3h5v11H3Zm9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  palette: 'M12 3a9 9 0 0 0 0 18c2 0 2-2 1-3s0-3 2-3h2a4 4 0 0 0 4-4c0-4-4-8-9-8Z',
  film: 'M3 5h18v14H3Zm0 5h18M3 14h18M8 5v14m8-14v14',
  lightbulb: 'M9 3a5 5 0 0 0-2 9v3h10v-3a5 5 0 0 0-2-9Zm1 15h4',
  brush: 'M4 20c3 0 5-2 5-5l9-9-3-3-9 9c-3 0-5 2-5 5Z',
  calendar: 'M3 6h18v15H3Zm0 5h18M8 3v4m8-4v4',
  mask: 'M3 6h18v7a9 9 0 0 1-18 0Zm4 4h.01M17 10h.01M8 15c2 2 6 2 8 0',
  balloon: 'M12 3a5 5 0 0 1 5 5c0 4-5 8-5 8s-5-4-5-8a5 5 0 0 1 5-5Zm0 13v5',
  cake: 'M4 20h16v-6H4Zm0-6c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2M12 8V4',
  chart: 'M4 20V10m5 10V4m5 16v-7m5 7V8',
  dragon: 'M3 12c4-6 10-6 12-2l3-2 3 2-3 3 1 5-4-2-3 3-2-4-4-1Z',
  phoenix: 'M12 3c3 3 3 6 1 8 4-1 6 1 7 4l-5-1 1 4-4-2-4 2 1-4-5 1c1-3 3-5 7-4-2-2-2-5 1-8Z',
  eagle: 'M12 4l4 3 5-1-3 4 2 3-5-1-3 4-3-4-5 1 2-3-3-4 5 1Z',
  throne: 'M5 21V9l3 2 4-4 4 4 3-2v12Z',
  lion: 'M12 4a5 5 0 0 1 5 5c0 3-2 5-5 5s-5-2-5-5a5 5 0 0 1 5-5Zm-5 3-3-2m13 2 3-2M7 14l-2 3m12-3 2 3M9 19h6',
  skull: 'M12 3a7 7 0 0 0-4 12v3h8v-3a7 7 0 0 0-4-12Zm-3 6h.01M15 9h.01M10 15h4',
  wings: 'M12 8c-2-4-6-4-8-2 2 0 3 2 3 4 0 4 3 6 5 7Zm0 0c2-4 6-4 8-2-2 0-3 2-3 4 0 4-3 6-5 7Z',
  image: 'M3 5h18v14H3Zm3 9 4-4 3 3 3-3 4 4',
};

const SHAPE_PATHS: Record<string, string> = {
  shield: 'M50 6 L88 21 V52 C88 75 70 89 50 96 C30 89 12 75 12 52 V21 Z',
  crown: 'M10 74 L10 32 L31 50 L50 20 L69 50 L90 32 L90 74 Z',
  star: 'M50 5 L62 36 L95 39 L70 60 L78 93 L50 75 L22 93 L30 60 L5 39 L38 36 Z',
  hex: 'M50 4 L89 27 V73 L50 96 L11 73 V27 Z',
  round: 'M50 5 A45 45 0 1 1 49.9 5 Z',
  diamond: 'M50 4 L93 50 L50 96 L7 50 Z',
  laurel: 'M50 4 C74 12 90 30 90 55 C90 79 72 95 50 97 C28 95 10 79 10 55 C10 30 26 12 50 4 Z',
  wing: 'M50 7 L84 25 L73 46 L90 50 L63 63 L50 95 L37 63 L10 50 L27 46 L16 25 Z',
  gem: 'M50 6 L75 34 L50 94 L25 34 Z',
  banner: 'M14 10 H86 V70 L50 94 L14 70 Z',
  octagon: 'M31 5 H69 L95 31 V69 L69 95 H31 L5 69 V31 Z',
  crest: 'M50 5 C71 5 87 16 91 31 V58 C91 79 71 93 50 97 C29 93 9 79 9 58 V31 C13 16 29 5 50 5 Z',
};

interface Props {
  design: {
    shape?: string;
    emblem?: string;
    ornament?: string;
    pattern?: string;
    gems?: number;
    hue?: number;
    metal?: string;
    glow?: string;
    animated?: boolean;
    facets?: number;
  };
  rarity?: string;
  imageUrl?: string | null;
  size?: number;
  className?: string;
  title?: string;
}

function BadgeArtBase({ design, rarity, imageUrl, size = 64, className = '', title }: Props) {
  const uid = useId().replace(/[:]/g, '');
  const def = rarityOf(rarity ?? 'common');
  const shape = design.shape && SHAPE_PATHS[design.shape] ? design.shape : 'crest';
  const body = SHAPE_PATHS[shape];
  const metal: string = design.metal || def.metal;
  const glow: string = design.glow || def.glow;
  const hue = Number(design.hue ?? 348);
  const gems = Math.max(0, Math.min(6, Number(design.gems ?? def.gems)));
  const ornament = design.ornament ?? 'ring';
  const pattern = design.pattern ?? 'plain';
  const animated = design.animated ?? def.animated;
  const emblemPath = EMBLEMS[design.emblem ?? 'star'] ?? EMBLEMS.star;

  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={title ?? ''}
        className={`badge-art badge-art-img ${className}`}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
      />
    );
  }

  const gid = `bg-${uid}`;
  const mid = `bm-${uid}`;
  const bodyGrad = `bb-${uid}`;
  const clip = `bc-${uid}`;

  return (
    <svg
      className={`badge-art${animated ? ' is-animated' : ''} ${className}`}
      viewBox="0 0 100 100"
      width={size}
      height={size}
      role="img"
      aria-label={title ?? 'وسام'}
    >
      <defs>
        <radialGradient id={bodyGrad} cx="35%" cy="25%" r="85%">
          <stop offset="0%" stopColor={`hsl(${hue} 78% 46%)`} />
          <stop offset="52%" stopColor={`hsl(${hue} 84% 26%)`} />
          <stop offset="100%" stopColor={`hsl(${hue} 88% 12%)`} />
        </radialGradient>
        <linearGradient id={mid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="28%" stopColor={metal} />
          <stop offset="55%" stopColor="#5b6570" />
          <stop offset="78%" stopColor={metal} />
          <stop offset="100%" stopColor="#ffffff" />
        </linearGradient>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={glow} stopOpacity="0.95" />
          <stop offset="100%" stopColor={glow} stopOpacity="0" />
        </linearGradient>
        <clipPath id={clip}>
          <path d={body} />
        </clipPath>
      </defs>

      {/* halo */}
      <circle cx="50" cy="50" r="48" fill={`url(#${gid})`} opacity="0.22" />

      {/* metal frame */}
      <path d={body} fill={`url(#${mid})`} />
      <path d={body} fill={`url(#${bodyGrad})`} transform="translate(50 50) scale(0.9) translate(-50 -50)" />

      {/* engraved pattern inside the crystal */}
      <g clipPath={`url(#${clip})`} opacity="0.5">
        {pattern === 'rays' && (
          <g stroke={glow} strokeWidth="1.4" strokeLinecap="round">
            {Array.from({ length: 12 }).map((_, i) => {
              const a = (i * 30 * Math.PI) / 180;
              return (
                <line
                  key={i}
                  x1={50 + Math.cos(a) * 14}
                  y1={50 + Math.sin(a) * 14}
                  x2={50 + Math.cos(a) * 46}
                  y2={50 + Math.sin(a) * 46}
                />
              );
            })}
          </g>
        )}
        {pattern === 'radial' && (
          <g stroke={glow} strokeWidth="1" opacity="0.8">
            {[18, 26, 34, 42].map((r) => (
              <circle key={r} cx="50" cy="50" r={r} fill="none" />
            ))}
          </g>
        )}
        {pattern === 'grid' && (
          <g stroke={glow} strokeWidth="0.8" opacity="0.65">
            {[20, 32, 44, 56, 68, 80].map((v) => (
              <line key={`v${v}`} x1={v} y1="0" x2={v} y2="100" />
            ))}
            {[20, 32, 44, 56, 68, 80].map((v) => (
              <line key={`h${v}`} x1="0" y1={v} x2="100" y2={v} />
            ))}
          </g>
        )}
        {pattern === 'swirl' && (
          <g stroke={glow} strokeWidth="1.6" fill="none" opacity="0.7">
            {[0, 1, 2].map((i) => (
              <path key={i} d={`M20 ${34 + i * 16} C36 ${16 + i * 16} 64 ${52 + i * 12} 80 ${30 + i * 16}`} />
            ))}
          </g>
        )}
        {pattern === 'crystal' && (
          <g fill={glow} opacity="0.35">
            <path d="M50 8 L70 50 L50 92 L30 50 Z" />
            <path d="M8 50 L50 34 L92 50 L50 66 Z" opacity="0.5" />
          </g>
        )}
        {pattern === 'mesh' && (
          <g stroke={glow} strokeWidth="0.9" opacity="0.55">
            {Array.from({ length: 6 }).map((_, i) => (
              <line key={`a${i}`} x1={-10 + i * 20} y1="0" x2={30 + i * 20} y2="100" />
            ))}
            {Array.from({ length: 6 }).map((_, i) => (
              <line key={`b${i}`} x1={110 - i * 20} y1="0" x2={70 - i * 20} y2="100" />
            ))}
          </g>
        )}
        {/* specular highlight — the glass */}
        <ellipse cx="34" cy="26" rx="26" ry="16" fill="#ffffff" opacity="0.22" transform="rotate(-24 34 26)" />
        <ellipse cx="72" cy="76" rx="18" ry="9" fill={glow} opacity="0.2" transform="rotate(-24 72 76)" />
      </g>

      {/* ornaments */}
      {ornament === 'ring' && (
        <circle cx="50" cy="50" r="46" fill="none" stroke={`url(#${mid})`} strokeWidth="2.2" opacity="0.9" />
      )}
      {ornament === 'double' && (
        <>
          <circle cx="50" cy="50" r="47" fill="none" stroke={`url(#${mid})`} strokeWidth="1.6" />
          <circle cx="50" cy="50" r="41" fill="none" stroke={glow} strokeWidth="0.9" opacity="0.7" />
        </>
      )}
      {ornament === 'spikes' && (
        <g stroke={`url(#${mid})`} strokeWidth="2" strokeLinecap="round">
          {Array.from({ length: 16 }).map((_, i) => {
            const a = (i * 22.5 * Math.PI) / 180;
            return (
              <line
                key={i}
                x1={50 + Math.cos(a) * 44}
                y1={50 + Math.sin(a) * 44}
                x2={50 + Math.cos(a) * 50}
                y2={50 + Math.sin(a) * 50}
              />
            );
          })}
        </g>
      )}
      {ornament === 'dots' && (
        <g fill={metal}>
          {Array.from({ length: 12 }).map((_, i) => {
            const a = (i * 30 * Math.PI) / 180;
            return <circle key={i} cx={50 + Math.cos(a) * 45} cy={50 + Math.sin(a) * 45} r="1.9" />;
          })}
        </g>
      )}
      {ornament === 'laurel' && (
        <g stroke={metal} strokeWidth="2" fill="none" opacity="0.9">
          <path d="M50 96 C18 84 12 52 26 26" />
          <path d="M50 96 C82 84 88 52 74 26" />
        </g>
      )}
      {ornament === 'rays' && (
        <g stroke={glow} strokeWidth="1.4" opacity="0.75" strokeLinecap="round">
          {Array.from({ length: 8 }).map((_, i) => {
            const a = (i * 45 * Math.PI) / 180;
            return (
              <line
                key={i}
                x1={50 + Math.cos(a) * 47}
                y1={50 + Math.sin(a) * 47}
                x2={50 + Math.cos(a) * 55}
                y2={50 + Math.sin(a) * 55}
              />
            );
          })}
        </g>
      )}
      {ornament === 'chevron' && (
        <g stroke={metal} strokeWidth="1.8" fill="none">
          <path d="M30 84 L50 92 L70 84" />
          <path d="M33 76 L50 83 L67 76" opacity="0.7" />
        </g>
      )}
      {ornament === 'studs' && (
        <g fill={metal}>
          {[22, 50, 78].map((x) => (
            <circle key={x} cx={x} cy="90" r="2.2" />
          ))}
          {[22, 50, 78].map((x) => (
            <circle key={`t${x}`} cx={x} cy="12" r="1.8" opacity="0.85" />
          ))}
        </g>
      )}

      {/* gems on the rim */}
      {Array.from({ length: gems }).map((_, i) => {
        const angle = (-90 + (360 / Math.max(gems, 1)) * i) * (Math.PI / 180);
        const cx = 50 + Math.cos(angle) * 43;
        const cy = 50 + Math.sin(angle) * 43;
        return (
          <g key={i}>
            <circle cx={cx} cy={cy} r="4" fill={metal} opacity="0.95" />
            <circle cx={cx} cy={cy} r="2.4" fill={glow} />
            <circle cx={cx - 0.7} cy={cy - 0.7} r="0.9" fill="#fff" opacity="0.9" />
          </g>
        );
      })}

      {/* emblem */}
      <g transform="translate(50 52) scale(1.55) translate(-12 -12)">
        <path
          d={emblemPath}
          fill={`url(#${mid})`}
          stroke={`hsl(${hue} 90% 8%)`}
          strokeWidth="0.6"
          strokeLinejoin="round"
        />
      </g>

      {/* outer crystal edge */}
      <path d={body} fill="none" stroke={`url(#${mid})`} strokeWidth="2.4" strokeLinejoin="round" />
      <path d={body} fill="none" stroke="#ffffff" strokeWidth="0.7" opacity="0.45" strokeLinejoin="round" />
    </svg>
  );
}

export const BadgeArt = memo(BadgeArtBase);

/** Small crystal next to a name. */
export function BadgeChip({
  badge,
  size = 22,
  showName = false,
}: {
  badge: { design?: BadgeDesign; rarity?: string; nameAr?: string; imageUrl?: string | null } | null;
  size?: number;
  showName?: boolean;
}) {
  if (!badge) return null;
  const design: Props['design'] = badge.design ?? {};
  return (
    <span className="badge-chip" title={badge.nameAr ?? 'وسام'}>
      <BadgeArt design={design} rarity={badge.rarity} imageUrl={badge.imageUrl} size={size} title={badge.nameAr} />
      {showName && badge.nameAr ? <span className="badge-chip-name">{badge.nameAr}</span> : null}
    </span>
  );
}

export function rarityLabel(rarity?: string): string {
  return rarityOf(rarity ?? 'common').label;
}

export type { BadgeRarityDef };
