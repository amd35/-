import { useCallback, useId, useMemo, useRef } from 'react';
import {
  cellFor,
  LUDO_BASE_ORIGIN,
  LUDO_COLOR_HEX,
  LUDO_HOME_SPOT,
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
}

const COLORS: LudoColor[] = ['green', 'red', 'blue', 'yellow'];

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
}: Props) {
  const raw = useId();
  const uid = raw.replace(/[^a-zA-Z0-9]/g, '');

  const piecesOf = (color: LudoColor): number[] => state?.pieces?.[color] ?? [-1, -1, -1, -1];
  // Colours without a seated player keep their pieces on the board (as in the
  // reference artwork) but faded, so nobody wonders whose blue piece that is.
  const seated = new Set(players.map((player) => player.color));
  const skinOf = (color: LudoColor) => players.find((player) => player.color === color)?.skin?.piece ?? {};
  const colorHex = (color: LudoColor) => LUDO_COLOR_HEX[color];

  /** Final square of every piece: base slot, path cell (stacked pieces fan out) or home. */
  const layout = useMemo(() => {
    const items: {
      key: string;
      color: LudoColor;
      piece: number;
      x: number;
      y: number;
      movable: boolean;
      seated: boolean;
    }[] = [];
    const stacks = new Map<string, number>();

    for (const color of COLORS) {
      const pieces = state?.pieces?.[color] ?? [-1, -1, -1, -1];
      const homePieces = pieces.map((step, piece) => ({ step, piece })).filter((entry) => entry.step >= 56);

      pieces.forEach((step, piece) => {
        let x: number;
        let y: number;
        if (step < 0) {
          const slot = board.bases[color][piece];
          x = slot[0] + 0.5;
          y = slot[1] + 0.5;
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
            const key = `${cell[0]}:${cell[1]}`;
            const index = stacks.get(key) ?? 0;
            stacks.set(key, index + 1);
            x = cell[0] + 0.5 + (index ? Math.cos((index * Math.PI) / 2) * 0.17 : 0);
            y = cell[1] + 0.5 + (index ? Math.sin((index * Math.PI) / 2) * 0.17 : 0);
          }
        }
        items.push({
          key: `${color}-${piece}`,
          color,
          piece,
          x,
          y,
          movable: !preview && myColor === color && movable.includes(piece),
          seated: seated.has(color),
        });
      });
    }
    return items;
  }, [board, state, movable, myColor, preview, players]);

  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const targetOf = useCallback((color: LudoColor, piece: number): PiecePoint => {
    const found = layoutRef.current.find((item) => item.color === color && item.piece === piece);
    return found ? { x: found.x, y: found.y } : { x: 7.5, y: 7.5 };
  }, []);

  const { pieceRef, shadowRef } = usePieceMotion(board, state, targetOf);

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

        {/* golden frame + board surface */}
        <rect x={-0.42} y={-0.42} width={15.84} height={15.84} rx={0.9} fill={`url(#frame${uid})`} />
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

        {/* bases */}
        {COLORS.map((color) => {
          const [bx, by] = LUDO_BASE_ORIGIN[color];
          return (
            <g key={`base-${color}`}>
              <rect x={bx} y={by} width={6} height={6} rx={0.45} fill={`url(#base${uid}-${color})`} />
              <rect x={bx + 0.12} y={by + 0.12} width={5.76} height={5.76} rx={0.4} fill="none" stroke="#ffffff" strokeOpacity={0.4} strokeWidth={0.05} />
              <circle cx={bx + 3} cy={by + 3} r={2.32} fill="#fffdf7" stroke="#ffffff" strokeOpacity={0.6} strokeWidth={0.05} />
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

        {/* base slots */}
        {COLORS.map((color) =>
          board.bases[color].map((slot, index) => (
            <circle
              key={`slot-${color}-${index}`}
              cx={slot[0] + 0.5}
              cy={slot[1] + 0.5}
              r={0.34}
              fill="#ffffff"
              fillOpacity={0.28}
              stroke={colorHex(color)}
              strokeWidth={0.04}
              strokeOpacity={0.5}
            />
          ))
        )}

        {/* pieces — each one a glossy 3D token with its own ground shadow */}
        {layout.map((item) => {
          const skin = skinOf(item.color);
          const [light, mid, dark] = pieceStops(skin.style, item.color, skin.dark);
          const canMove = item.movable;
          return (
            <g key={item.key}>
              <ellipse
                ref={shadowRef(item.key)}
                className="ludo-piece-shadow"
                cx={item.x}
                cy={item.y + 0.24}
                rx={0.32}
                ry={0.15}
                opacity={0.34}
              />
              <g
                ref={pieceRef(item.key)}
                className={`ludo-piece ${canMove ? 'movable' : ''} ${myColor === item.color ? 'mine' : ''} ${
                  item.seated ? '' : 'idle'
                }`}
                transform={`translate(${item.x} ${item.y})`}
                onClick={canMove ? () => onPiece?.(item.piece) : undefined}
                role={canMove ? 'button' : undefined}
                aria-label={canMove ? `تحريك الحجر ${item.piece + 1}` : undefined}
              >
                {canMove ? <circle r={0.5} className="ludo-piece-halo" /> : null}
                <circle r={0.35} fill={`url(#piece${uid}-${item.color})`} stroke={light} strokeWidth={0.045} />
                <circle r={0.35} fill="none" stroke={dark} strokeOpacity={0.65} strokeWidth={0.035} />
                <circle r={0.255} fill={`url(#gloss${uid})`} opacity={0.42} />
                <path d="M-0.16 0.08 L0 0.19 L0.16 0.08" fill="none" stroke="#ffffff" strokeOpacity={0.55} strokeWidth={0.045} strokeLinecap="round" />
                <ellipse cx={-0.09} cy={-0.12} rx={0.105} ry={0.065} fill="#ffffff" opacity={0.85} transform="rotate(-28 -0.09 -0.12)" />
                <circle r={0.35} fill="none" stroke={mid} strokeOpacity={0.35} strokeWidth={0.02} />
              </g>
            </g>
          );
        })}
      </svg>
      <LudoFxLayer events={fx} />
    </div>
  );
}
