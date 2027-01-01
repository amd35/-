/**
 * JACKAROO board geometry — the single source of truth for the table.
 *
 * The table is drawn in a 100×100 viewBox: a beige clover-shaped plate with a gold
 * rim, a loop of 60 brown dots (the track) parallel to its edge, four suit badges at
 * the middle of each side, a base of four marbles per player, five home cells per
 * player and a hexagonal JACKAROO plate in the middle.
 *
 * A marble's position is one number:
 *   -1        → still in its base
 *   0 … 59    → steps travelled on the loop (its own start cell is 0)
 *   60 … 64   → the five home cells, inwards towards the centre
 *   65        → home (finished)
 * Every colour's start sits exactly 15 loop cells apart, so each quarter of the loop is
 * one player's own lap and the loop index of a marble is (start + step) % 60.
 */

export const RING = 60;
export const HOME_LEN = 5;
export const MAX_STEP = RING + HOME_LEN; // 65 = home
export const CENTER = 50;

export const JACKAROO_COLORS = ['blue', 'yellow', 'green', 'red'] as const;
export type JackarooColor = (typeof JACKAROO_COLORS)[number];

export type JackarooSuit = 'clubs' | 'diamonds' | 'spades' | 'hearts';

/** Direction (degrees, SVG: 0 = right, 90 = down) of each colour's base and home run. */
export const AXIS: Record<JackarooColor, number> = { blue: 270, yellow: 0, green: 90, red: 180 };

/** Loop index of each colour's own start cell. */
export const START_RING: Record<JackarooColor, number> = { blue: 0, yellow: 15, green: 30, red: 45 };

/** Teams of two: the top and bottom seats play together, the right and left seats together. */
export const TEAMS: Record<JackarooColor, 0 | 1> = { blue: 0, green: 0, yellow: 1, red: 1 };

/** The suit printed on each colour's side of the table. */
export const SUITS: Record<JackarooColor, JackarooSuit> = {
  blue: 'clubs',
  yellow: 'diamonds',
  green: 'spades',
  red: 'hearts',
};

/** Turn order around the table, clockwise. */
export const SEAT_ORDER: JackarooColor[] = ['blue', 'yellow', 'green', 'red'];

export const COLOR_HEX: Record<JackarooColor, string> = {
  blue: '#2f7cf6',
  yellow: '#f5b312',
  green: '#2fbf5b',
  red: '#e8402f',
};

export interface Point {
  x: number;
  y: number;
}

const round = (value: number) => Math.round(value * 100) / 100;
const rad = (deg: number) => (deg * Math.PI) / 180;

export const pointAt = (angle: number, radius: number): Point => ({
  x: round(CENTER + radius * Math.cos(rad(angle))),
  y: round(CENTER + radius * Math.sin(rad(angle))),
});

/**
 * The table outline: a rounded square whose four corners bulge into lobes, exactly the
 * clover silhouette of the reference artwork. Four cubic segments, starting at the top
 * centre and running clockwise — so loop cell 0 is the top centre (blue's start).
 */
const SEGMENTS: Point[][] = [
  [{ x: 50, y: 4 }, { x: 80, y: 4 }, { x: 96, y: 20 }, { x: 96, y: 50 }],
  [{ x: 96, y: 50 }, { x: 96, y: 80 }, { x: 80, y: 96 }, { x: 50, y: 96 }],
  [{ x: 50, y: 96 }, { x: 20, y: 96 }, { x: 4, y: 80 }, { x: 4, y: 50 }],
  [{ x: 4, y: 50 }, { x: 4, y: 20 }, { x: 20, y: 4 }, { x: 50, y: 4 }],
];

export const BOARD_PATH =
  'M 50,4 C 80,4 96,20 96,50 C 96,80 80,96 50,96 C 20,96 4,80 4,50 C 4,20 20,4 50,4 Z';

const cubicAt = (segment: Point[], t: number): Point => {
  const [p0, p1, p2, p3] = segment;
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
};

const shrink = (point: Point, scale: number): Point => ({
  x: round(CENTER + (point.x - CENTER) * scale),
  y: round(CENTER + (point.y - CENTER) * scale),
});

/**
 * `count` points spaced evenly by arc length along the table outline, pulled inwards by
 * `scale` so the track runs parallel to the rim. Index 0 is the top centre.
 */
export function loopCells(count = RING, scale = 0.72): Point[] {
  const dense: Point[] = [];
  const steps = 160;
  for (const segment of SEGMENTS) {
    for (let index = 0; index < steps; index += 1) dense.push(cubicAt(segment, index / steps));
  }
  dense.push(dense[0]);

  const lengths = [0];
  for (let index = 1; index < dense.length; index += 1) {
    const dx = dense[index].x - dense[index - 1].x;
    const dy = dense[index].y - dense[index - 1].y;
    lengths.push(lengths[index - 1] + Math.hypot(dx, dy));
  }
  const total = lengths[lengths.length - 1];

  const cells: Point[] = [];
  let cursor = 0;
  for (let index = 0; index < count; index += 1) {
    const target = (total * index) / count;
    while (cursor < lengths.length - 1 && lengths[cursor] < target) cursor += 1;
    cells.push(shrink(dense[cursor], scale));
  }
  return cells;
}

/** The five home cells of a colour, from the track inwards. */
export const homeCells = (color: JackarooColor): Point[] =>
  [30, 26, 22, 18.5, 15].map((radius) => pointAt(AXIS[color], radius));

/** The four marble slots of a colour's base. */
export const baseSlots = (color: JackarooColor): Point[] => {
  const angle = AXIS[color];
  const center = pointAt(angle, 39);
  const dx = Math.cos(rad(angle));
  const dy = Math.sin(rad(angle));
  const px = -dy;
  const py = dx;
  const slots: Point[] = [];
  for (const along of [-3.4, 3.4]) {
    for (const across of [-3.4, 3.4]) {
      slots.push({
        x: round(center.x + dx * along + px * across),
        y: round(center.y + dy * along + py * across),
      });
    }
  }
  return slots;
};

export const boardGeometry = () => ({
  path: BOARD_PATH,
  ring: loopCells(),
  homes: {
    blue: homeCells('blue'),
    yellow: homeCells('yellow'),
    green: homeCells('green'),
    red: homeCells('red'),
  },
  bases: {
    blue: baseSlots('blue'),
    yellow: baseSlots('yellow'),
    green: baseSlots('green'),
    red: baseSlots('red'),
  },
  badges: {
    blue: pointAt(AXIS.blue, 40.5),
    yellow: pointAt(AXIS.yellow, 40.5),
    green: pointAt(AXIS.green, 40.5),
    red: pointAt(AXIS.red, 40.5),
  },
  start: START_RING,
  suits: SUITS,
  colors: COLOR_HEX,
  teams: TEAMS,
});

export type BoardGeometry = ReturnType<typeof boardGeometry>;

/** Loop index a marble of `color` sits on at `step` (only valid while it is on the loop). */
export const ringIndexAt = (color: JackarooColor, step: number) => (START_RING[color] + step) % RING;

export const nextColor = (color: JackarooColor): JackarooColor =>
  SEAT_ORDER[(SEAT_ORDER.indexOf(color) + 1) % SEAT_ORDER.length];
