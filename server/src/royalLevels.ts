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

export interface RoyalLevelRow {
  level: number;
  name_ar: string;
  name_en: string;
  color: string;
  title_ar: string | null;
  required_diamonds: string;
  privileges: string[];
  is_active: boolean;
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
  cycle_start: string;
  royal_id: string | null;
}

export function serializeRoyalLevel(row: RoyalLevelRow) {
  return {
    level: Number(row.level),
    nameAr: row.name_ar,
    nameEn: row.name_en,
    color: row.color,
    titleAr: row.title_ar,
    requiredDiamonds: Number(row.required_diamonds),
    privileges: Array.isArray(row.privileges) ? row.privileges : [],
    isActive: row.is_active,
  };
}

export async function getRoyalLevels(): Promise<RoyalLevelRow[]> {
  return q<RoyalLevelRow>('SELECT * FROM royal_levels ORDER BY level');
}

export async function getRoyalPrivileges(): Promise<RoyalPrivilegeRow[]> {
  return q<RoyalPrivilegeRow>('SELECT * FROM royal_privileges ORDER BY level, key');
}

export async function getRoyalSettings(): Promise<{ enabled: boolean; cycleDays: number }> {
  const rows = await q<{ key: string; value: unknown }>(
    `SELECT key, value FROM app_settings WHERE key IN ('royal_system_enabled', 'royal_cycle_days')`
  );
  const map = new Map(rows.map((row) => [row.key, row.value]));
  const enabled = map.get('royal_system_enabled');
  const days = Number(map.get('royal_cycle_days'));
  return {
    enabled: enabled === false ? false : true,
    cycleDays: Number.isFinite(days) && days > 0 ? Math.min(365, Math.round(days)) : 30,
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

/** Highest active level whose requirement the total reaches (never below 1). */
export function levelForTotal(total: number, levels: RoyalLevelRow[]): number {
  let reached = 1;
  for (const row of levels) {
    if (!row.is_active) continue;
    if (Number(row.required_diamonds) <= total) reached = Math.max(reached, Number(row.level));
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

/** A random unused 4-digit royal identity (1000-9999). */
async function pickRoyalId(c: PoolClient): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const candidate = String(1000 + Math.floor(Math.random() * 9000));
    const used = await c.query(
      `SELECT user_id AS id FROM user_royal_state WHERE royal_id = $1
       UNION ALL SELECT id FROM royal_id_requests WHERE royal_id = $1 AND status = 'pending'
       LIMIT 1`,
      [candidate]
    );
    if (!used.rowCount) return candidate;
  }
  throw new HttpError(409, 'No royal ID available right now', 'royal_id_exhausted');
}

async function assignRoyalId(userId: string, level: number): Promise<string> {
  return tx(async (c) => {
    const next = await pickRoyalId(c);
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
      `UPDATE user_royal_state SET royal_id = $2, updated_at = now() WHERE user_id = $1`,
      [userId, next]
    );
    return next;
  });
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
  const desired = levelForTotal(totals.total, levels);
  // Accounts already at 50 keep the top VIP even when nothing changed now.
  if (Math.max(state.level, desired) >= 50) await grantTopVip(userId);
  if (state.pinned || desired <= state.level) return state;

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

  const row = levels.find((item) => Number(item.level) === desired);
  await notify(
    userId,
    'royal_level',
    'مستوى ملكي جديد 👑',
    `وصلت إلى المستوى ${desired}${row?.name_ar ? ` — ${row.name_ar}` : ''} واستلمت امتيازاته`,
    { level: desired, nameAr: row?.name_ar ?? null, color: row?.color ?? null }
  );

  // Levels 40-49 carry a 4-digit royal identity, renewed at every promotion.
  if (desired >= 40 && desired < 50) {
    const royalId = await assignRoyalId(userId, desired);
    await notify(userId, 'royal_id', 'هوية ملكية جديدة 🎖', `هويتك الملكية الجديدة: ${royalId}`, {
      royalId,
    });
    const refreshed = await one<RoyalStateRow>('SELECT * FROM user_royal_state WHERE user_id = $1', [
      userId,
    ]);
    if (refreshed) return refreshed;
  }

  return { ...state, level: desired };
}

export interface RoyalStateView {
  enabled: boolean;
  level: number;
  pinned: boolean;
  royalId: string | null;
  current: ReturnType<typeof serializeRoyalLevel> | null;
  next: ReturnType<typeof serializeRoyalLevel> | null;
  /** Every active level, so the app can show all 50 with their own badge. */
  levels: ReturnType<typeof serializeRoyalLevel>[];
  totals: { recharge: number; consumption: number; total: number };
  progress: number;
  remaining: number;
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
  cycleDays: number;
}

export async function royalState(userId: string): Promise<RoyalStateView> {
  const { enabled, cycleDays } = await getRoyalSettings();
  const state = enabled ? await syncRoyalLevel(userId) : await ensureState(userId);
  const [levels, privileges, totals, history, pending, levelGiftRows] = await Promise.all([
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
  ]);

  const current = levels.find((row) => Number(row.level) === state.level) ?? levels[0] ?? null;
  const next = levels.find((row) => Number(row.level) === state.level + 1) ?? null;
  const base = Number(current?.required_diamonds ?? 0);
  const target = Number(next?.required_diamonds ?? 0);
  const progress = target > base ? Math.min(1, Math.max(0, (totals.total - base) / (target - base))) : 1;

  return {
    enabled,
    level: state.level,
    pinned: state.pinned,
    royalId: state.royal_id,
    current: current ? serializeRoyalLevel(current) : null,
    next: next ? serializeRoyalLevel(next) : null,
    levels: levels.filter((row) => row.is_active).map(serializeRoyalLevel),
    totals,
    progress,
    remaining: next ? Math.max(0, target - totals.total) : 0,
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
  }>(
    `SELECT s.user_id, s.level, s.royal_id, u.display_name, u.username, u.avatar_url,
            rl.title_ar, rl.color, rl.name_ar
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
  }>(
    `SELECT s.user_id, s.royal_id, u.display_name, u.avatar_url, rl.title_ar,
            (SELECT min(h.created_at) FROM royal_level_history h
              WHERE h.user_id = s.user_id AND h.level >= 50) AS reached_at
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
  }));
}

/**
 * The monthly cycle: one level down when the user did not recharge during the
 * cycle, level 50 and pinned accounts excepted. Never drops more than one level.
 */
export async function runRoyalCycle(): Promise<number> {
  const { enabled, cycleDays } = await getRoyalSettings();
  if (!enabled) return 0;
  const due = await q<{ user_id: string; level: number; cycle_start: string }>(
    `SELECT user_id, level, cycle_start FROM user_royal_state
      WHERE NOT pinned AND level < 50
        AND cycle_start + $1::int <= (now() AT TIME ZONE 'Asia/Baghdad')::date`,
    [cycleDays]
  );
  for (const row of due) {
    const paid = await one<{ total: string }>(
      `SELECT COALESCE(SUM(coins), 0)::text AS total FROM payment_orders
        WHERE user_id = $1 AND status = 'paid' AND paid_at >= $2::date`,
      [row.user_id, row.cycle_start]
    );
    const active = Number(paid?.total ?? 0) > 0;
    const nextLevel = active ? row.level : Math.max(1, row.level - 1);
    await tx(async (c) => {
      await c.query(
        `UPDATE user_royal_state
            SET level = $2, cycle_start = (now() AT TIME ZONE 'Asia/Baghdad')::date, updated_at = now()
          WHERE user_id = $1`,
        [row.user_id, nextLevel]
      );
      if (nextLevel !== row.level) {
        await c.query(
          `INSERT INTO royal_level_history (user_id, level, previous_level, source)
           VALUES ($1, $2, $3, 'monthly_decay')`,
          [row.user_id, nextLevel, row.level]
        );
      }
    });
    if (nextLevel !== row.level) {
      await notify(
        row.user_id,
        'royal_level',
        'دورة شهرية جديدة 📅',
        `لم تُسجّل شحناً خلال الدورة، لذلك انخفض مستواك الملكي إلى المستوى ${nextLevel}`,
        { level: nextLevel }
      );
    }
  }
  return due.length;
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
  if (level >= 40 && level < 50) await assignRoyalId(input.userId, level);
  if (level >= 50) await grantTopVip(input.userId);
  else await revokeTopVip(input.userId);
  await notify(input.userId, 'royal_level', 'تحديث المستوى الملكي 👑', `تم تعيين مستواك الملكي إلى ${level}`, {
    level,
  });
  return { ...state, level, pinned: Boolean(input.pinned) };
}

export async function adminRoyalOverview() {
  const [levels, privileges, requests, history, counts] = await Promise.all([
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
  };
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
  const taken = await one<{ id: string }>(
    `SELECT user_id AS id FROM user_royal_state WHERE royal_id = $1
     UNION ALL SELECT id FROM royal_id_requests WHERE royal_id = $1 AND status IN ('pending', 'approved')
     LIMIT 1`,
    [clean]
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
      'SELECT user_id AS id FROM user_royal_state WHERE royal_id = $1 AND user_id <> $2',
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
        `INSERT INTO royal_id_history (user_id, royal_id, level, status) VALUES ($1, $2, 50, 'active')`,
        [request.user_id, request.royal_id]
      );
      await c.query(
        `UPDATE user_royal_state SET royal_id = $2, updated_at = now() WHERE user_id = $1`,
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
    return { status: 'approved' as const };
  }

  await q(
    `UPDATE royal_id_requests SET status = 'rejected', admin_note = $2, reviewed_by = $3, reviewed_at = now()
      WHERE id = $1`,
    [request.id, input.adminNote ?? null, input.adminId]
  );
  await notify(
    request.user_id,
    'royal_id',
    'تم رفض طلب الهوية الملكية',
    input.adminNote ? String(input.adminNote) : 'يمكنك إرسال طلب جديد برقم آخر',
    { royalId: request.royal_id }
  );
  return { status: 'rejected' as const };
}

