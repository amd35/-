/**
 * «مستوى الرويال» — the five original crown tiers.
 *
 * One request, shared by the profile section and the crown chip beside the
 * member's name: `GET /api/royal/tiers` answers the caller's **real** royal
 * level plus the tiers the admin published, so nothing here is stored twice.
 */
import { useEffect, useState } from 'react';
import { api } from './api';

export interface RoyalTier {
  tier: number;
  nameAr: string;
  nameEn: string;
  crownUrl: string;
  minLevel: number;
  privileges: string[];
  isActive: boolean;
}

export interface RoyalTierView {
  level: number;
  /** The crown tier the member wears (0 = ROYAL 0 — no crown yet). */
  tier: number;
  tiers: RoyalTier[];
  current: RoyalTier | null;
  next: RoyalTier | null;
  percent: number;
  nextRequiredDiamonds: number;
}

let cache: RoyalTierView | null = null;
let inflight: Promise<RoyalTierView> | null = null;

/** Reads the view once per session; a failure is retried on the next caller. */
export function loadRoyalTiers(): Promise<RoyalTierView> {
  if (cache) return Promise.resolve(cache);
  if (!inflight) {
    inflight = api<RoyalTierView>('/royal/tiers')
      .then((view) => {
        cache = view;
        inflight = null;
        return view;
      })
      .catch((error: unknown) => {
        inflight = null;
        throw error;
      });
  }
  return inflight;
}

/** The original crown file of a tier (0 → none) — the card shown in «خانه التاج». */
export function crownUrlForTier(tiers: RoyalTier[], tier: number): string | null {
  if (!tier) return null;
  return tiers.find((item) => item.tier === tier)?.crownUrl ?? null;
}

/**
 * The worn crown of a tier (0 → none): the same artwork with the card's green
 * background removed, so the picture under it stays visible and no cover shows.
 * The card itself (`crownUrl`) stays untouched for «خانه التاج».
 */
export function crownArtForTier(tiers: RoyalTier[], tier: number): string | null {
  if (!tier) return null;
  return tiers.some((item) => item.tier === tier) ? `/royal/crown-${tier}.webp` : null;
}

export function useRoyalTiers(): RoyalTierView | null {
  const [view, setView] = useState<RoyalTierView | null>(cache);
  useEffect(() => {
    let alive = true;
    loadRoyalTiers()
      .then((next) => {
        if (alive) setView(next);
      })
      .catch(() => {
        /* The section renders nothing rather than an empty shell. */
      });
    return () => {
      alive = false;
    };
  }, []);
  return view;
}
