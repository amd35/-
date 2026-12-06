import { useEffect, useRef } from 'react';

/**
 * Premium animated avatar frames.
 *
 * Every design is a real, continuously moving effect drawn on a transparent
 * canvas — flames that lick and rise, ice that grows and snows, arcing bolts,
 * orbiting gold, a rotating galaxy, green energy smoke and pulsing royal
 * violet energy. Nothing is a static picture, and nothing paints a background:
 * the canvas is cleared every frame, so the avatar stays clean inside it.
 *
 * Performance: all canvases share ONE requestAnimationFrame loop, a canvas that
 * is off screen (IntersectionObserver) or in a hidden tab stops rendering, and
 * the pixel ratio is capped at 2. A 46px seat avatar costs a handful of shapes,
 * not a video decode.
 */

type Engine = (ctx: CanvasRenderingContext2D, size: number, time: number) => void;

const TAU = Math.PI * 2;

/** Stable pseudo random in [0,1) — deterministic per index, no state needed. */
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Radius of the avatar picture inside the frame box (the box is 128% of it). */
function edgeOf(size: number): number {
  return size * 0.3906;
}

function conic(
  ctx: CanvasRenderingContext2D,
  angle: number,
  x: number,
  y: number
): CanvasGradient | null {
  const factory = (ctx as unknown as { createConicGradient?: (a: number, x: number, y: number) => CanvasGradient })
    .createConicGradient;
  return factory ? factory.call(ctx, angle, x, y) : null;
}

function sparkle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  alpha: number,
  color: string
) {
  if (alpha <= 0.01) return;
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.5, radius * 0.24);
  ctx.beginPath();
  ctx.moveTo(x - radius, y);
  ctx.lineTo(x + radius, y);
  ctx.moveTo(x, y - radius);
  ctx.lineTo(x, y + radius);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/* ------------------------------------------------------------------ fire */
function drawFire(ctx: CanvasRenderingContext2D, size: number, t: number) {
  const c = size / 2;
  const edge = edgeOf(size);
  const breathe = 0.8 + 0.2 * Math.sin(t * 3.1);

  const aura = ctx.createRadialGradient(c, c, edge * 0.9, c, c, edge * 1.45);
  aura.addColorStop(0, `rgba(255,130,30,${0.26 * breathe})`);
  aura.addColorStop(0.5, `rgba(255,70,0,${0.12 * breathe})`);
  aura.addColorStop(1, 'rgba(255,40,0,0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(c, c, edge * 1.45, 0, TAU);
  ctx.fill();

  // Flames lick outward around the picture and lean upward, tallest at the top.
  const tongues = 34;
  for (let i = 0; i < tongues; i++) {
    const a = (i / tongues) * TAU + Math.sin(t * 0.7 + i * 0.9) * 0.04;
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    const upward = Math.max(0, -ny) * 0.9;
    const flick = 0.5 + 0.5 * Math.sin(t * 7.3 + i * 2.1) * Math.sin(t * 2.4 + i * 0.6);
    const length = edge * (0.1 + 0.22 * Math.abs(flick)) * (0.85 + upward);
    const x = c + nx * edge * 1.0;
    const y = c + ny * edge * 1.0;
    const angle = Math.atan2(ny - 0.5, nx);

    const grad = ctx.createLinearGradient(x, y, x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    grad.addColorStop(0, 'rgba(255,236,160,0.95)');
    grad.addColorStop(0.45, 'rgba(255,138,30,0.8)');
    grad.addColorStop(1, 'rgba(255,40,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(x, y, edge * 0.075, length * 0.75, angle, 0, TAU);
    ctx.fill();
  }

  // Rising embers, brighter at birth and fading as they climb.
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 20; i++) {
    const seed = hash(i * 3.7);
    const life = (t * (0.28 + seed * 0.18) + seed) % 1;
    const a = hash(i * 9.1) * TAU;
    const startX = c + Math.cos(a) * edge * 1.02;
    const startY = c + Math.sin(a) * edge * 1.02;
    const x = startX + Math.sin(t * 1.6 + seed * 9) * edge * 0.12;
    const y = startY - life * size * 0.22;
    const radius = Math.max(0.6, edge * 0.022 * (1 - life * 0.7));
    ctx.globalAlpha = (1 - life) * 0.85;
    ctx.fillStyle = i % 3 === 0 ? '#ffd35e' : '#ff7a1a';
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/* ------------------------------------------------------------------- ice */
function drawIce(ctx: CanvasRenderingContext2D, size: number, t: number) {
  const c = size / 2;
  const edge = edgeOf(size);

  const aura = ctx.createRadialGradient(c, c, edge * 0.9, c, c, edge * 1.4);
  aura.addColorStop(0, 'rgba(150,225,255,0.26)');
  aura.addColorStop(0.6, 'rgba(90,170,255,0.1)');
  aura.addColorStop(1, 'rgba(60,140,255,0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(c, c, edge * 1.4, 0, TAU);
  ctx.fill();

  const ring = conic(ctx, t * 0.5, c, c);
  if (ring) {
    ring.addColorStop(0, 'rgba(240,252,255,0.95)');
    ring.addColorStop(0.25, 'rgba(140,220,255,0.9)');
    ring.addColorStop(0.5, 'rgba(240,252,255,0.95)');
    ring.addColorStop(0.75, 'rgba(90,170,255,0.9)');
    ring.addColorStop(1, 'rgba(240,252,255,0.95)');
  }
  ctx.strokeStyle = ring ?? 'rgba(170,230,255,0.9)';
  ctx.lineWidth = Math.max(1.2, size * 0.035);
  ctx.beginPath();
  ctx.arc(c, c, edge * 1.03, 0, TAU);
  ctx.stroke();

  // Frost crystals that grow out of the ring, then melt back.
  const crystals = 16;
  for (let i = 0; i < crystals; i++) {
    const phase = t * 1.4 + i * 1.3;
    const grow = Math.max(0, Math.sin(phase));
    const a = (i / crystals) * TAU + t * 0.12;
    const x = c + Math.cos(a) * edge * 1.06;
    const y = c + Math.sin(a) * edge * 1.06;
    const length = edge * (0.06 + 0.17 * grow);
    const width = length * 0.38;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a + Math.PI / 2);
    const grad = ctx.createLinearGradient(0, -length, 0, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0.05)');
    grad.addColorStop(1, `rgba(190,240,255,${0.35 + grow * 0.5})`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -length);
    ctx.lineTo(width, -length * 0.35);
    ctx.lineTo(0, 0);
    ctx.lineTo(-width, -length * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Snow drifting around the picture (never across the face).
  for (let i = 0; i < 16; i++) {
    const seed = hash(i * 5.3);
    const progress = (t * (0.07 + seed * 0.05) + seed) % 1;
    const x = hash(i * 2.1) * size + Math.sin(t * 0.9 + i) * size * 0.02;
    const y = progress * size;
    const dx = x - c;
    const dy = y - c;
    if (dx * dx + dy * dy < edge * edge * 1.05) continue;
    const radius = Math.max(0.7, size * (0.008 + seed * 0.008));
    ctx.globalAlpha = 0.55 + 0.4 * Math.sin(t * 2 + i);
    ctx.strokeStyle = '#eaf9ff';
    ctx.lineWidth = Math.max(0.5, radius * 0.5);
    ctx.beginPath();
    for (let arm = 0; arm < 3; arm++) {
      const angle = (arm / 3) * Math.PI;
      ctx.moveTo(x - Math.cos(angle) * radius, y - Math.sin(angle) * radius);
      ctx.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  sparkle(ctx, c, c - edge * 1.16, edge * 0.1, 0.5 + 0.5 * Math.sin(t * 3.4), '#ffffff');
  sparkle(ctx, c + edge * 1.12, c + edge * 0.24, edge * 0.07, 0.5 + 0.5 * Math.sin(t * 2.6 + 2), '#d6f4ff');
}

/* ------------------------------------------------------------- lightning */
function drawLightning(ctx: CanvasRenderingContext2D, size: number, t: number) {
  const c = size / 2;
  const edge = edgeOf(size);

  const aura = ctx.createRadialGradient(c, c, edge * 0.95, c, c, edge * 1.35);
  aura.addColorStop(0, 'rgba(120,200,255,0.2)');
  aura.addColorStop(1, 'rgba(60,120,255,0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(c, c, edge * 1.35, 0, TAU);
  ctx.fill();

  const ring = conic(ctx, -t * 0.7, c, c);
  if (ring) {
    ring.addColorStop(0, 'rgba(220,245,255,0.9)');
    ring.addColorStop(0.3, 'rgba(80,180,255,0.35)');
    ring.addColorStop(0.6, 'rgba(220,245,255,0.9)');
    ring.addColorStop(0.85, 'rgba(80,180,255,0.35)');
    ring.addColorStop(1, 'rgba(220,245,255,0.9)');
  }
  ctx.strokeStyle = ring ?? 'rgba(190,235,255,0.85)';
  ctx.lineWidth = Math.max(1, size * 0.026);
  ctx.beginPath();
  ctx.arc(c, c, edge * 1.02, 0, TAU);
  ctx.stroke();

  // Jagged bolts that jump along the ring, re-drawn 8 times a second.
  const frame = Math.floor(t * 8);
  for (let bolt = 0; bolt < 3; bolt++) {
    const seed = frame + bolt * 37;
    const flicker = Math.max(0, Math.sin(t * 19 + bolt * 2.3));
    if (flicker < 0.25) continue;
    const start = hash(seed) * TAU;
    const dir = bolt % 2 === 0 ? 1 : -1;
    const span = 0.9 + hash(seed + 1) * 0.7;
    ctx.beginPath();
    for (let step = 0; step <= 9; step++) {
      const a = start + dir * (step / 9) * span;
      const radius = edge * (1.03 + (hash(seed + step * 7) - 0.5) * 0.16);
      const x = c + Math.cos(a) * radius;
      const y = c + Math.sin(a) * radius;
      if (step === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(90,190,255,${0.35 * flicker})`;
    ctx.lineWidth = Math.max(1.6, size * 0.055);
    ctx.stroke();
    ctx.strokeStyle = `rgba(245,253,255,${0.9 * flicker})`;
    ctx.lineWidth = Math.max(0.6, size * 0.014);
    ctx.stroke();
  }

  // Ring flash on the beat.
  const flash = Math.max(0, Math.sin(t * 4.4) - 0.82) / 0.18;
  if (flash > 0) {
    ctx.strokeStyle = `rgba(220,245,255,${0.55 * flash})`;
    ctx.lineWidth = Math.max(1, size * 0.02);
    ctx.beginPath();
    ctx.arc(c, c, edge * 1.1, 0, TAU);
    ctx.stroke();
  }
}

/* ---------------------------------------------------------------- golden */
function drawGold(ctx: CanvasRenderingContext2D, size: number, t: number) {
  const c = size / 2;
  const edge = edgeOf(size);

  const aura = ctx.createRadialGradient(c, c, edge * 0.92, c, c, edge * 1.42);
  aura.addColorStop(0, `rgba(255,210,90,${0.24 + 0.06 * Math.sin(t * 2)})`);
  aura.addColorStop(0.6, 'rgba(230,170,40,0.1)');
  aura.addColorStop(1, 'rgba(200,140,20,0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(c, c, edge * 1.42, 0, TAU);
  ctx.fill();

  const stroke = ctx.createLinearGradient(0, 0, size, size);
  stroke.addColorStop(0, '#fff6c4');
  stroke.addColorStop(0.4, '#ffcf45');
  stroke.addColorStop(0.7, '#b8860b');
  stroke.addColorStop(1, '#ffe89a');

  // Two counter-rotating energy arcs.
  ctx.lineCap = 'round';
  const arcs: [number, number, number][] = [
    [0, 1, 1.7],
    [Math.PI, -1.6, 1.1],
  ];
  for (const [offset, speed, span] of arcs) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(1.2, size * 0.032);
    ctx.beginPath();
    ctx.arc(c, c, edge * 1.03, t * speed + offset, t * speed + offset + span);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';

  // Orbiting gold particles with a short trail.
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 18; i++) {
    const seed = hash(i * 4.9);
    const radius = edge * (1.08 + seed * 0.16);
    const speed = 0.5 + seed * 0.9;
    const angle = t * speed + seed * TAU;
    for (let trail = 3; trail >= 0; trail--) {
      const a = angle - trail * 0.06;
      const x = c + Math.cos(a) * radius;
      const y = c + Math.sin(a) * radius;
      ctx.globalAlpha = (1 - trail / 4) * 0.75;
      ctx.fillStyle = trail === 0 ? '#fff2b0' : '#e0a92a';
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.6, edge * (0.02 - trail * 0.003)), 0, TAU);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  sparkle(ctx, c - edge * 1.08, c - edge * 0.6, edge * 0.09, 0.4 + 0.6 * Math.sin(t * 3.1), '#fff6c4');
  sparkle(ctx, c + edge * 1.12, c + edge * 0.5, edge * 0.08, 0.4 + 0.6 * Math.sin(t * 2.2 + 1.7), '#ffe07a');
}

/* ---------------------------------------------------------------- galaxy */
function drawGalaxy(ctx: CanvasRenderingContext2D, size: number, t: number) {
  const c = size / 2;
  const edge = edgeOf(size);

  // Nebula clouds rotating slowly behind the ring band.
  ctx.globalCompositeOperation = 'lighter';
  const clouds: [string, number, number, number][] = [
    ['rgba(140,90,255,0.5)', 0, edge * 1.18, edge * 0.5],
    ['rgba(70,120,255,0.42)', 2.1, edge * 1.24, edge * 0.42],
    ['rgba(255,110,200,0.32)', 4.2, edge * 1.14, edge * 0.36],
  ];
  for (const [color, offset, radius, blob] of clouds) {
    const a = t * 0.22 + offset;
    const x = c + Math.cos(a) * radius;
    const y = c + Math.sin(a) * radius;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, blob);
    grad.addColorStop(0, color);
    grad.addColorStop(1, 'rgba(20,10,60,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, blob, 0, TAU);
    ctx.fill();
  }

  // Star field inside the band, each star orbiting at its own speed.
  for (let i = 0; i < 54; i++) {
    const seed = hash(i * 3.1);
    const radius = edge * (1.0 + hash(i * 7.7) * 0.34);
    const speed = 0.35 + (1.3 - radius / edge) * 0.8;
    const a = t * speed + seed * TAU;
    const x = c + Math.cos(a) * radius;
    const y = c + Math.sin(a) * radius;
    const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(t * 2 + seed * 12));
    ctx.globalAlpha = twinkle;
    ctx.fillStyle = i % 7 === 0 ? '#bfe4ff' : i % 5 === 0 ? '#ffd9f2' : '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.5, edge * (0.008 + hash(i) * 0.014)), 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // Two planets on their orbits.
  const planets: [string, string, number, number, number][] = [
    ['#8bd3ff', '#1d4ed8', 0.36, edge * 1.2, edge * 0.075],
    ['#ffc27a', '#b45309', -0.24, edge * 1.3, edge * 0.05],
  ];
  for (const [light, dark, speed, radius, pr] of planets) {
    const a = t * speed + (speed > 0 ? 1.2 : 3.6);
    const x = c + Math.cos(a) * radius;
    const y = c + Math.sin(a) * radius;
    const grad = ctx.createRadialGradient(x - pr * 0.35, y - pr * 0.35, pr * 0.1, x, y, pr);
    grad.addColorStop(0, light);
    grad.addColorStop(0.65, dark);
    grad.addColorStop(1, 'rgba(10,10,40,0.9)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, pr, 0, TAU);
    ctx.fill();
  }

  // Comet streak.
  const ca = t * 0.9;
  const cr = edge * 1.18;
  ctx.globalCompositeOperation = 'lighter';
  for (let tail = 0; tail < 8; tail++) {
    const a = ca - tail * 0.05;
    const x = c + Math.cos(a) * cr;
    const y = c + Math.sin(a) * cr;
    ctx.globalAlpha = (1 - tail / 8) * 0.8;
    ctx.fillStyle = tail === 0 ? '#ffffff' : '#9ad8ff';
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.5, edge * 0.02 * (1 - tail / 9)), 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/* --------------------------------------------------------------- emerald */
function drawEmerald(ctx: CanvasRenderingContext2D, size: number, t: number) {
  const c = size / 2;
  const edge = edgeOf(size);

  const aura = ctx.createRadialGradient(c, c, edge * 0.9, c, c, edge * 1.4);
  aura.addColorStop(0, `rgba(52,211,153,${0.24 + 0.05 * Math.sin(t * 1.7)})`);
  aura.addColorStop(0.6, 'rgba(16,185,129,0.1)');
  aura.addColorStop(1, 'rgba(4,120,87,0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(c, c, edge * 1.4, 0, TAU);
  ctx.fill();

  const ring = conic(ctx, -t * 0.4, c, c);
  if (ring) {
    ring.addColorStop(0, 'rgba(167,243,208,0.85)');
    ring.addColorStop(0.35, 'rgba(16,185,129,0.35)');
    ring.addColorStop(0.7, 'rgba(167,243,208,0.85)');
    ring.addColorStop(1, 'rgba(16,185,129,0.35)');
  }
  ctx.strokeStyle = ring ?? 'rgba(110,231,183,0.8)';
  ctx.lineWidth = Math.max(1, size * 0.024);
  ctx.beginPath();
  ctx.arc(c, c, edge * 1.02, 0, TAU);
  ctx.stroke();

  // Smoke wisps: layered strokes of low alpha curl off the ring and fade.
  for (let wisp = 0; wisp < 7; wisp++) {
    const seed = hash(wisp * 6.7);
    const start = seed * TAU;
    const drift = t * (0.25 + seed * 0.2) + seed * 10;
    ctx.beginPath();
    for (let step = 0; step <= 14; step++) {
      const k = step / 14;
      const a = start + k * 1.5 + Math.sin(drift + k * 4) * 0.22;
      const radius = edge * (1.02 + k * 0.28 + Math.sin(drift * 0.7 + k * 6) * 0.03);
      const x = c + Math.cos(a) * radius;
      const y = c + Math.sin(a) * radius - k * edge * 0.12;
      if (step === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    const fade = 0.5 + 0.5 * Math.sin(t * 1.3 + wisp);
    const passes: [number, number][] = [
      [0.055, 0.07],
      [0.032, 0.1],
      [0.016, 0.16],
    ];
    for (const [width, alpha] of passes) {
      ctx.strokeStyle = `rgba(52,211,153,${alpha * (0.5 + fade * 0.5)})`;
      ctx.lineWidth = Math.max(1, size * width);
      ctx.stroke();
    }
  }

  // Emerald glints orbiting the ring.
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 10; i++) {
    const seed = hash(i * 8.3);
    const a = t * (0.4 + seed * 0.5) + seed * TAU;
    const radius = edge * (1.06 + seed * 0.14);
    const x = c + Math.cos(a) * radius;
    const y = c + Math.sin(a) * radius;
    const twinkle = Math.max(0, Math.sin(t * 2.6 + i * 1.7));
    ctx.globalAlpha = twinkle * 0.9;
    ctx.fillStyle = i % 2 ? '#a7f3d0' : '#34d399';
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.6, edge * 0.016), 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  sparkle(ctx, c + edge * 1.1, c - edge * 0.4, edge * 0.085, 0.5 + 0.5 * Math.sin(t * 2.9 + 1), '#d1fae5');
}

/* ---------------------------------------------------------- royal purple */
function drawRoyalPurple(ctx: CanvasRenderingContext2D, size: number, t: number) {
  const c = size / 2;
  const edge = edgeOf(size);

  const aura = ctx.createRadialGradient(c, c, edge * 0.9, c, c, edge * 1.45);
  aura.addColorStop(0, `rgba(168,85,247,${0.26 + 0.07 * Math.sin(t * 2.2)})`);
  aura.addColorStop(0.55, 'rgba(124,58,237,0.12)');
  aura.addColorStop(1, 'rgba(76,29,149,0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(c, c, edge * 1.45, 0, TAU);
  ctx.fill();

  // Three energy waves that pulse outward and dissolve.
  for (let wave = 0; wave < 3; wave++) {
    const phase = (t * 0.5 + wave / 3) % 1;
    const radius = edge * (1.02 + phase * 0.26);
    ctx.strokeStyle = `rgba(192,132,252,${(1 - phase) * 0.5})`;
    ctx.lineWidth = Math.max(0.8, size * 0.022 * (1 - phase));
    ctx.beginPath();
    ctx.arc(c, c, radius, 0, TAU);
    ctx.stroke();
  }

  const ring = conic(ctx, t * 0.6, c, c);
  if (ring) {
    ring.addColorStop(0, 'rgba(243,232,255,0.95)');
    ring.addColorStop(0.3, 'rgba(168,85,247,0.6)');
    ring.addColorStop(0.6, 'rgba(243,232,255,0.95)');
    ring.addColorStop(0.85, 'rgba(168,85,247,0.6)');
    ring.addColorStop(1, 'rgba(243,232,255,0.95)');
  }
  ctx.strokeStyle = ring ?? 'rgba(216,180,254,0.9)';
  ctx.lineWidth = Math.max(1.1, size * 0.03);
  ctx.beginPath();
  ctx.arc(c, c, edge * 1.03, 0, TAU);
  ctx.stroke();

  // Four glowing orbs orbiting the ring.
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) {
    const a = t * 0.85 + (i / 4) * TAU;
    const radius = edge * 1.1;
    const x = c + Math.cos(a) * radius;
    const y = c + Math.sin(a) * radius;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, edge * 0.09);
    glow.addColorStop(0, 'rgba(245,230,255,0.95)');
    glow.addColorStop(0.45, 'rgba(168,85,247,0.55)');
    glow.addColorStop(1, 'rgba(124,58,237,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, edge * 0.09, 0, TAU);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';

  // Small royal diamonds that shimmer in place.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + t * 0.15;
    const radius = edge * 1.14;
    const x = c + Math.cos(a) * radius;
    const y = c + Math.sin(a) * radius;
    const shard = edge * 0.035;
    ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 2.4 + i * 1.1));
    ctx.fillStyle = '#f3e8ff';
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-shard / 2, -shard / 2, shard, shard);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

const ENGINES: Record<string, Engine> = {
  'premium-fire': drawFire,
  'premium-ice': drawIce,
  'premium-lightning': drawLightning,
  'premium-gold': drawGold,
  'premium-galaxy': drawGalaxy,
  'premium-emerald': drawEmerald,
  'premium-purple': drawRoyalPurple,
};

export const PREMIUM_DESIGNS = Object.keys(ENGINES);

export function isPremiumDesign(design?: string | null): boolean {
  return Boolean(design && ENGINES[design]);
}

/* ------------------------------------------------- one shared render loop */
interface Entry {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  engine: Engine;
  visible: boolean;
  dpr: number;
}

const entries = new Set<Entry>();
let frameHandle = 0;

function tick(now: number) {
  frameHandle = 0;
  let painted = 0;
  for (const entry of entries) {
    if (!entry.visible) continue;
    painted += 1;
    const size = entry.canvas.width / entry.dpr;
    entry.ctx.setTransform(entry.dpr, 0, 0, entry.dpr, 0, 0);
    entry.ctx.clearRect(0, 0, size, size);
    entry.ctx.globalAlpha = 1;
    entry.ctx.globalCompositeOperation = 'source-over';
    entry.engine(entry.ctx, size, now / 1000);
  }
  if (painted > 0 && !document.hidden) frameHandle = requestAnimationFrame(tick);
}

function kick() {
  if (!frameHandle && !document.hidden) frameHandle = requestAnimationFrame(tick);
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) kick();
  });
}

/**
 * Renders one premium animated frame. The canvas is transparent; only the ring
 * band and the effects around it are painted, so the avatar and its name stay
 * perfectly visible.
 */
export function PremiumAnimatedFrame({ design }: { design: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const engine = ENGINES[design];
    if (!canvas || !engine) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const entry: Entry = { canvas, ctx, engine, visible: true, dpr: 1 };

    const resize = () => {
      const box = canvas.parentElement?.getBoundingClientRect();
      const cssSize = Math.max(24, Math.round(box?.width || canvas.clientWidth || 64));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      entry.dpr = dpr;
      canvas.width = Math.round(cssSize * dpr);
      canvas.height = Math.round(cssSize * dpr);
    };
    resize();

    entries.add(entry);
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            resize();
            kick();
          })
        : null;
    if (observer && canvas.parentElement) observer.observe(canvas.parentElement);

    const visibility =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (rows) => {
              entry.visible = rows.some((row) => row.isIntersecting);
              kick();
            },
            { threshold: 0.01 }
          )
        : null;
    visibility?.observe(canvas);
    kick();

    return () => {
      entries.delete(entry);
      observer?.disconnect();
      visibility?.disconnect();
    };
  }, [design]);

  return <canvas ref={ref} className="av-premium" aria-hidden="true" />;
}
