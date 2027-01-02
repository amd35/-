export type BetGameKey = 'jackpot' | 'roulette' | 'rocket';

export interface JackpotOdd {
  id: string;
  emoji: string;
  weight: number;
  triple: number;
  pair: number;
  tripleChance: number;
  pairChance: number;
}

export interface BetGameSetting {
  key: BetGameKey;
  label: string;
  enabled: boolean;
  minBet: number;
  maxBet: number;
  config: {
    symbols?: JackpotOdd[];
    payouts?: Record<string, number>;
    houseEdge?: number;
    growth?: number;
    maxMultiplier?: number;
  };
  odds?: JackpotOdd[];
}

export interface BetRound {
  id: string;
  game: BetGameKey;
  bet: number;
  pick: Record<string, unknown>;
  result: Record<string, unknown>;
  multiplier: number;
  payout: number;
  status: 'playing' | 'settled' | 'lost';
  createdAt: string;
  settledAt: string | null;
}

export interface RocketRound extends BetRound {
  startedAt: string;
  serverNow: string;
  liveMultiplier: number;
  crash: number | null;
}

export interface BetSnapshot {
  gold: number;
  games: BetGameSetting[];
  recent: BetRound[];
  stats: { rounds: number; staked: number; paid: number; wins: number };
  openRound: RocketRound | null;
  rocket: { growth: number; maxMultiplier: number };
}

/** The same curve the server uses, so the on-screen number matches the settlement. */
export function rocketMultiplierAt(seconds: number, growth: number, max: number): number {
  const safe = Math.max(0, Math.min(120, seconds));
  return Math.min(max, Math.floor(Math.exp(growth * safe) * 100) / 100);
}

export function betChips(minBet: number, maxBet: number): number[] {
  const raw = [minBet, minBet * 2, minBet * 5, minBet * 10, minBet * 25];
  return [...new Set(raw.filter((value) => value >= minBet && value <= maxBet))].slice(0, 5);
}

export function newRequestId(): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c) return c.randomUUID();
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}
