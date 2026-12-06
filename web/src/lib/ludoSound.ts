/**
 * Dice / capture / victory sounds synthesised with the Web Audio API — no audio
 * files to download, and nothing plays while the effects switch is off.
 */
import { ludoEffectsOn } from './ludoFx';

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ludoEffectsOn()) return null;
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!ctx) ctx = new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

interface ToneOptions {
  freq: number;
  /** Seconds after `now`. */
  delay?: number;
  duration?: number;
  type?: OscillatorType;
  gain?: number;
  /** Glide the pitch to this frequency. */
  slideTo?: number;
}

function tone({ freq, delay = 0, duration = 0.18, type = 'sine', gain = 0.08, slideTo }: ToneOptions): void {
  const context = audio();
  if (!context) return;
  const start = context.currentTime + delay;
  const osc = context.createOscillator();
  const amp = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), start + duration);
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(amp).connect(context.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

/** Wooden knocks of a die tumbling over the table. */
export function playDiceRoll(): void {
  for (let i = 0; i < 5; i += 1) {
    tone({ freq: 190 + i * 40, delay: i * 0.085, duration: 0.07, type: 'triangle', gain: 0.05 });
  }
}

export function playDiceLand(value: number): void {
  tone({ freq: 320 + value * 24, duration: 0.12, type: 'square', gain: 0.045, slideTo: 180 });
}

/** A piece sliding over the board and settling on its square. */
export function playMove(): void {
  tone({ freq: 420, duration: 0.1, type: 'triangle', gain: 0.045, slideTo: 300 });
  tone({ freq: 240, delay: 0.09, duration: 0.09, type: 'sine', gain: 0.04, slideTo: 170 });
}

export function playCapture(): void {
  tone({ freq: 220, duration: 0.32, type: 'sawtooth', gain: 0.07, slideTo: 60 });
  tone({ freq: 90, delay: 0.02, duration: 0.4, type: 'sine', gain: 0.09, slideTo: 40 });
}

export function playHome(): void {
  [660, 880, 1320].forEach((freq, index) =>
    tone({ freq, delay: index * 0.09, duration: 0.26, type: 'sine', gain: 0.06 })
  );
}

export function playWin(): void {
  [523, 659, 784, 1046].forEach((freq, index) =>
    tone({ freq, delay: index * 0.14, duration: 0.42, type: 'triangle', gain: 0.07 })
  );
  tone({ freq: 130, delay: 0.1, duration: 0.9, type: 'sine', gain: 0.06, slideTo: 65 });
}

export function playTap(): void {
  tone({ freq: 540, duration: 0.06, type: 'sine', gain: 0.04 });
}
