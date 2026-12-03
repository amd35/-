import { one, q } from '../db';

/**
 * Admin-owned settings of the 2500-companion system, stored as one row in
 * `app_settings` so a change never needs a restart. The hard ceiling of ten
 * automatic messages per member per hour is enforced here, not in the client.
 */
export interface CompanionSettings {
  /** Master switch for the whole companions system. */
  enabled: boolean;
  /** Automatic incoming messages (the hourly planner + dispatcher). */
  autoMessagesEnabled: boolean;
  /** 1..10 — the hard ceiling from the product spec. */
  messagesPerHour: number;
  /** The same companion is never used again for a member inside this window. */
  personaCooldownHours: number;
  /** Quiet window in Baghdad hours; equal values mean "no quiet hours". */
  quietStart: number;
  quietEnd: number;
  /** API spend guards, in US dollars. */
  dailyBudgetUsd: number;
  monthlyBudgetUsd: number;
  model: string;
  maxReplyTokens: number;
  /** Only male accounts receive automatic messages (as requested). */
  maleOnly: boolean;
  /** `local` forces the credit-free engine even when a provider key exists. */
  engineMode: 'auto' | 'local';
}

const KEY = 'ai_companion_settings';

export const COMPANION_DEFAULTS: CompanionSettings = {
  enabled: true,
  autoMessagesEnabled: true,
  messagesPerHour: 10,
  personaCooldownHours: 24,
  quietStart: 0,
  quietEnd: 0,
  dailyBudgetUsd: 3,
  monthlyBudgetUsd: 60,
  model: process.env.AI_MODEL || 'gpt-4o-mini',
  maxReplyTokens: 160,
  maleOnly: true,
  engineMode: 'auto',
};

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function clampMoney(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(10_000, Math.max(0, Math.round(parsed * 100) / 100));
}

export function normalizeCompanionSettings(raw: unknown): CompanionSettings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const engineMode = input.engineMode === 'local' ? 'local' : 'auto';
  return {
    enabled: input.enabled !== false,
    autoMessagesEnabled: input.autoMessagesEnabled !== false,
    messagesPerHour: clampInt(input.messagesPerHour, 1, 10, COMPANION_DEFAULTS.messagesPerHour),
    personaCooldownHours: clampInt(
      input.personaCooldownHours,
      1,
      168,
      COMPANION_DEFAULTS.personaCooldownHours
    ),
    quietStart: clampInt(input.quietStart, 0, 23, COMPANION_DEFAULTS.quietStart),
    quietEnd: clampInt(input.quietEnd, 0, 23, COMPANION_DEFAULTS.quietEnd),
    dailyBudgetUsd: clampMoney(input.dailyBudgetUsd, COMPANION_DEFAULTS.dailyBudgetUsd),
    monthlyBudgetUsd: clampMoney(input.monthlyBudgetUsd, COMPANION_DEFAULTS.monthlyBudgetUsd),
    model: String(input.model || COMPANION_DEFAULTS.model).slice(0, 80),
    maxReplyTokens: clampInt(input.maxReplyTokens, 40, 500, COMPANION_DEFAULTS.maxReplyTokens),
    maleOnly: input.maleOnly !== false,
    engineMode,
  };
}

let cache: { at: number; value: CompanionSettings } | null = null;
const CACHE_MS = 5_000;

export async function getCompanionSettings(force = false): Promise<CompanionSettings> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const row = await one<{ value: unknown }>('SELECT value FROM app_settings WHERE key = $1', [KEY]);
  const value = normalizeCompanionSettings(row?.value);
  cache = { at: Date.now(), value };
  return value;
}

export async function updateCompanionSettings(patch: unknown): Promise<CompanionSettings> {
  const current = await getCompanionSettings(true);
  const input = (patch && typeof patch === 'object' ? patch : {}) as Record<string, unknown>;
  const merged = normalizeCompanionSettings({ ...current, ...input });
  await q(
    `INSERT INTO app_settings (key, value) VALUES ($1, $2::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [KEY, JSON.stringify(merged)]
  );
  cache = { at: Date.now(), value: merged };
  return merged;
}

/** The Baghdad calendar day (`YYYY-MM-DD`) the usage ledger is keyed by. */
export function baghdadDay(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Baghdad',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export interface BudgetStatus {
  spentToday: number;
  spentMonth: number;
  callsToday: number;
  failuresToday: number;
  dailyBudgetUsd: number;
  monthlyBudgetUsd: number;
  dailyLeftUsd: number;
  monthlyLeftUsd: number;
  allowed: boolean;
}

/** Reads the real spend ledger; `allowed` is what the engine checks before a call. */
export async function getBudgetStatus(settings?: CompanionSettings): Promise<BudgetStatus> {
  const current = settings ?? (await getCompanionSettings());
  const row = await one<{
    today: string;
    month: string;
    calls: string;
    failures: string;
  }>(
    `SELECT COALESCE(SUM(cost_usd) FILTER (WHERE day = $1::date), 0)::text AS today,
            COALESCE(SUM(cost_usd) FILTER (WHERE day >= date_trunc('month', $1::date)), 0)::text AS month,
            COALESCE(SUM(calls) FILTER (WHERE day = $1::date), 0)::text AS calls,
            COALESCE(SUM(failures) FILTER (WHERE day = $1::date), 0)::text AS failures
       FROM ai_usage_daily`,
    [baghdadDay()]
  );
  const spentToday = Number(row?.today ?? 0);
  const spentMonth = Number(row?.month ?? 0);
  return {
    spentToday,
    spentMonth,
    callsToday: Number(row?.calls ?? 0),
    failuresToday: Number(row?.failures ?? 0),
    dailyBudgetUsd: current.dailyBudgetUsd,
    monthlyBudgetUsd: current.monthlyBudgetUsd,
    dailyLeftUsd: Math.max(0, current.dailyBudgetUsd - spentToday),
    monthlyLeftUsd: Math.max(0, current.monthlyBudgetUsd - spentMonth),
    allowed:
      current.dailyBudgetUsd > 0 &&
      current.monthlyBudgetUsd > 0 &&
      spentToday < current.dailyBudgetUsd &&
      spentMonth < current.monthlyBudgetUsd,
  };
}

/** Records one provider call (or failure) against today's Baghdad day. */
export async function recordUsage(input: {
  tokensIn?: number;
  tokensOut?: number;
  costUsd?: number;
  failed?: boolean;
}): Promise<void> {
  await q(
    `INSERT INTO ai_usage_daily (day, calls, tokens_in, tokens_out, cost_usd, failures)
     VALUES ($1::date, 1, $2, $3, $4, $5)
     ON CONFLICT (day) DO UPDATE SET
       calls = ai_usage_daily.calls + 1,
       tokens_in = ai_usage_daily.tokens_in + EXCLUDED.tokens_in,
       tokens_out = ai_usage_daily.tokens_out + EXCLUDED.tokens_out,
       cost_usd = ai_usage_daily.cost_usd + EXCLUDED.cost_usd,
       failures = ai_usage_daily.failures + EXCLUDED.failures`,
    [
      baghdadDay(),
      Math.max(0, Math.round(input.tokensIn ?? 0)),
      Math.max(0, Math.round(input.tokensOut ?? 0)),
      Math.max(0, input.costUsd ?? 0),
      input.failed ? 1 : 0,
    ]
  );
}
