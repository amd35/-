/**
 * Game sounds synthesised with the Web Audio API — no audio files to download,
 * and nothing plays while the effects switch is off.
 *
 * Everything percussive is built the way a real wooden object sounds: a short
 * filtered **noise** transient (the impact) over a **pitched body** (the wood
 * resonating), with a little randomness so two throws never sound identical.
 * That is what makes a die on a table read as a die instead of a beep.
 */
import { ludoEffectsOn } from './ludoFx';

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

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

/** One second of white noise, rendered once and reused by every impact. */
function noiseBuffer(context: AudioContext): AudioBuffer {
  if (noise) return noise;
  const length = Math.max(1, Math.floor(context.sampleRate * 1));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  noise = buffer;
  return buffer;
}

/** Random between `min` and `max` — the tiny differences that make it sound real. */
function rnd(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

interface BurstOptions {
  delay?: number;
  duration?: number;
  gain?: number;
  /** Centre of the band. A higher value = harder, brighter material. */
  freq?: number;
  /** How narrow the band is: 0.6 soft wood, 3 a hard click. */
  q?: number;
  type?: BiquadFilterType;
}

/** The impact itself: a burst of filtered noise. */
function burst({ delay = 0, duration = 0.05, gain = 0.16, freq = 1800, q = 1.1, type = 'bandpass' }: BurstOptions): void {
  const context = audio();
  if (!context) return;
  const start = context.currentTime + delay;
  const source = context.createBufferSource();
  source.buffer = noiseBuffer(context);
  source.playbackRate.value = rnd(0.92, 1.08);

  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(freq, start);
  // The band drops as the impact decays — the "tock" of a settling object.
  filter.frequency.exponentialRampToValueAtTime(Math.max(120, freq * 0.45), start + duration);
  filter.Q.value = q;

  const amp = context.createGain();
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.004);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  source.connect(filter).connect(amp).connect(context.destination);
  source.start(start);
  source.stop(start + duration + 0.02);
}

interface BodyOptions {
  delay?: number;
  freq?: number;
  gain?: number;
  duration?: number;
  type?: OscillatorType;
  slideTo?: number;
}

/** The wood underneath the impact: a short, fast-decaying low tone. */
function body({ delay = 0, freq = 220, gain = 0.1, duration = 0.09, type = 'triangle', slideTo }: BodyOptions): void {
  const context = audio();
  if (!context) return;
  const start = context.currentTime + delay;
  const osc = context.createOscillator();
  const amp = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), start + duration);
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.005);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(amp).connect(context.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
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
  body({ delay, freq, duration, type, gain, slideTo });
}

/** One die hitting the table: hard noise click over a short wooden body. */
function dieHit(delay: number, strength: number): void {
  burst({ delay, duration: rnd(0.03, 0.05), gain: 0.06 + 0.12 * strength, freq: rnd(1500, 2900), q: rnd(0.8, 1.6) });
  body({ delay, freq: rnd(190, 280), gain: 0.05 + 0.07 * strength, duration: rnd(0.07, 0.11), slideTo: rnd(90, 140) });
}

/** The dice rattling in the cup, then tumbling and settling on the table. */
export function playDiceRoll(): void {
  // inside the cup: a quick, dry rattle
  for (let i = 0; i < 6; i += 1) {
    burst({ delay: i * rnd(0.022, 0.032), duration: 0.022, gain: 0.035, freq: rnd(2400, 3600), q: 1.6 });
  }
  // the throw: hits that lose energy as the dice slow down
  let at = 0.17;
  for (let i = 0; i < 7; i += 1) {
    dieHit(at, 1 - i * 0.1);
    at += rnd(0.055, 0.095) + i * 0.006;
  }
  // the last die stops
  dieHit(at + 0.02, 0.85);
}

/** The die coming to rest on its number: a solid wooden knock. */
export function playDiceLand(value: number): void {
  const strength = 1;
  burst({ duration: 0.06, gain: 0.2 * strength, freq: 820 + value * 45, q: 0.9 });
  body({ freq: 150 + value * 6, gain: 0.16, duration: 0.14, slideTo: 92 });
  // a tiny second contact, the die rocking before it settles
  burst({ delay: 0.055, duration: 0.03, gain: 0.05, freq: 1900 + value * 40, q: 1.5 });
}

/** A piece sliding over the board and settling on its square. */
export function playMove(): void {
  // the slide: soft, low, no pitch
  burst({ duration: 0.1, gain: 0.035, freq: 700, q: 0.7, type: 'lowpass' });
  // the landing tap
  burst({ delay: 0.1, duration: 0.035, gain: 0.1, freq: 1600, q: 1.4 });
  body({ delay: 0.1, freq: 300, gain: 0.07, duration: 0.08, slideTo: 190 });
}

/** Knocking an opponent's piece off the board: two heavy hits. */
export function playCapture(): void {
  burst({ duration: 0.06, gain: 0.22, freq: 1200, q: 0.8 });
  body({ freq: 190, gain: 0.16, duration: 0.16, slideTo: 80 });
  burst({ delay: 0.07, duration: 0.07, gain: 0.14, freq: 900, q: 0.9 });
  body({ delay: 0.07, freq: 130, gain: 0.13, duration: 0.26, slideTo: 60 });
}

/** A piece reaching home: a warm three-note chime. */
export function playHome(): void {
  [660, 880, 1320].forEach((freq, index) =>
    tone({ freq, delay: index * 0.09, duration: 0.26, type: 'sine', gain: 0.06 })
  );
}

/** The match is won: the chime, a low swell under it. */
export function playWin(): void {
  [523, 659, 784, 1046].forEach((freq, index) =>
    tone({ freq, delay: index * 0.14, duration: 0.42, type: 'triangle', gain: 0.07 })
  );
  tone({ freq: 130, delay: 0.1, duration: 0.9, type: 'sine', gain: 0.06, slideTo: 65 });
}

/** A button or a die face: one dry wooden tick. */
export function playTap(): void {
  burst({ duration: 0.025, gain: 0.07, freq: 2100, q: 1.8 });
  body({ freq: 420, gain: 0.04, duration: 0.04, slideTo: 300 });
}
