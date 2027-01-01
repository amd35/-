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
const PIECE_R = 0.34;
/** Half-size of the square a piece sprite is drawn into. */
const SPRITE_HALF = 0.44;
/** How far apart pieces sharing one path square are fanned out (index = pieces on it). */
const STACK_SPREAD = [0, 0, 0.27, 0.32, 0.36];
/** A stacked piece is drawn smaller, so every token on the square stays visible. */
const STACK_SCALE = [1, 1, 0.76, 0.7, 0.64];
/** The gold crown stamped on every coin. */
const CROWN = 'M-0.17 0.10 L-0.17 -0.06 L-0.085 0.01 L0 -0.12 L0.085 0.01 L0.17 -0.06 L0.17 0.10 Z';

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

/** The piece artwork of one colour: the admin's per-colour upload wins over the drawn coin. */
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

/** The reference table: four flat 6×6 bases, the 52-cell ring, home columns, centre. */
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

  return (
    <div
      className={`ludo-board-stage ${preview ? 'preview' : ''}`}
      style={rotate ? { transform: `rotate(${rotate}deg)` } : undefined}
    >
      <svg
        className={`ludo-board-svg ${preview ? 'preview' : ''}`}
        viewBox="-1.15 -1.15 17.3 17.3"
        role="img"
        aria-label="لوحة لودو"
      >
        <defs>
          {/* the wooden table frame */}
          <linearGradient id={`wood${uid}`} x1="0" y1="0" x2="0.55" y2="1">
            <stop offset="0%" stopColor="#9c6538" />
            <stop offset="35%" stopColor="#7d4a28" />
            <stop offset="70%" stopColor="#6a3c1e" />
            <stop offset="100%" stopColor="#54301a" />
          </linearGradient>
          <linearGradient id={`woodSheen${uid}`} x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.26" />
            <stop offset="45%" stopColor="#ffffff" stopOpacity="0.03" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.22" />
          </linearGradient>
          <linearGradient id={`surface${uid}`} x1="0" y1="0" x2="0.2" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#eef1f4" />
          </linearGradient>
          {COLORS.map((color) => (
            <linearGradient key={`base-${color}`} id={`base${uid}-${color}`} x1="0" y1="0" x2="0.35" y2="1">
              <stop offset="0%" stopColor={lighten(colorHex(color), 0.12)} />
              <stop offset="60%" stopColor={colorHex(color)} />
              <stop offset="100%" stopColor={darken(colorHex(color), 0.08)} />
            </linearGradient>
          ))}
          {COLORS.map((color) => (
            <radialGradient key={`circle-${color}`} id={`circle${uid}-${color}`} cx="46%" cy="34%" r="72%">
              <stop offset="0%" stopColor={darken(colorHex(color), 0.05)} />
              <stop offset="100%" stopColor={darken(colorHex(color), 0.2)} />
            </radialGradient>
          ))}
          <radialGradient id={`coin${uid}`} cx="34%" cy="26%" r="82%">
            <stop offset="0%" stopColor="#fff8d8" />
            <stop offset="42%" stopColor="#f2c249" />
            <stop offset="100%" stopColor="#a3701a" />
          </radialGradient>
          <radialGradient id={`coinFace${uid}`} cx="38%" cy="30%" r="76%">
            <stop offset="0%" stopColor="#ffe9a6" />
            <stop offset="100%" stopColor="#d9a22c" />
          </radialGradient>
          <filter id={`boardShadow${uid}`} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="0.34" stdDeviation="0.3" floodColor="#160a20" floodOpacity="0.65" />
          </filter>
          <clipPath id={`frameClip${uid}`}>
            <rect x={-1} y={-1} width={17} height={17} rx={1.1} />
          </clipPath>
          <clipPath id={`surfaceClip${uid}`}>
            <rect x={0} y={0} width={15} height={15} rx={0.22} />
          </clipPath>
        </defs>

        {/* the wooden frame around the table */}
        <g filter={`url(#boardShadow${uid})`}>
          <rect x={-1} y={-1} width={17} height={17} rx={1.1} fill={`url(#wood${uid})`} />
        </g>
        <g clipPath={`url(#frameClip${uid})`}>
          <rect x={-1} y={-1} width={17} height={17} fill={`url(#woodSheen${uid})`} />
          {/* an equipped board cover textures the frame, so the wood stays a frame */}
          {cover?.image ? (
            <image
              href={cover.image}
              x={-1}
              y={-1}
              width={17}
              height={17}
              preserveAspectRatio="xMidYMid slice"
              opacity={0.92}
              clipPath={`url(#frameClip${uid})`}
            />
          ) : null}
        </g>
        <rect
          x={-0.9}
          y={-0.9}
          width={16.8}
          height={16.8}
          rx={1.02}
          fill="none"
          stroke="#e6b981"
          strokeOpacity={0.4}
          strokeWidth={0.06}
        />
        <rect
          x={-0.24}
          y={-0.24}
          width={15.48}
          height={15.48}
          rx={0.4}
          fill="none"
          stroke="#3d2110"
          strokeOpacity={0.7}
          strokeWidth={0.1}
        />

        {/* play surface */}
        <g clipPath={`url(#surfaceClip${uid})`}>
          <rect x={0} y={0} width={15} height={15} fill={`url(#surface${uid})`} />

          {/* the four bases: a flat colour block with one big circle and four pads */}
          {COLORS.map((color) => {
            const [bx, by] = LUDO_BASE_ORIGIN[color];
            const active = seated.has(color);
            const cx = bx + 3;
            const cy = by + 3;
            // an unseated base keeps its colour but loses its pads, so the table
            // still reads like the reference without showing a piece nobody owns
            return (
              <g key={`base-${color}`} opacity={active ? 1 : 0.72}>
                <rect x={bx} y={by} width={6} height={6} fill={`url(#base${uid}-${color})`} />
                <circle cx={cx} cy={cy} r={2.42} fill={`url(#circle${uid}-${color})`} />
                <circle cx={cx} cy={cy} r={2.42} fill="none" stroke="#000000" strokeOpacity={0.12} strokeWidth={0.05} />
                {/* an empty spot reads as a slot, never as a white piece */}
                {(active ? board.bases[color] : []).map((slot, index) => (
                  <g key={`pad-${color}-${index}`}>
                    <circle cx={slot[0]} cy={slot[1]} r={0.62} fill={darken(colorHex(color), 0.26)} />
                    <circle cx={slot[0]} cy={slot[1]} r={0.62} fill="none" stroke="#000000" strokeOpacity={0.16} strokeWidth={0.04} />
                    <circle cx={slot[0]} cy={slot[1] - 0.06} r={0.42} fill="#000000" opacity={0.12} />
                  </g>
                ))}
              </g>
            );
          })}

          {/* the ring: white squares, the four starts in their own colour */}
          {board.ring.map((cell, index) => {
            const owner = COLORS.find((color) => board.start[color] === index) ?? null;
            return (
              <rect
                key={`ring-${index}`}
                x={cell[0]}
                y={cell[1]}
                width={1}
                height={1}
                fill={owner ? colorHex(owner) : '#ffffff'}
                stroke={owner ? darken(colorHex(owner), 0.22) : '#c8cfd6'}
                strokeWidth={0.035}
              />
            );
          })}

          {/* home columns */}
          {COLORS.map((color) =>
            board.home[color].map((cell, index) => (
              <rect
                key={`${color}-home-${index}`}
                x={cell[0]}
                y={cell[1]}
                width={1}
                height={1}
                fill={colorHex(color)}
                stroke={darken(colorHex(color), 0.22)}
                strokeWidth={0.035}
              />
            ))
          )}

          {/* safe squares: a grey star on the white cell */}
          {board.stars.map((cell, index) => (
            <path
              key={`star-${index}`}
              d={starPath(cell[0] + 0.5, cell[1] + 0.5, 0.34)}
              fill="#9aa4ad"
              stroke="#7d8790"
              strokeWidth={0.02}
              strokeLinejoin="round"
            />
          ))}

          {/* the white «اخرج» arrow on each start square */}
          {COLORS.map((color) => {
            const cell = board.ring[board.start[color]];
            if (!cell) return null;
            return (
              <g key={`arrow-${color}`} transform={`translate(${cell[0] + 0.5} ${cell[1] + 0.5})`}>
                <path
                  d="M-0.2 0.14 A 0.21 0.21 0 1 1 0.05 -0.21"
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={0.09}
                  strokeLinecap="round"
                />
                <path d="M0.03 -0.33 L0.21 -0.19 L0.02 -0.08 Z" fill="#ffffff" />
              </g>
            );
          })}

          {/* centre: the four winning triangles */}
          <rect x={6} y={6} width={3} height={3} fill="#ffffff" />
          <polygon points="6,6 6,9 7.5,7.5" fill={colorHex('green')} stroke="#ffffff" strokeWidth={0.04} />
          <polygon points="6,6 9,6 7.5,7.5" fill={colorHex('yellow')} stroke="#ffffff" strokeWidth={0.04} />
          <polygon points="9,6 9,9 7.5,7.5" fill={colorHex('blue')} stroke="#ffffff" strokeWidth={0.04} />
          <polygon points="6,9 9,9 7.5,7.5" fill={colorHex('red')} stroke="#ffffff" strokeWidth={0.04} />
        </g>

        {/* pieces — a gold coin with a crown, ringed in the player's colour */}
        {layout.map((item) => {
          const skin = skinOf(item.color);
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
                opacity={0.3}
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
                {/* the coin keeps its own light and never turns with the board */}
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
                      <circle r={PIECE_R + 0.02} fill="#000000" opacity={0.22} cy={0.05} />
                      {/* a coloured rim keeps every player's coin readable, the face stays gold */}
                      <circle r={PIECE_R} fill={colorHex(item.color)} />
                      <circle
                        r={PIECE_R * 0.86}
                        fill={`url(#coin${uid})`}
                        stroke={darken(colorHex(item.color), 0.4)}
                        strokeWidth={0.025}
                      />
                      <circle r={PIECE_R * 0.68} fill={`url(#coinFace${uid})`} />
                      <path d={CROWN} fill="#8a5a10" opacity={0.9} transform="scale(0.92)" />
                      <ellipse cx={-0.1} cy={-0.16} rx={0.09} ry={0.055} fill="#ffffff" opacity={0.75} transform="rotate(-28 -0.1 -0.16)" />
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
