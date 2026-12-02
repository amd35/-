import { Router } from 'express';
import { one, q } from '../db';
import { reqUser, requireAuth } from '../auth';
import { PERSONA_COLUMNS, personaReply, toPersona, type PersonaRow } from '../aiPersonas';
import { engineStatus, generateReply, updateMemory } from '../companions/engine';
import { getBudgetStatus, getCompanionSettings } from '../companions/settings';
import {
  appendMessage,
  companionInbox,
  conversationFor,
  conversationMessages,
  ensureConversation,
  loadPersona,
  markConversationRead,
} from '../companions/store';
import { HttpError, asyncHandler, intParam } from '../utils';

/**
 * AI companions API (مكالمات الذكاء الاصطناعي).
 * Personas are virtual — no accounts, no billing — so these routes never touch
 * wallets or the calls ledger; they only keep favourites and call history.
 */
const router = Router();
router.use(requireAuth());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function personaId(raw: unknown): string {
  const id = String(raw || '');
  if (!UUID.test(id)) throw new HttpError(404, 'Persona not found', 'persona_not_found');
  return id;
}

router.get(
  '/personas',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const search = String(req.query.q || '').trim();
    const gender = String(req.query.gender || 'all');
    const favoritesOnly = String(req.query.favorite || '') === '1';
    const limit = intParam(req.query.limit, 60, 1, 120);
    const offset = intParam(req.query.offset, 0, 0, 100_000);

    const params: unknown[] = [me];
    let where = 'WHERE p.is_active = true AND p.is_banned = false';
    if (gender === 'female' || gender === 'male') {
      params.push(gender);
      where += ` AND p.gender = $${params.length}`;
    }
    if (search) {
      params.push(`%${search}%`);
      where += ` AND (p.name ILIKE $${params.length} OR p.dialect ILIKE $${params.length}
                  OR p.personality ILIKE $${params.length})`;
    }
    if (favoritesOnly) where += ' AND f.user_id IS NOT NULL';

    const counted = await one<{ count: number }>(
      `SELECT count(*)::int AS count FROM ai_personas p
         LEFT JOIN ai_persona_favorites f ON f.persona_id = p.id AND f.user_id = $1
       ${where}`,
      params
    );

    params.push(limit, offset);
    const rows = await q<PersonaRow & { is_favorite: boolean }>(
      `SELECT ${PERSONA_COLUMNS.split(', ').map((col) => `p.${col}`).join(', ')},
              (f.user_id IS NOT NULL) AS is_favorite
         FROM ai_personas p
         LEFT JOIN ai_persona_favorites f ON f.persona_id = p.id AND f.user_id = $1
       ${where}
       ORDER BY p.sort_order, p.name
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({
      personas: rows.map((row) => ({ ...toPersona(row), isFavorite: row.is_favorite })),
      total: Number(counted?.count ?? 0),
    });
  })
);

router.get(
  '/personas/random',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const gender = String(req.query.gender || 'female');
    const exclude = String(req.query.exclude || '');
    const rows = await q<PersonaRow & { is_favorite: boolean }>(
      `SELECT ${PERSONA_COLUMNS.split(', ').map((col) => `p.${col}`).join(', ')},
              (f.user_id IS NOT NULL) AS is_favorite
         FROM ai_personas p
         LEFT JOIN ai_persona_favorites f ON f.persona_id = p.id AND f.user_id = $1
       WHERE p.is_active = true AND p.is_banned = false AND p.gender = $2 ${UUID.test(exclude) ? 'AND p.id <> $3' : ''}
       ORDER BY random() LIMIT 1`,
      UUID.test(exclude) ? [me, gender, exclude] : [me, gender]
    );
    if (!rows.length) {
      throw new HttpError(404, 'No AI companion available for this filter', 'no_persona_available');
    }
    res.json({ persona: { ...toPersona(rows[0]), isFavorite: rows[0].is_favorite } });
  })
);

router.get(
  '/personas/:id',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = personaId(req.params.id);
    const row = await one<PersonaRow & { is_favorite: boolean }>(
      `SELECT ${PERSONA_COLUMNS.split(', ').map((col) => `p.${col}`).join(', ')},
              (f.user_id IS NOT NULL) AS is_favorite
         FROM ai_personas p
         LEFT JOIN ai_persona_favorites f ON f.persona_id = p.id AND f.user_id = $1
       WHERE p.id = $2`,
      [me, id]
    );
    if (!row) throw new HttpError(404, 'Persona not found', 'persona_not_found');
    res.json({ persona: { ...toPersona(row), isFavorite: row.is_favorite } });
  })
);

router.post(
  '/personas/:id/favorite',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = personaId(req.params.id);
    const exists = await one<{ id: string }>('SELECT id FROM ai_personas WHERE id = $1', [id]);
    if (!exists) throw new HttpError(404, 'Persona not found', 'persona_not_found');
    const removed = await q<{ persona_id: string }>(
      'DELETE FROM ai_persona_favorites WHERE user_id = $1 AND persona_id = $2 RETURNING persona_id',
      [me, id]
    );
    if (removed.length) {
      res.json({ favorite: false });
      return;
    }
    await q(
      'INSERT INTO ai_persona_favorites (user_id, persona_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [me, id]
    );
    res.json({ favorite: true });
  })
);

router.get(
  '/favorites',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const rows = await q<PersonaRow>(
      `SELECT ${PERSONA_COLUMNS.split(', ').map((col) => `p.${col}`).join(', ')}
         FROM ai_persona_favorites f
         JOIN ai_personas p ON p.id = f.persona_id AND p.is_active = true
       WHERE f.user_id = $1
       ORDER BY f.created_at DESC`,
      [me]
    );
    res.json({ personas: rows.map((row) => ({ ...toPersona(row), isFavorite: true })) });
  })
);

router.get(
  '/calls',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const limit = intParam(req.query.limit, 30, 1, 100);
    const rows = await q<{
      id: string;
      kind: string;
      mode: string;
      seconds: number;
      turns: number;
      started_at: string;
      ended_at: string | null;
      persona_id: string;
      name: string;
      look: Record<string, unknown> | null;
    }>(
      `SELECT c.id, c.kind, c.mode, c.seconds, c.turns, c.started_at, c.ended_at,
              p.id AS persona_id, p.name, p.look
         FROM ai_calls c
         JOIN ai_personas p ON p.id = c.persona_id
       WHERE c.user_id = $1
       ORDER BY c.started_at DESC
       LIMIT $2`,
      [me, limit]
    );
    res.json({
      calls: rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        mode: row.mode,
        seconds: row.seconds,
        turns: row.turns,
        startedAt: row.started_at,
        endedAt: row.ended_at,
        persona: { id: row.persona_id, name: row.name, look: row.look ?? {} },
      })),
    });
  })
);

router.post(
  '/calls',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = personaId(req.body?.personaId);
    const kind = String(req.body?.kind || 'video') === 'voice' ? 'voice' : 'video';
    const mode = String(req.body?.mode || 'voice') === 'text' ? 'text' : 'voice';
    const row = await one<PersonaRow>(
      `SELECT ${PERSONA_COLUMNS} FROM ai_personas WHERE id = $1 AND is_active = true`,
      [id]
    );
    if (!row) throw new HttpError(404, 'Persona not found', 'persona_not_found');
    const persona = toPersona(row);
    const created = await one<{ id: string; started_at: string }>(
      'INSERT INTO ai_calls (user_id, persona_id, kind, mode) VALUES ($1, $2, $3, $4) RETURNING id, started_at',
      [me, id, kind, mode]
    );
    res.status(201).json({
      call: { id: created?.id, startedAt: created?.started_at, kind, mode },
      persona,
      greeting: persona.greeting,
    });
  })
);

router.patch(
  '/calls/:id',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = personaId(req.params.id);
    const seconds = intParam(req.body?.seconds, 0, 0, 86_400);
    const turns = intParam(req.body?.turns, 0, 0, 10_000);
    const ended = req.body?.ended === true;
    const rows = await q<{ id: string }>(
      `UPDATE ai_calls
          SET seconds = GREATEST(seconds, $3), turns = GREATEST(turns, $4),
              ended_at = CASE WHEN $5 THEN now() ELSE ended_at END
        WHERE id = $1 AND user_id = $2
        RETURNING id`,
      [id, me, seconds, turns, ended]
    );
    if (!rows.length) throw new HttpError(404, 'Call not found', 'call_not_found');
    res.json({ ok: true });
  })
);

router.post(
  '/calls/:id/reply',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = personaId(req.params.id);
    const text = String(req.body?.text || '').trim().slice(0, 500);
    if (!text) throw new HttpError(400, 'Say something first', 'empty_message');
    const call = await one<{ persona_id: string }>(
      'SELECT persona_id FROM ai_calls WHERE id = $1 AND user_id = $2',
      [id, me]
    );
    if (!call) throw new HttpError(404, 'Call not found', 'call_not_found');
    const row = await one<PersonaRow>(`SELECT ${PERSONA_COLUMNS} FROM ai_personas WHERE id = $1`, [
      call.persona_id,
    ]);
    if (!row) throw new HttpError(404, 'Persona not found', 'persona_not_found');

    const history = Array.isArray(req.body?.history)
      ? (req.body.history as Array<{ role?: string; content?: string }>)
          .filter((item) => (item?.role === 'user' || item?.role === 'assistant') && item?.content)
          .map((item) => ({
            role: item.role as 'user' | 'assistant',
            content: String(item.content).slice(0, 500),
          }))
      : [];

    const reply = await personaReply(toPersona(row), text, history);
    await q('UPDATE ai_calls SET turns = turns + 1 WHERE id = $1', [id]);
    res.json(reply);
  })
);

// ------------------------------------------------------- companion conversations
// Real chats with the 2,500 companions: one conversation per member + companion,
// a memory stored on that conversation, and an answer generated from the whole
// context instead of a saved reply.

router.get(
  '/status',
  asyncHandler(async (req, res) => {
    const me = reqUser(req);
    const settings = await getCompanionSettings();
    const [engine, budget, subscription, user] = await Promise.all([
      engineStatus(settings),
      getBudgetStatus(settings),
      one<{ enabled: boolean }>(
        'SELECT enabled FROM ai_companion_subscriptions WHERE user_id = $1',
        [me.id]
      ),
      one<{ gender: string | null }>('SELECT gender FROM users WHERE id = $1', [me.id]),
    ]);
    res.json({
      engine,
      budget,
      subscription: { enabled: Boolean(subscription?.enabled) },
      eligible: !settings.maleOnly || user?.gender === 'male',
      settings: {
        enabled: settings.enabled,
        autoMessagesEnabled: settings.autoMessagesEnabled,
        messagesPerHour: settings.messagesPerHour,
        quietStart: settings.quietStart,
        quietEnd: settings.quietEnd,
      },
      disclosure:
        'كل شخصية هنا افتراضية ومولّدة بالذكاء الاصطناعي، وليست امرأة حقيقية. المحادثات تبقى داخل التطبيق.',
    });
  })
);

router.get(
  '/subscription',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const row = await one<{ enabled: boolean }>(
      'SELECT enabled FROM ai_companion_subscriptions WHERE user_id = $1',
      [me]
    );
    res.json({ enabled: Boolean(row?.enabled) });
  })
);

router.post(
  '/subscription',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const enabled = req.body?.enabled !== false;
    const settings = await getCompanionSettings();
    if (enabled && (!settings.enabled || !settings.autoMessagesEnabled)) {
      throw new HttpError(409, 'الرسائل التلقائية متوقفة حالياً', 'auto_messages_disabled');
    }
    await q(
      `INSERT INTO ai_companion_subscriptions (user_id, enabled)
       VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()`,
      [me, enabled]
    );
    if (!enabled) {
      await q(
        `UPDATE ai_message_outbox SET status = 'skipped', error = 'subscription_off'
          WHERE user_id = $1 AND status = 'pending'`,
        [me]
      );
    }
    res.json({ enabled });
  })
);

router.get(
  '/inbox',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const rows = await companionInbox(me);
    res.json({
      conversations: rows.map((row) => ({
        personaId: row.persona_id,
        name: row.persona_name,
        avatarUrl: row.persona_avatar,
        look: row.persona_look ?? {},
        dialect: row.persona_dialect,
        photoStatus: row.persona_photo_status,
        banned: row.persona_banned,
        autoEnabled: row.auto_enabled,
        blocked: row.blocked,
        unread: Number(row.unread || 0),
        lastMessage: row.last_at
          ? { body: row.last_body, role: row.last_role, createdAt: row.last_at }
          : null,
      })),
    });
  })
);

async function loadConversationPersona(rawId: unknown) {
  const persona = await loadPersona(personaId(rawId));
  if (!persona || !persona.isActive) {
    throw new HttpError(404, 'Persona not found', 'persona_not_found');
  }
  return persona;
}

router.post(
  '/conversations',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const persona = await loadConversationPersona(req.body?.personaId);
    if (persona.isBanned) throw new HttpError(403, 'هذه الشخصية محظورة', 'persona_banned');
    const conversation = await ensureConversation(me, persona);
    const messages = await conversationMessages(conversation.id, 120);
    res.status(201).json({
      conversation: {
        id: conversation.id,
        personaId: persona.id,
        autoEnabled: conversation.auto_enabled,
        blocked: conversation.blocked,
      },
      persona,
      messages: messages.map((row) => ({
        id: row.id,
        role: row.role,
        body: row.body,
        provider: row.provider,
        createdAt: row.created_at,
      })),
    });
  })
);

router.get(
  '/conversations/:personaId',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const persona = await loadConversationPersona(req.params.personaId);
    const conversation = await ensureConversation(me, persona);
    const messages = await conversationMessages(conversation.id, 200);
    await markConversationRead(conversation.id);
    res.json({
      conversation: {
        id: conversation.id,
        personaId: persona.id,
        autoEnabled: conversation.auto_enabled,
        blocked: conversation.blocked,
      },
      persona,
      messages: messages.map((row) => ({
        id: row.id,
        role: row.role,
        body: row.body,
        provider: row.provider,
        createdAt: row.created_at,
      })),
    });
  })
);

router.post(
  '/conversations/:personaId/messages',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const persona = await loadConversationPersona(req.params.personaId);
    if (persona.isBanned) throw new HttpError(403, 'هذه الشخصية محظورة', 'persona_banned');
    const text = String(req.body?.text || '').trim().slice(0, 1000);
    if (!text) throw new HttpError(400, 'اكتب رسالتك أولاً', 'empty_message');

    const conversation = await ensureConversation(me, persona);
    if (conversation.blocked) {
      throw new HttpError(403, 'أنت حظرت هذه الشخصية — ألغِ الحظر من لوحة المحادثة', 'conversation_blocked');
    }

    // One member cannot flood the model: at most 20 messages a minute.
    const recent = await one<{ count: string }>(
      `SELECT count(*)::text AS count FROM ai_messages
        WHERE conversation_id = $1 AND role = 'user' AND created_at > now() - interval '1 minute'`,
      [conversation.id]
    );
    if (Number(recent?.count ?? 0) >= 20) {
      throw new HttpError(429, 'شوية شوية 😅 خذ نفس وارجع كلمني', 'too_many_messages');
    }

    const userMessage = await appendMessage({
      conversationId: conversation.id,
      userId: me,
      persona,
      role: 'user',
      body: text,
      provider: 'user',
    });

    const memory = updateMemory(conversation.memory ?? {}, text);
    await q('UPDATE ai_conversations SET memory = $2::jsonb WHERE id = $1', [
      conversation.id,
      JSON.stringify(memory),
    ]);

    const profile = await one<{ display_name: string | null; age: number | null; country: string | null }>(
      'SELECT display_name, age, country FROM users WHERE id = $1',
      [me]
    );
    const history = await conversationMessages(conversation.id, 20);
    const reply = await generateReply({
      persona,
      conversationId: conversation.id,
      userId: me,
      userText: text,
      history: history.map((row) => ({ role: row.role, body: row.body })),
      memory,
      userProfile: {
        displayName: profile?.display_name ?? null,
        age: profile?.age ?? null,
        city: profile?.country ?? null,
      },
    });

    const personaMessage = await appendMessage({
      conversationId: conversation.id,
      userId: me,
      persona,
      role: 'persona',
      body: reply.text,
      provider: reply.provider,
      model: reply.model,
      tokensIn: reply.tokensIn,
      tokensOut: reply.tokensOut,
      costUsd: reply.costUsd,
    });

    res.status(201).json({
      userMessage: {
        id: userMessage.id,
        role: 'user',
        body: userMessage.body,
        createdAt: userMessage.created_at,
      },
      reply: {
        id: personaMessage.id,
        role: 'persona',
        body: personaMessage.body,
        provider: reply.provider,
        createdAt: personaMessage.created_at,
      },
    });
  })
);

router.post(
  '/conversations/:personaId/read',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const persona = await loadConversationPersona(req.params.personaId);
    const conversation = await conversationFor(me, persona.id);
    if (conversation) await markConversationRead(conversation.id);
    res.json({ ok: true });
  })
);

router.patch(
  '/conversations/:personaId',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const persona = await loadConversationPersona(req.params.personaId);
    const conversation = await ensureConversation(me, persona);
    const autoEnabled =
      req.body?.autoEnabled === undefined ? conversation.auto_enabled : req.body.autoEnabled !== false;
    const blocked = req.body?.blocked === undefined ? conversation.blocked : req.body.blocked === true;
    await q(
      'UPDATE ai_conversations SET auto_enabled = $2, blocked = $3 WHERE id = $1',
      [conversation.id, autoEnabled, blocked]
    );
    if (!autoEnabled || blocked) {
      await q(
        `UPDATE ai_message_outbox SET status = 'skipped', error = $3
          WHERE user_id = $1 AND persona_id = $2 AND status = 'pending'`,
        [me, persona.id, blocked ? 'blocked_by_user' : 'conversation_muted']
      );
    }
    res.json({ autoEnabled, blocked });
  })
);

router.delete(
  '/conversations/:personaId',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const persona = await loadConversationPersona(req.params.personaId);
    await q('DELETE FROM ai_conversations WHERE user_id = $1 AND persona_id = $2', [me, persona.id]);
    await q(
      `UPDATE ai_message_outbox SET status = 'skipped', error = 'conversation_deleted'
        WHERE user_id = $1 AND persona_id = $2 AND status = 'pending'`,
      [me, persona.id]
    );
    res.json({ deleted: true });
  })
);

export default router;
