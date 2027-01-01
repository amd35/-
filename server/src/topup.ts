import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { notify, notifyWith } from './notify';
import { HttpError } from './utils';
import { moveCoins } from './wallet';
import { agentFor, commissionRate, officialAgents, requireAgent } from './agents';

/**
 * ICE TOPUP — الشحن المرن بلا باقات ثابتة.
 *
 * A member asks for **any** diamond amount inside the admin's limits; the server
 * prices it from `topup_settings.price_per_1000_iqd`, so the client never sends a
 * price. The request goes to one official agency, the member attaches the payment
 * proof, and the agent either approves (the diamonds are credited through the
 * normal wallet ledger `moveCoins`) or rejects it.
 *
 * Safety rules, all server-side:
 *  - one live request per member (`topup_requests_one_active` partial unique index),
 *  - the credit is a single ledger row keyed by the request id
 *    (`transactions` unique on `(user_id, type, ref_id)`), so a retried approval can
 *    never credit twice — `moveCoins` returns `applied: false` and the transaction
 *    is rolled back,
 *  - only the request's own agency may resolve it, and a request the administration
 *    froze (`suspended`) cannot be approved by anyone,
 *  - every step is appended to `topup_events` (audit trail), and the agent's share
 *    is a recorded statistic (`commission_iqd`) — no agent can move a wallet
 *    outside this flow.
 */

export type TopupStatus =
  | 'pending'
  | 'reviewing'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'suspended';

export interface TopupSettings {
  enabled: boolean;
  minDiamonds: number;
  maxDiamonds: number;
  pricePer1000Iqd: number;
  commissionPercent: number;
  autoEnabled: boolean;
}

const MAX_DIAMONDS = 5_000_000;

export async function topupSettings(): Promise<TopupSettings> {
  const row = await one<{
    enabled: boolean;
    min_diamonds: number | string;
    max_diamonds: number | string;
    price_per_1000_iqd: number | string;
    commission_percent: number | string;
    auto_enabled: boolean;
  }>('SELECT * FROM topup_settings WHERE id = 1');
  if (!row) {
    return {
      enabled: true,
      minDiamonds: 100,
      maxDiamonds: 500_000,
      pricePer1000Iqd: 15_000,
      commissionPercent: 10,
      autoEnabled: false,
    };
  }
  return {
    enabled: Boolean(row.enabled),
    minDiamonds: Number(row.min_diamonds),
    maxDiamonds: Number(row.max_diamonds),
    pricePer1000Iqd: Number(row.price_per_1000_iqd),
    commissionPercent: Number(row.commission_percent),
    autoEnabled: Boolean(row.auto_enabled),
  };
}

export async function updateTopupSettings(patch: Record<string, unknown>): Promise<TopupSettings> {
  const current = await topupSettings();
  const int = (value: unknown, fallback: number, min: number, max: number): number => {
    const parsed = Math.trunc(Number(value));
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  };
  const next = {
    enabled: patch.enabled === undefined ? current.enabled : Boolean(patch.enabled),
    minDiamonds: int(patch.minDiamonds, current.minDiamonds, 1, MAX_DIAMONDS),
    maxDiamonds: int(patch.maxDiamonds, current.maxDiamonds, 1, MAX_DIAMONDS),
    pricePer1000Iqd: int(patch.pricePer1000Iqd, current.pricePer1000Iqd, 1, 100_000_000),
    commissionPercent: Math.min(
      90,
      Math.max(0, Number(patch.commissionPercent ?? current.commissionPercent) || 0)
    ),
    autoEnabled: patch.autoEnabled === undefined ? current.autoEnabled : Boolean(patch.autoEnabled),
  };
  if (next.maxDiamonds < next.minDiamonds) {
    throw new HttpError(400, 'الحد الأعلى يجب أن يكون أكبر من الحد الأدنى', 'invalid_limits');
  }
  await q(
    `UPDATE topup_settings
        SET enabled = $1, min_diamonds = $2, max_diamonds = $3, price_per_1000_iqd = $4,
            commission_percent = $5, auto_enabled = $6, updated_at = now()
      WHERE id = 1`,
    [
      next.enabled,
      next.minDiamonds,
      next.maxDiamonds,
      next.pricePer1000Iqd,
      next.commissionPercent,
      next.autoEnabled,
    ]
  );
  return next;
}

/** The amount the member asks for, validated against the live limits. */
export function parseDiamonds(value: unknown, settings: TopupSettings): number {
  const diamonds = Math.trunc(Number(value));
  if (!Number.isFinite(diamonds) || diamonds <= 0) {
    throw new HttpError(400, 'أدخل كمية جواهر صحيحة', 'invalid_diamonds');
  }
  if (diamonds < settings.minDiamonds) {
    throw new HttpError(400, `أقل كمية للشحن ${settings.minDiamonds} جوهرة`, 'below_min', {
      minDiamonds: settings.minDiamonds,
    });
  }
  if (diamonds > settings.maxDiamonds) {
    throw new HttpError(400, `أعلى كمية للشحن ${settings.maxDiamonds} جوهرة`, 'above_max', {
      maxDiamonds: settings.maxDiamonds,
    });
  }
  return diamonds;
}

/** Price in IQD — always computed here, never accepted from the client. */
export function priceFor(settings: TopupSettings, diamonds: number): number {
  return Math.max(1, Math.round((diamonds * settings.pricePer1000Iqd) / 1000));
}

export function quote(settings: TopupSettings, diamonds: number) {
  const amountIqd = priceFor(settings, diamonds);
  const commissionIqd = Math.round((amountIqd * settings.commissionPercent) / 100);
  return { diamonds, amountIqd, commissionIqd, agentShareIqd: amountIqd - commissionIqd };
}

/** Automated top-up needs a real, configured provider; nothing is simulated. */
export function autoTopupStatus(): { available: boolean; provider: string | null } {
  const provider = (process.env.TOPUP_AUTO_PROVIDER || '').trim();
  const key = (process.env.TOPUP_AUTO_KEY || '').trim();
  return { available: Boolean(provider && key), provider: provider || null };
}

/* ------------------------------------------------------------------ rows ---- */

interface TopupRow {
  id: string;
  user_id: string;
  agent_id: string;
  diamonds: number | string;
  amount_iqd: number | string;
  price_per_1000_iqd: number | string;
  commission_iqd: number | string;
  status: TopupStatus;
  user_note: string | null;
  contact: string | null;
  proof_url: string | null;
  proof_note: string | null;
  agent_note: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  user_username?: string;
  user_name?: string;
  user_avatar?: string | null;
  agent_username?: string;
  agent_name?: string;
  agent_avatar?: string | null;
}

const SELECT = `
  SELECT t.*, u.username AS user_username, u.display_name AS user_name, u.avatar_url AS user_avatar,
         a.username AS agent_username, a.display_name AS agent_name, a.avatar_url AS agent_avatar
    FROM topup_requests t
    JOIN users u ON u.id = t.user_id
    JOIN users a ON a.id = t.agent_id`;

export function serializeTopup(row: TopupRow) {
  return {
    id: row.id,
    diamonds: Number(row.diamonds),
    amountIqd: Number(row.amount_iqd),
    pricePer1000Iqd: Number(row.price_per_1000_iqd),
    commissionIqd: Number(row.commission_iqd),
    status: row.status,
    userNote: row.user_note,
    contact: row.contact,
    proofUrl: row.proof_url,
    proofNote: row.proof_note,
    agentNote: row.agent_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at,
    user: {
      id: row.user_id,
      username: row.user_username ?? null,
      displayName: row.user_name ?? null,
      avatarUrl: row.user_avatar ?? null,
    },
    agent: {
      id: row.agent_id,
      username: row.agent_username ?? null,
      displayName: row.agent_name ?? null,
      avatarUrl: row.agent_avatar ?? null,
    },
  };
}

async function logEvent(
  c: PoolClient,
  params: { requestId: string; actorId: string | null; actorKind: string; action: string; note?: string | null }
): Promise<void> {
  await c.query(
    `INSERT INTO topup_events (request_id, actor_id, actor_kind, action, note)
     VALUES ($1, $2, $3, $4, $5)`,
    [params.requestId, params.actorId, params.actorKind, params.action, params.note ?? null]
  );
}

/* ------------------------------------------------------------------ user ---- */

export async function createTopup(params: {
  userId: string;
  agentId: string;
  diamonds: unknown;
  note?: string | null;
  contact?: string | null;
}) {
  const settings = await topupSettings();
  if (!settings.enabled) {
    throw new HttpError(403, 'الشحن متوقف مؤقتاً — جرّب بعد قليل', 'topup_disabled');
  }
  const diamonds = parseDiamonds(params.diamonds, settings);
  const priced = quote(settings, diamonds);

  const agent = await agentFor(params.agentId);
  if (!agent || agent.status !== 'active') {
    throw new HttpError(404, 'هذا الوكيل غير متاح حالياً', 'agent_unavailable');
  }
  if (params.userId === params.agentId) {
    throw new HttpError(400, 'لا يمكنك طلب الشحن من نفسك', 'self_topup');
  }

  return tx(async (c) => {
    const active = await c.query(
      `SELECT id FROM topup_requests
        WHERE user_id = $1 AND status IN ('pending','reviewing') LIMIT 1`,
      [params.userId]
    );
    if (active.rowCount) {
      throw new HttpError(409, 'عندك طلب شحن مفتوح — أكمله أو ألغِه أولاً', 'request_pending', {
        requestId: active.rows[0].id,
      });
    }
    const { rows } = await c.query<{ id: string; created_at: string }>(
      `INSERT INTO topup_requests
         (user_id, agent_id, diamonds, amount_iqd, price_per_1000_iqd, commission_iqd, user_note, contact)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, created_at`,
      [
        params.userId,
        params.agentId,
        diamonds,
        priced.amountIqd,
        settings.pricePer1000Iqd,
        priced.commissionIqd,
        params.note ?? null,
        params.contact ?? null,
      ]
    );
    const id = rows[0].id;
    await logEvent(c, { requestId: id, actorId: params.userId, actorKind: 'user', action: 'created' });
    await notifyWith(
      c,
      params.agentId,
      'topup_request',
      'طلب ICE TOPUP جديد ❄️',
      `طلب شحن ${diamonds.toLocaleString('en-US')} جوهرة — ${priced.amountIqd.toLocaleString('en-US')} د.ع`,
      { requestId: id, userId: params.userId, diamonds, amountIqd: priced.amountIqd }
    );
    return { id, createdAt: rows[0].created_at, ...priced };
  });
}

export async function attachProof(params: {
  userId: string;
  requestId: string;
  url: string;
  note?: string | null;
}) {
  return tx(async (c) => {
    const { rows } = await c.query<TopupRow>(
      'SELECT * FROM topup_requests WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [params.requestId, params.userId]
    );
    const request = rows[0];
    if (!request) throw new HttpError(404, 'الطلب غير موجود', 'request_missing');
    if (!['pending', 'reviewing'].includes(request.status)) {
      throw new HttpError(409, 'هذا الطلب مغلق', 'request_handled');
    }
    await c.query(
      `UPDATE topup_requests
          SET proof_url = $2, proof_note = $3, status = 'reviewing', updated_at = now()
        WHERE id = $1`,
      [request.id, params.url, params.note ?? null]
    );
    await logEvent(c, {
      requestId: request.id,
      actorId: params.userId,
      actorKind: 'user',
      action: 'proof',
      note: params.note ?? null,
    });
    await notifyWith(
      c,
      request.agent_id,
      'topup_proof',
      'إثبات دفع وصل',
      'العميل أرسل إثبات الدفع — راجع الطلب الآن.',
      { requestId: request.id }
    );
    return { status: 'reviewing' as TopupStatus };
  });
}

export async function cancelTopup(userId: string, requestId: string) {
  return tx(async (c) => {
    const { rows } = await c.query<TopupRow>(
      'SELECT * FROM topup_requests WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [requestId, userId]
    );
    const request = rows[0];
    if (!request) throw new HttpError(404, 'الطلب غير موجود', 'request_missing');
    if (!['pending', 'reviewing'].includes(request.status)) {
      throw new HttpError(409, 'هذا الطلب مغلق', 'request_handled');
    }
    await c.query(
      `UPDATE topup_requests SET status = 'cancelled', resolved_at = now(), updated_at = now()
        WHERE id = $1`,
      [request.id]
    );
    await logEvent(c, { requestId: request.id, actorId: userId, actorKind: 'user', action: 'cancelled' });
    await notifyWith(
      c,
      request.agent_id,
      'topup_cancelled',
      'أُلغي طلب شحن',
      'ألغى العميل طلب الشحن.',
      { requestId: request.id }
    );
    return { status: 'cancelled' as TopupStatus };
  });
}

export async function myTopups(userId: string, limit = 40) {
  const rows = await q<TopupRow>(
    `${SELECT} WHERE t.user_id = $1 ORDER BY t.created_at DESC LIMIT $2`,
    [userId, Math.min(100, Math.max(1, limit))]
  );
  return rows.map(serializeTopup);
}

/* ----------------------------------------------------------------- agent ---- */

export async function approveTopup(params: {
  agentId: string;
  requestId: string;
  agentNote?: string | null;
}) {
  await requireAgent(params.agentId);
  return tx(async (c) => {
    const { rows } = await c.query<TopupRow>(
      'SELECT * FROM topup_requests WHERE id = $1 FOR UPDATE',
      [params.requestId]
    );
    const request = rows[0];
    if (!request || request.agent_id !== params.agentId) {
      throw new HttpError(404, 'الطلب غير موجود', 'request_missing');
    }
    if (request.status === 'suspended') {
      throw new HttpError(409, 'الطلب موقوف من الإدارة', 'request_suspended');
    }
    if (!['pending', 'reviewing'].includes(request.status)) {
      throw new HttpError(409, 'هذا الطلب مُنفّذ أو مغلق', 'request_handled');
    }

    const diamonds = Number(request.diamonds);
    const credited = await moveCoins(c, {
      userId: request.user_id,
      amount: diamonds,
      type: 'topup',
      refType: 'topup_request',
      refId: request.id,
      meta: {
        agentId: params.agentId,
        diamonds,
        amountIqd: Number(request.amount_iqd),
        source: 'ice_topup',
      },
    });
    if (!credited.applied) {
      throw new HttpError(409, 'تم شحن هذا الطلب مسبقاً', 'already_credited');
    }

    await c.query(
      `UPDATE topup_requests
          SET status = 'approved', agent_note = $2, resolved_at = now(), updated_at = now()
        WHERE id = $1`,
      [request.id, params.agentNote ?? null]
    );
    await logEvent(c, {
      requestId: request.id,
      actorId: params.agentId,
      actorKind: 'agent',
      action: 'approved',
      note: params.agentNote ?? null,
    });
    await notifyWith(
      c,
      request.user_id,
      'topup_approved',
      'تم شحن جواهرك ❄️💎',
      `وصلت ${diamonds.toLocaleString('en-US')} جوهرة إلى محفظتك — رصيدك الآن ${credited.balanceAfter.toLocaleString('en-US')}.`,
      { requestId: request.id, diamonds, balanceAfter: credited.balanceAfter }
    );
    return {
      status: 'approved' as TopupStatus,
      diamonds,
      balanceAfter: credited.balanceAfter,
    };
  });
}

export async function rejectTopup(params: {
  agentId: string;
  requestId: string;
  agentNote?: string | null;
}) {
  await requireAgent(params.agentId);
  return tx(async (c) => {
    const { rows } = await c.query<TopupRow>(
      'SELECT * FROM topup_requests WHERE id = $1 FOR UPDATE',
      [params.requestId]
    );
    const request = rows[0];
    if (!request || request.agent_id !== params.agentId) {
      throw new HttpError(404, 'الطلب غير موجود', 'request_missing');
    }
    if (!['pending', 'reviewing'].includes(request.status)) {
      throw new HttpError(409, 'هذا الطلب مغلق', 'request_handled');
    }
    await c.query(
      `UPDATE topup_requests
          SET status = 'rejected', agent_note = $2, resolved_at = now(), updated_at = now()
        WHERE id = $1`,
      [request.id, params.agentNote ?? null]
    );
    await logEvent(c, {
      requestId: request.id,
      actorId: params.agentId,
      actorKind: 'agent',
      action: 'rejected',
      note: params.agentNote ?? null,
    });
    await notifyWith(
      c,
      request.user_id,
      'topup_rejected',
      'لم يُقبل طلب الشحن',
      params.agentNote || 'راجع الوكيل ويمكنك إرسال طلب جديد.',
      { requestId: request.id }
    );
    return { status: 'rejected' as TopupStatus };
  });
}

export async function agentTopupPanel(agentId: string) {
  const agent = await requireAgent(agentId);
  const queue = await q<TopupRow>(
    `${SELECT} WHERE t.agent_id = $1 AND t.status IN ('pending','reviewing') ORDER BY t.created_at ASC LIMIT 60`,
    [agentId]
  );
  const recent = await q<TopupRow>(
    `${SELECT} WHERE t.agent_id = $1 ORDER BY t.created_at DESC LIMIT 40`,
    [agentId]
  );
  const stats = await one<{
    total: number | string;
    approved: number | string;
    pending: number | string;
    diamonds: number | string;
    iqd: number | string;
    commission: number | string;
  }>(
    `SELECT count(*) AS total,
            count(*) FILTER (WHERE status = 'approved') AS approved,
            count(*) FILTER (WHERE status IN ('pending','reviewing')) AS pending,
            COALESCE(sum(diamonds) FILTER (WHERE status = 'approved'), 0) AS diamonds,
            COALESCE(sum(amount_iqd) FILTER (WHERE status = 'approved'), 0) AS iqd,
            COALESCE(sum(commission_iqd) FILTER (WHERE status = 'approved'), 0) AS commission
       FROM topup_requests WHERE agent_id = $1`,
    [agentId]
  );
  const rate = commissionRate(agent);
  return {
    status: agent.status,
    commissionPercent: rate,
    queue: queue.map(serializeTopup),
    recent: recent.map(serializeTopup),
    stats: {
      total: Number(stats?.total ?? 0),
      approved: Number(stats?.approved ?? 0),
      pending: Number(stats?.pending ?? 0),
      diamonds: Number(stats?.diamonds ?? 0),
      iqd: Number(stats?.iqd ?? 0),
      commission: Number(stats?.commission ?? 0),
      agentShare: Number(stats?.iqd ?? 0) - Number(stats?.commission ?? 0),
    },
  };
}

/* ----------------------------------------------------------------- admin ---- */

export async function adminTopupOverview(limit = 80) {
  const settings = await topupSettings();
  const rows = await q<TopupRow>(
    `${SELECT} ORDER BY t.created_at DESC LIMIT $1`,
    [Math.min(300, Math.max(1, limit))]
  );
  const agents = await q<{
    agent_id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
    status: string;
    commission_percent: number | string;
    requests: number | string;
    approved: number | string;
    diamonds: number | string;
    iqd: number | string;
    commission: number | string;
  }>(
    `SELECT a.user_id AS agent_id, u.username, u.display_name, u.avatar_url,
            a.status, a.commission_percent,
            count(t.id) AS requests,
            count(t.id) FILTER (WHERE t.status = 'approved') AS approved,
            COALESCE(sum(t.diamonds) FILTER (WHERE t.status = 'approved'), 0) AS diamonds,
            COALESCE(sum(t.amount_iqd) FILTER (WHERE t.status = 'approved'), 0) AS iqd,
            COALESCE(sum(t.commission_iqd) FILTER (WHERE t.status = 'approved'), 0) AS commission
       FROM agents a
       JOIN users u ON u.id = a.user_id
       LEFT JOIN topup_requests t ON t.agent_id = a.user_id
      GROUP BY a.user_id, u.username, u.display_name, u.avatar_url, a.status, a.commission_percent
      ORDER BY approved DESC, requests DESC
      LIMIT 100`
  );
  const totals = await one<{
    pending: number | string;
    approved: number | string;
    suspended: number | string;
    diamonds: number | string;
    iqd: number | string;
  }>(
    `SELECT count(*) FILTER (WHERE status IN ('pending','reviewing')) AS pending,
            count(*) FILTER (WHERE status = 'approved') AS approved,
            count(*) FILTER (WHERE status = 'suspended') AS suspended,
            COALESCE(sum(diamonds) FILTER (WHERE status = 'approved'), 0) AS diamonds,
            COALESCE(sum(amount_iqd) FILTER (WHERE status = 'approved'), 0) AS iqd
       FROM topup_requests`
  );
  return {
    settings,
    auto: autoTopupStatus(),
    requests: rows.map(serializeTopup),
    agents: agents.map((row) => ({
      id: row.agent_id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
      status: row.status,
      commissionPercent: Number(row.commission_percent),
      requests: Number(row.requests),
      approved: Number(row.approved),
      diamonds: Number(row.diamonds),
      iqd: Number(row.iqd),
      commission: Number(row.commission),
    })),
    totals: {
      pending: Number(totals?.pending ?? 0),
      approved: Number(totals?.approved ?? 0),
      suspended: Number(totals?.suspended ?? 0),
      diamonds: Number(totals?.diamonds ?? 0),
      iqd: Number(totals?.iqd ?? 0),
    },
  };
}

/** إيقاف عملية مشبوهة: the request is frozen and no agency can approve it. */
export async function suspendTopup(params: {
  requestId: string;
  actorId: string | null;
  note?: string | null;
}) {
  return tx(async (c) => {
    const { rows } = await c.query<TopupRow>(
      'SELECT * FROM topup_requests WHERE id = $1 FOR UPDATE',
      [params.requestId]
    );
    const request = rows[0];
    if (!request) throw new HttpError(404, 'الطلب غير موجود', 'request_missing');
    if (request.status === 'approved') {
      throw new HttpError(409, 'الطلب مُنفّذ — استخدم مراجعة العمليات', 'request_handled');
    }
    await c.query(
      `UPDATE topup_requests SET status = 'suspended', agent_note = $2, updated_at = now()
        WHERE id = $1`,
      [request.id, params.note ?? null]
    );
    await logEvent(c, {
      requestId: request.id,
      actorId: params.actorId,
      actorKind: 'admin',
      action: 'suspended',
      note: params.note ?? null,
    });
    await notifyWith(
      c,
      request.user_id,
      'topup_suspended',
      'طلب الشحن قيد المراجعة',
      'طلبك موقوف للمراجعة من الإدارة — سنبلغك بالنتيجة.',
      { requestId: request.id }
    );
    await notifyWith(
      c,
      request.agent_id,
      'topup_suspended',
      'إيقاف طلب شحن',
      'أوقفت الإدارة طلب شحن — لا تُنفّذه حتى تُرفع المراجعة.',
      { requestId: request.id }
    );
    return { status: 'suspended' as TopupStatus };
  });
}

export async function releaseTopup(params: {
  requestId: string;
  actorId: string | null;
  note?: string | null;
}) {
  return tx(async (c) => {
    const { rows } = await c.query<TopupRow>(
      'SELECT * FROM topup_requests WHERE id = $1 FOR UPDATE',
      [params.requestId]
    );
    const request = rows[0];
    if (!request) throw new HttpError(404, 'الطلب غير موجود', 'request_missing');
    if (request.status !== 'suspended') {
      throw new HttpError(409, 'الطلب غير موقوف', 'not_suspended');
    }
    await c.query(
      `UPDATE topup_requests SET status = $2, updated_at = now() WHERE id = $1`,
      [request.id, request.proof_url ? 'reviewing' : 'pending']
    );
    await logEvent(c, {
      requestId: request.id,
      actorId: params.actorId,
      actorKind: 'admin',
      action: 'released',
      note: params.note ?? null,
    });
    return { status: request.proof_url ? 'reviewing' : 'pending' };
  });
}

/** The agencies a member can pick from (live ones only) plus the current price. */
export async function topupDesk() {
  const settings = await topupSettings();
  const agents = await officialAgents();
  return {
    settings,
    auto: autoTopupStatus(),
    agents: agents.map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
      since: row.since,
    })),
    examples: [settings.minDiamonds, 1000, 5000, 10_000, 50_000]
      .filter((value, index, all) => value <= settings.maxDiamonds && all.indexOf(value) === index)
      .map((diamonds) => quote(settings, diamonds)),
  };
}
