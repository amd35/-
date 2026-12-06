import crypto from 'node:crypto';
import { Router } from 'express';
import { one, q } from '../db';
import { requireAdmin } from '../auth';
import { PERSONA_COLUMNS, toPersona, type PersonaRow } from '../aiPersonas';
import { engineStatus, generateReply, updateMemory } from '../companions/engine';
import {
  getBudgetStatus,
  getCompanionSettings,
  updateCompanionSettings,
} from '../companions/settings';
import { HttpError, asyncHandler, intParam } from '../utils';
import { imageUpload } from './uploads';

/**
 * Admin control of the 2,500-companion system: settings (hourly ceiling, quiet
 * hours, budgets, model), the licensed photographs, banning a companion,
 * quality/error monitoring and a live test of the engine.
 */
const router = Router();
router.use(requireAdmin());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function personaUuid(raw: unknown): string {
  const id = String(raw || '');
  if (!UUID.test(id)) throw new HttpError(404, 'Persona not found', 'persona_not_found');
  return id;
}

router.get(
  '/ai-companions/overview',
  asyncHandler(async (_req, res) => {
    const settings = await getCompanionSettings(true);
    const [stats, engine, budget, hourly, top] = await Promise.all([
      one<Record<string, number>>(
        `SELECT
           (SELECT count(*)::int FROM ai_personas) AS total,
           (SELECT count(*)::int FROM ai_personas WHERE is_active) AS active,
           (SELECT count(*)::int FROM ai_personas WHERE is_banned) AS banned,
           (SELECT count(*)::int FROM ai_personas WHERE avatar_url IS NOT NULL) AS with_photo,
           (SELECT count(*)::int FROM ai_personas WHERE avatar_url IS NULL) AS pending_photo,
           (SELECT count(DISTINCT user_id)::int FROM ai_conversations) AS members,
           (SELECT count(*)::int FROM ai_conversations) AS conversations,
           (SELECT count(*)::int FROM ai_messages) AS messages,
           (SELECT count(*)::int FROM ai_messages
             WHERE role = 'persona' AND created_at > now() - interval '24 hours') AS persona_messages_24h,
           (SELECT count(*)::int FROM ai_messages
             WHERE role = 'user' AND created_at > now() - interval '24 hours') AS user_messages_24h,
           (SELECT count(*)::int FROM ai_companion_subscriptions WHERE enabled) AS subscribers,
           (SELECT count(*)::int FROM ai_message_outbox WHERE status = 'pending') AS pending_outbox,
           (SELECT count(*)::int FROM ai_events
             WHERE created_at > now() - interval '24 hours') AS events_24h`
      ),
      engineStatus(settings),
      getBudgetStatus(settings),
      q<{ hour: string; persona: number; member: number }>(
        `SELECT date_trunc('hour', created_at) AS hour,
                count(*) FILTER (WHERE role = 'persona')::int AS persona,
                count(*) FILTER (WHERE role = 'user')::int AS member
           FROM ai_messages
          WHERE created_at > now() - interval '12 hours'
          GROUP BY 1 ORDER BY 1`
      ),
      q<{ id: string; name: string; messages_sent: number }>(
        'SELECT id, name, messages_sent FROM ai_personas ORDER BY messages_sent DESC LIMIT 8'
      ),
    ]);
    res.json({
      stats: {
        total: Number(stats?.total ?? 0),
        active: Number(stats?.active ?? 0),
        banned: Number(stats?.banned ?? 0),
        withPhoto: Number(stats?.with_photo ?? 0),
        pendingPhoto: Number(stats?.pending_photo ?? 0),
        members: Number(stats?.members ?? 0),
        conversations: Number(stats?.conversations ?? 0),
        messages: Number(stats?.messages ?? 0),
        personaMessages24h: Number(stats?.persona_messages_24h ?? 0),
        userMessages24h: Number(stats?.user_messages_24h ?? 0),
        subscribers: Number(stats?.subscribers ?? 0),
        pendingOutbox: Number(stats?.pending_outbox ?? 0),
        events24h: Number(stats?.events_24h ?? 0),
      },
      engine,
      budget,
      settings,
      hourly: hourly.map((row) => ({
        hour: row.hour,
        persona: Number(row.persona),
        member: Number(row.member),
      })),
      top: top.map((row) => ({
        id: row.id,
        name: row.name,
        messagesSent: Number(row.messages_sent),
      })),
    });
  })
);

router.get(
  '/ai-companions/settings',
  asyncHandler(async (_req, res) => {
    res.json({ settings: await getCompanionSettings(true) });
  })
);

router.patch(
  '/ai-companions/settings',
  asyncHandler(async (req, res) => {
    const settings = await updateCompanionSettings(req.body);
    if (!settings.enabled || !settings.autoMessagesEnabled) {
      await q(
        `UPDATE ai_message_outbox SET status = 'skipped', error = 'auto_messages_off'
          WHERE status = 'pending'`
      );
    }
    res.json({ settings });
  })
);

router.get(
  '/ai-companions/events',
  asyncHandler(async (req, res) => {
    const kind = String(req.query.kind || '').trim();
    const limit = intParam(req.query.limit, 60, 1, 200);
    const params: unknown[] = [];
    let where = 'WHERE true';
    if (kind) {
      params.push(kind);
      where += ` AND e.kind = $${params.length}`;
    }
    params.push(limit);
    const rows = await q<{
      id: string;
      kind: string;
      detail: string | null;
      created_at: string;
      persona_name: string | null;
      user_name: string | null;
    }>(
      `SELECT e.id, e.kind, e.detail, e.created_at,
              p.name AS persona_name, u.display_name AS user_name
         FROM ai_events e
         LEFT JOIN ai_personas p ON p.id = e.persona_id
         LEFT JOIN users u ON u.id = e.user_id
       ${where}
       ORDER BY e.created_at DESC
       LIMIT $${params.length}`,
      params
    );
    res.json({
      events: rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        detail: row.detail,
        createdAt: row.created_at,
        personaName: row.persona_name,
        userName: row.user_name,
      })),
    });
  })
);

/** Runs one message through the real engine without storing it (quality check). */
router.post(
  '/ai-companions/test',
  asyncHandler(async (req, res) => {
    const id = personaUuid(req.body?.personaId);
    const text = String(req.body?.text || '').trim().slice(0, 500);
    if (!text) throw new HttpError(400, 'اكتب رسالة للاختبار', 'empty_message');
    const row = await one<PersonaRow>(`SELECT ${PERSONA_COLUMNS} FROM ai_personas WHERE id = $1`, [id]);
    if (!row) throw new HttpError(404, 'Persona not found', 'persona_not_found');
    const persona = toPersona(row);
    const memory = updateMemory({}, text);
    const startedAt = Date.now();
    const reply = await generateReply({
      persona,
      conversationId: crypto.randomUUID(),
      userId: '00000000-0000-0000-0000-000000000000',
      userText: text,
      history: [{ role: 'user', body: text }],
      memory,
      userProfile: { displayName: 'مستخدم تجريبي', age: null, city: null },
    });
    res.json({
      persona: { id: persona.id, name: persona.name, tone: persona.tone },
      reply,
      latencyMs: Date.now() - startedAt,
      memory,
    });
  })
);

/** Attaches an already-hosted licensed photograph to a companion. */
router.patch(
  '/ai-personas/:id/photo',
  asyncHandler(async (req, res) => {
    const id = personaUuid(req.params.id);
    const exists = await one<{ id: string }>('SELECT id FROM ai_personas WHERE id = $1', [id]);
    if (!exists) throw new HttpError(404, 'Persona not found', 'persona_not_found');
    const avatarUrl = String(req.body?.avatarUrl || '').trim();
    if (!avatarUrl) {
      await q(
        `UPDATE ai_personas
            SET avatar_url = NULL, photo_status = 'pending', photo_license = NULL, photo_credit = NULL
          WHERE id = $1`,
        [id]
      );
      res.json({ photoStatus: 'pending', avatarUrl: null });
      return;
    }
    if (!/^(https?:\/\/|\/uploads\/)/i.test(avatarUrl)) {
      throw new HttpError(400, 'رابط الصورة غير مدعوم', 'invalid_photo_url');
    }
    const license = String(req.body?.license || '').trim().slice(0, 300);
    if (!license) {
      throw new HttpError(400, 'أدخل مرجع الترخيص وموافقة صاحب الصورة', 'license_required');
    }
    try {
      await q(
        `UPDATE ai_personas
            SET avatar_url = $2, photo_status = 'licensed', photo_license = $3, photo_credit = $4
          WHERE id = $1`,
        [id, avatarUrl, license, String(req.body?.credit || '').trim().slice(0, 200) || null]
      );
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new HttpError(409, 'هذه الصورة مستخدمة لشخصية أخرى', 'photo_in_use');
      }
      throw error;
    }
    res.json({ photoStatus: 'licensed', avatarUrl });
  })
);

/** Uploads the licensed photograph itself, then attaches it. */
router.post(
  '/ai-personas/:id/photo-upload',
  imageUpload.single('file'),
  asyncHandler(async (req, res) => {
    const id = personaUuid(req.params.id);
    const exists = await one<{ id: string }>('SELECT id FROM ai_personas WHERE id = $1', [id]);
    if (!exists) throw new HttpError(404, 'Persona not found', 'persona_not_found');
    if (!req.file) throw new HttpError(400, 'اختر صورة', 'missing_file');
    const license = String(req.body?.license || '').trim().slice(0, 300);
    if (!license) {
      throw new HttpError(400, 'أدخل مرجع الترخيص وموافقة صاحب الصورة', 'license_required');
    }
    const avatarUrl = `/uploads/${req.file.filename}`;
    try {
      await q(
        `UPDATE ai_personas
            SET avatar_url = $2, photo_status = 'licensed', photo_license = $3, photo_credit = $4
          WHERE id = $1`,
        [id, avatarUrl, license, String(req.body?.credit || '').trim().slice(0, 200) || null]
      );
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new HttpError(409, 'هذه الصورة مستخدمة لشخصية أخرى', 'photo_in_use');
      }
      throw error;
    }
    res.status(201).json({ photoStatus: 'licensed', avatarUrl });
  })
);

router.post(
  '/ai-personas/:id/ban',
  asyncHandler(async (req, res) => {
    const id = personaUuid(req.params.id);
    const banned = req.body?.banned !== false;
    const reason = String(req.body?.reason || '').trim().slice(0, 300) || null;
    const rows = await q<{ id: string }>(
      'UPDATE ai_personas SET is_banned = $2, ban_reason = $3 WHERE id = $1 RETURNING id',
      [id, banned, banned ? reason : null]
    );
    if (!rows.length) throw new HttpError(404, 'Persona not found', 'persona_not_found');
    if (banned) {
      await q(
        `UPDATE ai_message_outbox SET status = 'skipped', error = 'persona_banned'
          WHERE persona_id = $1 AND status = 'pending'`,
        [id]
      );
    }
    res.json({ banned });
  })
);

router.delete(
  '/ai-personas/:id',
  asyncHandler(async (req, res) => {
    const id = personaUuid(req.params.id);
    const rows = await q<{ id: string }>('DELETE FROM ai_personas WHERE id = $1 RETURNING id', [id]);
    if (!rows.length) throw new HttpError(404, 'Persona not found', 'persona_not_found');
    res.json({ deleted: true });
  })
);

export default router;
