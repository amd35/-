import { useCallback, useId, useMemo, useRef } from 'react';
import { assetUrl } from '../../lib/api';
import {
  cellFor,
  LUDO_BASE_ORIGIN,
  LUDO_COLOR_HEX,
  LUDO_HOME_SPOT,
  type LudoArt,
  type LudoBoardGeometry,
  type LudoColor,
  type LudoPlayer,
  type LudoState,
} from '../../lib/ludoTypes';
import { LudoFxLayer, type LudoFxEvent } from './LudoFxLayer';
import { usePieceMotion, type PiecePoint } from './usePieceMotion';

interface Props {
  board: LudoBoardGeometry;
  state: LudoState | null;
  players: LudoPlayer[];
  myColor: LudoColor | null;
  /** Piece indexes the player may move with the current dice value. */
  movable?: number[];
  onPiece?: (piece: number) => void;
  /** Non-interactive preview used in the waiting room. */
  preview?: boolean;
  /** Capture / home-entry bursts drawn over the squares. */
  fx?: LudoFxEvent[];
  /** Turns the whole board so the viewer's own base sits at the bottom. */
  rotate?: number;
  /** Equipped board cover (frame artwork). */
  cover?: LudoArt;
}

const COLORS: LudoColor[] = ['green', 'red', 'blue', 'yellow'];

/** Radius of a piece token in board units — sized to sit inside a base pad. */
const PIECE_R = 0.36;
/** Half-size of the square a piece sprite is drawn into. */
const SPRITE_HALF = 0.44;
/** How far apart pieces sharing one path square are fanned out (index = pieces on it). */
const STACK_SPREAD = [0, 0, 0.27, 0.32, 0.36];
/** A stacked piece is drawn smaller, so every token on the square stays visible. */
const STACK_SCALE = [1, 1, 0.76, 0.7, 0.64];

/** The arm of the cross each colour's home column runs through. */
const ARM: Record<LudoColor, [number, number, number, number]> = {
  red: [6, 0, 3, 6],
  blue: [9, 6, 6, 3],
  yellow: [6, 9, 3, 6],
  green: [0, 6, 6, 3],
};

function starPath(cx: number, cy: number, r: number): string {
  const points: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? r : r * 0.44;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    points.push(`${(cx + Math.cos(angle) * radius).toFixed(3)},${(cy + Math.sin(angle) * radius).toFixed(3)}`);
  }
  return `M${points.join(' L')} Z`;
}

function darken(hex: string, amount: number): string {
  const raw = hex.replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const num = Number.parseInt(full || '000000', 16);
  const mix = (channel: number) => Math.max(0, Math.round(channel * (1 - amount)));
  const r = mix((num >> 16) & 255);
  const g = mix((num >> 8) & 255);
  const b = mix(num & 255);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function lighten(hex: string, amount: number): string {
  const raw = hex.replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const num = Number.parseInt(full || '000000', 16);
  const mix = (channel: number) => Math.min(255, Math.round(channel + (255 - channel) * amount));
  const r = mix((num >> 16) & 255);
  const g = mix((num >> 8) & 255);
  const b = mix(num & 255);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

/** Crystal / gold / rare treatment of a piece, tinted by its colour when classic. */
/** The piece artwork of one colour: the admin's per-colour upload wins over the shared sprite. */
function pieceSprite(skin: LudoArt, color: LudoColor): string | null {
  const perColor =
    color === 'green'
      ? skin.spriteGreen
      : color === 'red'
        ? skin.spriteRed
        : color === 'blue'
          ? skin.spriteBlue
          : skin.spriteYellow;
  const raw = perColor || skin.sprite;
  return raw ? (assetUrl(raw.replace('{color}', color)) ?? null) : null;
}

function pieceStops(style: string | undefined, color: LudoColor, fallbackDark?: string): [string, string, string] {
  switch (style) {
    case 'gold':
      return ['#fff9dc', '#f0c24b', '#7d4f0c'];
    case 'crystal':
      return ['#ffffff', '#d7f4ff', '#3f86b6'];
    case 'rare':
      return ['#ffe9ff', '#c96bff', '#3f0f63'];
    case 'royal':
      return ['#f3e9ff', '#9b5bff', '#3d1470'];
    case 'flame':
      return ['#fff1d6', '#ff8a2b', '#8f2b00'];
    default:
      return ['#ffffff', LUDO_COLOR_HEX[color], fallbackDark ?? darken(LUDO_COLOR_HEX[color], 0.5)];
  }
}

/** The reference board: four 6×6 bases, the 52-cell ring, home columns, centre. */
export function LudoBoard({
  board,
  state,
  players,
  myColor,
  movable = [],
  onPiece,
  preview = false,
  fx = [],
  rotate = 0,
  cover,
}: Props) {
  const raw = useId();
  const uid = raw.replace(/[^a-zA-Z0-9]/g, '');

  // Colours with a seated player are the only ones on the table: an empty base is
  // dimmed and its pieces are never drawn, so nobody sees a token nobody owns.
  const seated = useMemo(() => new Set(players.map((player) => player.color)), [players]);
  const skinOf = (color: LudoColor) => players.find((player) => player.color === color)?.skin?.piece ?? {};
  const colorHex = (color: LudoColor) => LUDO_COLOR_HEX[color];

  /** Final square of every piece: base pad, path cell (stacked pieces fan out) or home. */
  const layout = useMemo(() => {
    const items: {
      key: string;
      color: LudoColor;
      piece: number;
      x: number;
      y: number;
      scale: number;
      movable: boolean;
    }[] = [];
    // Count the pieces on each path square first: two or more tokens there are
    // fanned around the cell instead of sitting on top of each other.
    const totals = new Map<string, number>();
    for (const color of COLORS) {
      if (!seated.has(color)) continue;
      for (const step of state?.pieces?.[color] ?? [-1, -1, -1, -1]) {
        if (step < 0 || step >= 56) continue;
        const cell = cellFor(board, color, step);
        if (!cell) continue;
        const cellKey = `${cell[0]}:${cell[1]}`;
        totals.set(cellKey, (totals.get(cellKey) ?? 0) + 1);
      }
    }
    const placed = new Map<string, number>();

    for (const color of COLORS) {
      if (!seated.has(color)) continue;
      const pieces = state?.pieces?.[color] ?? [-1, -1, -1, -1];
      const homePieces = pieces.map((step, piece) => ({ step, piece })).filter((entry) => entry.step >= 56);

      pieces.forEach((step, piece) => {
        let x: number;
        let y: number;
        let scale = 1;
        if (step < 0) {
          // Base pads are exact grid coordinates, already centred on their circle.
          const slot = board.bases[color][piece] ?? board.bases[color][0];
          x = slot[0];
          y = slot[1];
        } else if (step >= 56) {
          const index = Math.max(0, homePieces.findIndex((entry) => entry.piece === piece));
          const spread = (index - (homePieces.length - 1) / 2) * 0.22;
          const vertical = color === 'green' || color === 'blue';
          x = LUDO_HOME_SPOT[color][0] + (vertical ? 0 : spread);
          y = LUDO_HOME_SPOT[color][1] + (vertical ? spread : 0);
        } else {
          const cell = cellFor(board, color, step);
          if (!cell) {
            x = 7.5;
            y = 7.5;
          } else {
            const cellKey = `${cell[0]}:${cell[1]}`;
            const total = Math.min(totals.get(cellKey) ?? 1, STACK_SPREAD.length - 1);
            const index = placed.get(cellKey) ?? 0;
            placed.set(cellKey, index + 1);
            const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
            const spread = STACK_SPREAD[total];
            x = cell[0] + 0.5 + Math.cos(angle) * spread;
            y = cell[1] + 0.5 + Math.sin(angle) * spread;
            scale = STACK_SCALE[total];
          }
        }
        items.push({
          key: `${color}-${piece}`,
          color,
          piece,
          x,
          y,
          scale,
          movable: !preview && myColor === color && movable.includes(piece),
        });
      });
    }
    return items;
  }, [board, state, movable, myColor, preview, seated]);

  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const targetOf = useCallback((color: LudoColor, piece: number): PiecePoint => {
    const found = layoutRef.current.find((item) => item.color === color && item.piece === piece);
    return found ? { x: found.x, y: found.y } : { x: 7.5, y: 7.5 };
  }, []);

  const scaleRef = useRef(new Map<string, number>());
  scaleRef.current = new Map(layout.map((item) => [item.key, item.scale]));
  const scaleOf = useCallback((key: string) => scaleRef.current.get(key) ?? 1, []);

  const { pieceRef, shadowRef } = usePieceMotion(board, state, targetOf, rotate, scaleOf);

  /** One gemstone of the royal frame. */
  const gem = (key: string, cx: number, cy: number, r: number, tint: string) => (
    <g key={key}>
      <circle cx={cx} cy={cy} r={r * 1.55} fill={tint} opacity={0.32} />
      <circle cx={cx} cy={cy} r={r} fill={`url(#gem${uid})`} stroke="#5d3a06" strokeWidth={0.035} />
      <circle cx={cx} cy={cy} r={r} fill={tint} opacity={0.55} />
      <circle cx={cx - r * 0.28} cy={cy - r * 0.3} r={r * 0.34} fill="#ffffff" opacity={0.75} />
    </g>
  );

  return (
    <div
      className={`ludo-board-stage ${preview ? 'preview' : ''}`}
      style={rotate ? { transform: `rotate(${rotate}deg)` } : undefined}
    >
      <svg
        className={`ludo-board-svg ${preview ? 'preview' : ''}`}
        viewBox="-1.05 -1.05 17.1 17.1"
        role="img"
        aria-label="لوحة TON LUDO GOLD"
      >
        <defs>
          <linearGradient id={`frame${uid}`} x1="0" y1="0" x2="0.7" y2="1">
            <stop offset="0%" stopColor="#fff3c4" />
            <stop offset="16%" stopColor="#f3cf6d" />
            <stop offset="38%" stopColor="#c9962f" />
            <stop offset="55%" stopColor="#ffe9a8" />
            <stop offset="74%" stopColor="#a9741f" />
            <stop offset="100%" stopColor="#6b4308" />
          </linearGradient>
          <linearGradient id={`frameBand${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2a1b52" />
            <stop offset="45%" stopColor="#141033" />
            <stop offset="100%" stopColor="#251546" />
          </linearGradient>
          <linearGradient id={`frameSheen${uid}`} x1="0" y1="0" x2="0.6" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.5" />
            <stop offset="42%" stopColor="#ffffff" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.18" />
          </linearGradient>
          <radialGradient id={`gem${uid}`} cx="34%" cy="28%" r="78%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="42%" stopColor="#dff3ff" />
            <stop offset="100%" stopColor="#1d2b52" />
          </radialGradient>
          <radialGradient id={`surface${uid}`} cx="50%" cy="42%" r="72%">
            <stop offset="0%" stopColor="#fffdf4" />
            <stop offset="62%" stopColor="#faf0d9" />
            <stop offset="100%" stopColor="#efdfbf" />
          </radialGradient>
          <radialGradient id={`surfaceShade${uid}`} cx="50%" cy="120%" r="90%">
            <stop offset="0%" stopColor="#000000" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`cellWhite${uid}`} x1="0" y1="0" x2="0.3" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#f2e6cc" />
          </linearGradient>
          {COLORS.map((color) => (
            <linearGradient key={`cell-${color}`} id={`cell${uid}-${color}`} x1="0" y1="0" x2="0.25" y2="1">
              <stop offset="0%" stopColor={lighten(colorHex(color), 0.32)} />
              <stop offset="55%" stopColor={colorHex(color)} />
              <stop offset="100%" stopColor={darken(colorHex(color), 0.32)} />
            </linearGradient>
          ))}
          {COLORS.map((color) => (
            <radialGradient key={`base-${color}`} id={`base${uid}-${color}`} cx="42%" cy="26%" r="82%">
              <stop offset="0%" stopColor={lighten(colorHex(color), 0.16)} />
              <stop offset="58%" stopColor={colorHex(color)} />
              <stop offset="100%" stopColor={darken(colorHex(color), 0.34)} />
            </radialGradient>
          ))}
          {COLORS.map((color) => (
            <linearGradient key={`arm-${color}`} id={`arm${uid}-${color}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={lighten(colorHex(color), 0.72)} />
              <stop offset="100%" stopColor={lighten(colorHex(color), 0.42)} />
            </linearGradient>
          ))}
          {COLORS.map((color) => {
            const skin = skinOf(color);
            const [light, mid, dark] = pieceStops(skin.style, color, skin.dark);
            return (
              <radialGradient key={`p-${color}`} id={`piece${uid}-${color}`} cx="34%" cy="26%" r="82%">
                <stop offset="0%" stopColor={light} />
                <stop offset="38%" stopColor={skin.light ?? light} stopOpacity={0.95} />
                <stop offset="62%" stopColor={mid} />
                <stop offset="100%" stopColor={dark} />
              </radialGradient>
            );
          })}
          <linearGradient id={`gloss${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
            <stop offset="55%" stopColor="#ffffff" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={`pad${uid}`} cx="40%" cy="32%" r="80%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="70%" stopColor="#f6ecd6" />
            <stop offset="100%" stopColor="#dcc9a2" />
          </radialGradient>
          <filter id={`boardShadow${uid}`} x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="0.32" stdDeviation="0.28" floodColor="#1a0a24" floodOpacity="0.7" />
          </filter>
          <clipPath id={`frameClip${uid}`}>
            <rect x={-1.05} y={-1.05} width={17.1} height={17.1} rx={1.35} />
          </clipPath>
          <clipPath id={`surfaceClip${uid}`}>
            <rect x={0} y={0} width={15} height={15} rx={0.4} />
          </clipPath>
          <clipPath id={`bandClip${uid}`}>
            <rect x={-0.36} y={-0.36} width={15.72} height={15.72} rx={0.8} />
          </clipPath>
        </defs>

        {/* the royal frame: a gold body, its violet inset band, then the gems */}
        <g filter={`url(#boardShadow${uid})`}>
          <rect x={-1.05} y={-1.05} width={17.1} height={17.1} rx={1.35} fill={`url(#frame${uid})`} />
        </g>
        <g clipPath={`url(#frameClip${uid})`}>
          <rect x={-1.05} y={-1.05} width={17.1} height={17.1} fill={`url(#frameSheen${uid})`} />
        </g>
        <rect x={-0.98} y={-0.98} width={16.96} height={16.96} rx={1.3} fill="none" stroke="#fff6d4" strokeOpacity={0.55} strokeWidth={0.07} />
        <rect x={-0.5} y={-0.5} width={16} height={16} rx={0.95} fill="none" stroke="#6b4308" strokeOpacity={0.65} strokeWidth={0.07} />
        {/* inner violet band, like the reference frame's blue inset */}
        <rect x={-0.36} y={-0.36} width={15.72} height={15.72} rx={0.8} fill={`url(#frameBand${uid})`} />
        {/* an equipped board cover textures that band only, so the gold stays gold */}
        {cover?.image ? (
          <image
            href={cover.image}
            x={-0.36}
            y={-0.36}
            width={15.72}
            height={15.72}
            preserveAspectRatio="xMidYMid slice"
            opacity={0.45}
            clipPath={`url(#bandClip${uid})`}
          />
        ) : null}
        <rect x={-0.2} y={-0.2} width={15.4} height={15.4} rx={0.68} fill="none" stroke="#ffe9a8" strokeOpacity={0.45} strokeWidth={0.06} />

        {/* gems: four corners + four mid-edges */}
        {gem('g1', -0.62, -0.62, 0.24, '#63d5ff')}
        {gem('g2', 15.62, -0.62, 0.24, '#63d5ff')}
        {gem('g3', 15.62, 15.62, 0.24, '#63d5ff')}
        {gem('g4', -0.62, 15.62, 0.24, '#63d5ff')}
        {gem('g5', 7.5, -0.62, 0.19, '#7dffb0')}
        {gem('g6', 7.5, 15.62, 0.19, '#ff9ecb')}
        {gem('g7', -0.62, 7.5, 0.19, '#ffd166')}
        {gem('g8', 15.62, 7.5, 0.19, '#ffd166')}

        {/* play surface */}
        <g clipPath={`url(#surfaceClip${uid})`}>
          <rect x={0} y={0} width={15} height={15} fill={`url(#surface${uid})`} />

          {/* the four arms of the cross, tinted with their own colour */}
          {COLORS.map((color) => {
            const [ax, ay, aw, ah] = ARM[color];
            return (
              <g key={`arm-${color}`}>
                <rect x={ax} y={ay} width={aw} height={ah} fill={`url(#arm${uid}-${color})`} opacity={0.62} />
                <rect
                  x={ax}
                  y={ay}
                  width={aw}
                  height={ah}
                  fill="none"
                  stroke={darken(colorHex(color), 0.25)}
                  strokeOpacity={0.35}
                  strokeWidth={0.04}
                />
              </g>
            );
          })}

          {/* bases — an empty colour is dimmed instead of showing pieces nobody owns */}
          {COLORS.map((color) => {
            const [bx, by] = LUDO_BASE_ORIGIN[color];
            const active = seated.has(color);
            const cx = bx + 3;
            const cy = by + 3;
            return (
              <g key={`base-${color}`} opacity={active ? 1 : 0.34}>
                <rect x={bx + 0.1} y={by + 0.1} width={5.8} height={5.8} rx={0.7} fill={`url(#base${uid}-${color})`} />
                <rect
                  x={bx + 0.1}
                  y={by + 0.1}
                  width={5.8}
                  height={5.8}
                  rx={0.7}
                  fill="none"
                  stroke="#ffe9a8"
                  strokeOpacity={0.55}
                  strokeWidth={0.07}
                />
                <rect
                  x={bx + 0.32}
                  y={by + 0.32}
                  width={5.36}
                  height={5.36}
                  rx={0.55}
                  fill="none"
                  stroke="#000000"
                  strokeOpacity={0.22}
                  strokeWidth={0.05}
                />
                {/* mandala medallion */}
                <circle cx={cx} cy={cy} r={2.28} fill="#fff8e6" opacity={0.14} />
                <circle cx={cx} cy={cy} r={2.28} fill="none" stroke="#ffe9a8" strokeOpacity={0.5} strokeWidth={0.055} />
                <circle cx={cx} cy={cy} r={1.95} fill="none" stroke="#ffffff" strokeOpacity={0.35} strokeWidth={0.03} />
                <circle cx={cx} cy={cy} r={1.3} fill="none" stroke="#ffffff" strokeOpacity={0.3} strokeWidth={0.03} />
                {Array.from({ length: 16 }, (_, index) => (
                  <ellipse
                    key={`petal-${index}`}
                    cx={cx}
                    cy={cy - 1.62}
                    rx={0.26}
                    ry={0.52}
                    fill="#ffffff"
                    opacity={0.2}
                    transform={`rotate(${(360 / 16) * index} ${cx} ${cy})`}
                  />
                ))}
                {Array.from({ length: 8 }, (_, index) => {
                  const angle = (Math.PI * 2 * index) / 8;
                  return (
                    <circle
                      key={`dot-${index}`}
                      cx={cx + Math.cos(angle) * 1.1}
                      cy={cy + Math.sin(angle) * 1.1}
                      r={0.07}
                      fill="#ffe9a8"
                      opacity={0.55}
                    />
                  );
                })}
                <circle cx={cx} cy={cy} r={0.42} fill="#ffffff" opacity={0.16} />
                {/* an empty spot reads as a slot, never as a white piece */}
                {(active ? board.bases[color] : []).map((slot, index) => (
                  <g key={`pad-${color}-${index}`}>
                    <circle cx={slot[0]} cy={slot[1]} r={0.66} fill="#000000" opacity={0.22} />
                    <circle cx={slot[0]} cy={slot[1]} r={0.62} fill={`url(#pad${uid})`} />
                    <circle
                      cx={slot[0]}
                      cy={slot[1]}
                      r={0.62}
                      fill="none"
                      stroke={darken(colorHex(color), 0.15)}
                      strokeOpacity={0.6}
                      strokeWidth={0.06}
                    />
                    <circle cx={slot[0]} cy={slot[1]} r={0.46} fill="none" stroke="#ffffff" strokeOpacity={0.7} strokeWidth={0.04} />
                  </g>
                ))}
              </g>
            );
          })}

          {/* path cells: a bevelled square per ring cell */}
          {board.ring.map((cell, index) => {
            const owner = COLORS.find((color) => board.start[color] === index) ?? null;
            return (
              <g key={`ring-${index}`}>
                <rect
                  x={cell[0] + 0.055}
                  y={cell[1] + 0.055}
                  width={0.89}
                  height={0.89}
                  rx={0.13}
                  fill={owner ? `url(#cell${uid}-${owner})` : `url(#cellWhite${uid})`}
                  stroke={owner ? darken(colorHex(owner), 0.34) : '#c6ae82'}
                  strokeOpacity={0.85}
                  strokeWidth={0.035}
                />
                <rect x={cell[0] + 0.11} y={cell[1] + 0.11} width={0.78} height={0.36} rx={0.1} fill="#ffffff" opacity={0.28} />
              </g>
            );
          })}

          {/* home columns */}
          {COLORS.map((color) =>
            board.home[color].map((cell, index) => (
              <g key={`${color}-home-${index}`}>
                <rect
                  x={cell[0] + 0.055}
                  y={cell[1] + 0.055}
                  width={0.89}
                  height={0.89}
                  rx={0.13}
                  fill={`url(#cell${uid}-${color})`}
                  stroke={darken(colorHex(color), 0.34)}
                  strokeOpacity={0.85}
                  strokeWidth={0.035}
                />
                <rect x={cell[0] + 0.11} y={cell[1] + 0.11} width={0.78} height={0.36} rx={0.1} fill="#ffffff" opacity={0.3} />
              </g>
            ))
          )}

          {/* safe stars */}
          {board.stars.map((cell, index) => (
            <g key={`star-${index}`}>
              <circle cx={cell[0] + 0.5} cy={cell[1] + 0.5} r={0.36} fill="#ffd166" opacity={0.22} />
              <path d={starPath(cell[0] + 0.5, cell[1] + 0.5, 0.31)} fill="#ffcf5c" stroke="#a9741f" strokeWidth={0.025} />
              <path d={starPath(cell[0] + 0.5, cell[1] + 0.46, 0.2)} fill="#fff6d4" opacity={0.75} />
            </g>
          ))}

          {/* start arrows */}
          {COLORS.map((color) => {
            const startIndex = board.start[color];
            const from = board.ring[startIndex];
            const to = board.ring[(startIndex + 1) % board.ring.length];
            const cx = from[0] + 0.5;
            const cy = from[1] + 0.5;
            const angle = (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
            return (
              <path
                key={`arrow-${color}`}
                d="M0,-0.26 L0.32,0 L0,0.26 Z"
                fill="#ffffff"
                fillOpacity={0.95}
                stroke="#00000033"
                strokeWidth={0.02}
                transform={`translate(${cx} ${cy}) rotate(${angle})`}
              />
            );
          })}

          {/* centre home: four jewels and a gold rosette */}
          <rect x={6} y={6} width={3} height={3} fill="#fff8e6" opacity={0.55} />
          <polygon points="6,6 9,6 7.5,7.5" fill={`url(#cell${uid}-red)`} stroke="#a9741f" strokeWidth={0.04} />
          <polygon points="9,6 9,9 7.5,7.5" fill={`url(#cell${uid}-blue)`} stroke="#a9741f" strokeWidth={0.04} />
          <polygon points="9,9 6,9 7.5,7.5" fill={`url(#cell${uid}-yellow)`} stroke="#a9741f" strokeWidth={0.04} />
          <polygon points="6,9 6,6 7.5,7.5" fill={`url(#cell${uid}-green)`} stroke="#a9741f" strokeWidth={0.04} />
          <circle cx={7.5} cy={7.5} r={0.72} fill="#1a0d24" opacity={0.35} />
          <circle cx={7.5} cy={7.5} r={0.62} fill={`url(#frame${uid})`} />
          <path d={starPath(7.5, 7.5, 0.44)} fill="#fff6d4" opacity={0.9} />
          <circle cx={7.5} cy={7.5} r={0.14} fill="#a9741f" opacity={0.8} />

          <rect x={0} y={0} width={15} height={15} fill={`url(#surfaceShade${uid})`} />
        </g>

        {/* pieces — a real 3D token sprite per colour, with its own ground shadow */}
        {layout.map((item) => {
          const skin = skinOf(item.color);
          const [light, mid, dark] = pieceStops(skin.style, item.color, skin.dark);
          const canMove = item.movable;
          const sprite = pieceSprite(skin, item.color);
          return (
            <g key={item.key}>
              {/* the shadow stays on the ground, upright, even when the board is turned */}
              <ellipse
                ref={shadowRef(item.key)}
                className="ludo-piece-shadow"
                cx={0}
                cy={0.24}
                rx={0.32 * item.scale}
                ry={0.15 * item.scale}
                opacity={0.34}
                transform={`translate(${item.x} ${item.y}) rotate(${-rotate})`}
              />
              <g
                ref={pieceRef(item.key)}
                className={`ludo-piece ${canMove ? 'movable' : ''} ${myColor === item.color ? 'mine' : ''}`}
                transform={`translate(${item.x} ${item.y})`}
                onClick={canMove ? () => onPiece?.(item.piece) : undefined}
                role={canMove ? 'button' : undefined}
                aria-label={canMove ? `تحريك الحجر ${item.piece + 1}` : undefined}
              >
                {/* the token artwork keeps its own light and never turns with the board */}
                <g transform={`rotate(${-rotate})${item.scale === 1 ? '' : ` scale(${item.scale})`}`}>
                  {canMove ? <circle r={0.52} className="ludo-piece-halo" /> : null}
                  {sprite ? (
                    <>
                      <image
                        href={sprite}
                        x={-SPRITE_HALF}
                        y={-SPRITE_HALF - 0.03}
                        width={SPRITE_HALF * 2}
                        height={SPRITE_HALF * 2}
                        preserveAspectRatio="xMidYMid meet"
                      />
                      {canMove ? <circle r={PIECE_R} fill="#ffffff" fillOpacity={0.14} /> : null}
                    </>
                  ) : (
                    <>
                      <circle r={PIECE_R} fill={`url(#piece${uid}-${item.color})`} stroke={light} strokeWidth={0.045} />
                      <circle r={PIECE_R} fill="none" stroke={dark} strokeOpacity={0.65} strokeWidth={0.035} />
                      <circle r={PIECE_R * 0.73} fill={`url(#gloss${uid})`} opacity={0.42} />
                      <ellipse
                        cx={-0.09}
                        cy={-0.13}
                        rx={0.11}
                        ry={0.068}
                        fill="#ffffff"
                        opacity={0.85}
                        transform="rotate(-28 -0.09 -0.13)"
                      />
                      <circle r={PIECE_R} fill="none" stroke={mid} strokeOpacity={0.35} strokeWidth={0.02} />
                    </>
                  )}
                </g>
              </g>
            </g>
          );
        })}
      </svg>
      <LudoFxLayer events={fx} />
    </div>
  );
}
