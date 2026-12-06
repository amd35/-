import { one, q } from '../db';
import { PERSONA_COLUMNS, toPersona, type AiPersona, type PersonaRow } from '../aiPersonas';
import { emitToUser } from '../realtime';
import { notify } from '../notify';
import type { CompanionMemory } from './engine';

/**
 * Storage of the companion chats: one conversation row per member + companion,
 * the messages, the memory and the realtime fan-out. Both the chat route and the
 * hourly scheduler write through here, so a message looks the same whether the
 * member sent it or the companion started the conversation.
 */

export interface ConversationRow {
  id: string;
  user_id: string;
  persona_id: string;
  memory: CompanionMemory | null;
  turns: number;
  auto_enabled: boolean;
  blocked: boolean;
  last_message_at: string;
  created_at: string;
}

export async function loadPersona(personaId: string): Promise<AiPersona | null> {
  const row = await one<PersonaRow>(
    `SELECT ${PERSONA_COLUMNS} FROM ai_personas WHERE id = $1`,
    [personaId]
  );
  return row ? toPersona(row) : null;
}

export async function conversationFor(
  userId: string,
  personaId: string
): Promise<ConversationRow | null> {
  return one<ConversationRow>(
    `SELECT id, user_id, persona_id, memory, turns, auto_enabled, blocked, last_message_at, created_at
       FROM ai_conversations WHERE user_id = $1 AND persona_id = $2`,
    [userId, personaId]
  );
}

/** Creates the conversation on first contact, with the companion's greeting. */
export async function ensureConversation(
  userId: string,
  persona: AiPersona,
  options: { greeting?: boolean } = {}
): Promise<ConversationRow> {
  const existing = await conversationFor(userId, persona.id);
  if (existing) return existing;
  const created = await one<ConversationRow>(
    `INSERT INTO ai_conversations (user_id, persona_id)
     VALUES ($1, $2)
     ON CONFLICT (user_id, persona_id) DO NOTHING
     RETURNING id, user_id, persona_id, memory, turns, auto_enabled, blocked, last_message_at, created_at`,
    [userId, persona.id]
  );
  const conversation =
    created ??
    (await one<ConversationRow>(
      `SELECT id, user_id, persona_id, memory, turns, auto_enabled, blocked, last_message_at, created_at
         FROM ai_conversations WHERE user_id = $1 AND persona_id = $2`,
      [userId, persona.id]
    ));
  if (!conversation) throw new Error('conversation_not_created');
  if (created && persona.greeting && options.greeting !== false) {
    await appendMessage({
      conversationId: created.id,
      userId,
      persona,
      role: 'persona',
      body: persona.greeting,
      provider: 'greeting',
      silent: true,
    });
  }
  return conversation;
}

export interface AppendInput {
  conversationId: string;
  userId: string;
  persona: AiPersona;
  role: 'user' | 'persona';
  body: string;
  provider?: string | null;
  model?: string | null;
  tokensIn?: number;
  tokensOut?: number;
  costUsd?: number;
  error?: string | null;
  /** Skip the realtime event (used for the seeded greeting). */
  silent?: boolean;
  /** Push an OS/in-app notification for an automatic incoming message. */
  notifyIncoming?: boolean;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  role: 'user' | 'persona';
  body: string;
  provider: string | null;
  created_at: string;
  read_at: string | null;
}

export async function appendMessage(input: AppendInput): Promise<MessageRow> {
  const row = await one<MessageRow>(
    `INSERT INTO ai_messages
       (conversation_id, role, body, provider, model, tokens_in, tokens_out, cost_usd, error)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, conversation_id, role, body, provider, created_at, read_at`,
    [
      input.conversationId,
      input.role,
      input.body.slice(0, 4000),
      input.provider ?? null,
      input.model ?? null,
      Math.max(0, Math.round(input.tokensIn ?? 0)),
      Math.max(0, Math.round(input.tokensOut ?? 0)),
      Math.max(0, input.costUsd ?? 0),
      input.error ?? null,
    ]
  );
  if (!row) throw new Error('message_not_stored');

  await q(
    `UPDATE ai_conversations
        SET turns = turns + 1, last_message_at = $2
      WHERE id = $1`,
    [input.conversationId, row.created_at]
  );
  await q(
    `UPDATE ai_personas
        SET messages_sent = messages_sent + CASE WHEN $2 = 'persona' THEN 1 ELSE 0 END,
            last_active_at = now()
      WHERE id = $1`,
    [input.persona.id, input.role]
  );

  if (!input.silent) {
    emitToUser(input.userId, 'ai:message', {
      id: row.id,
      conversationId: input.conversationId,
      personaId: input.persona.id,
      personaName: input.persona.name,
      personaAvatar: input.persona.avatarUrl,
      body: row.body,
      role: row.role,
      createdAt: row.created_at,
    });
  }

  if (input.notifyIncoming && input.role === 'persona') {
    await notify(input.userId, 'message', input.persona.name, row.body.slice(0, 80), {
      aiPersonaId: input.persona.id,
      aiConversationId: input.conversationId,
      senderName: input.persona.name,
      senderAvatar: input.persona.avatarUrl,
      preview: row.body.slice(0, 120),
      virtual: true,
    }).catch(() => undefined);
  }
  return row;
}

export async function conversationMessages(
  conversationId: string,
  limit = 120
): Promise<MessageRow[]> {
  const rows = await q<MessageRow>(
    `SELECT id, conversation_id, role, body, provider, created_at, read_at
       FROM ai_messages WHERE conversation_id = $1
      ORDER BY created_at DESC LIMIT $2`,
    [conversationId, Math.min(300, Math.max(1, limit))]
  );
  return rows.reverse();
}

export async function markConversationRead(conversationId: string): Promise<void> {
  await q(
    `UPDATE ai_messages SET read_at = now()
      WHERE conversation_id = $1 AND role = 'persona' AND read_at IS NULL`,
    [conversationId]
  );
}

export interface InboxRow {
  conversation_id: string;
  persona_id: string;
  persona_name: string;
  persona_avatar: string | null;
  persona_look: Record<string, unknown> | null;
  persona_dialect: string | null;
  persona_photo_status: string;
  persona_banned: boolean;
  last_body: string | null;
  last_role: string | null;
  last_at: string | null;
  unread: number;
  auto_enabled: boolean;
  blocked: boolean;
}

export async function companionInbox(userId: string): Promise<InboxRow[]> {
  return q<InboxRow>(
    `SELECT c.id AS conversation_id, c.persona_id, p.name AS persona_name,
            p.avatar_url AS persona_avatar, p.look AS persona_look, p.dialect AS persona_dialect,
            p.photo_status AS persona_photo_status, p.is_banned AS persona_banned,
            c.auto_enabled, c.blocked,
            lm.body AS last_body, lm.role AS last_role, lm.created_at AS last_at,
            (SELECT count(*)::int FROM ai_messages m
               WHERE m.conversation_id = c.id AND m.role = 'persona' AND m.read_at IS NULL) AS unread
       FROM ai_conversations c
       JOIN ai_personas p ON p.id = c.persona_id
       LEFT JOIN LATERAL (
         SELECT body, role, created_at FROM ai_messages m
          WHERE m.conversation_id = c.id
          ORDER BY created_at DESC LIMIT 1
       ) lm ON true
      WHERE c.user_id = $1
      ORDER BY c.last_message_at DESC
      LIMIT 200`,
    [userId]
  );
}

/** The companions this member already heard from inside the cooldown window. */
export async function recentlyMessagedPersonaIds(
  userId: string,
  hours: number
): Promise<string[]> {
  const rows = await q<{ persona_id: string }>(
    `SELECT DISTINCT c.persona_id
       FROM ai_messages m
       JOIN ai_conversations c ON c.id = m.conversation_id
      WHERE c.user_id = $1 AND m.role = 'persona'
        AND m.created_at > now() - ($2 || ' hours')::interval`,
    [userId, String(Math.max(1, hours))]
  );
  return rows.map((row) => row.persona_id);
}
