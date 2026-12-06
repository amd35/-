import { one, q } from '../db';
import { getCompanionSettings, type CompanionSettings } from './settings';
import { generateOpener, logAiEvent, type CompanionMemory } from './engine';
import {
  appendMessage,
  ensureConversation,
  loadPersona,
  recentlyMessagedPersonaIds,
} from './store';

/**
 * The automatic-message scheduler.
 *
 * It runs on the server, so the messages keep arriving while the member's app is
 * closed. At the top of every Baghdad hour it writes that hour's plan (at most
 * `messagesPerHour`, one distinct companion each, at random minutes spread over
 * the hour) and a 30-second tick sends each one when its time comes.
 *
 * Nothing here runs a model per companion: a model is called only when a
 * message is actually generated. The unique `(user, hour, slot)` key makes a
 * restart or a retried plan harmless.
 */

const TICK_MS = 30_000;
const MAX_PER_TICK = 24;
const CONCURRENCY = 4;

let timer: NodeJS.Timeout | null = null;
let running = false;

/** Start of the current hour in Baghdad (UTC+3, no DST) as a UTC instant. */
export function baghdadHourStart(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Baghdad',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return new Date(
    Date.UTC(read('year'), read('month') - 1, read('day'), read('hour')) - 3 * 60 * 60 * 1000
  );
}

/** Baghdad hour (0..23) of an instant — used for the quiet window. */
export function baghdadHour(now = new Date()): number {
  return Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Baghdad',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now)
  );
}

function inQuietHours(settings: CompanionSettings, now = new Date()): boolean {
  if (settings.quietStart === settings.quietEnd) return false;
  const hour = baghdadHour(now);
  if (settings.quietStart < settings.quietEnd) {
    return hour >= settings.quietStart && hour < settings.quietEnd;
  }
  return hour >= settings.quietStart || hour < settings.quietEnd;
}

function randomInt(maxExclusive: number): number {
  return Math.floor(Math.random() * maxExclusive);
}

async function eligibleUsers(settings: CompanionSettings): Promise<string[]> {
  const rows = await q<{ user_id: string }>(
    `SELECT s.user_id
       FROM ai_companion_subscriptions s
       JOIN users u ON u.id = s.user_id
      WHERE s.enabled = true
        AND u.is_bot = false
        AND u.is_banned = false
        AND (u.suspended_until IS NULL OR u.suspended_until < now())
        AND ($1::boolean = false OR u.gender = 'male')
      ORDER BY s.updated_at DESC
      LIMIT 5000`,
    [settings.maleOnly]
  );
  return rows.map((row) => row.user_id);
}

/**
 * Writes one hour of messages for one member: distinct companions, random
 * minutes, never a companion they heard from inside the cooldown window.
 */
export async function planCompanionHourForUser(
  userId: string,
  settings: CompanionSettings,
  now = new Date()
): Promise<number> {
  if (!settings.enabled || !settings.autoMessagesEnabled) return 0;
  if (inQuietHours(settings, now)) return 0;

  // The member's own switch, ban and gender are re-checked here so a direct call
  // (tests, admin tooling) can never plan messages for someone who opted out.
  const eligible = await one<{ ok: boolean }>(
    `SELECT true AS ok
       FROM ai_companion_subscriptions s
       JOIN users u ON u.id = s.user_id
      WHERE s.user_id = $1 AND s.enabled = true
        AND u.is_banned = false
        AND (u.suspended_until IS NULL OR u.suspended_until < now())
        AND ($2::boolean = false OR u.gender = 'male')`,
    [userId, settings.maleOnly]
  );
  if (!eligible) return 0;

  const hourStart = baghdadHourStart(now);
  const existing = await one<{ count: string }>(
    'SELECT count(*)::text AS count FROM ai_message_outbox WHERE user_id = $1 AND hour_bucket = $2',
    [userId, hourStart.toISOString()]
  );
  const already = Number(existing?.count ?? 0);
  const wanted = Math.min(10, Math.max(0, settings.messagesPerHour)) - already;
  if (wanted <= 0) return 0;

  const recent = await recentlyMessagedPersonaIds(userId, settings.personaCooldownHours);
  const personas = await q<{ id: string }>(
    `SELECT p.id FROM ai_personas p
      WHERE p.is_active = true AND p.is_banned = false
        AND NOT (p.id = ANY($2::uuid[]))
        AND NOT EXISTS (
          SELECT 1 FROM ai_conversations c
           WHERE c.user_id = $1 AND c.persona_id = p.id AND c.blocked = true
        )
      ORDER BY random()
      LIMIT $3`,
    [userId, recent, wanted]
  );
  if (!personas.length) return 0;

  // Spread the messages over what is left of the hour; never fire a past slot.
  const currentMinute = now.getUTCMinutes();
  const isCurrentHour = Math.abs(hourStart.getTime() + 60 * 60 * 1000 - now.getTime()) < 61 * 60 * 1000;
  const firstMinute = isCurrentHour ? Math.min(59, currentMinute + 1) : 0;
  const available: number[] = [];
  for (let minute = firstMinute; minute <= 59; minute += 1) available.push(minute);
  if (available.length === 0) return 0;

  const chosenMinutes: number[] = [];
  while (chosenMinutes.length < personas.length && available.length > 0) {
    const pick = available.splice(randomInt(available.length), 1)[0];
    chosenMinutes.push(pick);
  }
  chosenMinutes.sort((a, b) => a - b);

  let planned = 0;
  for (let index = 0; index < chosenMinutes.length; index += 1) {
    const scheduledAt = new Date(
      hourStart.getTime() + chosenMinutes[index] * 60_000 + randomInt(60) * 1000
    );
    const inserted = await q<{ id: string }>(
      `INSERT INTO ai_message_outbox (user_id, persona_id, hour_bucket, slot, scheduled_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, hour_bucket, slot) DO NOTHING
       RETURNING id`,
      [userId, personas[index].id, hourStart.toISOString(), index, scheduledAt.toISOString()]
    );
    planned += inserted.length;
  }
  return planned;
}

export async function planCompanionHour(
  settings?: CompanionSettings,
  now = new Date()
): Promise<number> {
  const current = settings ?? (await getCompanionSettings());
  if (!current.enabled || !current.autoMessagesEnabled) return 0;
  const users = await eligibleUsers(current);
  let total = 0;
  for (const userId of users) {
    total += await planCompanionHourForUser(userId, current, now).catch((error: Error) => {
      void logAiEvent('plan_failed', error.message, { userId });
      return 0;
    });
  }
  return total;
}

interface DueRow {
  id: string;
  user_id: string;
  persona_id: string;
  attempts: number;
  conversation_id: string | null;
}

async function dispatchOne(row: DueRow, settings: CompanionSettings): Promise<void> {
  const user = await one<{
    is_banned: boolean;
    suspended_until: string | null;
    gender: string | null;
    display_name: string | null;
    age: number | null;
    country: string | null;
    subscribed: boolean;
  }>(
    `SELECT u.is_banned, u.suspended_until, u.gender, u.display_name, u.age, u.country,
            COALESCE(s.enabled, false) AS subscribed
       FROM users u
       LEFT JOIN ai_companion_subscriptions s ON s.user_id = u.id
      WHERE u.id = $1`,
    [row.user_id]
  );
  const skip = async (reason: string) => {
    await q(
      `UPDATE ai_message_outbox SET status = 'skipped', error = $2 WHERE id = $1`,
      [row.id, reason]
    );
  };

  if (!user) return skip('user_missing');
  if (user.is_banned) return skip('user_banned');
  if (user.suspended_until && new Date(user.suspended_until) > new Date()) return skip('user_suspended');
  if (!user.subscribed) return skip('subscription_off');
  if (settings.maleOnly && user.gender !== 'male') return skip('not_male');

  const persona = await loadPersona(row.persona_id);
  if (!persona || !persona.isActive || persona.isBanned) return skip('persona_unavailable');

  const existing = await one<{ blocked: boolean; auto_enabled: boolean; memory: CompanionMemory | null }>(
    'SELECT blocked, auto_enabled, memory FROM ai_conversations WHERE user_id = $1 AND persona_id = $2',
    [row.user_id, row.persona_id]
  );
  if (existing?.blocked) return skip('blocked_by_user');
  if (existing && existing.auto_enabled === false) return skip('conversation_muted');

  try {
    const conversation = await ensureConversation(row.user_id, persona, { greeting: false });
    const opener = await generateOpener({
      persona,
      userId: row.user_id,
      memory: conversation.memory ?? existing?.memory ?? {},
      userProfile: { displayName: user.display_name, age: user.age, city: user.country },
    });
    await appendMessage({
      conversationId: conversation.id,
      userId: row.user_id,
      persona,
      role: 'persona',
      body: opener.text,
      provider: opener.provider,
      model: opener.model,
      tokensIn: opener.tokensIn,
      tokensOut: opener.tokensOut,
      costUsd: opener.costUsd,
      notifyIncoming: true,
    });
    await q(
      `UPDATE ai_message_outbox
          SET status = 'sent', body = $2, sent_at = now(), error = NULL
        WHERE id = $1`,
      [row.id, opener.text]
    );
  } catch (error) {
    const attempts = row.attempts + 1;
    const message = (error as Error).message.slice(0, 300);
    if (attempts < 3) {
      await q(
        `UPDATE ai_message_outbox
            SET status = 'pending', attempts = $2, error = $3,
                scheduled_at = now() + interval '3 minutes'
          WHERE id = $1`,
        [row.id, attempts, message]
      );
    } else {
      await q(
        `UPDATE ai_message_outbox SET status = 'failed', attempts = $2, error = $3 WHERE id = $1`,
        [row.id, attempts, message]
      );
    }
    await logAiEvent('dispatch_failed', message, {
      userId: row.user_id,
      personaId: row.persona_id,
    });
  }
}

async function inChunks<T>(items: T[], size: number, run: (item: T) => Promise<void>): Promise<void> {
  for (let start = 0; start < items.length; start += size) {
    await Promise.all(items.slice(start, start + size).map((item) => run(item)));
  }
}

export async function dispatchDueCompanionMessages(
  settings?: CompanionSettings
): Promise<number> {
  const current = settings ?? (await getCompanionSettings());
  if (!current.enabled || !current.autoMessagesEnabled) return 0;

  const due = await q<DueRow>(
    `UPDATE ai_message_outbox o
        SET status = 'sending'
      WHERE o.id IN (
        SELECT id FROM ai_message_outbox
         WHERE status = 'pending' AND scheduled_at <= now()
         ORDER BY scheduled_at
         LIMIT $1
         FOR UPDATE SKIP LOCKED
      )
      RETURNING o.id, o.user_id, o.persona_id, o.attempts,
                (SELECT c.id FROM ai_conversations c
                  WHERE c.user_id = o.user_id AND c.persona_id = o.persona_id) AS conversation_id`,
    [MAX_PER_TICK]
  );
  if (!due.length) return 0;
  await inChunks(due, CONCURRENCY, (row) => dispatchOne(row, current));
  return due.length;
}

/** One scheduler pass — exported so the tests can drive it deterministically. */
export async function runCompanionTick(now = new Date()): Promise<{
  planned: number;
  dispatched: number;
}> {
  if (running) return { planned: 0, dispatched: 0 };
  running = true;
  try {
    const settings = await getCompanionSettings();
    const planned = await planCompanionHour(settings, now);
    const dispatched = await dispatchDueCompanionMessages(settings);
    return { planned, dispatched };
  } finally {
    running = false;
  }
}

export function startCompanionScheduler(): void {
  if (timer) return;
  const tick = () => {
    void runCompanionTick().catch((error) =>
      console.error('[ai] scheduler tick failed', (error as Error).message)
    );
  };
  timer = setInterval(tick, TICK_MS);
  timer.unref?.();
  setTimeout(tick, 8_000).unref?.();
  console.log('[ai] companion scheduler started');
}

export function stopCompanionScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
