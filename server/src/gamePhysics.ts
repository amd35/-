/**
 * «كيرم» (CARROM) — server-authoritative coin physics.
 *
 * The client only sends where the striker sits on its base line, the aim angle
 * and the power. The server simulates the shot with fixed time steps and
 * returns the frames both clients animate, so a tampered client can never move
 * coins or claim a pocket. Nine white coins, nine black coins and the red queen
 * in the middle — the classic carrom rack.
 */

export const BOARD_SIZE = 1000;
/** Wooden frame thickness: the coins live inside this square. */
export const RAIL = 70;
export const PLAY_MIN = RAIL;
export const PLAY_MAX = BOARD_SIZE - RAIL;
export const STONE_RADIUS = 21;
export const STRIKER_RADIUS = 33;
export const POCKET_RADIUS = 46;
export const MAX_SHOTS = 30;

/** Nine coins per side plus the red queen. */
export const STONES_PER_SIDE = 9;
export const STONE_POINTS = 1;
export const QUEEN_POINTS = 3;

/** Base lines of the bottom half; the top half mirrors them. */
export const BASE_LINE_NEAR = 806;
export const BASE_LINE_FAR = 918;

const POCKET_OFFSET = 108;

export const POCKETS = [
  { x: POCKET_OFFSET, y: POCKET_OFFSET },
  { x: BOARD_SIZE - POCKET_OFFSET, y: POCKET_OFFSET },
  { x: POCKET_OFFSET, y: BOARD_SIZE - POCKET_OFFSET },
  { x: BOARD_SIZE - POCKET_OFFSET, y: BOARD_SIZE - POCKET_OFFSET },
];

/** The side a player owns. */
export type StoneColor = 'white' | 'black';
/** What is painted on a coin: a player's colour, or the red queen. */
export type StoneTone = StoneColor | 'queen';

export interface StoneState {
  id: string;
  color: StoneTone;
  x: number;
  y: number;
}

export type QueenState = 'board' | 'pending' | 'taken';

export interface MatchState {
  stones: StoneState[];
  striker: { x: number; y: number };
  turn: StoneColor;
  /** Points: one per own coin pocketed, three for the covered queen. */
  scores: Record<StoneColor, number>;
  shots: Record<StoneColor, number>;
  pocketed: Record<StoneColor, number>;
  /** The red queen: on the board, pocketed but not yet covered, or owned. */
  queenState: QueenState;
  /** Who pocketed the queen and still has to cover it on their next shot. */
  queenPendingBy: StoneColor | null;
  queenOwner: StoneColor | null;
}

export interface ShotInput {
  /** Striker position on the shooter's base line (150..850). */
  x: number;
  /** Radians; 0 points right, PI/2 points down. */
  angle: number;
  /** 0..1 pull strength. */
  power: number;
}

export interface ShotOutcome {
  frames: number[][];
  /** Milliseconds between two frames (clients interpolate between them). */
  frameMs: number;
  pocketed: { id: string; color: StoneTone }[];
  foul: boolean;
  striker: { x: number; y: number };
}

interface Body {
  id: string;
  color: StoneTone | 'striker';
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  mass: number;
  alive: boolean;
}

const STEP = 1 / 60;
/** Capture an animation frame every N physics steps (2 -> 30 fps source, clients interpolate). */
const FRAME_STRIDE = 2;
const FRAME_MS = Math.round(STEP * FRAME_STRIDE * 1000);
const FRICTION = 0.9925;
const RESTITUTION = 0.94;
const WALL_BOUNCE = 0.78;

/** Fresh carrom rack: the queen in the middle, six coins around it, twelve outside. */
export function initialState(): MatchState {
  const stones: StoneState[] = [{ id: 'queen', color: 'queen', x: 500, y: 500 }];
  const inner: StoneTone[] = ['white', 'black', 'white', 'black', 'white', 'black'];
  inner.forEach((color, index) => {
    const angle = (Math.PI * 2 * index) / inner.length - Math.PI / 2;
    stones.push({
      id: `i${index}`,
      color,
      x: round(500 + Math.cos(angle) * STONE_RADIUS * 2),
      y: round(500 + Math.sin(angle) * STONE_RADIUS * 2),
    });
  });
  const outer: StoneTone[] = [];
  for (let index = 0; index < 12; index += 1) outer.push(index % 2 === 0 ? 'black' : 'white');
  outer.forEach((color, index) => {
    const angle = (Math.PI * 2 * index) / outer.length - Math.PI / 2;
    stones.push({
      id: `o${index}`,
      color,
      x: round(500 + Math.cos(angle) * STONE_RADIUS * 4),
      y: round(500 + Math.sin(angle) * STONE_RADIUS * 4),
    });
  });
  return {
    stones,
    striker: { x: 500, y: baselineFor('white') },
    turn: 'white',
    scores: { white: 0, black: 0 },
    shots: { white: 0, black: 0 },
    pocketed: { white: 0, black: 0 },
    queenState: 'board',
    queenPendingBy: null,
    queenOwner: null,
  };
}

/** Matches stored before the queen existed are read without it. */
export function normalizeState(state: MatchState): MatchState {
  const scores = state.scores ?? { white: 0, black: 0 };
  const shots = state.shots ?? { white: 0, black: 0 };
  const pocketed = state.pocketed ?? { white: 0, black: 0 };
  state.scores = { white: Number(scores.white) || 0, black: Number(scores.black) || 0 };
  state.shots = { white: Number(shots.white) || 0, black: Number(shots.black) || 0 };
  state.pocketed = { white: Number(pocketed.white) || 0, black: Number(pocketed.black) || 0 };
  state.stones = Array.isArray(state.stones) ? state.stones : [];
  state.queenState = state.queenState ?? 'board';
  state.queenPendingBy = state.queenPendingBy ?? null;
  state.queenOwner = state.queenOwner ?? null;
  return state;
}

export function baselineFor(color: StoneColor): number {
  const middle = (BASE_LINE_NEAR + BASE_LINE_FAR) / 2;
  return color === 'white' ? middle : BOARD_SIZE - middle;
}

export function clampStrikerX(value: unknown): number {
  const x = Number(value);
  if (!Number.isFinite(x)) return 500;
  return Math.max(150, Math.min(850, Math.round(x)));
}

/** A free spot near the middle, used when the queen or a coin returns to the board. */
export function freeSpot(state: MatchState, from = { x: 500, y: 500 }): { x: number; y: number } {
  const taken = (x: number, y: number) =>
    state.stones.some((stone) => Math.hypot(stone.x - x, stone.y - y) < STONE_RADIUS * 2.2) ||
    Math.hypot(state.striker.x - x, state.striker.y - y) < STONE_RADIUS * 2.6;
  for (let ring = 0; ring < 14; ring += 1) {
    const radius = ring * STONE_RADIUS * 2.4;
    const steps = ring === 0 ? 1 : ring * 6;
    for (let index = 0; index < steps; index += 1) {
      const angle = (Math.PI * 2 * index) / steps;
      const x = from.x + Math.cos(angle) * radius;
      const y = from.y + Math.sin(angle) * radius;
      if (x < PLAY_MIN + STONE_RADIUS || x > PLAY_MAX - STONE_RADIUS) continue;
      if (y < PLAY_MIN + STONE_RADIUS || y > PLAY_MAX - STONE_RADIUS) continue;
      if (!taken(x, y)) return { x: round(x), y: round(y) };
    }
  }
  return from;
}

/** Simulates one shot and returns the animation frames plus what got pocketed. */
export function simulateShot(state: MatchState, shooter: StoneColor, input: ShotInput): ShotOutcome {
  const strikerX = clampStrikerX(input.x);
  const power = Math.max(0.08, Math.min(1, Number(input.power) || 0));
  const angle = Number.isFinite(Number(input.angle)) ? Number(input.angle) : Math.PI / 2;

  const bodies: Body[] = state.stones.map((stone) => ({
    id: stone.id,
    color: stone.color,
    x: stone.x,
    y: stone.y,
    vx: 0,
    vy: 0,
    r: STONE_RADIUS,
    mass: 1,
    alive: true,
  }));
  const striker: Body = {
    id: 'striker',
    color: 'striker',
    x: strikerX,
    y: baselineFor(shooter),
    vx: Math.cos(angle) * (620 + power * 2100),
    vy: Math.sin(angle) * (620 + power * 2100),
    r: STRIKER_RADIUS,
    mass: 1.6,
    alive: true,
  };
  const all = [striker, ...bodies];
  const pocketed: { id: string; color: StoneTone }[] = [];
  const frames: number[][] = [];
  let foul = false;

  const snapshot = () => {
    const row: number[] = [striker.alive ? round(striker.x) : -9999, striker.alive ? round(striker.y) : -9999];
    for (const body of bodies) row.push(body.alive ? round(body.x) : -9999, body.alive ? round(body.y) : -9999);
    frames.push(row);
  };

  snapshot();
  for (let step = 0; step < 900; step += 1) {
    let fastest = 0;
    for (const body of all) {
      if (!body.alive) continue;
      body.x += body.vx * STEP;
      body.y += body.vy * STEP;
      body.vx *= FRICTION;
      body.vy *= FRICTION;
      const min = PLAY_MIN + body.r;
      const max = PLAY_MAX - body.r;
      if (body.x < min) {
        body.x = min;
        body.vx = Math.abs(body.vx) * WALL_BOUNCE;
      } else if (body.x > max) {
        body.x = max;
        body.vx = -Math.abs(body.vx) * WALL_BOUNCE;
      }
      if (body.y < min) {
        body.y = min;
        body.vy = Math.abs(body.vy) * WALL_BOUNCE;
      } else if (body.y > max) {
        body.y = max;
        body.vy = -Math.abs(body.vy) * WALL_BOUNCE;
      }
      fastest = Math.max(fastest, Math.hypot(body.vx, body.vy));
    }

    for (let i = 0; i < all.length; i += 1) {
      for (let j = i + 1; j < all.length; j += 1) {
        if (all[i].alive && all[j].alive) collide(all[i], all[j]);
      }
    }

    for (const body of all) {
      if (!body.alive) continue;
      const pocket = POCKETS.find(
        (spot) => Math.hypot(spot.x - body.x, spot.y - body.y) < POCKET_RADIUS - body.r * 0.3
      );
      if (!pocket) continue;
      body.alive = false;
      body.vx = 0;
      body.vy = 0;
      if (body.color === 'striker') {
        foul = true;
      } else {
        pocketed.push({ id: body.id, color: body.color });
      }
    }

    if (step % FRAME_STRIDE === 0) snapshot();
    // Stop once nothing is visibly moving so the turn passes without a frozen tail.
    if (foul || !bodies.some((body) => body.alive) || fastest < 16) break;
  }
  snapshot();

  return {
    frames,
    frameMs: FRAME_MS,
    pocketed,
    foul,
    striker: {
      x: striker.alive ? round(striker.x) : strikerX,
      y: striker.alive ? round(striker.y) : baselineFor(shooter),
    },
  };
}

function collide(a: Body, b: Body): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  const min = a.r + b.r;
  if (distance === 0 || distance >= min) return;
  const nx = dx / distance;
  const ny = dy / distance;
  const overlap = min - distance;
  const total = a.mass + b.mass;
  a.x -= nx * overlap * (b.mass / total);
  a.y -= ny * overlap * (b.mass / total);
  b.x += nx * overlap * (a.mass / total);
  b.y += ny * overlap * (a.mass / total);

  const along = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (along > 0) return;
  const impulse = (-(1 + RESTITUTION) * along) / (1 / a.mass + 1 / b.mass);
  a.vx -= (impulse * nx) / a.mass;
  a.vy -= (impulse * ny) / a.mass;
  b.vx += (impulse * nx) / b.mass;
  b.vy += (impulse * ny) / b.mass;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
