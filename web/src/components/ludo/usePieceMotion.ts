import { useLayoutEffect, useRef } from 'react';
import { cellFor, type LudoBoardGeometry, type LudoColor, type LudoState } from '../../lib/ludoTypes';

export interface PiecePoint {
  x: number;
  y: number;
}

const COLORS: LudoColor[] = ['green', 'red', 'blue', 'yellow'];
const CELL_MS = 150;
const HOP = 0.16;
const BASE_HOP = 0.3;

interface Step {
  points: PiecePoint[];
  origin: PiecePoint;
  hop: number;
  perCell: number;
  startedAt: number;
}

interface Drawn extends PiecePoint {
  hop: number;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

/**
 * Animates pieces cell by cell between the positions the server sends.
 *
 * React renders each piece at its authoritative square; while a move is in
 * flight this hook walks the piece through every intermediate square on its own
 * path with a small hop and a shadow that shrinks as it rises, then hands the
 * piece back exactly on its final square. Positions are written straight to the
 * SVG nodes, so a 16-piece board costs no extra React renders per frame.
 */
export function usePieceMotion(
  board: LudoBoardGeometry,
  state: LudoState | null,
  targetOf: (color: LudoColor, piece: number) => PiecePoint,
  /** Board rotation in degrees: the ground shadow is kept upright under the piece. */
  rotate = 0,
  scaleOf: (key: string) => number = () => 1
) {
  const groups = useRef(new Map<string, SVGGElement>());
  const shadows = useRef(new Map<string, SVGEllipseElement>());
  const current = useRef(new Map<string, Drawn>());
  const steps = useRef(new Map<string, number>());
  const anims = useRef(new Map<string, Step>());
  const raf = useRef<number | null>(null);

  const draw = (key: string, x: number, y: number, hop: number) => {
    const node = groups.current.get(key);
    if (node) node.setAttribute('transform', `translate(${x} ${y - hop})`);
    const shadow = shadows.current.get(key);
    if (shadow) {
      const size = scaleOf(key);
      shadow.setAttribute('transform', `translate(${x} ${y}) rotate(${-rotate})`);
      shadow.setAttribute('rx', String(Math.max(0.14, (0.32 - hop * 0.45) * size)));
      shadow.setAttribute('ry', String(Math.max(0.06, (0.15 - hop * 0.22) * size)));
      shadow.setAttribute('opacity', String(Math.max(0.06, 0.34 - hop * 0.75)));
    }
  };

  const tick = () => {
    raf.current = null;
    const now = performance.now();
    for (const [key, anim] of anims.current) {
      const elapsed = now - anim.startedAt;
      const total = anim.points.length * anim.perCell;
      if (elapsed >= total) {
        const last = anim.points[anim.points.length - 1];
        current.current.set(key, { ...last, hop: 0 });
        draw(key, last.x, last.y, 0);
        anims.current.delete(key);
        continue;
      }
      const index = Math.floor(elapsed / anim.perCell);
      const local = (elapsed - index * anim.perCell) / anim.perCell;
      const from = index === 0 ? anim.origin : anim.points[index - 1];
      const to = anim.points[index];
      const eased = easeInOut(local);
      const x = from.x + (to.x - from.x) * eased;
      const y = from.y + (to.y - from.y) * eased;
      const hop = Math.sin(local * Math.PI) * anim.hop;
      draw(key, x, y, hop);
      current.current.set(key, { x, y, hop });
    }
    if (anims.current.size) raf.current = requestAnimationFrame(tick);
  };

  const run = () => {
    if (raf.current === null) raf.current = requestAnimationFrame(tick);
  };

  // Re-apply the animated positions after every render: React just wrote the
  // authoritative square on each piece, and the animation is still in flight.
  useLayoutEffect(() => {
    for (const [key, position] of current.current) draw(key, position.x, position.y, position.hop);
  });

  useLayoutEffect(() => {
    const pieces = state?.pieces;
    for (const color of COLORS) {
      for (let piece = 0; piece < 4; piece += 1) {
        const key = `${color}-${piece}`;
        const step = pieces?.[color]?.[piece] ?? -1;
        const target = targetOf(color, piece);
        const previous = steps.current.get(key);
        const position = current.current.get(key);

        if (previous === undefined || !position) {
          current.current.set(key, { ...target, hop: 0 });
          steps.current.set(key, step);
          continue;
        }

        if (previous !== step) {
          const points: PiecePoint[] = [];
          if (step > previous && previous >= 0) {
            for (let next = previous + 1; next <= Math.min(step, 55); next += 1) {
              const cell = cellFor(board, color, next);
              if (cell) points.push({ x: cell[0] + 0.5, y: cell[1] + 0.5 });
            }
          }
          points.push(target);
          anims.current.set(key, {
            points,
            origin: position,
            hop: previous < 0 ? BASE_HOP : HOP,
            perCell: previous < 0 ? CELL_MS * 1.6 : CELL_MS,
            startedAt: performance.now(),
          });
          steps.current.set(key, step);
          run();
        } else if (position.hop === 0) {
          // Nothing moved: keep the piece exactly where the server says.
          current.current.set(key, { ...target, hop: 0 });
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board, state]);

  useLayoutEffect(
    () => () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
    },
    []
  );

  const pieceRef = (key: string) => (node: SVGGElement | null) => {
    if (node) groups.current.set(key, node);
    else groups.current.delete(key);
  };

  const shadowRef = (key: string) => (node: SVGEllipseElement | null) => {
    if (node) shadows.current.set(key, node);
    else shadows.current.delete(key);
  };

  return { pieceRef, shadowRef };
}
