import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BASE_LINE_FAR,
  BASE_LINE_NEAR,
  BOARD_SIZE,
  POCKETS,
  POCKET_RADIUS,
  RAIL,
  STONE_RADIUS,
  STRIKER_RADIUS,
  baselineFor,
  type MatchState,
  type StoneColor,
  type StoneState,
  type StoneTone,
} from '../../lib/gameTypes';
import { carromSound } from '../../lib/carromSound';

export interface BoardAnimation {
  frames: number[][];
  stones: StoneState[];
  striker: { x: number; y: number };
  /** Duration of one server frame in ms (50 ms when the server omits it). */
  frameMs?: number;
}

interface Props {
  state: MatchState;
  myColor: StoneColor | null;
  disabled: boolean;
  animation: BoardAnimation | null;
  onAnimationEnd: () => void;
  onShoot: (shot: { x: number; angle: number; power: number }) => void;
}

type Playback = {
  frames: number[][];
  stones: StoneState[];
  frameMs: number;
  startedAt: number;
  dropped: Set<number>;
  finished: boolean;
};

type Sprite = {
  tone?: StoneTone;
  x: number;
  y: number;
  scale: number;
  alpha: number;
  speed: number;
};

type DropFx = { x: number; y: number; at: number };
type Glide = { tx: number; ty: number; fromX: number; fromY: number; at: number };

const GLIDE_MS = 320;
const DROP_FX_MS = 620;
const AIM_MAX_DISTANCE = 340;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInQuad = (t: number) => t * t;

function nearestPocket(x: number, y: number) {
  let best = POCKETS[0];
  let bestDistance = Infinity;
  for (const pocket of POCKETS) {
    const distance = Math.hypot(pocket.x - x, pocket.y - y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = pocket;
    }
  }
  return best;
}

function buzz(pattern: number | number[]) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
}

/**
 * The carrom table. Server frames arrive at ~30 fps; the renderer interpolates
 * them on every display frame so the coins glide instead of stepping, and the
 * static board is pre-rendered once per size so each frame only paints pieces.
 */
export function GameBoard({ state, myColor, disabled, animation, onAnimationEnd, onShoot }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(340);
  const sizeRef = useRef(340);

  const strikerXRef = useRef(500);
  const [power, setPower] = useState(0.55);
  const powerRef = useRef(0.55);
  const angleRef = useRef(Math.PI / 2);

  const propsRef = useRef({ state, myColor, disabled });
  propsRef.current = { state, myColor, disabled };
  const endRef = useRef(onAnimationEnd);
  endRef.current = onAnimationEnd;
  const shootRef = useRef(onShoot);
  shootRef.current = onShoot;

  const playRef = useRef<Playback | null>(null);
  const aimRef = useRef<{ x: number; y: number } | null>(null);
  const rafRef = useRef(0);
  const glideRef = useRef<Glide | null>(null);
  const strikerDrawnRef = useRef<{ x: number; y: number } | null>(null);
  const fxRef = useRef<DropFx[]>([]);
  const lastSpeedRef = useRef(0);
  const lastClickRef = useRef(0);
  const dragRef = useRef<'striker' | 'aim' | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  const canPlay = useCallback(() => {
    const { state: current, myColor: color, disabled: locked } = propsRef.current;
    return Boolean(color) && current.turn === color && !locked && !playRef.current;
  }, []);

  const drawScene = useCallback((now: number): boolean => {
    const canvas = canvasRef.current;
    if (!canvas) return false;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const { state: current, myColor: color, disabled: locked } = propsRef.current;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.max(1, Math.round(sizeRef.current * dpr));
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }
    const scale = px / BOARD_SIZE;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    ctx.drawImage(tableSurface(px), 0, 0);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    let busy = false;
    const play = playRef.current;
    const live = Boolean(color) && current.turn === color && !locked && !play;

    if (color) drawBaseGlow(ctx, color, live);

    const sprites: Sprite[] = [];
    let striker: Sprite | null = null;

    if (play) {
      const span = play.frames.length - 1;
      const raw = (now - play.startedAt) / play.frameMs;
      const index = Math.min(span, Math.max(0, Math.floor(raw)));
      const frac = index >= span ? 0 : clamp01(raw - index);
      const a = play.frames[index];
      const b = play.frames[Math.min(span, index + 1)];
      busy = index < span;

      for (let i = 0; i < play.stones.length; i += 1) {
        const stone = play.stones[i];
        const ax = a[2 + i * 2];
        const ay = a[3 + i * 2];
        const bx = b[2 + i * 2];
        const by = b[3 + i * 2];
        if (ax < -100) continue;
        if (bx < -100) {
          const pocket = nearestPocket(ax, ay);
          const drop = easeInQuad(frac);
          if (!play.dropped.has(i)) {
            play.dropped.add(i);
            fxRef.current.push({ x: pocket.x, y: pocket.y, at: now });
            carromSound.pocket();
            buzz(16);
          }
          sprites.push({
            tone: stone.color,
            x: lerp(ax, pocket.x, drop),
            y: lerp(ay, pocket.y, drop),
            scale: 1 - 0.7 * drop,
            alpha: 1 - drop,
            speed: 0,
          });
          continue;
        }
        sprites.push({
          tone: stone.color,
          x: lerp(ax, bx, frac),
          y: lerp(ay, by, frac),
          scale: 1,
          alpha: 1,
          speed: (Math.hypot(bx - ax, by - ay) / play.frameMs) * 1000,
        });
      }

      if (a[0] > -100) {
        if (b[0] < -100) {
          const pocket = nearestPocket(a[0], a[1]);
          const drop = easeInQuad(frac);
          striker = {
            x: lerp(a[0], pocket.x, drop),
            y: lerp(a[1], pocket.y, drop),
            scale: 1 - 0.68 * drop,
            alpha: 1 - drop,
            speed: 0,
          };
        } else {
          striker = {
            x: lerp(a[0], b[0], frac),
            y: lerp(a[1], b[1], frac),
            scale: 1,
            alpha: 1,
            speed: (Math.hypot(b[0] - a[0], b[1] - a[1]) / play.frameMs) * 1000,
          };
        }
      }

      // A sudden drop in speed is a real collision: click the wood.
      let fastest = 0;
      for (const sprite of sprites) fastest = Math.max(fastest, sprite.speed);
      if (striker) fastest = Math.max(fastest, striker.speed);
      if (lastSpeedRef.current > 260 && fastest < lastSpeedRef.current * 0.72 && now - lastClickRef.current > 70) {
        lastClickRef.current = now;
        carromSound.click(clamp01(lastSpeedRef.current / 2400));
      }
      lastSpeedRef.current = fastest;

      if (index >= span) play.finished = true;
    } else {
      lastSpeedRef.current = 0;
      for (const stone of current.stones) {
        if (stone.x < -100) continue;
        sprites.push({ tone: stone.color, x: stone.x, y: stone.y, scale: 1, alpha: 1, speed: 0 });
      }

      const target = { x: strikerXRef.current, y: baselineFor(color ?? 'white') };
      const glide = glideRef.current;
      if (!glide || glide.tx !== target.x || glide.ty !== target.y) {
        const from = strikerDrawnRef.current ?? target;
        glideRef.current = { tx: target.x, ty: target.y, fromX: from.x, fromY: from.y, at: now };
      }
      const active = glideRef.current;
      const k = active ? clamp01((now - active.at) / GLIDE_MS) : 1;
      const eased = easeOutCubic(k);
      striker = active
        ? {
            x: lerp(active.fromX, active.tx, eased),
            y: lerp(active.fromY, active.ty, eased),
            scale: 1,
            alpha: 1,
            speed: 0,
          }
        : { x: target.x, y: target.y, scale: 1, alpha: 1, speed: 0 };
      if (k < 1) busy = true;
    }

    for (const sprite of sprites) drawCoin(ctx, sprite, dpr);
    if (striker && striker.alpha > 0.02) drawStriker(ctx, striker, live, dpr);
    strikerDrawnRef.current = striker && striker.alpha > 0.02 ? { x: striker.x, y: striker.y } : null;

    if (fxRef.current.length) {
      fxRef.current = fxRef.current.filter((fx) => now - fx.at < DROP_FX_MS);
      for (const fx of fxRef.current) drawPocketFx(ctx, fx, now);
      if (fxRef.current.length) busy = true;
    }

    const aim = aimRef.current;
    if (aim && striker && live) {
      drawAim(ctx, striker, aim, powerRef.current, now);
      busy = true;
    }

    if (play && play.finished) {
      playRef.current = null;
      endRef.current();
    }
    return busy;
  }, []);

  const ensureLoop = useCallback(() => {
    if (rafRef.current) return;
    const loop = (now: number) => {
      rafRef.current = 0;
      const busy = drawScene(now);
      if (busy || aimRef.current || playRef.current) rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
  }, [drawScene]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const measure = () => {
      const next = Math.max(240, Math.min(520, Math.floor(wrap.clientWidth)));
      setSize((prev) => (prev === next ? prev : next));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(wrap);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    sizeRef.current = size;
    ensureLoop();
  }, [size, state, myColor, disabled, ensureLoop]);

  // A fresh turn puts the striker back on the base line and aims at the rack.
  useEffect(() => {
    if (!myColor || state.turn !== myColor) return;
    const x = state.striker.x;
    strikerXRef.current = x;
    angleRef.current = Math.atan2(500 - baselineFor(myColor), 500 - x);
    ensureLoop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.turn, myColor]);

  useEffect(() => {
    if (!animation) {
      playRef.current = null;
      ensureLoop();
      return;
    }
    playRef.current = {
      frames: animation.frames,
      stones: animation.stones,
      frameMs: Math.max(16, animation.frameMs ?? 50),
      startedAt: performance.now(),
      dropped: new Set(),
      finished: false,
    };
    fxRef.current = [];
    lastSpeedRef.current = 0;
    ensureLoop();
  }, [animation, ensureLoop]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const toBoard = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * BOARD_SIZE,
      y: ((clientY - rect.top) / rect.height) * BOARD_SIZE,
    };
  }, []);

  const fire = useCallback(() => {
    if (!canPlay()) return;
    carromSound.strike(powerRef.current);
    buzz(14);
    shootRef.current({ x: strikerXRef.current, angle: angleRef.current, power: powerRef.current });
  }, [canPlay]);

  const aimAt = (point: { x: number; y: number }) => {
    const color = propsRef.current.myColor ?? 'white';
    const y = baselineFor(color);
    const dx = point.x - strikerXRef.current;
    const dy = point.y - y;
    if (Math.hypot(dx, dy) < 26) return;
    angleRef.current = Math.atan2(dy, dx);
    const next = Math.max(0.1, Math.min(1, Math.hypot(dx, dy) / AIM_MAX_DISTANCE));
    powerRef.current = next;
    setPower(next);
  };

  const setPowerFrom = (clientX: number) => {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 1) return;
    const next = Math.max(0.08, Math.min(1, (clientX - rect.left) / rect.width));
    powerRef.current = next;
    setPower(next);
  };

  return (
    <div className="cr-table">
      <div className="cr-board-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className={`cr-board ${canPlay() ? 'is-live' : ''}`}
          style={{ width: size, height: size }}
          onPointerDown={(event) => {
            if (!canPlay()) return;
            const point = toBoard(event.clientX, event.clientY);
            const color = propsRef.current.myColor ?? 'white';
            const onStriker =
              Math.hypot(point.x - strikerXRef.current, point.y - baselineFor(color)) < STRIKER_RADIUS * 2.2;
            dragRef.current = onStriker ? 'striker' : 'aim';
            dragStartRef.current = point;
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              // Older engines reject capture for a synthetic pointer; dragging still works.
            }
            if (onStriker) {
              strikerXRef.current = Math.max(150, Math.min(850, Math.round(point.x)));
              glideRef.current = null;
            } else {
              aimRef.current = point;
              aimAt(point);
            }
            ensureLoop();
          }}
          onPointerMove={(event) => {
            if (!dragRef.current || !canPlay()) return;
            const point = toBoard(event.clientX, event.clientY);
            if (dragRef.current === 'striker') {
              const start = dragStartRef.current;
              const dx = start ? point.x - start.x : 0;
              const dy = start ? point.y - start.y : 0;
              // A mostly vertical pull turns the same gesture into aiming, so a
              // player can start the drag on the striker itself.
              if (Math.abs(dy) > 34 && Math.abs(dy) > Math.abs(dx) * 1.2) {
                dragRef.current = 'aim';
                aimRef.current = point;
                aimAt(point);
                ensureLoop();
                return;
              }
              strikerXRef.current = Math.max(150, Math.min(850, Math.round(point.x)));
              glideRef.current = null;
            } else {
              aimRef.current = point;
              aimAt(point);
            }
            ensureLoop();
          }}
          onPointerUp={() => {
            const mode = dragRef.current;
            dragRef.current = null;
            if (mode === 'aim') {
              aimRef.current = null;
              fire();
            }
            ensureLoop();
          }}
          onPointerCancel={() => {
            dragRef.current = null;
            aimRef.current = null;
            ensureLoop();
          }}
        />
      </div>

      <div className={`cr-power ${canPlay() ? '' : 'is-locked'}`}>
        <div
          className="cr-power-track"
          ref={barRef}
          onPointerDown={(event) => {
            if (!canPlay()) return;
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              // Ignore capture failures.
            }
            setPowerFrom(event.clientX);
          }}
          onPointerMove={(event) => {
            if (!canPlay() || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
            setPowerFrom(event.clientX);
          }}
        >
          <span className="cr-power-fill" style={{ width: `${Math.round(power * 100)}%` }} />
          <span className="cr-power-knob" style={{ left: `${Math.round(power * 100)}%` }} />
        </div>
        <button
          type="button"
          className="cr-shoot"
          onClick={fire}
          disabled={!canPlay()}
          aria-label="اضرب الكرة"
          title="اضرب"
        >
          <span className="cr-shoot-disc" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ drawing */

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

let grainTile: HTMLCanvasElement | null = null;

/** Maple grain, built once and reused for every frame. */
function grainTexture(): HTMLCanvasElement {
  if (grainTile) return grainTile;
  const tile = document.createElement('canvas');
  tile.width = 128;
  tile.height = 128;
  const c = tile.getContext('2d');
  if (c) {
    c.fillStyle = '#e3bd8b';
    c.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 70; i += 1) {
      const y = Math.random() * 128;
      const tint = Math.random() > 0.45 ? '255, 245, 220' : '120, 74, 30';
      c.strokeStyle = `rgba(${tint}, ${0.04 + Math.random() * 0.1})`;
      c.lineWidth = 0.6 + Math.random() * 1.6;
      c.beginPath();
      c.moveTo(0, y);
      c.bezierCurveTo(40, y + (Math.random() - 0.5) * 7, 84, y + (Math.random() - 0.5) * 7, 128, y);
      c.stroke();
    }
    for (let i = 0; i < 400; i += 1) {
      c.fillStyle = `rgba(110, 68, 26, ${Math.random() * 0.05})`;
      c.fillRect(Math.random() * 128, Math.random() * 128, 1, 1);
    }
  }
  grainTile = tile;
  return tile;
}

let tableCache: { px: number; canvas: HTMLCanvasElement } | null = null;

function tableSurface(px: number): HTMLCanvasElement {
  if (tableCache && tableCache.px === px) return tableCache.canvas;
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const scale = px / BOARD_SIZE;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawTable(ctx);
  }
  tableCache = { px, canvas };
  return canvas;
}

const GOLD = ['#ffd98a', '#f0a83c', '#c9761c', '#8a4a10'];

function goldGradient(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
  gradient.addColorStop(0, GOLD[0]);
  gradient.addColorStop(0.42, GOLD[1]);
  gradient.addColorStop(0.72, GOLD[2]);
  gradient.addColorStop(1, GOLD[3]);
  return gradient;
}

/** The wooden carrom board: frame, gold corner blocks, maple bed and markings. */
function drawTable(ctx: CanvasRenderingContext2D) {
  // Dark walnut frame.
  const frame = ctx.createLinearGradient(0, 0, BOARD_SIZE, BOARD_SIZE);
  frame.addColorStop(0, '#7d4a24');
  frame.addColorStop(0.32, '#5a3218');
  frame.addColorStop(0.68, '#43230f');
  frame.addColorStop(1, '#6d3d1c');
  roundRect(ctx, 0, 0, BOARD_SIZE, BOARD_SIZE, 44);
  ctx.fillStyle = frame;
  ctx.fill();

  // Maple bed.
  roundRect(ctx, RAIL, RAIL, BOARD_SIZE - RAIL * 2, BOARD_SIZE - RAIL * 2, 24);
  ctx.fillStyle = ctx.createPattern(grainTexture(), 'repeat') ?? '#e3bd8b';
  ctx.fill();

  // Warm light from above, darker towards the frame.
  const light = ctx.createRadialGradient(430, 380, 60, 500, 500, 720);
  light.addColorStop(0, 'rgba(255, 246, 220, 0.4)');
  light.addColorStop(0.55, 'rgba(255, 236, 200, 0.06)');
  light.addColorStop(1, 'rgba(96, 54, 16, 0.34)');
  ctx.fillStyle = light;
  ctx.fillRect(RAIL, RAIL, BOARD_SIZE - RAIL * 2, BOARD_SIZE - RAIL * 2);

  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(74, 40, 14, 0.85)';
  roundRect(ctx, RAIL, RAIL, BOARD_SIZE - RAIL * 2, BOARD_SIZE - RAIL * 2, 24);
  ctx.stroke();

  drawMarkings(ctx);

  // Gold corner blocks with the four pockets.
  for (const pocket of POCKETS) {
    const sx = pocket.x < BOARD_SIZE / 2 ? -22 : BOARD_SIZE - 142;
    const sy = pocket.y < BOARD_SIZE / 2 ? -22 : BOARD_SIZE - 142;
    roundRect(ctx, sx, sy, 164, 164, 34);
    ctx.fillStyle = goldGradient(ctx, sx, sy, sx + 164, sy + 164);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255, 232, 170, 0.55)';
    ctx.stroke();
  }

  for (const pocket of POCKETS) {
    const recess = ctx.createRadialGradient(
      pocket.x,
      pocket.y,
      POCKET_RADIUS,
      pocket.x,
      pocket.y,
      POCKET_RADIUS + 18
    );
    recess.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    recess.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.beginPath();
    ctx.arc(pocket.x, pocket.y, POCKET_RADIUS + 18, 0, Math.PI * 2);
    ctx.fillStyle = recess;
    ctx.fill();

    const hole = ctx.createRadialGradient(
      pocket.x,
      pocket.y - POCKET_RADIUS * 0.25,
      POCKET_RADIUS * 0.1,
      pocket.x,
      pocket.y,
      POCKET_RADIUS
    );
    hole.addColorStop(0, '#000000');
    hole.addColorStop(0.72, '#050505');
    hole.addColorStop(1, '#191919');
    ctx.beginPath();
    ctx.arc(pocket.x, pocket.y, POCKET_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = hole;
    ctx.fill();
  }
}

/** Base-line box, the four diagonal lanes, their dots and the centre circle. */
function drawMarkings(ctx: CanvasRenderingContext2D) {
  const ink = 'rgba(122, 72, 26, 0.62)';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;

  // Outer base-line box.
  roundRect(ctx, 152, 152, BOARD_SIZE - 304, BOARD_SIZE - 304, 10);
  ctx.stroke();

  // Diagonal lanes towards the centre circle, doubled like a real board.
  const corners = [
    { x: 152, y: 152, sx: 1, sy: 1 },
    { x: BOARD_SIZE - 152, y: 152, sx: -1, sy: 1 },
    { x: 152, y: BOARD_SIZE - 152, sx: 1, sy: -1 },
    { x: BOARD_SIZE - 152, y: BOARD_SIZE - 152, sx: -1, sy: -1 },
  ];
  const tipOffset = 140 / Math.SQRT2;
  for (const corner of corners) {
    const tipX = 500 - corner.sx * tipOffset;
    const tipY = 500 - corner.sy * tipOffset;
    const nx = (corner.sy * 9) / Math.SQRT2;
    const ny = (-corner.sx * 9) / Math.SQRT2;
    ctx.lineWidth = 2.4;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(corner.x + nx * side, corner.y + ny * side);
      ctx.lineTo(tipX + nx * side, tipY + ny * side);
      ctx.stroke();
    }
  }

  // Small amber dots at every lane end.
  const dots = corners.map((corner) => ({ x: corner.x, y: corner.y }));
  for (const corner of corners) {
    dots.push({ x: 500 - corner.sx * tipOffset, y: 500 - corner.sy * tipOffset });
  }
  for (const dot of dots) {
    const ring = ctx.createRadialGradient(dot.x - 3, dot.y - 3, 1, dot.x, dot.y, 16);
    ring.addColorStop(0, '#ffdca0');
    ring.addColorStop(0.55, '#e6a044');
    ring.addColorStop(1, '#a9621d');
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, 15, 0, Math.PI * 2);
    ctx.fillStyle = ring;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(120, 66, 18, 0.6)';
    ctx.stroke();
  }

  // Centre circle around the rack.
  ctx.lineWidth = 3.4;
  ctx.strokeStyle = ink;
  ctx.beginPath();
  ctx.arc(500, 500, 140, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(122, 72, 26, 0.4)';
  ctx.beginPath();
  ctx.arc(500, 500, 152, 0, Math.PI * 2);
  ctx.stroke();

  // Base lines of both shooting sides with a dot at each end.
  for (const y of [BASE_LINE_NEAR, BASE_LINE_FAR, BOARD_SIZE - BASE_LINE_NEAR, BOARD_SIZE - BASE_LINE_FAR]) {
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = ink;
    ctx.beginPath();
    ctx.moveTo(178, y);
    ctx.lineTo(BOARD_SIZE - 178, y);
    ctx.stroke();
    for (const x of [178, BOARD_SIZE - 178]) {
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fillStyle = '#e6a044';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(120, 66, 18, 0.6)';
      ctx.stroke();
    }
  }
}

/** Soft glow under the shooter's base line while it is their turn. */
function drawBaseGlow(ctx: CanvasRenderingContext2D, color: StoneColor, live: boolean) {
  const y = baselineFor(color);
  const band = ctx.createLinearGradient(0, y - 52, 0, y + 52);
  band.addColorStop(0, 'rgba(255, 205, 90, 0)');
  band.addColorStop(0.5, `rgba(255, 205, 90, ${live ? 0.28 : 0.1})`);
  band.addColorStop(1, 'rgba(255, 205, 90, 0)');
  roundRect(ctx, 130, y - 52, BOARD_SIZE - 260, 104, 46);
  ctx.fillStyle = band;
  ctx.fill();
}

/* ---------- pre-rendered piece sprites ---------- */

type CachedSprite = { canvas: HTMLCanvasElement; size: number };
type SpriteSet = {
  dpr: number;
  white: CachedSprite;
  black: CachedSprite;
  queen: CachedSprite;
  striker: CachedSprite;
  shadow: CachedSprite;
  glow: CachedSprite;
};

let spriteCache: SpriteSet | null = null;

function makeSprite(size: number, dpr: number, paint: (ctx: CanvasRenderingContext2D, r: number) => void): CachedSprite {
  const px = Math.max(1, Math.ceil(size * dpr));
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(dpr, dpr);
    ctx.translate(size / 2, size / 2);
    paint(ctx, size / 2);
  }
  return { canvas, size };
}

function sprites(dpr: number): SpriteSet {
  if (spriteCache && spriteCache.dpr === dpr) return spriteCache;
  spriteCache = {
    dpr,
    white: makeSprite((STONE_RADIUS + 3) * 2, dpr, (ctx, r) => paintCoin(ctx, r, 'white')),
    black: makeSprite((STONE_RADIUS + 3) * 2, dpr, (ctx, r) => paintCoin(ctx, r, 'black')),
    queen: makeSprite((STONE_RADIUS + 3) * 2, dpr, (ctx, r) => paintCoin(ctx, r, 'queen')),
    striker: makeSprite((STRIKER_RADIUS + 4) * 2, dpr, (ctx, r) => paintStriker(ctx, r)),
    shadow: makeSprite(STONE_RADIUS * 3.6, dpr, paintShadow),
    glow: makeSprite(STRIKER_RADIUS * 4.4, dpr, paintGlow),
  };
  return spriteCache;
}

function paintShadow(ctx: CanvasRenderingContext2D, r: number) {
  const gradient = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
  gradient.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  gradient.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.95, r * 0.58, 0, 0, Math.PI * 2);
  ctx.fillStyle = gradient;
  ctx.fill();
}

function paintGlow(ctx: CanvasRenderingContext2D, r: number) {
  const gradient = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
  gradient.addColorStop(0, 'rgba(90, 220, 255, 0.55)');
  gradient.addColorStop(0.6, 'rgba(70, 190, 255, 0.18)');
  gradient.addColorStop(1, 'rgba(70, 190, 255, 0)');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = gradient;
  ctx.fill();
}

const COIN_RIM: Record<StoneTone, [string, string]> = {
  white: ['#8d5a26', '#c9924f'],
  black: ['#1a1a1f', '#4a4a55'],
  queen: ['#8c0d18', '#e0a94a'],
};

function paintCoin(ctx: CanvasRenderingContext2D, r: number, tone: StoneTone) {
  const [rimDark, rimLight] = COIN_RIM[tone];

  // Thick wooden rim.
  const rim = ctx.createLinearGradient(-r, -r, r, r);
  rim.addColorStop(0, rimLight);
  rim.addColorStop(0.5, rimDark);
  rim.addColorStop(1, rimLight);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = rim;
  ctx.fill();

  const face = r * 0.78;
  const body = ctx.createRadialGradient(-face * 0.4, -face * 0.45, face * 0.08, face * 0.1, face * 0.2, face * 1.1);
  if (tone === 'white') {
    body.addColorStop(0, '#fffdf4');
    body.addColorStop(0.38, '#f8ecd2');
    body.addColorStop(0.72, '#e7d0a8');
    body.addColorStop(1, '#c9a878');
  } else if (tone === 'black') {
    body.addColorStop(0, '#5a5a63');
    body.addColorStop(0.4, '#31313a');
    body.addColorStop(0.76, '#16161c');
    body.addColorStop(1, '#08080c');
  } else {
    body.addColorStop(0, '#ff8b8b');
    body.addColorStop(0.36, '#e5323c');
    body.addColorStop(0.74, '#a80f1c');
    body.addColorStop(1, '#61060e');
  }
  ctx.beginPath();
  ctx.arc(0, 0, face, 0, Math.PI * 2);
  ctx.fillStyle = body;
  ctx.fill();

  if (tone === 'queen') {
    ctx.beginPath();
    ctx.arc(0, 0, face * 0.62, 0, Math.PI * 2);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = 'rgba(255, 214, 120, 0.85)';
    ctx.stroke();
  }

  // Gloss.
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, face, 0, Math.PI * 2);
  ctx.clip();
  const gloss = ctx.createRadialGradient(-face * 0.34, -face * 0.4, 0, -face * 0.34, -face * 0.4, face * 0.9);
  gloss.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
  gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.beginPath();
  ctx.ellipse(-face * 0.3, -face * 0.36, face * 0.6, face * 0.4, -0.55, 0, Math.PI * 2);
  ctx.fillStyle = gloss;
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(0, 0, face, 0, Math.PI * 2);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.stroke();
}

function paintStriker(ctx: CanvasRenderingContext2D, r: number) {
  // Gold bezel.
  const bezel = goldGradient(ctx, -r, -r, r, r);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = bezel;
  ctx.fill();

  const body = r * 0.84;
  const disc = ctx.createRadialGradient(-body * 0.36, -body * 0.44, body * 0.06, body * 0.1, body * 0.22, body * 1.12);
  disc.addColorStop(0, '#d9fbff');
  disc.addColorStop(0.24, '#8fe6ff');
  disc.addColorStop(0.52, '#3cb8e6');
  disc.addColorStop(0.8, '#146fa8');
  disc.addColorStop(1, '#083a5c');
  ctx.beginPath();
  ctx.arc(0, 0, body, 0, Math.PI * 2);
  ctx.fillStyle = disc;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, body * 0.72, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.stroke();

  // Little white swirl so the disc reads as the striker.
  ctx.save();
  ctx.translate(0, body * 0.06);
  ctx.beginPath();
  ctx.moveTo(0, -body * 0.34);
  ctx.bezierCurveTo(body * 0.26, -body * 0.1, body * 0.1, body * 0.3, 0, body * 0.24);
  ctx.bezierCurveTo(-body * 0.1, body * 0.3, -body * 0.26, -body * 0.1, 0, -body * 0.34);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, body, 0, Math.PI * 2);
  ctx.clip();
  const gloss = ctx.createRadialGradient(-body * 0.4, -body * 0.45, 0, -body * 0.4, -body * 0.45, body * 0.85);
  gloss.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
  gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.beginPath();
  ctx.ellipse(-body * 0.3, -body * 0.36, body * 0.6, body * 0.36, -0.55, 0, Math.PI * 2);
  ctx.fillStyle = gloss;
  ctx.fill();
  ctx.restore();
}

function drawPiece(
  ctx: CanvasRenderingContext2D,
  sprite: Sprite,
  cache: SpriteSet,
  piece: CachedSprite,
  radius: number
) {
  const lift = Math.min(1, sprite.speed / 2200);
  const shadowWidth = radius * 3.6 * (1 + lift * 0.18);
  const shadowHeight = shadowWidth * 0.6;
  ctx.save();
  ctx.globalAlpha = sprite.alpha * (0.9 - lift * 0.3);
  ctx.drawImage(
    cache.shadow.canvas,
    sprite.x - shadowWidth / 2 + 2 + lift * 7,
    sprite.y - shadowHeight / 2 + 4 + lift * 9,
    shadowWidth,
    shadowHeight
  );
  ctx.globalAlpha = sprite.alpha;
  const size = piece.size * sprite.scale;
  ctx.drawImage(piece.canvas, sprite.x - size / 2, sprite.y - size / 2, size, size);
  ctx.restore();
}

function drawCoin(ctx: CanvasRenderingContext2D, sprite: Sprite, dpr: number) {
  if (sprite.alpha <= 0.02 || STONE_RADIUS * sprite.scale < 1) return;
  const cache = sprites(dpr);
  const piece = sprite.tone === 'black' ? cache.black : sprite.tone === 'queen' ? cache.queen : cache.white;
  drawPiece(ctx, sprite, cache, piece, STONE_RADIUS);
}

function drawStriker(ctx: CanvasRenderingContext2D, sprite: Sprite, live: boolean, dpr: number) {
  if (sprite.alpha <= 0.02 || STRIKER_RADIUS * sprite.scale < 1) return;
  const cache = sprites(dpr);
  if (live) {
    const glowSize = STRIKER_RADIUS * 4.4 * sprite.scale;
    ctx.save();
    ctx.globalAlpha = 0.7 + Math.sin(performance.now() / 420) * 0.18;
    ctx.drawImage(cache.glow.canvas, sprite.x - glowSize / 2, sprite.y - glowSize / 2, glowSize, glowSize);
    ctx.restore();
  }
  drawPiece(ctx, sprite, cache, cache.striker, STRIKER_RADIUS);
}

function drawPocketFx(ctx: CanvasRenderingContext2D, fx: DropFx, now: number) {
  const k = clamp01((now - fx.at) / DROP_FX_MS);
  const radius = POCKET_RADIUS * (0.5 + k * 1.1);
  ctx.save();
  ctx.globalAlpha = 1 - k;
  ctx.beginPath();
  ctx.arc(fx.x, fx.y, radius, 0, Math.PI * 2);
  ctx.lineWidth = 3 + 4 * (1 - k);
  ctx.strokeStyle = 'rgba(255, 214, 90, 0.85)';
  ctx.stroke();
  ctx.restore();
}

function drawAim(
  ctx: CanvasRenderingContext2D,
  striker: Sprite,
  aim: { x: number; y: number },
  power: number,
  now: number
) {
  const dx = aim.x - striker.x;
  const dy = aim.y - striker.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 18) return;
  const angle = Math.atan2(dy, dx);
  const length = Math.min(distance, AIM_MAX_DISTANCE) + 120;
  const tipX = striker.x + Math.cos(angle) * length;
  const tipY = striker.y + Math.sin(angle) * length;

  ctx.save();
  const beam = ctx.createLinearGradient(striker.x, striker.y, tipX, tipY);
  beam.addColorStop(0, `rgba(120, 226, 255, ${0.16 + power * 0.28})`);
  beam.addColorStop(1, `rgba(255, 226, 150, ${0.05 + power * 0.3})`);
  ctx.lineCap = 'round';
  ctx.lineWidth = 14;
  ctx.strokeStyle = beam;
  ctx.beginPath();
  ctx.moveTo(striker.x, striker.y);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();

  ctx.setLineDash([18, 14]);
  ctx.lineDashOffset = -(now / 26) % 32;
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = `rgba(255, 236, 176, ${0.5 + power * 0.45})`;
  ctx.beginPath();
  ctx.moveTo(striker.x, striker.y);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.translate(tipX, tipY);
  ctx.rotate(angle);
  ctx.fillStyle = `rgba(255, 236, 176, ${0.7 + power * 0.3})`;
  ctx.beginPath();
  ctx.moveTo(20, 0);
  ctx.lineTo(-9, 12);
  ctx.lineTo(-9, -12);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Power ring around the striker.
  ctx.save();
  ctx.translate(striker.x, striker.y);
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.beginPath();
  ctx.arc(0, 0, STRIKER_RADIUS + 9, 0, Math.PI * 2);
  ctx.stroke();
  const ring = ctx.createLinearGradient(-STRIKER_RADIUS, 0, STRIKER_RADIUS, 0);
  ring.addColorStop(0, '#8fe6ff');
  ring.addColorStop(0.6, '#3cb8e6');
  ring.addColorStop(1, '#ffd98a');
  ctx.strokeStyle = ring;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, STRIKER_RADIUS + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * power);
  ctx.stroke();
  ctx.restore();
}
