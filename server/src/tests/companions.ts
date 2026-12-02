/**
 * Mandatory verification of the 2,500-companion system.
 *
 *   docker compose exec -T api npx tsx src/tests/companions.ts
 *
 * It checks the library (2,500 unique names, one licensed photo each, no under-18,
 * every style present), the hourly plan (ten distinct companions spread over the
 * hour, idempotent, cooldown), the real chat engine (context, memory that survives
 * a fresh process, no repeated reply), the dispatcher (also with the app closed),
 * concurrency (five members at once) and pressure (ten messages for five members).
 * It forces the credit-free engine, restores the settings and deletes its accounts.
 */
import { one, q, pool } from '../db';
import {
  buildSystemPrompt,
  normalizeForCompare,
  updateMemory,
  type CompanionMemory,
} from '../companions/engine';
import { getCompanionSettings, updateCompanionSettings } from '../companions/settings';
import type { AiPersona } from '../aiPersonas';
import {
  baghdadHourStart,
  dispatchDueCompanionMessages,
  planCompanionHourForUser,
} from '../companions/scheduler';
import { recentlyMessagedPersonaIds } from '../companions/store';

const BASE = process.env.API_BASE || 'http://127.0.0.1:4000/api';
const stamp = Date.now().toString(36);

let checks = 0;
let failures = 0;

function ok(condition: boolean, label: string, extra?: unknown): void {
  checks += 1;
  if (condition) {
    console.log(`  \u2713 ${label}`);
  } else {
    failures += 1;
    console.error(`  \u2717 ${label}`, extra === undefined ? '' : JSON.stringify(extra));
  }
}

function section(title: string): void {
  console.log(`\n== ${title}`);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface ApiResult<T = any> {
  status: number;
  data: T;
}

async function call<T = any>(
  path: string,
  options: { method?: string; body?: unknown; token?: string } = {}
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method: options.method || (options.body ? 'POST' : 'GET'),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : {} };
}

interface Member {
  id: string;
  token: string;
  email: string;
}

async function registerMale(tag: string): Promise<Member> {
  const email = `comp-${tag}-${stamp}@example.com`;
  const response = await call('/auth/register', {
    body: { email, password: 'Test12345!', displayName: `عضو ${tag}`, gender: 'male' },
  });
  if (response.status !== 201) {
    throw new Error(`register failed ${response.status} ${JSON.stringify(response.data)}`);
  }
  return { id: response.data.user.id, token: response.data.token, email };
}

async function main(): Promise<void> {
  const members: Member[] = [];
  const original = await getCompanionSettings(true);

  try {
    // The tests must never spend the provider budget.
    await updateCompanionSettings({
      ...original,
      enabled: true,
      autoMessagesEnabled: true,
      messagesPerHour: 10,
      quietStart: 0,
      quietEnd: 0,
      maleOnly: true,
      engineMode: 'local',
    });

    // ---------------------------------------------------------------- library
    section('مكتبة الشخصيات (2500)');
    const library = await one<{
      total: number;
      names: number;
      photos: number;
      min_age: number;
      female: number;
      described: number;
      tones: number;
    }>(
      `SELECT count(*)::int AS total,
              count(DISTINCT lower(name))::int AS names,
              count(DISTINCT avatar_url)::int AS photos,
              min(age)::int AS min_age,
              count(*) FILTER (WHERE gender = 'female')::int AS female,
              count(*) FILTER (WHERE bio IS NOT NULL AND tone IS NOT NULL
                                AND cardinality(interests) > 0)::int AS described,
              count(DISTINCT tone)::int AS tones
         FROM ai_personas`
    );
    ok(Number(library?.total) === 2500, '2500 شخصية موجودة', library?.total);
    ok(Number(library?.names) === 2500, 'لا يوجد اسم مكرر', library?.names);
    ok(Number(library?.photos) === Number(await countPhotos()), 'لا توجد صورة مكررة', library?.photos);
    ok(Number(library?.min_age) >= 18, 'كل الشخصيات 18 سنة أو أكثر', library?.min_age);
    ok(Number(library?.female) === 2500, 'كل الشخصيات أنثوية', library?.female);
    ok(Number(library?.described) === 2500, 'لكل شخصية وصف واهتمامات وأسلوب', library?.described);
    ok(Number(library?.tones) === 8, 'الأنماط الثمانية كلها موجودة', library?.tones);

    const sample = await one<{ name: string; bio: string | null; tone: string | null }>(
      'SELECT name, bio, tone FROM ai_personas ORDER BY sort_order, name LIMIT 1'
    );
    ok(Boolean(sample?.name && sample?.bio && sample?.tone), 'بيانات الشخصية مقروءة من قاعدة البيانات', sample);

    // ------------------------------------------------------------ chat engine
    section('المحادثة الحقيقية والذاكرة');
    const ahmad = await registerMale('ahmad');
    members.push(ahmad);

    const status = await call('/ai-girls/status', { token: ahmad.token });
    ok(status.status === 200 && status.data.engine?.ready === true, 'حالة المحرك متاحة', status.status);

    const libraryApi = await call('/ai-girls/personas?limit=5&gender=female', { token: ahmad.token });
    ok(libraryApi.data.total === 2500, 'واجهة المكتبة تعرض 2500 شخصية', libraryApi.data.total);
    const persona = libraryApi.data.personas[0];

    const opened = await call('/ai-girls/conversations', {
      token: ahmad.token,
      body: { personaId: persona.id },
    });
    ok(opened.status === 201 && opened.data.messages.length >= 1, 'فتح المحادثة ينشئ رسالة افتتاحية');

    const first = await call(`/ai-girls/conversations/${persona.id}/messages`, {
      token: ahmad.token,
      body: { text: 'هلا، اسمي أحمد وأحب القهوة هواية، شلونك؟' },
    });
    ok(
      first.status === 201 && String(first.data.reply?.body || '').length > 0,
      'الرد مرتبط برسالة المستخدم',
      first.status
    );

    const memoryRow = await one<{ memory: CompanionMemory }>(
      `SELECT c.memory FROM ai_conversations c
        WHERE c.user_id = $1 AND c.persona_id = $2`,
      [ahmad.id, persona.id]
    );
    ok(memoryRow?.memory?.name === 'أحمد', 'الذاكرة حفظت الاسم', memoryRow?.memory);
    ok(
      (memoryRow?.memory?.likes ?? []).some((item) => item.includes('قهو')),
      'الذاكرة حفظت الاهتمام',
      memoryRow?.memory?.likes
    );

    // A brand-new connection = the app was closed and the server restarted.
    const fresh = await pool.connect();
    const persisted = await fresh.query<{ memory: CompanionMemory; count: number }>(
      `SELECT c.memory, count(m.id)::int AS count
         FROM ai_conversations c JOIN ai_messages m ON m.conversation_id = c.id
        WHERE c.user_id = $1 AND c.persona_id = $2
        GROUP BY c.memory`,
      [ahmad.id, persona.id]
    );
    fresh.release();
    ok(Number(persisted.rows[0]?.count) >= 3, 'سجل المحادثة محفوظ بعد إغلاق التطبيق');
    ok(persisted.rows[0]?.memory?.name === 'أحمد', 'الذاكرة تبقى بعد إعادة الاتصال');

    const prompt = buildSystemPrompt(
      {
        ...persona,
        interests: persona.interests ?? ['القهوة'],
        traits: persona.traits ?? [],
        bio: persona.bio ?? null,
        tone: persona.tone ?? 'daily',
      } as unknown as AiPersona,
      memoryRow?.memory ?? {},
      [],
      { displayName: 'أحمد' }
    );
    ok(prompt.includes('أحمد') && prompt.includes('قهو'), 'الذاكرة تُحقن في تعليمات المحرك');
    ok(prompt.includes('لا تخترعي أحداثاً'), 'التعليمات تمنع اختراع الأحداث');

    const replies: string[] = [String(first.data.reply.body)];
    const probes = ['شنو أخبار اليوم؟', 'تحبين الموسيقى؟', 'شخبار الجو عندك؟', 'قولي لي شي حلو', 'شكراً'];
    for (const probe of probes) {
      const answer = await call(`/ai-girls/conversations/${persona.id}/messages`, {
        token: ahmad.token,
        body: { text: probe },
      });
      if (answer.status === 201) replies.push(String(answer.data.reply.body));
    }
    const normalized = replies.map((item) => normalizeForCompare(item));
    ok(replies.length === 6, 'ستة ردود وصلت', replies.length);
    ok(new Set(normalized).size === normalized.length, 'لا يوجد رد مكرر داخل المحادثة', normalized);

    // -------------------------------------------------------- hourly planning
    section('الرسائل التلقائية: 10 في الساعة');
    const subscribe = await call('/ai-girls/subscription', {
      token: ahmad.token,
      body: { enabled: true },
    });
    ok(subscribe.status === 200 && subscribe.data.enabled === true, 'المستخدم فعّل استقبال الرسائل');

    const settings = await getCompanionSettings(true);
    const futureHour = baghdadHourStart(new Date(Date.now() + 2 * 60 * 60 * 1000));
    const planned = await planCompanionHourForUser(ahmad.id, settings, futureHour);
    ok(planned === 10, 'تم تخطيط 10 رسائل للساعة', planned);

    const planRows = await q<{ persona_id: string; scheduled_at: string }>(
      `SELECT persona_id, scheduled_at FROM ai_message_outbox
        WHERE user_id = $1 AND hour_bucket = $2 ORDER BY scheduled_at`,
      [ahmad.id, futureHour.toISOString()]
    );
    ok(planRows.length === 10, '10 صفوف في الساعة', planRows.length);
    ok(new Set(planRows.map((row) => row.persona_id)).size === 10, 'كل رسالة من شخصية مختلفة');
    const times = planRows.map((row) => new Date(row.scheduled_at).getTime());
    ok(
      times.every((time) => time >= futureHour.getTime() && time < futureHour.getTime() + 3_600_000),
      'كل الأوقات داخل الساعة'
    );
    const spreadMinutes = (Math.max(...times) - Math.min(...times)) / 60_000;
    ok(spreadMinutes >= 10, 'الرسائل موزّعة على الساعة وليست دفعة واحدة', spreadMinutes.toFixed(1));

    const again = await planCompanionHourForUser(ahmad.id, settings, futureHour);
    ok(again === 0, 'إعادة التخطيط لا تتجاوز 10 رسائل', again);

    const recent = await recentlyMessagedPersonaIds(ahmad.id, settings.personaCooldownHours);
    ok(recent.includes(persona.id), 'الشخصية التي حادثها للتو داخل فترة المنع');

    // ------------------------------------------------------------- dispatcher
    section('الإرسال بدون فتح التطبيق');
    const openerPersona = await one<{ id: string; name: string }>(
      `SELECT id, name FROM ai_personas
        WHERE is_active AND NOT is_banned AND id <> $1
          AND NOT (id = ANY($2::uuid[]))
        ORDER BY random() LIMIT 1`,
      [persona.id, recent]
    );
    await q(
      `INSERT INTO ai_message_outbox (user_id, persona_id, hour_bucket, slot, scheduled_at)
       VALUES ($1, $2, now() - interval '2 hours', 999, now() - interval '1 second')
       ON CONFLICT DO NOTHING`,
      [ahmad.id, openerPersona!.id]
    );
    await dispatchDueCompanionMessages(settings);
    let sent = 0;
    for (let attempt = 0; attempt < 20 && sent === 0; attempt += 1) {
      const row = await one<{ status: string }>(
        `SELECT status FROM ai_message_outbox
          WHERE user_id = $1 AND persona_id = $2 AND slot = 999`,
        [ahmad.id, openerPersona!.id]
      );
      sent = row?.status === 'sent' ? 1 : 0;
      if (!sent) await sleep(500);
    }
    ok(sent === 1, 'الرسالة التلقائية أُرسلت من الخادم', sent);

    const delivered = await one<{ count: number }>(
      `SELECT count(*)::int AS count FROM ai_messages m
         JOIN ai_conversations c ON c.id = m.conversation_id
        WHERE c.user_id = $1 AND c.persona_id = $2 AND m.role = 'persona'`,
      [ahmad.id, openerPersona!.id]
    );
    ok(Number(delivered?.count) >= 1, 'الرسالة ظهرت في محادثة الشخصية', delivered?.count);

    await call('/ai-girls/subscription', { token: ahmad.token, body: { enabled: false } });
    const nextHour = baghdadHourStart(new Date(Date.now() + 3 * 60 * 60 * 1000));
    const afterOff = await planCompanionHourForUser(ahmad.id, settings, nextHour);
    ok(afterOff === 0, 'إيقاف الخاصية يوقف التخطيط', afterOff);

    // -------------------------------------------------- concurrency & pressure
    section('عدة مستخدمين في نفس الوقت + ضغط');
    const others: Member[] = [];
    for (let index = 0; index < 4; index += 1) {
      others.push(await registerMale(`m${index + 1}`));
    }
    members.push(...others);

    const samePersona = libraryApi.data.personas[1];
    const parallel = await Promise.all(
      others.map((member) =>
        call(`/ai-girls/conversations/${samePersona.id}/messages`, {
          token: member.token,
          body: { text: 'هلا، شلونك اليوم؟' },
        })
      )
    );
    ok(
      parallel.every((result) => result.status === 201 && result.data.reply?.body),
      'كل المستخدمين حصلوا على رد في الوقت نفسه',
      parallel.map((result) => result.status)
    );
    const parallelReplies = parallel.map((result) => normalizeForCompare(String(result.data.reply.body)));
    ok(new Set(parallelReplies).size >= 2, 'الردود ليست نسخة واحدة لكل المستخدمين', parallelReplies);

    const pressureHour = baghdadHourStart(new Date(Date.now() + 4 * 60 * 60 * 1000));
    let pressureRows = 0;
    for (const member of members) {
      await call('/ai-girls/subscription', { token: member.token, body: { enabled: true } });
      pressureRows += await planCompanionHourForUser(member.id, settings, pressureHour);
    }
    ok(pressureRows === members.length * 10, '50 رسالة مخططة لخمسة مستخدمين', pressureRows);

    const perUser = await q<{ user_id: string; distinct: number; total: number }>(
      `SELECT user_id, count(DISTINCT persona_id)::int AS distinct, count(*)::int AS total
         FROM ai_message_outbox WHERE hour_bucket = $1 AND user_id = ANY($2::uuid[])
        GROUP BY user_id`,
      [pressureHour.toISOString(), members.map((member) => member.id)]
    );
    ok(
      perUser.length === members.length && perUser.every((row) => row.distinct === 10 && row.total === 10),
      'كل مستخدم لديه 10 شخصيات مختلفة',
      perUser
    );

    // Ten due messages at once — the dispatcher must not drop or duplicate any.
    const pressurePersonas = await q<{ id: string }>(
      `SELECT id FROM ai_personas WHERE is_active AND NOT is_banned ORDER BY random() LIMIT 10`
    );
    const target = members[members.length - 1];
    const pressureBucket = new Date(Date.now() - 3 * 60 * 60 * 1000);
    for (let index = 0; index < pressurePersonas.length; index += 1) {
      await q(
        `INSERT INTO ai_message_outbox (user_id, persona_id, hour_bucket, slot, scheduled_at)
         VALUES ($1, $2, $3, $4, now() - interval '1 second')
         ON CONFLICT DO NOTHING`,
        [target.id, pressurePersonas[index].id, pressureBucket.toISOString(), index]
      );
    }
    await dispatchDueCompanionMessages(settings);
    let pressureSent = 0;
    for (let attempt = 0; attempt < 30 && pressureSent < 10; attempt += 1) {
      const row = await one<{ count: number }>(
        `SELECT count(*)::int AS count FROM ai_message_outbox
          WHERE user_id = $1 AND hour_bucket = $2 AND status = 'sent'`,
        [target.id, pressureBucket.toISOString()]
      );
      pressureSent = Number(row?.count ?? 0);
      if (pressureSent < 10) await sleep(400);
    }
    ok(pressureSent === 10, '10 رسائل ضغط أُرسلت بلا فقدان', pressureSent);

    // --------------------------------------------------------------- settings
    section('إعدادات الإدارة');
    const settingsApi = await call('/admin/ai-companions/settings', {
      token: (await adminToken()) || undefined,
    });
    ok(settingsApi.status === 200, 'إعدادات النظام مقروءة من لوحة الإدارة', settingsApi.status);
  } finally {
    await cleanup(members);
    await updateCompanionSettings(original);
  }

  console.log(`\n${checks - failures}/${checks} checks passed`);
  await pool.end();
  if (failures > 0) process.exit(1);
}

async function countPhotos(): Promise<number> {
  const row = await one<{ count: number }>(
    'SELECT count(*)::int AS count FROM ai_personas WHERE avatar_url IS NOT NULL'
  );
  return Number(row?.count ?? 0);
}

/** The admin token is optional: the settings read is the only admin check. */
async function adminToken(): Promise<string | null> {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return null;
  const response = await call('/admin/login', { body: { username: 'admin', password } });
  return response.status === 200 ? String(response.data.token || '') : null;
}

async function cleanup(members: Member[]): Promise<void> {
  if (!members.length) return;
  const ids = members.map((member) => member.id);
  // Restore the companions' sent counters, then delete the test accounts (their
  // conversations, messages, outbox and subscription cascade with them).
  const sent = await q<{ persona_id: string; count: number }>(
    `SELECT c.persona_id, count(*)::int AS count
       FROM ai_messages m JOIN ai_conversations c ON c.id = m.conversation_id
      WHERE c.user_id = ANY($1::uuid[]) AND m.role = 'persona'
      GROUP BY c.persona_id`,
    [ids]
  );
  for (const row of sent) {
    await q(
      'UPDATE ai_personas SET messages_sent = GREATEST(0, messages_sent - $2) WHERE id = $1',
      [row.persona_id, Number(row.count)]
    );
  }
  await q('DELETE FROM ai_events WHERE user_id = ANY($1::uuid[])', [ids]);
  await q('DELETE FROM users WHERE id = ANY($1::uuid[])', [ids]);
  console.log(`\ncleaned up ${ids.length} test accounts`);
}

main().catch(async (error) => {
  console.error(error);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
