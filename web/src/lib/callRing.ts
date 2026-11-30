/**
 * Incoming-call ringtone, synthesised with the Web Audio API.
 *
 * Nothing is downloaded, so the ring starts the instant `call:incoming` arrives.
 * Android also vibrates in the same rhythm (needs the VIBRATE permission).
 */

let context: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

const RING_INTERVAL_MS = 2_000;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!context) context = new Ctor();
  if (context.state === 'suspended') void context.resume();
  return context;
}

function beep(ctx: AudioContext, at: number, freq: number, dur: number, volume: number): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, at);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.02);
  gain.gain.setValueAtTime(volume, at + dur - 0.06);
  gain.gain.linearRampToValueAtTime(0, at + dur);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

function ringOnce(): void {
  const ctx = audio();
  if (ctx) {
    const now = ctx.currentTime;
    // Two rising chimes, then the same pair a fifth higher — a classic ring.
    beep(ctx, now, 740, 0.22, 0.16);
    beep(ctx, now + 0.26, 880, 0.22, 0.16);
    beep(ctx, now + 0.68, 988, 0.22, 0.16);
    beep(ctx, now + 0.94, 1175, 0.24, 0.16);
  }
  try {
    navigator.vibrate?.([0, 320, 180, 320]);
  } catch {
    /* vibration unsupported */
  }
}

/** Starts the repeating ring; calling it twice keeps a single loop. */
export function startRing(): void {
  if (timer) return;
  ringOnce();
  timer = setInterval(ringOnce, RING_INTERVAL_MS);
}

/** Stops the ring and cancels a running vibration. */
export function stopRing(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  try {
    navigator.vibrate?.(0);
  } catch {
    /* vibration unsupported */
  }
}
