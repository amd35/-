import crypto from 'node:crypto';
import { one, q } from './db';
import { broadcast, emitToUser } from './realtime';
import { ensureDirectConversation } from './directConversations';
import { roomMessageById } from './rooms';

/**
 * «حسابات الأعضاء» — the seeded member accounts (seed.…@yalaphone.app) are real
 * rows in `users`, so they already appear in the member directory, the rooms, the
 * profile pages and the chat list like everybody else. This loop is what makes
 * them *interact* there: they answer private messages, open a conversation with an
 * active member now and then, and sit in the rooms talking.
 *
 * Everything goes through the same tables and the same realtime events a real
 * client uses (`message:new`, `chat:typing`, `room_message`), so no screen has to
 * know the difference. Nothing here touches money: a seeded account never sends a
 * gift, never starts a call and never moves a ledger row.
 */

const SEED_LIKE = 'seed.%@yalaphone.app';
const TICK_MS = Number(process.env.SEED_ACTIVITY_TICK_MS || 15_000);
const PRESENCE_MS = Number(process.env.SEED_PRESENCE_MS || 45_000);
const OPENERS_PER_HOUR = Number(process.env.SEED_OPENERS_PER_HOUR || 24);

const pick = <T,>(items: T[]): T => items[crypto.randomInt(0, items.length)];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const GREETINGS = [
  'هلا بيك 🌸 شلونك؟',
  'أهلاً نورت ✨',
  'هلا والله، شخبارك؟',
  'مرحبا 😊 شنو أخبارك اليوم؟',
  'هلا بيك، منور الرسائل 🌷',
];

const QUESTION_REPLIES = [
  'اي والله، شدخل بخاطرك؟ 🤔',
  'سؤال حلو 😄 شنو رأيك انت؟',
  'ما ادري بصراحة، انت شنو تشوف؟',
  'خلي نفكر بيها سوا 🤍',
  'حبيت السؤال، بس خبرني انت أول 💭',
];

const GENERAL_REPLIES = [
  'حبيت الكلام وياك 🤍',
  'اي والله صحيح 😄',
  'تسلم، هذا لطف منك 🌸',
  'شنو أخبار يومك؟',
  'ههههه والله ضحكتني 😂',
  'الله يسعدك، دايماً منور ✨',
  'خلي نحجي أكثر، عندك شي جديد؟',
  'أنا هون دايماً إذا تحب تحجي 🌷',
  'حلو كلامك، كمّل 😌',
  'يمدحون الصراحة، عجبتني 🌹',
];

const OPENERS = [
  'هلا {name} 🌸 شفت حسابك وعجبني، تحب نتعرف؟',
  'مرحبا {name} ✨ شلونك؟ أول مرة أحجي وياك',
  'أهلاً {name} 🤍 من وين انت؟',
  'هلا بيك {name}، شنو أخبارك اليوم؟ 🌷',
  'مرحبا {name} 😊 حبيت أقولك أهلاً',
];

const ROOM_LINES = [
  'هلا بالجميع 🌸',
  'منورين الغرفة ✨',
  'شلونكم؟ 🤍',
  'اي والله جو حلو اليوم 😄',
  'منو يحب يغني؟ 🎶',
  'تحياتي للجميع 🌷',
  'أحلى غرفة والله 💫',
  'شنو الأخبار؟ 😊',
];

/** A short Arabic answer in the seeded member's own voice. */
export function memberReply(text: string, name: string): string {
  const input = String(text || '').trim().toLowerCase();
  const who = name || 'حبيبي';
  if (!input) return pick(GENERAL_REPLIES);
  if (/(هلا|مرحبا|أهلا|اهلا|سلام|هاي|صباح|مساء|hi|hello|hey)/.test(input)) {
    return `${pick(GREETINGS)} ${who}`;
  }
  if (/[?؟]|شلون|شنو|كيف|ليش|ليش|متى|وين|منو|هل /.test(input)) return pick(QUESTION_REPLIES);
  return pick(GENERAL_REPLIES);
}

interface PendingRow {
  conversation_id: string;
  seed_id: string;
  seed_name: string | null;
  seed_avatar: string | null;
  other_id: string;
  other_name: string | null;
  last_body: string;
}

/** Answers the newest unanswered message of every direct thread a seeded member is in. */
async function replyToPendingDms(limit = 4): Promise<number> {
  const rows = await q<PendingRow>(
    `SELECT c.id AS conversation_id,
            seed.id AS seed_id, seed.display_name AS seed_name, seed.avatar_url AS seed_avatar,
            other.id AS other_id, other.display_name AS other_name,
            lm.body AS last_body
       FROM conversations c
       JOIN conversation_members sm ON sm.conversation_id = c.id
       JOIN users seed ON seed.id = sm.user_id
            AND seed.email LIKE $1 AND seed.is_banned = false
       JOIN conversation_members om ON om.conversation_id = c.id AND om.user_id <> seed.id
       JOIN users other ON other.id = om.user_id
            AND COALESCE(other.email, '') NOT LIKE $1
            AND other.is_bot = false AND other.is_support = false
       JOIN LATERAL (
         SELECT m.sender_id, m.body, m.created_at
           FROM messages m
          WHERE m.conversation_id = c.id
          ORDER BY m.created_at DESC
          LIMIT 1
       ) lm ON true
      WHERE c.type = 'direct'
        AND lm.sender_id = other.id
        AND lm.created_at < now() - interval '4 seconds'
        AND lm.created_at > now() - interval '3 days'
      ORDER BY lm.created_at ASC
      LIMIT $2`,
    [SEED_LIKE, limit]
  );

  let answered = 0;
  for (const row of rows) {
    try {
      emitToUser(row.other_id, 'chat:typing', {
        conversationId: row.conversation_id,
        userId: row.seed_id,
      });
      await sleep(900 + crypto.randomInt(0, 1200));
      const body = memberReply(row.last_body, String(row.other_name || '').split(' ')[0] || '');
      const inserted = await q<{ id: string; body: string; created_at: string }>(
        `INSERT INTO messages (conversation_id, sender_id, body) VALUES ($1, $2, $3)
         RETURNING id, body, created_at`,
        [row.conversation_id, row.seed_id, body]
      );
      await q('UPDATE conversations SET last_message_at = now() WHERE id = $1', [
        row.conversation_id,
      ]);
      // She opened it, so the member's own lines show as read.
      await q(
        `UPDATE messages SET read_at = now()
          WHERE conversation_id = $1 AND sender_id = $2 AND read_at IS NULL`,
        [row.conversation_id, row.other_id]
      );
      await q('UPDATE users SET last_seen_at = now() WHERE id = $1', [row.seed_id]);
      emitToUser(row.other_id, 'message:new', {
        id: inserted[0].id,
        conversationId: row.conversation_id,
        senderId: row.seed_id,
        senderName: row.seed_name,
        senderAvatar: row.seed_avatar,
        body: inserted[0].body,
        type: 'text',
        attachmentUrl: null,
        attachmentName: null,
        createdAt: inserted[0].created_at,
        deliveredAt: null,
        readAt: null,
        mine: false,
      });
      answered += 1;
    } catch (error) {
      console.error('[members] reply failed', (error as Error).message);
    }
  }
  return answered;
}

/** Opens one conversation with a member who has not been greeted in the last day. */
async function sendOpener(): Promise<boolean> {
  const seed = await one<{ id: string; display_name: string | null; avatar_url: string | null }>(
    `SELECT id, display_name, avatar_url FROM users
      WHERE email LIKE $1 AND gender = 'female' AND is_banned = false
      ORDER BY random() LIMIT 1`,
    [SEED_LIKE]
  );
  if (!seed) return false;

  const target = await one<{ id: string; display_name: string | null }>(
    `SELECT u.id, u.display_name
       FROM users u
      WHERE COALESCE(u.email, '') NOT LIKE $1
        AND u.is_bot = false AND u.is_banned = false AND u.is_support = false AND u.is_guest = false
        AND u.last_seen_at > now() - interval '7 days'
        AND NOT EXISTS (
          SELECT 1
            FROM messages m
            JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = u.id
            JOIN users s ON s.id = m.sender_id AND s.email LIKE $1
           WHERE m.created_at > now() - interval '24 hours'
        )
      ORDER BY random() LIMIT 1`,
    [SEED_LIKE]
  );
  if (!target) return false;

  // She follows the member first: the app only lets a thread start between two
  // people one of whom follows the other, so the greeting obeys the same rule.
  await q(
    `INSERT INTO follows (follower_id, following_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [seed.id, target.id]
  );
  const thread = await ensureDirectConversation(seed.id, target.id);
  const first = String(target.display_name || '').split(' ')[0] || 'حبيبي';
  const body = pick(OPENERS).replace('{name}', first);
  const inserted = await q<{ id: string; body: string; created_at: string }>(
    `INSERT INTO messages (conversation_id, sender_id, body) VALUES ($1, $2, $3)
     RETURNING id, body, created_at`,
    [thread.id, seed.id, body]
  );
  await q('UPDATE conversations SET last_message_at = now() WHERE id = $1', [thread.id]);
  await q('UPDATE users SET last_seen_at = now() WHERE id = $1', [seed.id]);
  emitToUser(target.id, 'message:new', {
    id: inserted[0].id,
    conversationId: thread.id,
    senderId: seed.id,
    senderName: seed.display_name,
    senderAvatar: seed.avatar_url,
    body: inserted[0].body,
    type: 'text',
    attachmentUrl: null,
    attachmentName: null,
    createdAt: inserted[0].created_at,
    deliveredAt: null,
    readAt: null,
    mine: false,
  });
  return true;
}

/** Walks a few seeded members into a room and lets one of them talk. */
async function roomActivity(): Promise<boolean> {
  const room = await one<{ id: string }>(
    'SELECT id FROM rooms WHERE is_active = true ORDER BY random() LIMIT 1'
  );
  if (!room) return false;

  const members = await q<{ id: string; display_name: string | null; avatar_url: string | null }>(
    `SELECT id, display_name, avatar_url FROM users
      WHERE email LIKE $1 AND is_banned = false
      ORDER BY random() LIMIT 3`,
    [SEED_LIKE]
  );
  if (!members.length) return false;

  await q(
    `INSERT INTO room_members (room_id, user_id)
     SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
    [room.id, members.map((member) => member.id)]
  );

  const speaker = pick(members);
  const inserted = await q<{ id: string }>(
    'INSERT INTO room_messages (room_id, user_id, body) VALUES ($1, $2, $3) RETURNING id',
    [room.id, speaker.id, pick(ROOM_LINES)]
  );
  const message = await roomMessageById(inserted[0].id);
  broadcast('room_message', { roomId: room.id, message });
  await q('UPDATE users SET last_seen_at = now() WHERE id = $1', [speaker.id]);
  return true;
}

/**
 * Keeps every seeded member «متصل الآن» around the clock: the API reports a member
 * online for 90 s after `last_seen_at` (`recentlySeen` in serializers.ts), so one
 * stamp a minute covers the whole community — day and night, with no quiet hours.
 */
async function sweepPresence(): Promise<void> {
  await q(
    `UPDATE users SET last_seen_at = now() WHERE email LIKE $1 AND is_banned = false`,
    [SEED_LIKE]
  );
}

let timer: NodeJS.Timeout | null = null;
let presenceTimer: NodeJS.Timeout | null = null;
let ticks = 0;
let openerHour = '';
let openersThisHour = 0;

async function tick(): Promise<void> {
  ticks += 1;
  try {
    await replyToPendingDms(4);

    const hour = new Date().toISOString().slice(0, 13);
    if (hour !== openerHour) {
      openerHour = hour;
      openersThisHour = 0;
    }
    if (openersThisHour < OPENERS_PER_HOUR && ticks % 4 === 0) {
      if (await sendOpener()) openersThisHour += 1;
    }
    if (ticks % 4 === 2) await roomActivity();
  } catch (error) {
    console.error('[members] activity tick failed', (error as Error).message);
  }
}

/** Starts the loops once. `SEED_ACTIVITY=off` disables them without touching the accounts. */
export function startMemberActivityLoop(): void {
  if (process.env.SEED_ACTIVITY === 'off') return;
  if (timer) return;
  timer = setInterval(() => void tick(), TICK_MS);
  timer.unref?.();
  presenceTimer = setInterval(() => void sweepPresence(), PRESENCE_MS);
  presenceTimer.unref?.();
  void sweepPresence().catch((error) =>
    console.error('[members] presence sweep failed', (error as Error).message)
  );
  console.log('[members] seeded member activity loop started (24/7)');
}
