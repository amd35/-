import { useMemo } from 'react';
import type { JackarooBoardGeo, JackarooColor, JackarooPlayer, JackarooState } from '../../lib/jackarooTypes';
import { JACKAROO_COLOR_HEX, MAX_STEP, RING, SUIT_GLYPH } from '../../lib/jackarooTypes';

const CENTER = 50;

const octagon = (radius: number) =>
  Array.from({ length: 8 }, (_, index) => {
    const angle = ((22.5 + index * 45) * Math.PI) / 180;
    return `${(CENTER + radius * Math.cos(angle)).toFixed(2)},${(CENTER + radius * Math.sin(angle)).toFixed(2)}`;
  }).join(' ');

/** Where a marble of `color` at `position` is drawn. */
export function marblePoint(
  board: JackarooBoardGeo,
  color: JackarooColor,
  position: number,
  index: number
): { x: number; y: number } {
  if (position >= 0 && position < RING) return board.ring[(board.start[color] + position) % RING];
  if (position >= RING && position < MAX_STEP) return board.homes[color][position - RING];
  // A finished marble (65) stays in the innermost home cell, so it never jumps back
  // into its base tray; only a marble still in the base (-1) sits in the tray.
  if (position >= MAX_STEP) return board.homes[color][board.homes[color].length - 1];
  return board.bases[color][index] ?? board.bases[color][0];
}

interface Props {
  board: JackarooBoardGeo;
  state: JackarooState | null;
  players: JackarooPlayer[];
  myColor: JackarooColor | null;
  /** Marble indexes the pending card may move (only for my own turn). */
  legal?: number[];
  onMarble?: (index: number) => void;
  busy?: boolean;
}

/**
 * The reference table: a beige clover-shaped plate with a gold 3D rim, a loop of brown
 * dots, four suit badges, four marble trays and the JACKAROO plate in the middle.
 * Every marble, tray and badge is drawn from the server's own geometry.
 */
export function JackarooBoard({ board, state, players, myColor, legal = [], onMarble, busy }: Props) {
  const seated = useMemo(() => new Set(players.map((player) => player.color)), [players]);
  const hub = useMemo(() => octagon(13.2), []);
  const hubInner = useMemo(() => octagon(10.6), []);
  const live = state?.last;

  return (
    <svg className="jkr-board" viewBox="0 0 100 100" role="img" aria-label="طاولة جاكارو">
      <defs>
        <linearGradient id="jkr-felt" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1d6b45" />
          <stop offset="100%" stopColor="#0e4029" />
        </linearGradient>
        <linearGradient id="jkr-plate" x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor="#f7e9c6" />
          <stop offset="55%" stopColor="#efdcae" />
          <stop offset="100%" stopColor="#dfc491" />
        </linearGradient>
        <linearGradient id="jkr-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fff2c2" />
          <stop offset="35%" stopColor="#e8b64a" />
          <stop offset="65%" stopColor="#b8860b" />
          <stop offset="100%" stopColor="#f6d67e" />
        </linearGradient>
        <linearGradient id="jkr-gold-soft" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffe9a8" />
          <stop offset="100%" stopColor="#c9962c" />
        </linearGradient>
        <radialGradient id="jkr-dot" cx="0.35" cy="0.3" r="0.8">
          <stop offset="0%" stopColor="#a9793f" />
          <stop offset="100%" stopColor="#6d451f" />
        </radialGradient>
        {(['blue', 'yellow', 'green', 'red'] as JackarooColor[]).map((color) => (
          <radialGradient key={color} id={`jkr-marble-${color}`} cx="0.33" cy="0.28" r="0.85">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="35%" stopColor={JACKAROO_COLOR_HEX[color]} />
            <stop offset="100%" stopColor={JACKAROO_COLOR_HEX[color]} stopOpacity="0.85" />
          </radialGradient>
        ))}
        <filter id="jkr-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="1.4" stdDeviation="1.4" floodColor="#062415" floodOpacity="0.55" />
        </filter>
      </defs>

      {/* the table itself: gold rim, beige plate, inner hairline */}
      <g filter="url(#jkr-shadow)">
        <path d={board.path} fill="url(#jkr-gold)" />
        <path d={board.path} fill="url(#jkr-plate)" transform="translate(50 50) scale(0.965) translate(-50 -50)" />
        <path
          d={board.path}
          fill="none"
          stroke="url(#jkr-gold)"
          strokeWidth="0.9"
          transform="translate(50 50) scale(0.93) translate(-50 -50)"
          opacity="0.9"
        />
      </g>

      {/* five home cells per player */}
      {(['blue', 'yellow', 'green', 'red'] as JackarooColor[]).map((color) =>
        board.homes[color].map((cell, index) => (
          <circle
            key={`home-${color}-${index}`}
            cx={cell.x}
            cy={cell.y}
            r={1.5}
            fill="#f6e7c2"
            stroke="#c9a24a"
            strokeWidth={0.45}
            opacity={seated.has(color) ? 1 : 0.35}
          />
        ))
      )}

      {/* the loop of brown dots */}
      {board.ring.map((cell, index) => (
        <circle key={`ring-${index}`} cx={cell.x} cy={cell.y} r={1.55} fill="url(#jkr-dot)" />
      ))}

      {/* suit badges on the four sides */}
      {(['blue', 'yellow', 'green', 'red'] as JackarooColor[]).map((color) => {
        const badge = board.badges[color];
        const suit = board.suits[color];
        return (
          <g key={`badge-${color}`} transform={`translate(${badge.x} ${badge.y})`}>
            <rect
              x={-5.6}
              y={-5.6}
              width={11.2}
              height={11.2}
              rx={2.2}
              transform="rotate(45)"
              fill="#14110c"
              stroke="url(#jkr-gold)"
              strokeWidth={1}
            />
            <text
              x={0}
              y={2.1}
              textAnchor="middle"
              fontSize={5.6}
              fill={suit === 'hearts' || suit === 'diamonds' ? '#e8402f' : '#f3e9d2'}
              fontWeight={700}
            >
              {SUIT_GLYPH[suit]}
            </text>
          </g>
        );
      })}

      {/* marble trays: a recessed slot per marble */}
      {(['blue', 'yellow', 'green', 'red'] as JackarooColor[]).map((color) =>
        board.bases[color].map((slot, index) => (
          <circle
            key={`slot-${color}-${index}`}
            cx={slot.x}
            cy={slot.y}
            r={2.3}
            fill="#c8ab74"
            stroke="#8f6f36"
            strokeWidth={0.35}
            opacity={seated.has(color) ? 1 : 0.35}
          />
        ))
      )}

      {/* the JACKAROO plate */}
      <g>
        <polygon points={hub} fill="url(#jkr-gold)" />
        <polygon points={hubInner} fill="#0d0b0a" />
        <text x={50} y={44.4} textAnchor="middle" fontSize={2.4} fill="#e8b64a">
          ♛
        </text>
        <text x={50} y={49.6} textAnchor="middle" fontSize={6.4} fontWeight={800} fill="url(#jkr-gold-soft)">
          جاكارو
        </text>
        <text x={50} y={54.4} textAnchor="middle" fontSize={3.4} fontWeight={700} fill="#f3e9d2">
          Jackaroo
        </text>
      </g>

      {/* marbles */}
      {state
        ? (['blue', 'yellow', 'green', 'red'] as JackarooColor[]).map((color) => {
            if (!seated.has(color)) return null;
            return (state.marbles[color] ?? []).map((position, index) => {
              const point = marblePoint(board, color, position, index);
              const home = position === MAX_STEP;
              const mine = color === myColor;
              const movable = mine && legal.includes(index);
              const moving = live && live.color === color && live.marble === index;
              return (
                <g
                  key={`marble-${color}-${index}`}
                  className={`jkr-marble${movable ? ' is-legal' : ''}${moving ? ' is-moving' : ''}`}
                  onClick={movable && onMarble && !busy ? () => onMarble(index) : undefined}
                  role={movable ? 'button' : undefined}
                  aria-label={movable ? `تحريك القطعة ${index + 1}` : undefined}
                  tabIndex={movable ? 0 : undefined}
                  style={{ cursor: movable ? 'pointer' : 'default' }}
                >
                  {movable ? <circle cx={point.x} cy={point.y} r={3.3} className="jkr-legal-ring" /> : null}
                  <circle
                    cx={point.x}
                    cy={point.y}
                    r={2.15}
                    fill={`url(#jkr-marble-${color})`}
                    stroke={home ? '#ffd75e' : '#0b3b26'}
                    strokeWidth={home ? 0.7 : 0.3}
                  />
                  <circle cx={point.x - 0.6} cy={point.y - 0.75} r={0.62} fill="#ffffff" opacity={0.85} />
                  {home ? (
                    <text x={point.x} y={point.y + 0.85} textAnchor="middle" fontSize={1.9} fill="#3b2a09">
                      ★
                    </text>
                  ) : null}
                </g>
              );
            });
          })
        : null}
    </svg>
  );
}
