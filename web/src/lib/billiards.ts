/**
 * «غرفة البليارد» — the table physics.
 *
 * The geometry is identical to `server/src/billiards.ts` so the two players and
 * every spectator start from the same rack. A shot is simulated here (real
 * rolling, bouncing and pocketing), the frames are played on the canvas, and the
 * finished layout is what the server stores and broadcasts.
 */

export const TABLE_WIDTH = 1000;
export const TABLE_HEIGHT = 500;
export const BALL_RADIUS = 12;
export const CUE_ID = 0;
/** Pocket mouth radius, in table units. */
export const POCKET_RADIUS = 26;

export const POCKETS = [
  { x: 0, y: 0 },
  { x: TABLE_WIDTH / 2, y: -2 },
  { x: TABLE_WIDTH, y: 0 },
  { x: 0, y: TABLE_HEIGHT },
  { x: TABLE_WIDTH / 2, y: TABLE_HEIGHT + 2 },
  { x: TABLE_WIDTH, y: TABLE_HEIGHT },
];

export interface BallState {
  id: number;
  x: number;
  y: number;
}

export interface MatchState {
  balls: BallState[];
  pocketed: number[];
  scores: { challenger: number; opponent: number };
}

/** Ball colours, 0 = the white cue ball; 9..15 keep the colour of 1..7. */
export const BALL_COLORS: Record<number, string> = {
  0: '#f7f5ef',
  1: '#f5c518',
  2: '#1f5fd0',
  3: '#d62d20',
  4: '#7b2fbe',
  5: '#ef7c1a',
  6: '#159a4a',
  7: '#8d2a2a',
  8: '#16161a',
  9: '#f5c518',
  10: '#1f5fd0',
  11: '#d62d20',
  12: '#7b2fbe',
  13: '#ef7c1a',
  14: '#159a4a',
  15: '#8d2a2a',
};

export function isStriped(id: number): boolean {
  return id >= 9 && id <= 15;
}

/** The same rack the server writes into a new table. */
export function newRack(): BallState[] {
  const balls: BallState[] = [{ id: CUE_ID, x: TABLE_WIDTH * 0.25, y: TABLE_HEIGHT / 2 }];
  const startX = TABLE_WIDTH * 0.66;
  const gap = BALL_RADIUS * 2 + 0.6;
  const order = [1, 9, 2, 10, 8, 3, 11, 7, 14, 4, 5, 13, 15, 6, 12];
  let index = 0;
  for (let column = 0; column < 5; column += 1) {
    for (let row = 0; row <= column; row += 1) {
      balls.push({
        id: order[index],
        x: startX + column * gap * 0.87,
        y: TABLE_HEIGHT / 2 + (row - column / 2) * gap,
      });
      index += 1;
    }
  }
  return balls;
}

export interface ShotResult {
  /** One snapshot per played frame, for the canvas animation. */
  frames: BallState[][];
  /** Where every ball is when the table settles. */
  balls: BallState[];
  /** Balls that dropped in this shot. */
  pocketed: number[];
  /** The white ball dropped (a foul). */
  cuePotted: boolean;
  /** Points the shooter earned in this shot. */
  scored: number;
}

const STEP = 1 / 120;
const DECEL = 620; // units per second², the felt's rolling resistance
const WALL_BOUNCE = 0.86;
const BALL_BOUNCE = 0.95;
const MIN_SPEED = 6;

/**
 * Rolls the white ball at `angle` (radians) with `power` (0..1) and returns the
 * frames to play plus the settled table.
 */
export function simulateShot(balls: BallState[], angle: number, power: number): ShotResult {
  const radius = BALL_RADIUS;
  const positions = balls.map((ball) => ({ id: ball.id, x: ball.x, y: ball.y }));
  const velocities = new Map<number, { vx: number; vy: number }>();
  for (const ball of positions) velocities.set(ball.id, { vx: 0, vy: 0 });
  const cue = positions.find((ball) => ball.id === CUE_ID);
  const strength = Math.max(0.12, Math.min(1, power)) * 2350;
  if (cue) {
    const velocity = velocities.get(CUE_ID)!;
    velocity.vx = Math.cos(angle) * strength;
    velocity.vy = Math.sin(angle) * strength;
  }

  const pocketed: number[] = [];
  const frames: BallState[][] = [];
  let cuePotted = false;
  let elapsed = 0;
  let frameClock = 0;

  const drop = (id: number) => {
    if (id === CUE_ID) cuePotted = true;
    else if (!pocketed.includes(id)) pocketed.push(id);
  };

  while (elapsed < 12) {
    elapsed += STEP;
    let moving = false;

    for (const ball of positions) {
      const velocity = velocities.get(ball.id)!;
      const speed = Math.hypot(velocity.vx, velocity.vy);
      if (speed === 0) continue;
      const nextSpeed = Math.max(0, speed - DECEL * STEP);
      if (nextSpeed <= 0) {
        velocity.vx = 0;
        velocity.vy = 0;
        continue;
      }
      const scale = nextSpeed / speed;
      velocity.vx *= scale;
      velocity.vy *= scale;
      ball.x += velocity.vx * STEP;
      ball.y += velocity.vy * STEP;

      // Cushions
      if (ball.x < radius) {
        ball.x = radius;
        velocity.vx = Math.abs(velocity.vx) * WALL_BOUNCE;
      } else if (ball.x > TABLE_WIDTH - radius) {
        ball.x = TABLE_WIDTH - radius;
        velocity.vx = -Math.abs(velocity.vx) * WALL_BOUNCE;
      }
      if (ball.y < radius) {
        ball.y = radius;
        velocity.vy = Math.abs(velocity.vy) * WALL_BOUNCE;
      } else if (ball.y > TABLE_HEIGHT - radius) {
        ball.y = TABLE_HEIGHT - radius;
        velocity.vy = -Math.abs(velocity.vy) * WALL_BOUNCE;
      }

      // Pockets
      for (const pocket of POCKETS) {
        if (Math.hypot(ball.x - pocket.x, ball.y - pocket.y) < POCKET_RADIUS * 0.82) {
          drop(ball.id);
          velocity.vx = 0;
          velocity.vy = 0;
          break;
        }
      }
      if (nextSpeed > MIN_SPEED) moving = true;
    }

    // Ball against ball: equal masses, elastic, with a positional correction.
    for (let i = 0; i < positions.length; i += 1) {
      const a = positions[i];
      const va = velocities.get(a.id)!;
      if (Math.hypot(va.vx, va.vy) === 0) continue;
      for (let j = 0; j < positions.length; j += 1) {
        if (i === j) continue;
        const b = positions[j];
        const vb = velocities.get(b.id)!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy);
        if (distance === 0 || distance >= radius * 2) continue;
        const nx = dx / distance;
        const ny = dy / distance;
        const overlap = radius * 2 - distance;
        a.x -= nx * overlap * 0.5;
        a.y -= ny * overlap * 0.5;
        b.x += nx * overlap * 0.5;
        b.y += ny * overlap * 0.5;
        const relative = (va.vx - vb.vx) * nx + (va.vy - vb.vy) * ny;
        if (relative <= 0) continue;
        const impulse = relative * BALL_BOUNCE;
        va.vx -= impulse * nx;
        va.vy -= impulse * ny;
        vb.vx += impulse * nx;
        vb.vy += impulse * ny;
      }
    }

    frameClock += STEP;
    if (frameClock >= 1 / 45 || !moving) {
      frameClock = 0;
      frames.push(positions.filter((ball) => !pocketed.includes(ball.id)).map((ball) => ({ ...ball })));
    }
    if (!moving) break;
  }

  const remaining = positions.filter((ball) => !pocketed.includes(ball.id));
  // A dropped white ball comes back on the head spot.
  if (cuePotted) {
    const cueBall = positions.find((ball) => ball.id === CUE_ID);
    if (cueBall) {
      cueBall.x = TABLE_WIDTH * 0.25;
      cueBall.y = TABLE_HEIGHT / 2;
      remaining.push({ ...cueBall });
    }
  }
  remaining.sort((a, b) => a.id - b.id);
  const settled = remaining.map((ball) => ({
    id: ball.id,
    x: Math.round(ball.x * 10) / 10,
    y: Math.round(ball.y * 10) / 10,
  }));
  frames.push(settled.map((ball) => ({ ...ball })));

  const scored = pocketed.reduce((total, id) => total + id, 0);
  return { frames, balls: settled, pocketed, cuePotted, scored };
}
