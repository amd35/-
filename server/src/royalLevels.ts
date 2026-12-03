/**
 * ROYAL LEVEL SYSTEM (نظام الأرستقراطية الملكية — 50 مستوى).
 *
 * The level is derived from the real ledger, never from anything the client
 * sends: paid recharge (`payment_orders.status = 'paid'`) plus real diamond
 * consumption on room gifts. `user_royal_state` caches the applied level so the
 * monthly cycle can step it down exactly one level, and holds the royal ID.
 */
import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { notify } from './notify';
import { HttpError } from './utils';
import {
  grantRewardsThrough,
  levelRewards,
  logRoyalAdmin,
  royalClaims,
  royalVault,
  serializeClaim,
  serializeRoyalReward,
  type RoyalRewardRow,
} from './royalRewards';

export interface RoyalLevelRow {
  level: number;
  name_ar: string;
  name_en: string;
  color: string;
  title_ar: string | null;
  required_diamonds: string;
  /** Independent thresholds, used when the admin picks the 'separate' mode. */
  required_recharge: string;
  required_consumption: string;
  privileges: string[];
  is_active: boolean;
  /** Digits of the royal identity this level issues (0 = none). */
  id_digits: number;
}

export type RoyalCalcMode = 'combined' | 'separate';

export interface RoyalSettings {
  enabled: boolean;
  cycleDays: number;
  mode: RoyalCalcMode;
  /** Admin-set global cycle window (YYYY-MM-DD); null = per-member anchor. */
  cycleStart: string | null;
  cycleEnd: string | null;
}

export interface RoyalPrivilegeRow {
  key: string;
  name_ar: string;
  kind: string;
  icon: string;
  level: number;
  description: string;
  is_active: boolean;
}

export interface RoyalStateRow {
  user_id: string;
  level: number;
  pinned: boolean;
  cycle_start: string | Date;
  royal_id: string | null;
  royal_id_final: boolean;
  rewards_level: number;
  cycle_reminded: boolean;
  /** A monthly drop holds the lost level until fresh activity clears it. */
  decay_hold: boolean;
  updated_at?: string | Date;
}

export function serializeRoyalLevel(row: RoyalLevelRow) {
  return {
    level: Number(row.level),
    nameAr: row.name_ar,
    nameEn: row.name_en,
    color: row.color,
    titleAr: row.title_ar,
    requiredDiamonds: Number(row.required_diamonds),
    requiredRecharge: Number(row.required_recharge ?? 0),
    requiredConsumption: Number(row.required_consumption ?? 0),
    privileges: Array.isArray(row.privileges) ? row.privileges : [],
    isActive: row.is_active,
    idDigits: Number(row.id_digits ?? 0),
  };
}

export async function getRoyalLevels(): Promise<RoyalLevelRow[]> {
  return q<RoyalLevelRow>('SELECT * FROM royal_levels ORDER BY level');
}

export async function getRoyalPrivileges(): Promise<RoyalPrivilegeRow[]> {
  return q<RoyalPrivilegeRow>('SELECT * FROM royal_privileges ORDER BY level, key');
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDay = (value: unknown): string | null =>
  typeof value === 'string' && ISO_DAY.test(value) ? value : null;

export async function getRoyalSettings(): Promise<RoyalSettings> {
  const rows = await q<{ key: string; value: unknown }>(
    `SELECT key, value FROM app_settings
      WHERE key IN ('royal_system_enabled', 'royal_cycle_days', 'royal_calc_mode',
                    'royal_cycle_start', 'royal_cycle_end')`
  );
  const map = new Map(rows.map((row) => [row.key, row.value]));
  const enabled = map.get('royal_system_enabled');
  const days = Number(map.get('royal_cycle_days'));
  return {
    enabled: enabled === false ? false : true,
    cycleDays: Number.isFinite(days) && days > 0 ? Math.min(365, Math.round(days)) : 30,
    mode: map.get('royal_calc_mode') === 'separate' ? 'separate' : 'combined',
    cycleStart: asDay(map.get('royal_cycle_start')),
    cycleEnd: asDay(map.get('royal_cycle_end')),
  };
}

/** Paid recharge + real diamond consumption — the only two inputs of the level. */
export async function royalTotals(userId: string): Promise<{
  recharge: number;
  consumption: number;
  total: number;
}> {
  const [recharge, consumption] = await Promise.all([
    one<{ total: string }>(
      `SELECT COALESCE(SUM(coins), 0)::text AS total FROM payment_orders
        WHERE user_id = $1 AND status = 'paid'`,
      [userId]
    ),
    one<{ total: string }>(
      `SELECT COALESCE(SUM(-t.amount), 0)::text AS total
         FROM transactions t
         JOIN gift_sends gs ON gs.id = t.ref_id
        WHERE t.user_id = $1 AND t.type = 'gift_send' AND t.amount < 0
          AND gs.currency = 'diamond' AND gs.room_id IS NOT NULL`,
      [userId]
    ),
  ]);
  const paid = Number(recharge?.total ?? 0);
  const spent = Number(consumption?.total ?? 0);
  return { recharge: paid, consumption: spent, total: paid + spent };
}

/**
 * Highest active level the member qualifies for (never below 1).
 * 'combined' compares the total (paid recharge + real consumption) with
 * `required_diamonds`; 'separate' requires BOTH independent thresholds.
 */
export function levelForTotals(
  totals: { recharge: number; consumption: number; total: number },
  levels: RoyalLevelRow[],
  mode: RoyalCalcMode = 'combined'
): number {
  let reached = 1;
  for (const row of levels) {
    if (!row.is_active) continue;
    const needRecharge = Number(row.required_recharge ?? 0);
    const needConsumption = Number(row.required_consumption ?? 0);
    // A level with no independent thresholds keeps its combined requirement, so
    // switching the mode can never hand everyone the top level.
    const separate = mode === 'separate' && (needRecharge > 0 || needConsumption > 0);
    const ok = separate
      ? totals.recharge >= needRecharge && totals.consumption >= needConsumption
      : Number(row.required_diamonds) <= totals.total;
    if (ok) reached = Math.max(reached, Number(row.level));
  }
  return reached;
}

async function ensureState(userId: string): Promise<RoyalStateRow> {
  await q(
    `INSERT INTO user_royal_state (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  );
  const row = await one<RoyalStateRow>('SELECT * FROM user_royal_state WHERE user_id = $1', [userId]);
  if (!row) throw new HttpError(500, 'Royal state unavailable', 'royal_state_missing');
  return row;
}

/** A random unused royal identity with the level's digit count. */
async function pickRoyalId(c: PoolClient, digits: number, userId: string): Promise<string> {
  const size = digits === 4 ? 4 : digits === 5 ? 5 : 6;
  const min = 10 ** (size - 1);
  const span = 9 * 10 ** (size - 1);
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const candidate = String(min + Math.floor(Math.random() * span));
    const used = await c.query(
      `SELECT 1 FROM user_royal_state WHERE royal_id = $1 AND user_id <> $2
       UNION ALL
       SELECT 1 FROM royal_id_requests
        WHERE royal_id = $1 AND status IN ('pending', 'approved') AND user_id <> $2
       UNION ALL
       SELECT 1 FROM royal_id_history
        WHERE royal_id = $1 AND status = 'active' AND user_id <> $2
       LIMIT 1`,
      [candidate, userId]
    );
    if (!used.rowCount) return candidate;
  }
  throw new HttpError(409, 'No royal ID available right now', 'royal_id_exhausted');
}

/**
 * Issues the identity a level calls for. An approved level-50 identity is final
 * and never replaced; otherwise a promotion to a new digit count archives the
 * old ID (history keeps it) and issues a fresh one.
 */
async function assignRoyalId(userId: string, level: number, digits: number): Promise<string> {
  return tx(async (c) => {
    const state = await c.query<RoyalStateRow>(
      'SELECT * FROM user_royal_state WHERE user_id = $1 FOR UPDATE',
      [userId]
    );
    const current = state.rows[0];
    if (current?.royal_id_final && current.royal_id) return current.royal_id;
    if (current?.royal_id && current.royal_id.length === digits) return current.royal_id;
    const next = await pickRoyalId(c, digits, userId);
    await c.query(
      `UPDATE royal_id_history SET status = 'replaced', replaced_at = now()
        WHERE user_id = $1 AND status = 'active'`,
      [userId]
    );
    await c.query(
      `INSERT INTO royal_id_history (user_id, royal_id, level, status) VALUES ($1, $2, $3, 'active')`,
      [userId, next, level]
    );
    await c.query(
      `UPDATE user_royal_state SET royal_id = $2, royal_id_final = false, updated_at = now()
        WHERE user_id = $1`,
      [userId, next]
    );
    return next;
  });
}

/** Issues the identity the member's level calls for, if that level issues one. */
async function ensureRoyalIdentity(
  userId: string,
  level: number,
  levels: RoyalLevelRow[]
): Promise<string | null> {
  const row = levels.find((item) => Number(item.level) === level);
  const digits = Number(row?.id_digits ?? 0);
  if (!digits) return null;
  return assignRoyalId(userId, level, digits);
}

/**
 * Level 50 is the highest VIP rank: reaching it grants VIP 5 permanently, so the
 * crown and title show everywhere. Every other VIP rank still comes only from a
 * recharge (purchase) or an admin grant. Idempotent, so it is safe to re-check.
 */
async function grantTopVip(userId: string): Promise<void> {
  const tier = await one<{ tier: number }>('SELECT tier FROM vip_tiers WHERE tier = 5 AND is_active = true');
  if (!tier) return;
  const applied = await tx(async (c) => {
    const active = await c.query<{ id: string; tier: number; source: string }>(
      'SELECT id, tier, source FROM user_vips WHERE user_id = $1 AND is_active FOR UPDATE',
      [userId]
    );
    const current = active.rows[0];
    if (current && Number(current.tier) === 5 && current.source === 'royal_level') return false;
    if (current) {
      await c.query('UPDATE user_vips SET is_active = false, revoked_at = now() WHERE id = $1', [
        current.id,
      ]);
    }
    await c.query(
      `INSERT INTO user_vips (user_id, tier, source, expires_at)
       VALUES ($1, 5, 'royal_level', NULL)`,
      [userId]
    );
    await c.query(
      `INSERT INTO vip_history (user_id, tier, action, actor_kind, coins, expires_at, note)
       VALUES ($1, 5, 'grant', 'system', 0, NULL, 'المستوى الملكي 50 — أعلى رتبة VIP')`,
      [userId]
    );
    return true;
  });
  if (applied) {
    await notify(
      userId,
      'vip_granted',
      'أعلى رتبة VIP 👑',
      'وصلت إلى المستوى الملكي 50 وحصلت على رتبة VIP 5 مع التاج الملكي',
      { tier: 5 }
    );
  }
}

/** Drops the level-50 VIP when an admin lowers the account below 50. */
async function revokeTopVip(userId: string): Promise<void> {
  const row = await one<{ id: string; tier: number }>(
    `SELECT id, tier FROM user_vips
      WHERE user_id = $1 AND is_active AND source = 'royal_level'`,
    [userId]
  );
  if (!row) return;
  await q('UPDATE user_vips SET is_active = false, revoked_at = now() WHERE id = $1', [row.id]);
  await q(
    `INSERT INTO vip_history (user_id, tier, action, actor_kind, coins, note)
     VALUES ($1, $2, 'revoke', 'system', 0, 'انخفض المستوى الملكي عن 50')`,
    [userId, row.tier]
  );
}

/**
 * Brings the stored level in line with the ledger. Promotion jumps to whatever
 * the total now qualifies for; it never demotes (only the monthly cycle does).
 */
export async function syncRoyalLevel(userId: string): Promise<RoyalStateRow> {
  const state = await ensureState(userId);
  const levels = await getRoyalLevels();
  const totals = await royalTotals(userId);
  const { mode } = await getRoyalSettings();
  let desired = levelForTotals(totals, levels, mode);
  // A monthly drop holds the lost level: the lifetime ledger alone can never
  // re-promote the member, only fresh recharge/consumption after the review.
  if (state.decay_hold && desired > state.level) {
    const since = state.updated_at ? new Date(state.updated_at).toISOString() : null;
    const fresh = since
      ? await one<{ active: boolean }>(
          `SELECT EXISTS (
             SELECT 1 FROM payment_orders
              WHERE user_id = $1 AND status = 'paid' AND paid_at >= $2::timestamptz
             UNION ALL
             SELECT 1 FROM transactions t JOIN gift_sends gs ON gs.id = t.ref_id
              WHERE t.user_id = $1 AND t.type = 'gift_send' AND t.amount < 0
                AND gs.currency = 'diamond' AND gs.room_id IS NOT NULL
                AND t.created_at >= $2::timestamptz
           ) AS active`,
          [userId, since]
        )
      : null;
    if (fresh?.active) {
      await q('UPDATE user_royal_state SET decay_hold = false WHERE user_id = $1', [userId]);
    } else {
      desired = state.level;
    }
  }
  // Accounts already at 50 keep the top VIP even when nothing changed now.
  if (Math.max(state.level, desired) >= 50) await grantTopVip(userId);

  if (!state.pinned && desired > state.level) {
    await tx(async (c) => {
      await c.query(
        `UPDATE user_royal_state SET level = $2, updated_at = now() WHERE user_id = $1`,
        [userId, desired]
      );
      await c.query(
        `INSERT INTO royal_level_history (user_id, level, previous_level, source, details)
         VALUES ($1, $2, $3, 'auto', $4::jsonb)`,
        [userId, desired, state.level, JSON.stringify({ total: totals.total })]
      );
    });

    // Every crossed level is paid once: the claim ledger makes a replay a no-op.
    const granted = await grantRewardsThrough(userId, desired);
    const row = levels.find((item) => Number(item.level) === desired);
    const rewardNames = granted.map((claim) => claim.name).join(' • ');
    await notify(
      userId,
      'royal_level',
      'مستوى ملكي جديد 👑',
      `وصلت إلى المستوى ${desired}${row?.name_ar ? ` — ${row.name_ar}` : ''}${
        rewardNames ? ` — مكافآتك: ${rewardNames}` : ''
      }`,
      {
        level: desired,
        nameAr: row?.name_ar ?? null,
        color: row?.color ?? null,
        rewards: granted.map((claim) => claim.name),
      }
    );

    const royalId = await ensureRoyalIdentity(userId, desired, levels);
    if (royalId && royalId !== state.royal_id) {
      await notify(userId, 'royal_id', 'هوية ملكية جديدة 🎖', `هويتك الملكية الجديدة: ${royalId}`, {
        royalId,
      });
    }
    const refreshed = await one<RoyalStateRow>('SELECT * FROM user_royal_state WHERE user_id = $1', [
      userId,
    ]);
    return refreshed ?? { ...state, level: desired };
  }

  // First activation (level 1) and accounts that reached a level before the
  // reward engine existed receive every reward they are owed, exactly once.
  const granted = await grantRewardsThrough(userId, state.level);
  if (granted.length) {
    await notify(
      userId,
      'royal_reward',
      'مكافآت مستوياتك 🎁',
      `أُضيفت إلى حسابك: ${granted.map((claim) => claim.name).join(' • ')}`,
      { level: state.level, rewards: granted.map((claim) => claim.name) }
    );
  }
  const royalId = await ensureRoyalIdentity(userId, state.level, levels);
  if (royalId && royalId !== state.royal_id) {
    await notify(userId, 'royal_id', 'هوية ملكية جديدة 🎖', `هويتك الملكية الجديدة: ${royalId}`, {
      royalId,
    });
  }
  const refreshed = await one<RoyalStateRow>('SELECT * FROM user_royal_state WHERE user_id = $1', [
    userId,
  ]);
  return refreshed ?? state;
}

export interface RoyalStateView {
  enabled: boolean;
  level: number;
  pinned: boolean;
  royalId: string | null;
  royalIdFinal: boolean;
  current: ReturnType<typeof serializeRoyalLevel> | null;
  next: ReturnType<typeof serializeRoyalLevel> | null;
  /** Every active level, so the app can show all 50 with their own badge. */
  levels: ReturnType<typeof serializeRoyalLevel>[];
  totals: { recharge: number; consumption: number; total: number };
  /** 'combined' = one total threshold, 'separate' = both thresholds required. */
  calcMode: RoyalCalcMode;
  progress: number;
  remaining: number;
  /** What is still missing for the next level, per metric. */
  nextNeeds: { recharge: number; consumption: number; total: number } | null;
  privileges: {
    key: string;
    nameAr: string;
    kind: string;
    icon: string;
    level: number;
    description: string;
    unlocked: boolean;
  }[];
  history: {
    id: string;
    level: number;
    previousLevel: number | null;
    source: string;
    createdAt: string;
  }[];
  pendingRequest: { id: string; royalId: string; createdAt: string } | null;
  /** Gifts that a royal level unlocks in the gift shop, with their level. */
  levelGifts: {
    id: string;
    name: string;
    coverUrl: string | null;
    design: string | null;
    price: number;
    minRoyalLevel: number;
  }[];
  /** The real reward of the current level and of the one after it. */
  currentRewards: ReturnType<typeof serializeRoyalReward>[];
  nextRewards: ReturnType<typeof serializeRoyalReward>[];
  /** Every active level's rewards, so the ladder shows what each one pays. */
  levelRewards: { level: number; rewards: ReturnType<typeof serializeRoyalReward>[] }[];
  /** «الدخوليات الملكية»: the exclusive room entry each level unlocks. */
  levelEntries: { id: string; level: number; name: string; design: string | null; rarity: string; owned: boolean; equipped: boolean }[];
  /** Delivered rewards — the member's reward log (nothing here is unpaid). */
  claims: ReturnType<typeof serializeClaim>[];
  vault: Awaited<ReturnType<typeof royalVault>>;
  idHistory: { id: string; royalId: string; level: number | null; status: string; createdAt: string; replacedAt: string | null }[];
  /** When the member reached the level they hold now. */
  reachedAt: string | null;
  cycleStart: string;
  cycleEnd: string;
  cycleDays: number;
}

export async function royalState(userId: string): Promise<RoyalStateView> {
  const {
    enabled,
    cycleDays,
    mode,
    cycleStart: windowStart,
    cycleEnd: windowEnd,
  } = await getRoyalSettings();
  const state = enabled ? await syncRoyalLevel(userId) : await ensureState(userId);
  const [
    levels,
    privileges,
    totals,
    history,
    pending,
    levelGiftRows,
    claimRows,
    vault,
    idRows,
    rewardRows,
    reached,
    levelEntryRows,
  ] = await Promise.all([
    getRoyalLevels(),
    getRoyalPrivileges(),
    royalTotals(userId),
    q<{ id: string; level: number; previous_level: number | null; source: string; created_at: string }>(
      `SELECT id, level, previous_level, source, created_at FROM royal_level_history
        WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
      [userId]
    ),
    one<{ id: string; royal_id: string; created_at: string }>(
      `SELECT id, royal_id, created_at FROM royal_id_requests
        WHERE user_id = $1 AND status = 'pending' ORDER BY created_at DESC LIMIT 1`,
      [userId]
    ),
    q<{
      id: string;
      name: string;
      cover_url: string | null;
      design: string | null;
      price: string;
      min_royal_level: number;
    }>(
      `SELECT id, name, cover_url, design, price, min_royal_level FROM gifts
        WHERE is_active = true AND min_royal_level > 1
        ORDER BY min_royal_level, sort_order, price`
    ),
    royalClaims(userId, 40),
    royalVault(userId),
    q<{
      id: string;
      royal_id: string;
      level: number | null;
      status: string;
      created_at: string;
      replaced_at: string | null;
    }>(
      `SELECT id, royal_id, level, status, created_at, replaced_at FROM royal_id_history
        WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [userId]
    ),
    q<RoyalRewardRow>(
      `SELECT * FROM royal_rewards WHERE is_active = true
        ORDER BY level, sort_order, created_at`
    ),
    one<{ at: string | null }>(
      `SELECT min(created_at) AS at FROM royal_level_history WHERE user_id = $1 AND level >= $2`,
      [userId, state.level]
    ),
    q<{
      id: string;
      level: number;
      name: string;
      design: string | null;
      rarity: string;
      owned: boolean;
      equipped: boolean;
    }>(
      `SELECT f.id, f.royal_level AS level, f.name, f.design, f.rarity,
              (uaf.user_id IS NOT NULL) AS owned,
              EXISTS (SELECT 1 FROM user_cosmetics uc
                       WHERE uc.user_id = $1 AND uc.category = 'entry' AND uc.item_id = f.id) AS equipped
         FROM avatar_frames f
         LEFT JOIN user_avatar_frames uaf ON uaf.user_id = $1 AND uaf.frame_id = f.id
        WHERE f.category = 'entry' AND f.royal_level IS NOT NULL AND f.is_active = true
        ORDER BY f.royal_level`,
      [userId]
    ),
  ]);

  const current = levels.find((row) => Number(row.level) === state.level) ?? levels[0] ?? null;
  const next = levels.find((row) => Number(row.level) === state.level + 1) ?? null;
  const ratio = (now: number, base: number, target: number) =>
    target > base ? Math.min(1, Math.max(0, (now - base) / (target - base))) : 1;
  const base = Number(current?.required_diamonds ?? 0);
  const target = Number(next?.required_diamonds ?? 0);
  const baseRecharge = Number(current?.required_recharge ?? 0);
  const targetRecharge = Number(next?.required_recharge ?? 0);
  const baseConsumption = Number(current?.required_consumption ?? 0);
  const targetConsumption = Number(next?.required_consumption ?? 0);
  const useSeparate =
    mode === 'separate' && (targetRecharge > 0 || targetConsumption > 0);
  const progress = useSeparate
    ? Math.min(
        ratio(totals.recharge, baseRecharge, targetRecharge),
        ratio(totals.consumption, baseConsumption, targetConsumption)
      )
    : ratio(totals.total, base, target);
  const nextNeeds = next
    ? useSeparate
      ? {
          recharge: Math.max(0, targetRecharge - totals.recharge),
          consumption: Math.max(0, targetConsumption - totals.consumption),
          total: Math.max(0, targetRecharge - totals.recharge, targetConsumption - totals.consumption),
        }
      : { recharge: 0, consumption: 0, total: Math.max(0, target - totals.total) }
    : null;

  const grouped = new Map<number, ReturnType<typeof serializeRoyalReward>[]>();
  for (const row of rewardRows) {
    const list = grouped.get(Number(row.level)) ?? [];
    list.push(serializeRoyalReward(row));
    grouped.set(Number(row.level), list);
  }

  // `date` columns come back as a JS Date from pg; normalise to YYYY-MM-DD.
  const memberStart =
    state.cycle_start instanceof Date
      ? state.cycle_start.toISOString().slice(0, 10)
      : String(state.cycle_start).slice(0, 10);
  // The admin's global window (when set) is what the member sees and is reviewed on.
  const cycleStart = windowStart ?? memberStart;
  const end = new Date(`${windowEnd ?? memberStart}T00:00:00Z`);
  if (!windowEnd) end.setUTCDate(end.getUTCDate() + cycleDays);

  return {
    enabled,
    level: state.level,
    pinned: state.pinned,
    royalId: state.royal_id,
    royalIdFinal: state.royal_id_final,
    current: current ? serializeRoyalLevel(current) : null,
    next: next ? serializeRoyalLevel(next) : null,
    levels: levels.filter((row) => row.is_active).map(serializeRoyalLevel),
    totals,
    calcMode: mode,
    progress,
    remaining: nextNeeds?.total ?? 0,
    nextNeeds,
    privileges: privileges
      .filter((row) => row.is_active)
      .map((row) => ({
        key: row.key,
        nameAr: row.name_ar,
        kind: row.kind,
        icon: row.icon,
        level: Number(row.level),
        description: row.description,
        unlocked: state.level >= Number(row.level),
      })),
    history: history.map((row) => ({
      id: row.id,
      level: Number(row.level),
      previousLevel: row.previous_level === null ? null : Number(row.previous_level),
      source: row.source,
      createdAt: row.created_at,
    })),
    pendingRequest: pending
      ? { id: pending.id, royalId: pending.royal_id, createdAt: pending.created_at }
      : null,
    levelGifts: levelGiftRows.map((row) => ({
      id: row.id,
      name: row.name,
      coverUrl: row.cover_url,
      design: row.design,
      price: Number(row.price),
      minRoyalLevel: Number(row.min_royal_level),
    })),
    currentRewards: grouped.get(state.level) ?? [],
    nextRewards: next ? grouped.get(Number(next.level)) ?? [] : [],
    levelRewards: levels
      .filter((row) => row.is_active)
      .map((row) => ({ level: Number(row.level), rewards: grouped.get(Number(row.level)) ?? [] })),
    levelEntries: levelEntryRows.map((row) => ({
      id: row.id,
      level: Number(row.level),
      name: row.name,
      design: row.design,
      rarity: row.rarity,
      owned: Boolean(row.owned),
      equipped: Boolean(row.equipped),
    })),
    claims: claimRows.map(serializeClaim),
    vault,
    idHistory: idRows.map((row) => ({
      id: row.id,
      royalId: row.royal_id,
      level: row.level === null ? null : Number(row.level),
      status: row.status,
      createdAt: row.created_at,
      replacedAt: row.replaced_at,
    })),
    reachedAt: reached?.at ?? null,
    cycleStart,
    cycleEnd: end.toISOString().slice(0, 10),
    cycleDays,
  };
}

/** Top 50 by level, plus everyone at level 50 (the royal palace). */
export async function royalHall(limit = 50) {
  const rows = await q<{
    user_id: string;
    level: number;
    royal_id: string | null;
    display_name: string;
    username: string;
    avatar_url: string | null;
    title_ar: string | null;
    color: string | null;
    name_ar: string | null;
    reached_at: string | null;
    rewards_count: string;
  }>(
    `SELECT s.user_id, s.level, s.royal_id, u.display_name, u.username, u.avatar_url,
            rl.title_ar, rl.color, rl.name_ar,
            (SELECT min(h.created_at) FROM royal_level_history h
              WHERE h.user_id = s.user_id AND h.level >= s.level) AS reached_at,
            (SELECT count(*)::text FROM royal_reward_claims rc WHERE rc.user_id = s.user_id) AS rewards_count
       FROM user_royal_state s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN royal_levels rl ON rl.level = s.level
      WHERE u.is_bot = false
      ORDER BY s.level DESC, s.updated_at ASC
      LIMIT $1`,
    [limit]
  );
  return rows.map((row, index) => ({
    rank: index + 1,
    userId: row.user_id,
    level: Number(row.level),
    royalId: row.royal_id,
    displayName: row.display_name,
    username: row.username,
    avatarUrl: row.avatar_url,
    titleAr: row.title_ar,
    color: row.color,
    levelName: row.name_ar,
    reachedAt: row.reached_at,
    rewardsCount: Number(row.rewards_count),
  }));
}

export async function royalPalace() {
  const rows = await q<{
    user_id: string;
    royal_id: string | null;
    display_name: string;
    avatar_url: string | null;
    title_ar: string | null;
    reached_at: string | null;
    rewards_count: string;
  }>(
    `SELECT s.user_id, s.royal_id, u.display_name, u.avatar_url, rl.title_ar,
            (SELECT min(h.created_at) FROM royal_level_history h
              WHERE h.user_id = s.user_id AND h.level >= 50) AS reached_at,
            (SELECT count(*)::text FROM royal_reward_claims rc WHERE rc.user_id = s.user_id) AS rewards_count
       FROM user_royal_state s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN royal_levels rl ON rl.level = 50
      WHERE s.level >= 50 AND u.is_bot = false
      ORDER BY reached_at ASC NULLS LAST`
  );
  return rows.map((row) => ({
    userId: row.user_id,
    royalId: row.royal_id,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    titleAr: row.title_ar,
    reachedAt: row.reached_at,
    rewardsCount: Number(row.rewards_count),
  }));
}

/** The royal palace page for one emperor: real ledger totals, rewards and history. */
export async function royalPalaceDetail(userId: string) {
  const state = await ensureState(userId);
  if (state.level < 50) throw new HttpError(403, 'The royal palace is for level 50', 'level_too_low');
  const user = await one<{ display_name: string; avatar_url: string | null; title: string | null; username: string }>(
    'SELECT display_name, avatar_url, title, username FROM users WHERE id = $1',
    [userId]
  );
  if (!user) throw new HttpError(404, 'User not found', 'user_not_found');
  const [totals, claims, vault, history, reached] = await Promise.all([
    royalTotals(userId),
    royalClaims(userId, 60),
    royalVault(userId),
    q<{ id: string; level: number; previous_level: number | null; source: string; created_at: string }>(
      `SELECT id, level, previous_level, source, created_at FROM royal_level_history
        WHERE user_id = $1 ORDER BY created_at DESC LIMIT 40`,
      [userId]
    ),
    one<{ at: string | null }>(
      `SELECT min(created_at) AS at FROM royal_level_history WHERE user_id = $1 AND level >= 50`,
      [userId]
    ),
  ]);
  return {
    userId,
    displayName: user.display_name,
    avatarUrl: user.avatar_url,
    username: user.username,
    title: user.title,
    level: Number(state.level),
    royalId: state.royal_id,
    royalIdFinal: state.royal_id_final,
    totals,
    reachedAt: reached?.at ?? null,
    claims: claims.map(serializeClaim),
    vault,
    history: history.map((row) => ({
      id: row.id,
      level: Number(row.level),
      previousLevel: row.previous_level === null ? null : Number(row.previous_level),
      source: row.source,
      createdAt: row.created_at,
    })),
    achievements: [
      { key: 'level_50', name: 'الإمبراطور الخالد', unlocked: true },
      { key: 'royal_id', name: 'الهوية الملكية النهائية', unlocked: state.royal_id_final },
      { key: 'rewards', name: `${claims.length} مكافأة ملكية`, unlocked: claims.length > 0 },
    ],
  };
}

/**
 * The monthly cycle: one level down when the user did not recharge during the
 * cycle, level 50 and pinned accounts excepted. Never drops more than one level.
 */
/**
 * Reviews one batch of members. An inactive member drops exactly one level
 * (never below 1; level 50 is permanent) and the lost level goes on hold, so a
 * lifetime total alone can never re-promote them — new recharge/consumption
 * after the review clears the hold. Delivered rewards are never touched.
 */
async function reviewRoyalMembers(
  rows: { user_id: string; level: number; cycle_start: string }[],
  since: string | null,
  today: string
): Promise<number> {
  let downgraded = 0;
  for (const row of rows) {
    const from = since ?? row.cycle_start;
    const paid = await one<{ total: string }>(
      `SELECT COALESCE(SUM(coins), 0)::text AS total FROM payment_orders
        WHERE user_id = $1 AND status = 'paid' AND paid_at >= $2::date`,
      [row.user_id, from]
    );
    const active = Number(paid?.total ?? 0) > 0;
    const nextLevel = active ? row.level : Math.max(1, row.level - 1);
    const dropped = nextLevel !== row.level;
    await tx(async (c) => {
      await c.query(
        `UPDATE user_royal_state
            SET level = $2, cycle_start = $3::date, cycle_reminded = false,
                decay_hold = $4, updated_at = now()
          WHERE user_id = $1`,
        [row.user_id, nextLevel, today, dropped]
      );
      if (dropped) {
        await c.query(
          `INSERT INTO royal_level_history (user_id, level, previous_level, source)
           VALUES ($1, $2, $3, 'monthly_decay')`,
          [row.user_id, nextLevel, row.level]
        );
      }
    });
    if (dropped) {
      downgraded += 1;
      await notify(
        row.user_id,
        'royal_level',
        'دورة شهرية جديدة 📅',
        `لم تُسجّل شحناً خلال الدورة، لذلك انخفض مستواك الملكي إلى المستوى ${nextLevel}. مكافآتك السابقة تبقى في خزانتك.`,
        { level: nextLevel }
      );
    }
    // An active member may even qualify for a promotion after the review.
    if (active) await syncRoyalLevel(row.user_id).catch(() => undefined);
  }
  return downgraded;
}

export async function runRoyalCycle(): Promise<{ reviewed: number; downgraded: number }> {
  const { enabled, cycleDays, cycleStart, cycleEnd } = await getRoyalSettings();
  if (!enabled) return { reviewed: 0, downgraded: 0 };

  const todayRow = await one<{ today: string }>(
    `SELECT (now() AT TIME ZONE 'Asia/Baghdad')::date::text AS today`
  );
  const today = todayRow?.today ?? new Date().toISOString().slice(0, 10);
  const daysLeft = (day: string) =>
    Math.round(
      (new Date(`${day}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) /
        86_400_000
    );

  // --- Admin-set global window: every member is reviewed on the same dates.
  if (cycleEnd) {
    const left = daysLeft(cycleEnd);
    if (left > 0 && left <= 3) {
      const remind = await q<{ user_id: string }>(
        `SELECT user_id FROM user_royal_state
          WHERE NOT pinned AND level < 50 AND cycle_reminded = false`
      );
      for (const row of remind) {
        await q('UPDATE user_royal_state SET cycle_reminded = true WHERE user_id = $1', [
          row.user_id,
        ]);
        await notify(
          row.user_id,
          'royal_cycle',
          'مراجعة مستواك الملكي تقترب 📅',
          `تنتهي دورة المستوى الملكي في ${cycleEnd}. اشحن خلالها للحفاظ على مستواك.`,
          { cycleEnd }
        );
      }
    }
    if (left > 0) return { reviewed: 0, downgraded: 0 };

    const from = cycleStart ?? cycleEnd;
    const due = await q<{ user_id: string; level: number; cycle_start: string }>(
      `SELECT user_id, level, cycle_start FROM user_royal_state
        WHERE NOT pinned AND level < 50`
    );
    const downgraded = await reviewRoyalMembers(due, from, today);

    // Advance the window so the same cycle can never be reviewed twice.
    const nextStart = new Date(`${cycleEnd}T00:00:00Z`);
    nextStart.setUTCDate(nextStart.getUTCDate() + 1);
    const nextEnd = new Date(nextStart);
    nextEnd.setUTCDate(nextEnd.getUTCDate() + cycleDays - 1);
    await putSetting('royal_cycle_start', nextStart.toISOString().slice(0, 10));
    await putSetting('royal_cycle_end', nextEnd.toISOString().slice(0, 10));
    if (due.length) {
      await q(
        `INSERT INTO royal_monthly_cycles (cycle_start, cycle_end, cycle_days, reviewed, downgraded)
         VALUES ($1::date, $2::date, $3, $4, $5)`,
        [from, cycleEnd, cycleDays, due.length, downgraded]
      );
    }
    return { reviewed: due.length, downgraded };
  }

  // --- Per-member anchor (no global window configured).

  // A reminder three days before the review, once per cycle.
  const remind = await q<{ user_id: string }>(
    `SELECT user_id FROM user_royal_state
      WHERE NOT pinned AND level < 50 AND cycle_reminded = false
        AND cycle_start + $1::int - 3 <= (now() AT TIME ZONE 'Asia/Baghdad')::date
        AND cycle_start + $1::int > (now() AT TIME ZONE 'Asia/Baghdad')::date`,
    [cycleDays]
  );
  for (const row of remind) {
    await q('UPDATE user_royal_state SET cycle_reminded = true WHERE user_id = $1', [row.user_id]);
    await notify(
      row.user_id,
      'royal_cycle',
      'مراجعة مستواك الملكي تقترب 📅',
      'اشحن خلال هذه الدورة للحفاظ على مستواك الملكي',
      { cycleDays }
    );
  }

  const due = await q<{ user_id: string; level: number; cycle_start: string }>(
    `SELECT user_id, level, cycle_start FROM user_royal_state
      WHERE NOT pinned AND level < 50
        AND cycle_start + $1::int <= (now() AT TIME ZONE 'Asia/Baghdad')::date`,
    [cycleDays]
  );
  const downgraded = await reviewRoyalMembers(due, null, today);

  if (due.length) {
    await q(
      `INSERT INTO royal_monthly_cycles (cycle_start, cycle_end, cycle_days, reviewed, downgraded)
       VALUES ($1::date, (now() AT TIME ZONE 'Asia/Baghdad')::date, $2, $3, $4)`,
      [due[0].cycle_start, cycleDays, due.length, downgraded]
    );
  }
  return { reviewed: due.length, downgraded };
}

let royalLoop: ReturnType<typeof setInterval> | null = null;

export function startRoyalCycleLoop(): void {
  if (royalLoop) return;
  void runRoyalCycle().catch(() => undefined);
  royalLoop = setInterval(() => {
    void runRoyalCycle().catch(() => undefined);
  }, 6 * 60 * 60 * 1000);
}

/* ------------------------------------------------------------------ admin API */

export async function setUserRoyalLevel(input: {
  userId: string;
  level: number;
  pinned?: boolean;
  adminId: string;
  adminName: string;
  note?: string | null;
}): Promise<RoyalStateRow> {
  const level = Math.min(50, Math.max(1, Math.round(Number(input.level) || 1)));
  const target = await one<{ id: string; is_bot: boolean }>(
    'SELECT id, is_bot FROM users WHERE id = $1',
    [input.userId]
  );
  if (!target || target.is_bot) throw new HttpError(404, 'User not found', 'user_not_found');
  const state = await ensureState(input.userId);
  await tx(async (c) => {
    await c.query(
      `UPDATE user_royal_state SET level = $2, pinned = $3, updated_at = now() WHERE user_id = $1`,
      [input.userId, level, Boolean(input.pinned)]
    );
    await c.query(
      `INSERT INTO royal_level_history (user_id, level, previous_level, source, actor_admin, details)
       VALUES ($1, $2, $3, 'admin', $4, $5::jsonb)`,
      [
        input.userId,
        level,
        state.level,
        input.adminId,
        JSON.stringify({ adminName: input.adminName, note: input.note ?? null, pinned: Boolean(input.pinned) }),
      ]
    );
  });
  const levels = await getRoyalLevels();
  const royalId = await ensureRoyalIdentity(input.userId, level, levels);
  const granted = await grantRewardsThrough(input.userId, level);
  if (level >= 50) await grantTopVip(input.userId);
  else await revokeTopVip(input.userId);
  await logRoyalAdmin({
    adminId: input.adminId,
    adminName: input.adminName,
    action: 'set_level',
    targetUser: input.userId,
    oldValue: String(state.level),
    newValue: String(level),
    reason: input.note ?? null,
  });
  await notify(
    input.userId,
    'royal_level',
    'تحديث المستوى الملكي 👑',
    `تم تعيين مستواك الملكي إلى ${level}${
      granted.length ? ` — مكافآتك: ${granted.map((claim) => claim.name).join(' • ')}` : ''
    }`,
    { level, rewards: granted.map((claim) => claim.name) }
  );
  if (royalId && royalId !== state.royal_id) {
    await notify(input.userId, 'royal_id', 'هوية ملكية جديدة 🎖', `هويتك الملكية الجديدة: ${royalId}`, {
      royalId,
    });
  }
  const refreshed = await one<RoyalStateRow>('SELECT * FROM user_royal_state WHERE user_id = $1', [
    input.userId,
  ]);
  return refreshed ?? { ...state, level, pinned: Boolean(input.pinned) };
}

export async function adminRoyalOverview() {
  const [levels, privileges, requests, history, counts, rewards, claims, logs, settings, cycles] =
    await Promise.all([
      getRoyalLevels(),
      getRoyalPrivileges(),
      q(
        `SELECT r.id, r.royal_id, r.status, r.note, r.admin_note, r.created_at, r.reviewed_at,
                u.id AS user_id, u.display_name, u.username, u.avatar_url, s.level
           FROM royal_id_requests r
           JOIN users u ON u.id = r.user_id
           LEFT JOIN user_royal_state s ON s.user_id = r.user_id
          ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC
          LIMIT 100`
      ),
      q(
        `SELECT h.id, h.level, h.previous_level, h.source, h.created_at,
                u.display_name, u.username, u.avatar_url
           FROM royal_level_history h
           JOIN users u ON u.id = h.user_id
          ORDER BY h.created_at DESC LIMIT 60`
      ),
      q<{ level: number; total: string }>(
        `SELECT level, count(*)::text AS total FROM user_royal_state GROUP BY level ORDER BY level DESC`
      ),
      q<RoyalRewardRow>('SELECT * FROM royal_rewards ORDER BY level, sort_order, created_at'),
      q(
        `SELECT c.id, c.level, c.kind, c.name, c.amount, c.granted_by, c.created_at,
                u.display_name, u.username
           FROM royal_reward_claims c
           JOIN users u ON u.id = c.user_id
          ORDER BY c.created_at DESC LIMIT 80`
      ),
      q(
        `SELECT l.id, l.action, l.admin_name, l.target_user, l.target_name,
                l.old_value, l.new_value, l.reason, l.created_at,
                u.display_name AS target_display
           FROM royal_admin_logs l
           LEFT JOIN users u ON u.id = l.target_user
          ORDER BY l.created_at DESC LIMIT 80`
      ),
      getRoyalSettings(),
      q('SELECT * FROM royal_monthly_cycles ORDER BY created_at DESC LIMIT 10'),
    ]);
  return {
    levels: levels.map(serializeRoyalLevel),
    privileges: privileges.map((row) => ({
      key: row.key,
      nameAr: row.name_ar,
      kind: row.kind,
      icon: row.icon,
      level: Number(row.level),
      description: row.description,
      isActive: row.is_active,
    })),
    requests,
    history,
    counts: counts.map((row) => ({ level: Number(row.level), total: Number(row.total) })),
    rewards: rewards.map(serializeRoyalReward),
    claims: claims.map((row) => ({
      id: row.id,
      level: Number(row.level),
      kind: row.kind,
      name: row.name,
      amount: Number(row.amount),
      grantedBy: row.granted_by,
      createdAt: row.created_at,
      displayName: row.display_name,
      username: row.username,
    })),
    logs,
    settings,
    cycles,
  };
}

/** Creates or edits one reward row (the admin's edit always wins a boot). */
export async function saveRoyalReward(input: {
  id?: string | null;
  level: number;
  kind: string;
  name: string;
  amount: number;
  frameSlug?: string | null;
  giftSlug?: string | null;
  privilegeKey?: string | null;
  isActive?: boolean;
  sortOrder?: number;
  adminId: string;
  adminName: string;
}) {
  const level = Math.min(50, Math.max(1, Math.round(Number(input.level) || 1)));
  const name = String(input.name ?? '').trim().slice(0, 90);
  if (!name) throw new HttpError(400, 'Reward name is required', 'invalid_name');
  const kind = String(input.kind ?? 'diamonds').trim().slice(0, 24);
  const amount = Math.max(0, Math.round(Number(input.amount) || 0));

  if (input.id) {
    const existing = await one<RoyalRewardRow>('SELECT * FROM royal_rewards WHERE id = $1', [input.id]);
    if (!existing) throw new HttpError(404, 'Reward not found', 'reward_not_found');
    const updated = await one<RoyalRewardRow>(
      `UPDATE royal_rewards
          SET level = $2, kind = $3, name = $4, amount = $5, frame_slug = $6, gift_slug = $7,
              privilege_key = $8, is_active = $9, sort_order = $10
        WHERE id = $1 RETURNING *`,
      [
        input.id,
        level,
        kind,
        name,
        amount,
        input.frameSlug ?? null,
        input.giftSlug ?? null,
        input.privilegeKey ?? null,
        input.isActive === undefined ? existing.is_active : Boolean(input.isActive),
        input.sortOrder === undefined ? Number(existing.sort_order) : Number(input.sortOrder) || 0,
      ]
    );
    await logRoyalAdmin({
      adminId: input.adminId,
      adminName: input.adminName,
      action: 'edit_reward',
      oldValue: `${existing.level}:${existing.kind}:${existing.name}`,
      newValue: `${level}:${kind}:${name}`,
    });
    return updated ? serializeRoyalReward(updated) : null;
  }

  const created = await one<RoyalRewardRow>(
    `INSERT INTO royal_rewards
       (level, kind, name, amount, frame_slug, gift_slug, privilege_key, sort_order, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (level, kind, name) DO UPDATE
       SET amount = EXCLUDED.amount, frame_slug = EXCLUDED.frame_slug,
           gift_slug = EXCLUDED.gift_slug, privilege_key = EXCLUDED.privilege_key,
           sort_order = EXCLUDED.sort_order, is_active = EXCLUDED.is_active
     RETURNING *`,
    [
      level,
      kind,
      name,
      amount,
      input.frameSlug ?? null,
      input.giftSlug ?? null,
      input.privilegeKey ?? null,
      Number(input.sortOrder) || 0,
      input.isActive === undefined ? true : Boolean(input.isActive),
    ]
  );
  await logRoyalAdmin({
    adminId: input.adminId,
    adminName: input.adminName,
    action: 'create_reward',
    newValue: `${level}:${kind}:${name}`,
  });
  return created ? serializeRoyalReward(created) : null;
}

/**
 * A reward that was already paid is only hidden, never deleted: the claim log
 * and the member's history must survive an admin edit.
 */
export async function deleteRoyalReward(id: string, adminId: string, adminName: string) {
  const reward = await one<RoyalRewardRow>('SELECT * FROM royal_rewards WHERE id = $1', [id]);
  if (!reward) throw new HttpError(404, 'Reward not found', 'reward_not_found');
  const paid = await one<{ total: string }>(
    'SELECT count(*)::text AS total FROM royal_reward_claims WHERE reward_id = $1',
    [id]
  );
  if (Number(paid?.total ?? 0) > 0) {
    await q('UPDATE royal_rewards SET is_active = false WHERE id = $1', [id]);
    await logRoyalAdmin({
      adminId,
      adminName,
      action: 'disable_reward',
      oldValue: `${reward.level}:${reward.kind}:${reward.name}`,
      reason: `already paid to ${paid?.total} members`,
    });
    return { disabled: true };
  }
  await q('DELETE FROM royal_rewards WHERE id = $1', [id]);
  await logRoyalAdmin({
    adminId,
    adminName,
    action: 'delete_reward',
    oldValue: `${reward.level}:${reward.kind}:${reward.name}`,
  });
  return { deleted: true };
}

async function putSetting(key: string, value: unknown) {
  await q(
    `INSERT INTO app_settings (key, value) VALUES ($1, $2::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, JSON.stringify(value ?? null)]
  );
}

export async function setRoyalSettings(input: {
  enabled: boolean;
  cycleDays: number;
  /** 'combined' | 'separate'; omitted = keep the stored mode. */
  mode?: string;
  /** Global cycle window (YYYY-MM-DD); an empty value clears it. */
  cycleStart?: string | null;
  cycleEnd?: string | null;
  adminId: string;
  adminName: string;
}) {
  const days = Math.min(365, Math.max(1, Math.round(Number(input.cycleDays) || 30)));
  const mode =
    input.mode === undefined ? undefined : input.mode === 'separate' ? 'separate' : 'combined';
  const start = input.cycleStart === undefined ? undefined : asDay(input.cycleStart?.trim() ?? null);
  const end = input.cycleEnd === undefined ? undefined : asDay(input.cycleEnd?.trim() ?? null);
  if (start && end && start > end) {
    throw new HttpError(400, 'The cycle start must be before its end', 'invalid_cycle_window');
  }
  await putSetting('royal_system_enabled', Boolean(input.enabled));
  await putSetting('royal_cycle_days', days);
  if (mode) await putSetting('royal_calc_mode', mode);
  if (start !== undefined) await putSetting('royal_cycle_start', start);
  if (end !== undefined) await putSetting('royal_cycle_end', end);
  await logRoyalAdmin({
    adminId: input.adminId,
    adminName: input.adminName,
    action: 'set_settings',
    newValue: [
      `enabled=${Boolean(input.enabled)}`,
      `cycleDays=${days}`,
      mode ? `mode=${mode}` : null,
      start !== undefined ? `cycleStart=${start ?? '—'}` : null,
      end !== undefined ? `cycleEnd=${end ?? '—'}` : null,
    ]
      .filter(Boolean)
      .join('; '),
  });
  return getRoyalSettings();
}

/** Issues or replaces a member's royal identity from the panel. */
export async function adminSetRoyalId(input: {
  userId: string;
  royalId: string;
  final?: boolean;
  reason: string;
  adminId: string;
  adminName: string;
}) {
  const clean = String(input.royalId ?? '').trim();
  if (!/^[0-9]{4,5}$/.test(clean)) {
    throw new HttpError(400, 'Royal ID must be 4 or 5 digits', 'invalid_royal_id');
  }
  const state = await ensureState(input.userId);
  const target = await one<{ display_name: string | null }>('SELECT display_name FROM users WHERE id = $1', [
    input.userId,
  ]);
  if (!target) throw new HttpError(404, 'User not found', 'user_not_found');
  const taken = await one(
    `SELECT 1 FROM user_royal_state WHERE royal_id = $1 AND user_id <> $2
     UNION ALL SELECT 1 FROM royal_id_history
       WHERE royal_id = $1 AND status = 'active' AND user_id <> $2
     LIMIT 1`,
    [clean, input.userId]
  );
  if (taken) throw new HttpError(409, 'This ID is already in use', 'royal_id_taken');
  await tx(async (c) => {
    await c.query(
      `UPDATE royal_id_history SET status = 'replaced', replaced_at = now()
        WHERE user_id = $1 AND status = 'active'`,
      [input.userId]
    );
    await c.query(
      `INSERT INTO royal_id_history (user_id, royal_id, level, status)
       VALUES ($1, $2, $3, $4)`,
      [input.userId, clean, state.level, input.final ? 'final' : 'active']
    );
    await c.query(
      `UPDATE user_royal_state SET royal_id = $2, royal_id_final = $3, updated_at = now()
        WHERE user_id = $1`,
      [input.userId, clean, Boolean(input.final)]
    );
  });
  await logRoyalAdmin({
    adminId: input.adminId,
    adminName: input.adminName,
    action: 'set_royal_id',
    targetUser: input.userId,
    targetName: target.display_name,
    oldValue: state.royal_id,
    newValue: clean,
    reason: input.reason,
  });
  await notify(input.userId, 'royal_id', 'تحديث هويتك الملكية 🎖', `هويتك الملكية الجديدة: ${clean}`, {
    royalId: clean,
  });
  return { royalId: clean, final: Boolean(input.final) };
}

/** Revokes the active royal identity but keeps it in the archive. */
export async function adminRevokeRoyalId(input: {
  userId: string;
  reason: string;
  adminId: string;
  adminName: string;
}) {
  const state = await ensureState(input.userId);
  if (!state.royal_id) throw new HttpError(409, 'This account has no royal ID', 'no_royal_id');
  await tx(async (c) => {
    await c.query(
      `UPDATE royal_id_history SET status = 'revoked', replaced_at = now()
        WHERE user_id = $1 AND status = 'active'`,
      [input.userId]
    );
    await c.query(
      `UPDATE user_royal_state SET royal_id = NULL, royal_id_final = false, updated_at = now()
        WHERE user_id = $1`,
      [input.userId]
    );
  });
  await logRoyalAdmin({
    adminId: input.adminId,
    adminName: input.adminName,
    action: 'revoke_royal_id',
    targetUser: input.userId,
    oldValue: state.royal_id,
    reason: input.reason,
  });
  await notify(input.userId, 'royal_id', 'تم إلغاء صلاحية هويتك الملكية', input.reason, {
    royalId: state.royal_id,
  });
  return { revoked: state.royal_id };
}

/** Everything the panel shows about one member, read from the real tables. */
export async function royalUserDetail(userId: string) {
  const user = await one<{
    id: string;
    display_name: string;
    username: string;
    avatar_url: string | null;
    title: string | null;
    is_bot: boolean;
  }>(
    'SELECT id, display_name, username, avatar_url, title, is_bot FROM users WHERE id = $1',
    [userId]
  );
  if (!user || user.is_bot) throw new HttpError(404, 'User not found', 'user_not_found');
  const state = await ensureState(userId);
  const [totals, claims, vault, history, ids, logs] = await Promise.all([
    royalTotals(userId),
    royalClaims(userId, 60),
    royalVault(userId),
    q(
      `SELECT id, level, previous_level, source, created_at FROM royal_level_history
        WHERE user_id = $1 ORDER BY created_at DESC LIMIT 40`,
      [userId]
    ),
    q(
      `SELECT id, royal_id, level, status, created_at, replaced_at FROM royal_id_history
        WHERE user_id = $1 ORDER BY created_at DESC LIMIT 40`,
      [userId]
    ),
    q(
      `SELECT id, action, admin_name, old_value, new_value, reason, created_at
         FROM royal_admin_logs WHERE target_user = $1 ORDER BY created_at DESC LIMIT 40`,
      [userId]
    ),
  ]);
  return {
    user: {
      id: user.id,
      displayName: user.display_name,
      username: user.username,
      avatarUrl: user.avatar_url,
      title: user.title,
    },
    level: Number(state.level),
    pinned: state.pinned,
    royalId: state.royal_id,
    royalIdFinal: state.royal_id_final,
    cycleStart: state.cycle_start,
    rewardsLevel: Number(state.rewards_level),
    totals,
    claims: claims.map(serializeClaim),
    vault,
    history,
    ids,
    logs,
  };
}

export async function royalAdminLogs(limit = 100) {
  return q(
    `SELECT l.id, l.action, l.admin_name, l.target_user, l.target_name,
            l.old_value, l.new_value, l.reason, l.created_at,
            u.display_name AS target_display
       FROM royal_admin_logs l
       LEFT JOIN users u ON u.id = l.target_user
      ORDER BY l.created_at DESC LIMIT $1`,
    [limit]
  );
}

export async function requestRoyalId(userId: string, royalId: string, note?: string | null) {
  const clean = String(royalId ?? '').trim();
  if (!/^[0-9]{4}$/.test(clean)) {
    throw new HttpError(400, 'Royal ID must be exactly 4 digits', 'invalid_royal_id');
  }
  const state = await ensureState(userId);
  if (state.level < 50) {
    throw new HttpError(403, 'The royal ID request is available at level 50 only', 'level_too_low');
  }
  if (state.royal_id_final) {
    throw new HttpError(409, 'Your royal identity is already final', 'royal_id_final');
  }
  const taken = await one<{ id: string }>(
    `SELECT user_id AS id FROM user_royal_state WHERE royal_id = $1 AND user_id <> $2
     UNION ALL SELECT id FROM royal_id_requests
       WHERE royal_id = $1 AND status IN ('pending', 'approved') AND user_id <> $2
     UNION ALL SELECT id FROM royal_id_history
       WHERE royal_id = $1 AND status = 'active' AND user_id <> $2
     LIMIT 1`,
    [clean, userId]
  );
  if (taken) throw new HttpError(409, 'This ID is already in use', 'royal_id_taken');
  const row = await one<{ id: string }>(
    `INSERT INTO royal_id_requests (user_id, royal_id, note) VALUES ($1, $2, $3) RETURNING id`,
    [userId, clean, note ? String(note).slice(0, 300) : null]
  );
  await notify(userId, 'royal_id', 'تم إرسال طلب الهوية الملكية 👑', `طلبك للهوية ${clean} قيد المراجعة`, {
    royalId: clean,
  });
  return { id: row?.id ?? null, royalId: clean };
}

export async function reviewRoyalIdRequest(input: {
  requestId: string;
  approve: boolean;
  adminId: string;
  adminName: string;
  adminNote?: string | null;
}) {
  const request = await one<{ id: string; user_id: string; royal_id: string; status: string }>(
    'SELECT id, user_id, royal_id, status FROM royal_id_requests WHERE id = $1',
    [input.requestId]
  );
  if (!request) throw new HttpError(404, 'Request not found', 'request_not_found');
  if (request.status !== 'pending') throw new HttpError(409, 'This request was already reviewed', 'already_reviewed');

  if (input.approve) {
    const taken = await one<{ id: string }>(
      `SELECT user_id AS id FROM user_royal_state WHERE royal_id = $1 AND user_id <> $2
       UNION ALL SELECT user_id FROM royal_id_history
         WHERE royal_id = $1 AND status = 'active' AND user_id <> $2
       LIMIT 1`,
      [request.royal_id, request.user_id]
    );
    if (taken) throw new HttpError(409, 'This ID is already in use', 'royal_id_taken');
    await tx(async (c) => {
      await c.query(
        `UPDATE royal_id_history SET status = 'replaced', replaced_at = now()
          WHERE user_id = $1 AND status = 'active'`,
        [request.user_id]
      );
      await c.query(
        `INSERT INTO royal_id_history (user_id, royal_id, level, status) VALUES ($1, $2, 50, 'final')`,
        [request.user_id, request.royal_id]
      );
      await c.query(
        `UPDATE user_royal_state SET royal_id = $2, royal_id_final = true, updated_at = now()
          WHERE user_id = $1`,
        [request.user_id, request.royal_id]
      );
      await c.query(
        `UPDATE royal_id_requests SET status = 'approved', admin_note = $2, reviewed_by = $3, reviewed_at = now()
          WHERE id = $1`,
        [request.id, input.adminNote ?? null, input.adminId]
      );
    });
    await notify(
      request.user_id,
      'royal_id',
      'تم اعتماد هويتك الملكية 🎉',
      `هويتك الملكية النهائية: ${request.royal_id}`,
      { royalId: request.royal_id }
    );
    await logRoyalAdmin({
      adminId: input.adminId,
      adminName: input.adminName,
      action: 'approve_royal_id',
      targetUser: request.user_id,
      newValue: request.royal_id,
      reason: input.adminNote ?? null,
    });
    return { status: 'approved' as const };
  }

  await q(
    `UPDATE royal_id_requests SET status = 'rejected', admin_note = $2, reviewed_by = $3, reviewed_at = now()
      WHERE id = $1`,
    [request.id, input.adminNote ?? null, input.adminId]
  );
  await logRoyalAdmin({
    adminId: input.adminId,
    adminName: input.adminName,
    action: 'reject_royal_id',
    targetUser: request.user_id,
    oldValue: request.royal_id,
    reason: input.adminNote ?? null,
  });
  await notify(
    request.user_id,
    'royal_id',
    'تم رفض طلب الهوية الملكية',
    input.adminNote ? String(input.adminNote) : 'يمكنك إرسال طلب جديد برقم آخر',
    { royalId: request.royal_id }
  );
  return { status: 'rejected' as const };
}

