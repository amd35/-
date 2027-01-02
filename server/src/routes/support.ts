import { randomUUID } from 'crypto';
import { Router } from 'express';
import { one, q } from '../db';
import { reqUser, requireAuth } from '../auth';
import {
  SUPPORT_DISPLAY_NAME,
  ensureSupportTicket,
  noteUserSupportMessage,
  scheduleSupportBotReply,
  supportTeamIds,
} from '../support';
import { getSettings } from '../settings';
import { HttpError, asyncHandler } from '../utils';

const router = Router();

/**
 * «مركز الدعم» — the support desk as the app exposes it.
 *
 * The member side (`GET /`, signed in) is their permanent ticket thread. The
 * public side serves the support window that sits on every sign-in screen, where
 * the visitor has no account yet: `GET /center` reports whether the team is on
 * line, and `/guest/*` opens a real ticket with the same desk through a guest
 * account the browser holds by a secret key. Nothing here is a second support
 * system — every conversation is a `support_tickets` row the team answers in the
 * admin / staff panel.
 */

const GUEST_KEY = /^[a-f0-9]{32}$/;
const GUEST_MESSAGE_MAX = 2000;
const GUEST_RATE_PER_MINUTE = 12;

interface GuestSession {
  key: string;
  user_id: string;
  conversation_id: string;
  ticket_id: string;
  status: string;
}

async function guestSession(key: unknown): Promise<GuestSession | null> {
  const value = String(key || '');
  if (!GUEST_KEY.test(value)) return null;
  const row = await one<{
    key: string;
    user_id: string;
    conversation_id: string | null;
    ticket_id: string | null;
    status: string | null;
  }>(
    `SELECT s.key, s.user_id, t.conversation_id, t.id AS ticket_id, t.status
       FROM support_guest_sessions s
       LEFT JOIN support_tickets t ON t.user_id = s.user_id
      WHERE s.key = $1`,
    [value]
  );
  if (!row) return null;
  if (!row.conversation_id || !row.ticket_id) {
    const ticket = await ensureSupportTicket(row.user_id);
    await q('UPDATE support_guest_sessions SET last_seen_at = now() WHERE key = $1', [value]);
    return {
      key: value,
      user_id: row.user_id,
      conversation_id: ticket.conversationId,
      ticket_id: ticket.ticketId,
      status: ticket.status,
    };
  }
  await q('UPDATE support_guest_sessions SET last_seen_at = now() WHERE key = $1', [value]);
  return {
    key: value,
    user_id: row.user_id,
    conversation_id: row.conversation_id,
    ticket_id: row.ticket_id,
    status: row.status || 'open',
  };
}

/** Opens a guest desk thread, or returns the one this browser already owns. */
async function startGuest(key?: unknown, name?: unknown, email?: unknown): Promise<GuestSession> {
  const existing = await guestSession(key);
  if (existing) return existing;

  const display = String(name || '').trim().slice(0, 60) || 'زائر الدعم';
  const mail = String(email || '').trim().slice(0, 160) || null;
  const created = await one<{ id: string }>(
    `INSERT INTO users (display_name, provider, is_guest, guest_expires_at)
     VALUES ($1, 'support_guest', true, now() + interval '3 days')
     RETURNING id`,
    [display]
  );
  const guestId = created!.id;
  const ticket = await ensureSupportTicket(guestId);
  const freshKey = randomUUID().replace(/-/g, '');
  await q(
    `INSERT INTO support_guest_sessions (key, user_id, name, email) VALUES ($1, $2, $3, $4)`,
    [freshKey, guestId, display, mail]
  );
  return {
    key: freshKey,
    user_id: guestId,
    conversation_id: ticket.conversationId,
    ticket_id: ticket.ticketId,
    status: ticket.status,
  };
}

/** The thread as the visitor sees it: their own lines are `mine`. */
async function threadMessages(session: GuestSession) {
  const rows = await q<{ id: string; body: string; sender_id: string; type: string; created_at: string }>(
    `SELECT id, body, sender_id, type, created_at FROM messages
      WHERE conversation_id = $1 ORDER BY created_at ASC LIMIT 100`,
    [session.conversation_id]
  );
  return rows.map((row) => ({
    id: row.id,
    body: row.body,
    type: row.type,
    mine: row.sender_id === session.user_id,
    createdAt: row.created_at,
  }));
}

/** Writes one visitor message into the real ticket and pings the support team. */
async function postGuestMessage(session: GuestSession, body: string): Promise<void> {
  const text = body.trim().slice(0, GUEST_MESSAGE_MAX);
  if (!text) throw new HttpError(400, 'Message is empty', 'empty_message');
  const recent = await one<{ count: string }>(
    `SELECT count(*)::text AS count FROM messages
      WHERE sender_id = $1 AND created_at > now() - interval '1 minute'`,
    [session.user_id]
  );
  if (Number(recent?.count || 0) >= GUEST_RATE_PER_MINUTE) {
    throw new HttpError(429, 'Too many messages, try again in a minute', 'too_many_messages');
  }
  await q('INSERT INTO messages (conversation_id, sender_id, body) VALUES ($1, $2, $3)', [
    session.conversation_id,
    session.user_id,
    text,
  ]);
  await q('UPDATE conversations SET last_message_at = now() WHERE id = $1', [session.conversation_id]);
  await noteUserSupportMessage({
    conversationId: session.conversation_id,
    userId: session.user_id,
    body: text,
    type: 'text',
  });
  scheduleSupportBotReply({
    userId: session.user_id,
    conversationId: session.conversation_id,
    body: text,
    type: 'text',
  });
}

/**
 * «حالة فريق الدعم» — is somebody actually on the desk right now? A team account
 * counts as present when it was active in the app in the last 10 minutes, or when
 * the desk answered a ticket in that window (the panel does not stamp `last_seen_at`).
 */
router.get(
  '/center',
  asyncHandler(async (_req, res) => {
    const team = await supportTeamIds();
    let online = 0;
    if (team.length) {
      const presence = await one<{ count: string }>(
        `SELECT count(*)::text AS count FROM users
          WHERE id = ANY($1::uuid[]) AND last_seen_at > now() - interval '10 minutes'`,
        [team]
      );
      const desk = await one<{ count: string }>(
        `SELECT count(*)::text AS count FROM support_events
          WHERE action IN ('reply', 'status') AND created_at > now() - interval '10 minutes'`
      );
      online = Number(presence?.count || 0) + (Number(desk?.count || 0) > 0 ? 1 : 0);
    }
    const settings = await getSettings();
    res.json({
      support: { displayName: SUPPORT_DISPLAY_NAME },
      team: {
        total: team.length,
        online,
        status: online > 0 ? 'online' : team.length ? 'away' : 'offline',
      },
      contact: settings.support_contact || '',
    });
  })
);

/** Opens (or reopens) the visitor's desk thread and returns its messages. */
router.post(
  '/guest/start',
  asyncHandler(async (req, res) => {
    const session = await startGuest(req.body?.key, req.body?.name, req.body?.email);
    res.json({
      key: session.key,
      ticketId: session.ticket_id,
      status: session.status,
      messages: await threadMessages(session),
    });
  })
);

router.get(
  '/guest/thread',
  asyncHandler(async (req, res) => {
    const session = await guestSession(req.query.key);
    if (!session) throw new HttpError(404, 'Support session expired', 'guest_session_expired');
    res.json({ ticketId: session.ticket_id, status: session.status, messages: await threadMessages(session) });
  })
);

router.post(
  '/guest/messages',
  asyncHandler(async (req, res) => {
    const session = await guestSession(req.body?.key);
    if (!session) throw new HttpError(404, 'Support session expired', 'guest_session_expired');
    await postGuestMessage(session, String(req.body?.body || ''));
    res.json({ ticketId: session.ticket_id, status: session.status, messages: await threadMessages(session) });
  })
);

/** «Submit a Ticket»: the same thread, opened with a subject and the details. */
router.post(
  '/guest/ticket',
  asyncHandler(async (req, res) => {
    const session = await startGuest(req.body?.key, req.body?.name, req.body?.email);
    const subject = String(req.body?.subject || '').trim().slice(0, 120);
    const details = String(req.body?.message || '').trim().slice(0, GUEST_MESSAGE_MAX);
    if (!details) throw new HttpError(400, 'Please describe your problem', 'empty_message');
    if (subject) {
      await q('UPDATE support_tickets SET subject = $2 WHERE id = $1', [session.ticket_id, subject]);
    }
    const email = String(req.body?.email || '').trim().slice(0, 160);
    if (email) await q('UPDATE support_guest_sessions SET email = $2 WHERE key = $1', [session.key, email]);
    await postGuestMessage(session, subject ? `${subject}\n${details}` : details);
    res.status(201).json({
      key: session.key,
      ticketId: session.ticket_id,
      status: session.status,
      messages: await threadMessages(session),
    });
  })
);

/**
 * The user's official support entry: profile of the support account, the private
 * conversation id and the ticket status. Created on first access.
 */
router.get(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const { ticketId, conversationId, supportId, status } = await ensureSupportTicket(me);
    const support = await one<{
      id: string;
      username: string;
      display_name: string;
      avatar_url: string | null;
    }>('SELECT id, username, display_name, avatar_url FROM users WHERE id = $1', [supportId]);
    res.json({
      ticketId,
      conversationId,
      status,
      support: support
        ? {
            id: support.id,
            username: support.username,
            displayName: support.display_name,
            avatarUrl: support.avatar_url,
            isSupport: true,
          }
        : null,
    });
  })
);

export default router;
