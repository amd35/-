import { useCallback, useId, useMemo, useRef } from 'react';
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

/** Crystal / gold / rare treatment of a piece, tinted by its colour when classic. */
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

  return (
    <div
      className={`ludo-board-stage ${preview ? 'preview' : ''}`}
      style={rotate ? { transform: `rotate(${rotate}deg)` } : undefined}
    >
      <svg
        className={`ludo-board-svg ${preview ? 'preview' : ''}`}
        viewBox="-0.42 -0.42 15.84 15.84"
        role="img"
        aria-label="لوحة TON LUDO GOLD"
      >
        <defs>
          <linearGradient id={`frame${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f7e3a1" />
            <stop offset="35%" stopColor="#c99a2e" />
            <stop offset="60%" stopColor="#f4d97c" />
            <stop offset="100%" stopColor="#8d6318" />
          </linearGradient>
          <radialGradient id={`frameLight${uid}`} cx="50%" cy="0%" r="90%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.35" />
            <stop offset="60%" stopColor="#000000" stopOpacity="0" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.45" />
          </radialGradient>
          <clipPath id={`frameClip${uid}`}>
            <rect x={-0.42} y={-0.42} width={15.84} height={15.84} rx={0.9} />
          </clipPath>
          {COLORS.map((color) => (
            <radialGradient key={color} id={`base${uid}-${color}`} cx="50%" cy="35%" r="75%">
              <stop offset="0%" stopColor={colorHex(color)} stopOpacity={0.95} />
              <stop offset="100%" stopColor={colorHex(color)} stopOpacity={0.72} />
            </radialGradient>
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
          <filter id={`soft${uid}`} x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="0.05" stdDeviation="0.05" floodColor="#2a1600" floodOpacity="0.5" />
          </filter>
        </defs>

        {/* board cover: a real artwork when one is equipped, gold otherwise */}
        <g clipPath={`url(#frameClip${uid})`}>
          <rect x={-0.42} y={-0.42} width={15.84} height={15.84} rx={0.9} fill={`url(#frame${uid})`} />
          {cover?.image ? (
            <image
              href={cover.image}
              x={-0.42}
              y={-0.42}
              width={15.84}
              height={15.84}
              preserveAspectRatio="xMidYMid slice"
            />
          ) : null}
          <rect x={-0.42} y={-0.42} width={15.84} height={15.84} fill={`url(#frameLight${uid})`} />
        </g>
        <rect x={-0.3} y={-0.3} width={15.6} height={15.6} rx={0.75} fill="none" stroke="#7d5511" strokeOpacity={0.5} strokeWidth={0.04} />
        <rect x={0} y={0} width={15} height={15} rx={0.3} fill="#fdfaf1" />

        {/* grid */}
        <g stroke="#d8c9a6" strokeWidth={0.022} strokeOpacity={0.85}>
          {Array.from({ length: 14 }, (_, i) => (
            <line key={`v${i}`} x1={i + 1} y1={0} x2={i + 1} y2={15} />
          ))}
          {Array.from({ length: 14 }, (_, i) => (
            <line key={`h${i}`} x1={0} y1={i + 1} x2={15} y2={i + 1} />
          ))}
        </g>

        {/* bases — an empty colour is dimmed instead of showing pieces nobody owns */}
        {COLORS.map((color) => {
          const [bx, by] = LUDO_BASE_ORIGIN[color];
          const active = seated.has(color);
          return (
            <g key={`base-${color}`} opacity={active ? 1 : 0.3}>
              <rect x={bx} y={by} width={6} height={6} rx={0.45} fill={`url(#base${uid}-${color})`} />
              <rect x={bx + 0.12} y={by + 0.12} width={5.76} height={5.76} rx={0.4} fill="none" stroke="#ffffff" strokeOpacity={0.4} strokeWidth={0.05} />
              <rect x={bx + 1.1} y={by + 1.1} width={3.8} height={3.8} rx={0.6} fill="#fffdf7" fillOpacity={0.18} />
              {/* an empty spot reads as a slot, never as a white piece */}
              {(active ? board.bases[color] : []).map((slot, index) => (
                <g key={`pad-${color}-${index}`}>
                  <circle
                    cx={slot[0]}
                    cy={slot[1]}
                    r={0.62}
                    fill="#ffffff"
                    fillOpacity={0.14}
                    stroke={colorHex(color)}
                    strokeOpacity={0.75}
                    strokeWidth={0.07}
                  />
                </g>
              ))}
            </g>
          );
        })}

        {/* coloured start cells + home columns */}
        {COLORS.map((color) => {
          const startCell = board.ring[board.start[color]];
          return (
            <g key={`path-${color}`}>
              <rect
                x={startCell[0] + 0.04}
                y={startCell[1] + 0.04}
                width={0.92}
                height={0.92}
                rx={0.14}
                fill={colorHex(color)}
                fillOpacity={0.9}
              />
              {board.home[color].map((cell, index) => (
                <rect
                  key={`${color}-home-${index}`}
                  x={cell[0] + 0.04}
                  y={cell[1] + 0.04}
                  width={0.92}
                  height={0.92}
                  rx={0.14}
                  fill={colorHex(color)}
                  fillOpacity={0.88}
                />
              ))}
            </g>
          );
        })}

        {/* safe stars */}
        {board.stars.map((cell, index) => (
          <path
            key={`star-${index}`}
            d={starPath(cell[0] + 0.5, cell[1] + 0.5, 0.32)}
            fill="#ffffff"
            fillOpacity={0.85}
            stroke="#00000033"
            strokeWidth={0.02}
          />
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
              d="M0,-0.24 L0.3,0 L0,0.24 Z"
              fill="#ffffff"
              fillOpacity={0.9}
              transform={`translate(${cx} ${cy}) rotate(${angle})`}
            />
          );
        })}

        {/* centre home */}
        <g>
          <polygon points="6,6 9,6 7.5,7.5" fill={colorHex('red')} fillOpacity={0.92} />
          <polygon points="9,6 9,9 7.5,7.5" fill={colorHex('blue')} fillOpacity={0.92} />
          <polygon points="9,9 6,9 7.5,7.5" fill={colorHex('yellow')} fillOpacity={0.92} />
          <polygon points="6,9 6,6 7.5,7.5" fill={colorHex('green')} fillOpacity={0.92} />
          <circle cx={7.5} cy={7.5} r={0.55} fill="#fffdf7" fillOpacity={0.9} />
        </g>

        {/* pieces — a real 3D token sprite per colour, with its own ground shadow */}
        {layout.map((item) => {
          const skin = skinOf(item.color);
          const [light, mid, dark] = pieceStops(skin.style, item.color, skin.dark);
          const canMove = item.movable;
          const sprite = skin.sprite ? skin.sprite.replace('{color}', item.color) : null;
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
