import { useEffect, useRef, useState } from 'react';

/**
 * «تساقط الثلج» — a light snow shower under the member's finger.
 *
 * Any tap anywhere in the app spawns a handful of flakes at that point that drift
 * down and fade; the layer is `pointer-events: none`, so it never blocks a button.
 * Each member can switch it off from «الإعدادات» (the choice is kept on the device
 * in `localStorage`, like the gift-bar switch).
 */

const STORAGE_KEY = 'yalal.snow';
const FLAKES_PER_TAP = 12;
const MAX_LIVE_FLAKES = 140;

const listeners = new Set<(on: boolean) => void>();

export function snowEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setSnowEnabled(on: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, on ? '1' : '0');
  } catch {
    /* a private window without storage simply keeps the default */
  }
  listeners.forEach((listener) => listener(on));
}

export function useSnowSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(snowEnabled);

  useEffect(() => {
    const listener = (next: boolean) => setOn(next);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return [on, setSnowEnabled];
}

function spawnFlakes(host: HTMLElement, x: number, y: number) {
  if (host.childElementCount > MAX_LIVE_FLAKES) return;
  for (let index = 0; index < FLAKES_PER_TAP; index += 1) {
    const flake = document.createElement('span');
    const size = 4 + Math.random() * 9;
    const duration = 900 + Math.random() * 900;
    flake.className = 'snow-flake';
    flake.style.left = `${x}px`;
    flake.style.top = `${y}px`;
    flake.style.setProperty('--flake-size', `${size.toFixed(1)}px`);
    flake.style.setProperty('--flake-dx', `${(Math.random() * 2 - 1) * 70}px`);
    flake.style.setProperty('--flake-fall', `${90 + Math.random() * 130}px`);
    flake.style.setProperty('--flake-lift', `${18 + Math.random() * 34}px`);
    flake.style.setProperty('--flake-rotate', `${(Math.random() * 2 - 1) * 220}deg`);
    flake.style.animationDuration = `${Math.round(duration)}ms`;
    flake.style.animationDelay = `${Math.round(Math.random() * 140)}ms`;
    if (index % 3 === 0) flake.classList.add('is-star');
    host.appendChild(flake);
    window.setTimeout(() => flake.remove(), duration + 220);
  }
}

export function SnowFall() {
  const layer = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onTap = (event: PointerEvent) => {
      const host = layer.current;
      if (!host || !snowEnabled()) return;
      spawnFlakes(host, event.clientX, event.clientY);
    };
    window.addEventListener('pointerdown', onTap, true);
    return () => window.removeEventListener('pointerdown', onTap, true);
  }, []);

  return <div className="snow-layer" ref={layer} aria-hidden="true" />;
}
