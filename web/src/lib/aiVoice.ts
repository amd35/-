/**
 * Voice layer for AI calls, built on the device's own engines — no API key:
 *  - speechSynthesis speaks the companion's reply (pitch/rate per persona);
 *  - SpeechRecognition listens to the user and returns Arabic text.
 *
 * When a browser has no engine (or no Arabic voice) we fall back to a timed
 * caption playback, and the call screen says so instead of pretending.
 */

export interface SpeakOptions {
  pitch: number;
  rate: number;
  lang?: string;
  onStart?: () => void;
  onBoundary?: (charIndex: number) => void;
  onEnd?: () => void;
}

export interface SpeakHandle {
  stop: () => void;
  simulated: boolean;
}

const ARABIC_LANGS = ['ar-IQ', 'ar-SA', 'ar-EG', 'ar'];

export function ttsSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

function pickArabicVoice(): SpeechSynthesisVoice | null {
  if (!ttsSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  for (const lang of ARABIC_LANGS) {
    const match = voices.find((voice) => voice.lang?.toLowerCase().startsWith(lang.toLowerCase()));
    if (match) return match;
  }
  return null;
}

/** Speaks `text`, driving the mouth through word boundaries. */
export function speak(text: string, options: SpeakOptions): SpeakHandle {
  const clean = text.trim();
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let guard: ReturnType<typeof setTimeout> | null = null;

  const finish = () => {
    if (stopped) return;
    stopped = true;
    if (timer) clearInterval(timer);
    if (guard) clearTimeout(guard);
    options.onEnd?.();
  };

  // Fallback: read the line at a natural pace and move the lips with it.
  const simulate = () => {
    const words = clean.split(/\s+/).filter(Boolean);
    let index = 0;
    options.onStart?.();
    timer = setInterval(
      () => {
        if (stopped) return;
        if (index >= words.length) {
          finish();
          return;
        }
        options.onBoundary?.(index);
        index += 1;
      },
      Math.max(180, 320 / Math.max(0.6, options.rate))
    );
    return { stop: () => { stopped = true; if (timer) clearInterval(timer); }, simulated: true };
  };

  if (!ttsSupported() || !clean) return simulate();

  try {
    const utterance = new SpeechSynthesisUtterance(clean);
    const voice = pickArabicVoice();
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang || options.lang || 'ar-IQ';
    utterance.pitch = Math.max(0.5, Math.min(2, options.pitch));
    utterance.rate = Math.max(0.5, Math.min(2, options.rate));
    utterance.onstart = () => options.onStart?.();
    utterance.onboundary = (event) => options.onBoundary?.(event.charIndex);
    utterance.onend = () => finish();
    utterance.onerror = () => finish();
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    // Some engines never fire `end` (no Arabic voice, silent device): stop the
    // mouth after a realistic duration instead of animating forever.
    const words = clean.split(/\s+/).filter(Boolean).length;
    guard = setTimeout(finish, Math.min(90_000, Math.max(2_000, (words * 420) / utterance.rate + 1_500)));
    return {
      simulated: false,
      stop: () => {
        stopped = true;
        if (guard) clearTimeout(guard);
        try {
          window.speechSynthesis.cancel();
        } catch {
          /* engine gone */
        }
      },
    };
  } catch {
    return simulate();
  }
}

// ---------------------------------------------------------------- listening
type RecognizerCtor = new () => {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
};

function recognizerCtor(): RecognizerCtor | null {
  if (typeof window === 'undefined') return null;
  const candidate =
    (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
  return candidate as RecognizerCtor | null;
}

export function sttSupported(): boolean {
  return Boolean(recognizerCtor());
}

export interface ListenerOptions {
  lang?: string;
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}

export interface Listener {
  start: () => void;
  stop: () => void;
}

/** Live microphone transcription. Only runs in a browser that exposes the API. */
export function createListener(options: ListenerOptions): Listener {
  const Ctor = recognizerCtor();
  if (!Ctor) {
    return {
      start: () => options.onError?.('unavailable'),
      stop: () => undefined,
    };
  }
  const recognition = new Ctor();
  recognition.lang = options.lang || 'ar-IQ';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  recognition.onresult = (event: any) => {
    let interim = '';
    let final = '';
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      if (result.isFinal) final += result[0].transcript;
      else interim += result[0].transcript;
    }
    if (interim) options.onInterim?.(interim.trim());
    if (final.trim()) options.onFinal(final.trim());
  };
  recognition.onerror = (event: any) => {
    options.onError?.(String(event?.error || 'speech_error'));
  };
  recognition.onend = () => options.onEnd?.();

  return {
    start: () => {
      try {
        recognition.start();
      } catch {
        /* already running */
      }
    },
    stop: () => {
      try {
        recognition.stop();
      } catch {
        /* already stopped */
      }
    },
  };
}
