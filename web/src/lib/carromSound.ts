/**
 * «كيرم» (CARROM) sound engine — real Web Audio, no files.
 *
 * Coin clicks, pocket drops, the striker thump and the win/lose sting are
 * synthesised, so the table needs no audio assets and stays instant on phones.
 */

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) ctx = new Ctor();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function noiseBuffer(context: AudioContext, seconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(context.sampleRate * seconds));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** Wooden coin-on-coin click. `force` 0..1 scales loudness and brightness. */
function click(force: number) {
  const context = audio();
  if (!context) return;
  const now = context.currentTime;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.06 + 0.22 * force, now + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1 + 0.06 * force);
  gain.connect(context.destination);

  const source = context.createBufferSource();
  source.buffer = noiseBuffer(context, 0.12);
  const band = context.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 1500 + 1800 * force;
  band.Q.value = 3.4;
  source.connect(band).connect(gain);
  source.start(now);
  source.stop(now + 0.2);
}

/** The striker leaving the hand: a low thump under the click. */
function strike(force: number) {
  const context = audio();
  if (!context) return;
  const now = context.currentTime;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.16 + 0.2 * force, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
  gain.connect(context.destination);
  const osc = context.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(190 + 60 * force, now);
  osc.frequency.exponentialRampToValueAtTime(70, now + 0.16);
  osc.connect(gain);
  osc.start(now);
  osc.stop(now + 0.2);
  click(force * 0.8);
}

/** A coin falling into a pocket: short descending body + rattle. */
function pocket() {
  const context = audio();
  if (!context) return;
  const now = context.currentTime;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.24, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
  gain.connect(context.destination);
  const osc = context.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(520, now);
  osc.frequency.exponentialRampToValueAtTime(150, now + 0.26);
  osc.connect(gain);
  osc.start(now);
  osc.stop(now + 0.3);

  const rattle = context.createBufferSource();
  rattle.buffer = noiseBuffer(context, 0.2);
  const band = context.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 900;
  band.Q.value = 1.6;
  const rattleGain = context.createGain();
  rattleGain.gain.setValueAtTime(0.12, now);
  rattleGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
  rattle.connect(band).connect(rattleGain).connect(context.destination);
  rattle.start(now);
}

function arpeggio(notes: number[], type: OscillatorType) {
  const context = audio();
  if (!context) return;
  const now = context.currentTime;
  notes.forEach((frequency, index) => {
    const at = now + index * 0.13;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.2, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.34);
    gain.connect(context.destination);
    const osc = context.createOscillator();
    osc.type = type;
    osc.frequency.value = frequency;
    osc.connect(gain);
    osc.start(at);
    osc.stop(at + 0.36);
  });
}

export const carromSound = {
  click,
  strike,
  pocket,
  win: () => arpeggio([523, 659, 784, 1046], 'triangle'),
  lose: () => arpeggio([392, 330, 262], 'sine'),
};
