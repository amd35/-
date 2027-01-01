import { one, q, tx } from './db';
import { notify, notifyWith } from './notify';
import { HttpError } from './utils';
import { requireAgent } from './agents';
import { isOnline } from './realtime';

/**
 * «الوكلاء المعتمدون من يلا فون» — the public directory, the blue verification
 * badge, the agency's own contact details and the member ratings.
 *
 * What is public is exactly what the reference card shows: picture, name, account
 * ID, the badge, the contact handles, availability and a **real** rating. Nothing
 * financial ever leaves this file — an agency's stock, purchases and invoices are
 * private to that agency and the administration.
 */

export interface PublicAgentRow {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  whatsapp: string | null;
  telegram: string | null;
  verified: boolean;
  available: boolean;
  since: string;
  rating_avg: string | number | null;
  rating_count: string | number;
}

const PUBLIC_SELECT = `
  SELECT u.id, u.username, u.display_name, u.avatar_url, a.bio, a.whatsapp, a.telegram,
         a.verified, a.available, a.created_at AS since,
         (SELECT round(avg(r.stars)::numeric, 1) FROM agent_ratings r WHERE r.agent_id = u.id) AS rating_avg,
         (SELECT count(*) FROM agent_ratings r WHERE r.agent_id = u.id) AS rating_count
    FROM agents a JOIN users u ON u.id = a.user_id
   WHERE a.status = 'active' AND a.listed = true`;

export function serializePublicAgent(row: PublicAgentRow) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    whatsapp: row.whatsapp,
    telegram: row.telegram,
    verified: Boolean(row.verified),
    available: Boolean(row.available),
    online: isOnline(row.id),
    since: row.since,
    rating: {
      average: row.rating_avg === null ? null : Number(row.rating_avg),
      count: Number(row.rating_count),
    },
  };
}

export async function publicAgents(params: {
  q?: string;
  onlyAvailable?: boolean;
  onlyVerified?: boolean;
  sort?: 'rating' | 'name' | 'recent';
  includeUnavailable?: boolean;
}) {
  const clauses: string[] = [];
  const values: unknown[] = [];
  const search = (params.q || '').trim();
  if (search) {
    values.push(`%${search}%`);
    clauses.push(`(u.display_name ILIKE $${values.length} OR u.username ILIKE $${values.length})`);
  }
  if (params.onlyAvailable) clauses.push('a.available = true');
  if (params.onlyVerified) clauses.push('a.verified = true');
  const where = clauses.length ? ` AND ${clauses.join(' AND ')}` : '';
  const order =
    params.sort === 'name'
      ? 'u.display_name ASC'
      : params.sort === 'recent'
        ? 'a.created_at DESC'
        : 'rating_avg DESC NULLS LAST, rating_count DESC, u.display_name ASC';
  const rows = await q<PublicAgentRow>(`${PUBLIC_SELECT}${where} ORDER BY ${order} LIMIT 100`, values);
  return rows.map(serializePublicAgent);
}

export async function publicAgent(agentId: string) {
  const row = await one<PublicAgentRow>(`${PUBLIC_SELECT} AND u.id = $1`, [agentId]);
  if (!row) throw new HttpError(404, 'الوكيل غير موجود', 'agent_missing');
  return serializePublicAgent(row);
}

/** The agency's own contact settings — the only fields it may edit about itself. */
export async function updateAgentProfile(
  agentId: string,
  patch: { whatsapp?: unknown; telegram?: unknown; bio?: unknown; available?: unknown }
) {
  await requireAgent(agentId);
  const clean = (value: unknown, max: number): string | null => {
    const text = String(value ?? '').trim();
    return text ? text.slice(0, max) : null;
  };
  const whatsapp = patch.whatsapp === undefined ? undefined : clean(patch.whatsapp, 32);
  const telegram = patch.telegram === undefined ? undefined : clean(patch.telegram, 64);
  const bio = patch.bio === undefined ? undefined : clean(patch.bio, 240);
  const available = patch.available === undefined ? undefined : Boolean(patch.available);
  await q(
    `UPDATE agents
        SET whatsapp = COALESCE($2, whatsapp),
            telegram = COALESCE($3, telegram),
            bio = COALESCE($4, bio),
            available = COALESCE($5, available),
            updated_at = now()
      WHERE user_id = $1`,
    [agentId, whatsapp ?? null, telegram ?? null, bio ?? null, available ?? null]
  );
  return publicAgent(agentId);
}

/* ------------------------------------------------------------ verification --- */

/** التوثيق الأزرق: the administration only — an agency can never verify itself. */
export async function setAgentVerified(params: {
  agentId: string;
  verified: boolean;
  actor: string;
}) {
  const agent = await requireAgent(params.agentId);
  if (!agent) throw new HttpError(404, 'الوكيل غير موجود', 'agent_missing');
  await q(
    `UPDATE agents
        SET verified = $2, verified_at = CASE WHEN $2 THEN now() ELSE NULL END,
            verified_by = CASE WHEN $2 THEN $3 ELSE NULL END, updated_at = now()
      WHERE user_id = $1`,
    [params.agentId, params.verified, params.actor]
  );
  await notify(
    params.agentId,
    'agent_verified',
    params.verified ? 'تم توثيق وكالتك ✅' : 'أُلغي توثيق وكالتك',
    params.verified
      ? 'صارت علامة التوثيق الزرقاء ظاهرة بجانب اسمك في قائمة الوكلاء المعتمدين.'
      : 'أُزيلت علامة التوثيق من بطاقتك العامة.',
    { verified: params.verified }
  );
  return publicAgent(params.agentId);
}

export async function setAgentListed(agentId: string, listed: boolean) {
  await requireAgent(agentId);
  await q('UPDATE agents SET listed = $2, updated_at = now() WHERE user_id = $1', [agentId, listed]);
  return { listed };
}

/* ----------------------------------------------------------------- ratings --- */

export async function rateTopup(params: {
  userId: string;
  requestId: string;
  stars: unknown;
  comment?: unknown;
}) {
  const stars = Math.trunc(Number(params.stars));
  if (!Number.isFinite(stars) || stars < 1 || stars > 5) {
    throw new HttpError(400, 'اختر تقييماً من 1 إلى 5', 'invalid_stars');
  }
  const comment = params.comment ? String(params.comment).trim().slice(0, 300) : null;
  return tx(async (c) => {
    const { rows } = await c.query<{
      id: string;
      user_id: string;
      agent_id: string;
      status: string;
    }>('SELECT id, user_id, agent_id, status FROM topup_requests WHERE id = $1', [params.requestId]);
    const request = rows[0];
    if (!request || request.user_id !== params.userId) {
      throw new HttpError(404, 'الطلب غير موجود', 'request_missing');
    }
    if (request.status !== 'approved') {
      throw new HttpError(403, 'التقييم بعد اكتمال الشحن فقط', 'topup_not_completed');
    }
    const inserted = await c.query(
      `INSERT INTO agent_ratings (agent_id, user_id, topup_id, stars, comment)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (topup_id) DO NOTHING
       RETURNING id`,
      [request.agent_id, params.userId, request.id, stars, comment]
    );
    if (!inserted.rowCount) {
      throw new HttpError(409, 'قيّمت هذه العملية مسبقاً', 'already_rated');
    }
    await notifyWith(
      c,
      request.agent_id,
      'agent_rating',
      'تقييم جديد لوكالتك ⭐',
      `وصلك تقييم ${stars}/5${comment ? ` — «${comment}»` : ''}.`,
      { requestId: request.id, stars }
    );
    return { stars, comment };
  });
}

export async function agentRatings(agentId: string, limit = 20) {
  const rows = await q<{
    id: string;
    stars: number;
    comment: string | null;
    created_at: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
  }>(
    `SELECT r.id, r.stars, r.comment, r.created_at,
            u.username, u.display_name, u.avatar_url
       FROM agent_ratings r JOIN users u ON u.id = r.user_id
      WHERE r.agent_id = $1 ORDER BY r.created_at DESC LIMIT $2`,
    [agentId, Math.min(100, Math.max(1, limit))]
  );
  return rows.map((row) => ({
    id: row.id,
    stars: Number(row.stars),
    comment: row.comment,
    createdAt: row.created_at,
    user: { username: row.username, displayName: row.display_name, avatarUrl: row.avatar_url },
  }));
}

/* ----------------------------------------------------------------- reports --- */

export async function reportAgent(params: {
  userId: string;
  agentId: string;
  requestId?: string | null;
  reason: string;
}) {
  const reason = String(params.reason || '').trim();
  if (reason.length < 4) throw new HttpError(400, 'اكتب سبب البلاغ', 'invalid_reason');
  const agent = await publicAgent(params.agentId);
  await q(
    `INSERT INTO agent_reports (agent_id, user_id, topup_id, reason)
     VALUES ($1, $2, $3, $4)`,
    [params.agentId, params.userId, params.requestId ?? null, reason.slice(0, 500)]
  );
  return { ok: true, agentId: agent.id };
}

export async function adminRatings(limit = 60) {
  const rows = await q<{
    id: string;
    stars: number;
    comment: string | null;
    created_at: string;
    agent_name: string | null;
    agent_username: string;
    user_name: string | null;
    user_username: string;
  }>(
    `SELECT r.id, r.stars, r.comment, r.created_at,
            a.display_name AS agent_name, a.username AS agent_username,
            u.display_name AS user_name, u.username AS user_username
       FROM agent_ratings r
       JOIN users a ON a.id = r.agent_id
       JOIN users u ON u.id = r.user_id
      ORDER BY r.created_at DESC LIMIT $1`,
    [Math.min(200, Math.max(1, limit))]
  );
  return rows.map((row) => ({
    id: row.id,
    stars: Number(row.stars),
    comment: row.comment,
    createdAt: row.created_at,
    agent: { username: row.agent_username, displayName: row.agent_name },
    user: { username: row.user_username, displayName: row.user_name },
  }));
}

export async function adminReports(limit = 60) {
  const rows = await q<{
    id: string;
    reason: string;
    status: string;
    admin_note: string | null;
    created_at: string;
    resolved_at: string | null;
    agent_name: string | null;
    agent_username: string;
    user_name: string | null;
    user_username: string;
  }>(
    `SELECT r.id, r.reason, r.status, r.admin_note, r.created_at, r.resolved_at,
            a.display_name AS agent_name, a.username AS agent_username,
            u.display_name AS user_name, u.username AS user_username
       FROM agent_reports r
       JOIN users a ON a.id = r.agent_id
       JOIN users u ON u.id = r.user_id
      ORDER BY (r.status = 'open') DESC, r.created_at DESC LIMIT $1`,
    [Math.min(200, Math.max(1, limit))]
  );
  return rows.map((row) => ({
    id: row.id,
    reason: row.reason,
    status: row.status,
    adminNote: row.admin_note,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
    agent: { username: row.agent_username, displayName: row.agent_name },
    user: { username: row.user_username, displayName: row.user_name },
  }));
}

export async function resolveReport(params: {
  reportId: string;
  status: 'resolved' | 'dismissed';
  note?: string | null;
}) {
  const updated = await one<{ id: string }>(
    `UPDATE agent_reports
        SET status = $2, admin_note = $3, resolved_at = now()
      WHERE id = $1 AND status = 'open'
      RETURNING id`,
    [params.reportId, params.status, params.note ?? null]
  );
  if (!updated) throw new HttpError(409, 'البلاغ مُعالج مسبقاً', 'report_handled');
  return { status: params.status };
}
