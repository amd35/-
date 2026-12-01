import { useId } from 'react';
import {
  cellFor,
  LUDO_COLOR_HEX,
  type Cell,
  type LudoBoardGeometry,
  type LudoColor,
  type LudoPlayer,
  type LudoState,
} from '../../lib/ludoTypes';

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
}

const COLORS: LudoColor[] = ['green', 'red', 'blue', 'yellow'];

const BASE_ORIGIN: Record<LudoColor, Cell> = {
  green: [0, 0],
  red: [9, 0],
  blue: [9, 9],
  yellow: [0, 9],
};

const HOME_SPOT: Record<LudoColor, Cell> = {
  green: [6.55, 7.5],
  red: [7.5, 6.55],
  blue: [8.45, 7.5],
  yellow: [7.5, 8.45],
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

/** The reference board: four 6×6 bases, the 52-cell ring, home columns, centre. */
export function LudoBoard({ board, state, players, myColor, movable = [], onPiece, preview = false }: Props) {
  const raw = useId();
  const uid = raw.replace(/[^a-zA-Z0-9]/g, '');

  const piecesOf = (color: LudoColor): number[] => state?.pieces?.[color] ?? [-1, -1, -1, -1];
  // Colours without a seated player keep their pieces on the board (as in the
  // reference artwork) but faded, so nobody wonders whose blue piece that is.
  const seated = new Set(players.map((player) => player.color));
  const skinOf = (color: LudoColor) => players.find((player) => player.color === color)?.skin?.piece ?? {};
  const colorHex = (color: LudoColor) => LUDO_COLOR_HEX[color];

  // Pieces sharing a square are nudged apart so a stack stays readable.
  const stacks = new Map<string, { color: LudoColor; piece: number }[]>();
  if (state) {
    for (const color of COLORS) {
      piecesOf(color).forEach((step, piece) => {
        if (step < 0 || step > 55) return;
        const cell = cellFor(board, color, step);
        if (!cell) return;
        const key = `${cell[0]}:${cell[1]}`;
        stacks.set(key, [...(stacks.get(key) ?? []), { color, piece }]);
      });
    }
  }

  const renderPiece = (color: LudoColor, piece: number, x: number, y: number, offset = 0) => {
    const skin = skinOf(color);
    const isMine = myColor === color;
    const canMove = !preview && isMine && movable.includes(piece);
    const dx = offset ? Math.cos((offset * Math.PI) / 2) * 0.17 : 0;
    const dy = offset ? Math.sin((offset * Math.PI) / 2) * 0.17 : 0;
    return (
      <g
        key={`${color}-${piece}`}
        className={`ludo-piece ${canMove ? 'movable' : ''} ${isMine ? 'mine' : ''} ${
          seated.has(color) ? '' : 'idle'
        }`}
        transform={`translate(${x + dx} ${y + dy})`}
        onClick={canMove ? () => onPiece?.(piece) : undefined}
        role={canMove ? 'button' : undefined}
        aria-label={canMove ? `تحريك الحجر ${piece + 1}` : undefined}
      >
        {canMove ? <circle r={0.46} className="ludo-piece-halo" /> : null}
        <circle r={0.33} fill={`url(#piece${uid}-${color})`} stroke="#ffffff" strokeWidth={0.055} />
        <circle r={0.33} fill="none" stroke={skin.dark ?? '#00000055'} strokeOpacity={0.5} strokeWidth={0.04} />
        <circle cx={-0.09} cy={-0.1} r={0.1} fill="#ffffff" fillOpacity={0.55} />
      </g>
    );
  };

  return (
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
          return (
            <radialGradient key={`p-${color}`} id={`piece${uid}-${color}`} cx="35%" cy="30%" r="80%">
              <stop offset="0%" stopColor={skin.light ?? '#ffffff'} />
              <stop offset="55%" stopColor={colorHex(color)} />
              <stop offset="100%" stopColor={skin.dark ?? colorHex(color)} />
            </radialGradient>
          );
        })}
        <filter id={`soft${uid}`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="0.03" stdDeviation="0.035" floodColor="#3a2400" floodOpacity="0.35" />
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
        const [bx, by] = BASE_ORIGIN[color];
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

      {/* pieces waiting in their bases */}
      {COLORS.map((color) =>
        piecesOf(color).map((step, piece) =>
          step < 0
            ? renderPiece(
                color,
                piece,
                board.bases[color][piece][0] + 0.5,
                board.bases[color][piece][1] + 0.5
              )
            : null
        )
      )}

      {/* pieces on the board (stacked pieces fan out a little) */}
      {Array.from(stacks.entries()).map(([key, group]) =>
        group.map((entry, index) => {
          const [col, row] = key.split(':').map(Number);
          return renderPiece(entry.color, entry.piece, col + 0.5, row + 0.5, group.length > 1 ? index : 0);
        })
      )}

      {/* pieces that reached home sit inside their own triangle */}
      {COLORS.map((color) => {
        const homePieces = piecesOf(color)
          .map((step, piece) => ({ step, piece }))
          .filter((entry) => entry.step >= 56);
        const [hx, hy] = HOME_SPOT[color];
        return homePieces.map((entry, index) => {
          const spread = (index - (homePieces.length - 1) / 2) * 0.22;
          const vertical = color === 'green' || color === 'blue';
          return renderPiece(
            color,
            entry.piece,
            hx + (vertical ? 0 : spread),
            hy + (vertical ? spread : 0)
          );
        });
      })}
    </svg>
  );
}
