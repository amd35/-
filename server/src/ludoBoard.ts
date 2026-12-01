/**
 * TON LUDO GOLD — board geometry.
 *
 * The board follows the reference artwork exactly: four 6×6 bases (green top-left,
 * red top-right, blue bottom-right, yellow bottom-left), a 52-cell outer ring and
 * one 5-cell home column per colour that leads into the centre.
 *
 * Coordinates are [column, row] on a 15×15 grid, origin at the top-left corner.
 * A piece's position is its step along its own path:
 *   0 .. 50  → outer ring (50 is the cell in front of its own home column)
 *   51 .. 55 → the five home-column cells
 *   56       → home (centre) — the piece is finished
 *   -1       → still in its base
 */

export type Cell = [number, number];
export type LudoColor = 'green' | 'red' | 'blue' | 'yellow';

export const LUDO_COLORS: LudoColor[] = ['green', 'red', 'blue', 'yellow'];
export const PATH_LENGTH = 57; // 0..56
export const HOME_STEP = 56;
export const RING_LENGTH = 52;

export const RING: Cell[] = [
  [1, 6], [2, 6], [3, 6], [4, 6], [5, 6],
  [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0],
  [7, 0],
  [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5],
  [9, 6], [10, 6], [11, 6], [12, 6], [13, 6], [14, 6],
  [14, 7],
  [14, 8], [13, 8], [12, 8], [11, 8], [10, 8], [9, 8],
  [8, 9], [8, 10], [8, 11], [8, 12], [8, 13], [8, 14],
  [7, 14],
  [6, 14], [6, 13], [6, 12], [6, 11], [6, 10], [6, 9],
  [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  [0, 7],
  [0, 6],
];

export const START_INDEX: Record<LudoColor, number> = {
  green: 0,
  red: 13,
  blue: 26,
  yellow: 39,
};

export const HOME_COLUMN: Record<LudoColor, Cell[]> = {
  green: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  blue: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
  yellow: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
};

/**
 * The four resting spots inside each base, as exact grid coordinates (NOT cell
 * indexes): they are the centres of the four white pads painted in the base, so a
 * piece standing there is always perfectly inside its own circle. Each base is a
 * 6×6 square whose centre is `origin + 3`, and the pads sit ±1.05 around it, which
 * keeps them evenly spaced and clear of the base border.
 */
export const BASE_PAD_OFFSET = 1.05;

export const BASE_SLOTS: Record<LudoColor, Cell[]> = {
  green: [[1.95, 1.95], [4.05, 1.95], [1.95, 4.05], [4.05, 4.05]],
  red: [[10.95, 1.95], [13.05, 1.95], [10.95, 4.05], [13.05, 4.05]],
  blue: [[10.95, 10.95], [13.05, 10.95], [10.95, 13.05], [13.05, 13.05]],
  yellow: [[1.95, 10.95], [4.05, 10.95], [1.95, 13.05], [4.05, 13.05]],
};

/** Coloured squares that no opponent can capture on. */
export const SAFE_RING = new Set<number>([
  START_INDEX.green, START_INDEX.red, START_INDEX.blue, START_INDEX.yellow,
  8, 21, 34, 47,
]);

/** Ring cells that carry a star in the reference artwork. */
export const STAR_CELLS: Cell[] = [RING[8], RING[21], RING[34], RING[47]];

export function ringIndexOf(color: LudoColor, step: number): number | null {
  if (step < 0 || step > 50) return null;
  return (START_INDEX[color] + step) % RING_LENGTH;
}

/** Where a piece at `step` sits on the grid (null for the centre/home area). */
export function cellFor(color: LudoColor, step: number): Cell | null {
  if (step < 0) return null;
  if (step >= 51 && step <= 55) return HOME_COLUMN[color][step - 51];
  const ring = ringIndexOf(color, step);
  return ring === null ? null : RING[ring];
}

export function isSafeStep(color: LudoColor, step: number): boolean {
  if (step > 50) return true;
  const ring = ringIndexOf(color, step);
  return ring === null ? true : SAFE_RING.has(ring);
}

/** True when two pieces of different colours stand on the same square. */
export function sameCell(a: Cell | null, b: Cell | null): boolean {
  return Boolean(a && b && a[0] === b[0] && a[1] === b[1]);
}

export const BOARD = {
  ring: RING,
  home: HOME_COLUMN,
  bases: BASE_SLOTS,
  stars: STAR_CELLS,
  start: START_INDEX,
  pathLength: PATH_LENGTH,
  homeStep: HOME_STEP,
};
