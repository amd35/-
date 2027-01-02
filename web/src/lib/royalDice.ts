/**
 * ROYAL DICE — the client side of the admin's luxury dice.
 *
 * The number is never decided here: the game server rolls it and this module only
 * carries the published look (faces, size, spin speed, the 6 celebration video and
 * its sounds). One module cache + one in-flight promise, so every table on the
 * screen shares a single request and a publish reaches a phone within a minute.
 */
import { useEffect, useState } from 'react';
import { api, assetUrl } from './api';

export interface RoyalDiceDesignView {
  id: string;
  name: string;
  /** Six URLs, index 0 = the face showing 1; '' keeps the drawn face. */
  faces: string[];
  image: string | null;
  videoUrl: string | null;
  rollSoundUrl: string | null;
  sixSoundUrl: string | null;
}

export interface RoyalDiceConfig {
  enabled: boolean;
  threeD: boolean;
  size: number;
  spinMs: number;
  celebrateMs: number;
  soundEnabled: boolean;
  volume: number;
  /** «تنين ذهبي متوهج» on a 6 — drawn when the design has no video of its own. */
  dragonOnSix: boolean;
  design: RoyalDiceDesignView | null;
  publishedAt: string | null;
}

/** Used until the first answer arrives (and if the request fails): the shipped die. */
export const ROYAL_DICE_FALLBACK: RoyalDiceConfig = {
  enabled: true,
  threeD: true,
  size: 58,
  spinMs: 620,
  celebrateMs: 4200,
  soundEnabled: true,
  volume: 70,
  dragonOnSix: true,
  design: null,
  publishedAt: null,
};

const CACHE_MS = 60_000;
let cache: { at: number; value: RoyalDiceConfig } | null = null;
let inflight: Promise<RoyalDiceConfig> | null = null;

function normalize(input: Partial<RoyalDiceConfig> | null): RoyalDiceConfig {
  const raw = input ?? {};
  const design = raw.design ?? null;
  return {
    enabled: raw.enabled === undefined ? ROYAL_DICE_FALLBACK.enabled : Boolean(raw.enabled),
    threeD: raw.threeD === undefined ? ROYAL_DICE_FALLBACK.threeD : Boolean(raw.threeD),
    size: Math.max(28, Math.min(140, Math.round(Number(raw.size) || ROYAL_DICE_FALLBACK.size))),
    spinMs: Math.max(200, Math.min(2000, Math.round(Number(raw.spinMs) || ROYAL_DICE_FALLBACK.spinMs))),
    celebrateMs: Math.max(
      800,
      Math.min(15000, Math.round(Number(raw.celebrateMs) || ROYAL_DICE_FALLBACK.celebrateMs))
    ),
    soundEnabled:
      raw.soundEnabled === undefined ? ROYAL_DICE_FALLBACK.soundEnabled : Boolean(raw.soundEnabled),
    volume: Math.max(0, Math.min(100, Math.round(Number(raw.volume ?? ROYAL_DICE_FALLBACK.volume)))),
    dragonOnSix: raw.dragonOnSix === undefined ? true : Boolean(raw.dragonOnSix),
    design: design
      ? {
          id: String(design.id),
          name: String(design.name ?? ''),
          faces: Array.from({ length: 6 }, (_, index) => String(design.faces?.[index] ?? '')),
          image: design.image ?? null,
          videoUrl: design.videoUrl ?? null,
          rollSoundUrl: design.rollSoundUrl ?? null,
          sixSoundUrl: design.sixSoundUrl ?? null,
        }
      : null,
    publishedAt: raw.publishedAt ?? null,
  };
}

export async function loadRoyalDice(force = false): Promise<RoyalDiceConfig> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  if (inflight) return inflight;
  inflight = api<RoyalDiceConfig>('/royal-dice', { fresh: true })
    .then((payload) => {
      const value = normalize(payload);
      cache = { at: Date.now(), value };
      return value;
    })
    .catch(() => ROYAL_DICE_FALLBACK)
    .then((value) => {
      inflight = null;
      return value;
    });
  return inflight;
}

/** Forgets the cached payload (the admin panel calls it after a publish). */
export function invalidateRoyalDiceClient(): void {
  cache = null;
}

/** The published dice, loaded once per screen. Never blocks the table. */
export function useRoyalDice(): RoyalDiceConfig {
  const [config, setConfig] = useState<RoyalDiceConfig>(cache?.value ?? ROYAL_DICE_FALLBACK);
  useEffect(() => {
    let alive = true;
    void loadRoyalDice().then((value) => {
      if (alive) setConfig(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return config;
}

/**
 * The die the table actually draws: the admin's size, capped to the phone's width so a
 * big royal die never overflows a small Android screen (the 3D geometry needs a plain
 * pixel size, so the cap is computed here instead of in CSS).
 */
export function royalDiceSize(
  config: RoyalDiceConfig,
  viewport = typeof window === 'undefined' ? 0 : window.innerWidth
): number {
  if (!viewport) return config.size;
  const cap = Math.max(34, Math.min(120, Math.round(viewport * 0.21)));
  return Math.min(config.size, cap);
}

/**
 * Plays one uploaded sound (the dice throw, or the royal 6) at the admin's volume.
 * Returns false when there is no file or the platform refused to play it, so the
 * caller can fall back to the synthesised sound.
 */
export function playRoyalDiceSound(url: string | null | undefined, volume: number): boolean {
  const src = assetUrl(url);
  if (!src) return false;
  try {
    const audio = new Audio(src);
    audio.volume = Math.max(0, Math.min(1, volume / 100));
    void audio.play().catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}
