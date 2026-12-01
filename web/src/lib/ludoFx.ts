/**
 * Per-device switch for the Ludo motion effects (particles, explosions, dice sound).
 * Turning it off keeps every rule and the whole board intact — it only drops the
 * decorative animations, which is what a low-end Android phone needs.
 */
import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'yalal.ludo-effects';
const listeners = new Set<(on: boolean) => void>();
let cached: boolean | null = null;

export function ludoEffectsOn(): boolean {
  if (cached !== null) return cached;
  try {
    cached = window.localStorage.getItem(STORAGE_KEY) !== '0';
  } catch {
    cached = true;
  }
  return cached;
}

export function setLudoEffects(on: boolean): void {
  cached = on;
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? '1' : '0');
  } catch {
    // Private mode: the choice simply lasts for this session.
  }
  listeners.forEach((listener) => listener(on));
}

export function useLudoEffects(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(ludoEffectsOn);

  useEffect(() => {
    const listener = (value: boolean) => setOn(value);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const update = useCallback((value: boolean) => setLudoEffects(value), []);
  return [on, update];
}
