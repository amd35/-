/**
 * ROYAL LOVE ❤️ — end-to-end verification against the running server.
 *
 *   docker compose exec -T api npx tsx src/tests/love.ts
 *
 * It registers throwaway accounts and drives the real HTTP paths: the follow
 * gate before a conversation, mutual-message hearts, the repeat guard, the
 * admin daily ceiling, chat-gift hearts, the daily challenge claim, reaching 100,
 * the royal proposal hold → reject refund → accept settlement (charged once),
 * the relationship frame, the profile card, ending the relationship and the
 * message gate bypass attempt. Every account and every setting it changes is
 * restored/deleted at the end.
 */
import { one, q } from '../db';

const BASE = process.env.API_BASE || 'http://127.0.0.1:4000/api';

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
    method: options.method || (options.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : {} };
}

interface Session {
  token: string;
  id: string;
  email: string;
}

const stamp = Date.now().toString(36);

async function register(tag: string, gender: 'male' | 'female'): Promise<Session> {
  const email = `love.${tag}.${stamp}@connectplus.test`;
  const response = await call('/auth/register', {
    method: 'POST',
    body: {
      email,
      password: 'Passw0rd!2026',
      displayName: `Love ${tag}`,
      gender,
    },
  });
  if (response.status !== 201) {
    throw new Error(`register ${tag} failed: ${response.status} ${JSON.stringify(response.data)}`);
  }
  return { token: response.data.token, id: response.data.user.id, email };
}

async function balanceOf(userId: string): Promise<number> {
  const row = await one<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = $1', [
    userId,
  ]);
  return Number(row?.balance ?? 0);
}

async function topUp(userId: string, amount: number): Promise<void> {
  await q(
    `INSERT INTO wallets (user_id, balance) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET balance = wallets.balance + $2`,
    [userId, amount]
  );
}

interface PairView {
  hearts: number;
  daily: { hearts: number; cap: number };
  challenge: {
    challenge: { key: string; kind: string; target: number };
    progress: number;
    completed: boolean;
    claimed: boolean;
    myAnswer: string | null;
    partnerAnswer: string | null;
  } | null;
  relationship: { id: string; partner: { id: string }; frame: { id: string } | null } | null;
  incoming: { id: string } | null;
  outgoing: { id: string } | null;
  canPropose: { ok: boolean; reason: string | null };
  price: number;
  myBalance: number;
  rewards: { message: number; gift: number; challenge: number; daily: number };
}

async function pair(a: Session, b: Session): Promise<PairView> {
  const response = await call<PairView>(`/love/pair/${b.id}`, { token: a.token });
  if (response.status !== 200) throw new Error(`pair failed: ${response.status}`);
  return response.data;
}

async function send(session: Session, conversationId: string, body: string) {
  return call(`/chat/conversations/${conversationId}/messages`, {
    method: 'POST',
    token: session.token,
    body: { body, type: 'text' },
  });
}

async function main(): Promise<void> {
  const settingsBefore = await one<{ daily_cap: number; target_hearts: number }>(
    'SELECT daily_cap, target_hearts FROM love_settings WHERE id = 1'
  );
  const created: string[] = [];

  const A = await register('a', 'male');
  const B = await register('b', 'female');
  const C = await register('c', 'male');
  created.push(A.id, B.id, C.id);

  try {
    // ── 1. المتابعة الإجبارية ─────────────────────────────────────────────
    section('المتابعة الإجبارية قبل المراسلة');
    const blockedChat = await call('/chat/conversations', {
      method: 'POST',
      token: C.token,
      body: { userId: B.id },
    });
    ok(blockedChat.status === 403 && blockedChat.data.code === 'follow_required', 'بدون متابعة لا تُفتح محادثة', blockedChat.data);

    const follow = await call<{ following: boolean }>(`/users/${B.id}/follow`, {
      method: 'POST',
      token: A.token,
    });
    ok(follow.data.following === true, 'تمت المتابعة');

    const chat = await call<{ conversationId: string }>('/chat/conversations', {
      method: 'POST',
      token: A.token,
      body: { userId: B.id },
    });
    ok(chat.status === 201 && Boolean(chat.data.conversationId), 'بعد المتابعة تُفتح المحادثة');
    const conversationId = chat.data.conversationId;

    const initial = await pair(A, B);
    ok(initial.hearts === 0, 'فتح المحادثة لا يمنح أي قلب', initial.hearts);

    // ── 2. القلوب من التفاعل الحقيقي ─────────────────────────────────────
    section('الرسائل المتبادلة');
    await send(A, conversationId, 'مرحبا بالحب');
    ok((await pair(A, B)).hearts === 0, 'رسالة واحدة بلا رد لا تمنح قلوباً');

    await send(B, conversationId, 'أهلاً وسهلاً');
    const afterReply = await pair(A, B);
    ok(
      afterReply.hearts === initial.rewards.message + initial.rewards.daily,
      'الرد الحقيقي منح قلوب الرسالة + قلوب التفاعل اليومي',
      afterReply.hearts
    );

    await send(A, conversationId, 'شلونك اليوم');
    const afterSecond = await pair(A, B);
    ok(afterSecond.hearts === afterReply.hearts + initial.rewards.message, 'الرسالة المتبادلة الثانية تُحتسب', afterSecond.hearts);

    // تكرار نفس الرسالة لا يحتسب
    const beforeSpam = afterSecond.hearts;
    await send(B, conversationId, 'نفس الرسالة');
    await send(B, conversationId, 'نفس الرسالة');
    const afterSpam = await pair(A, B);
    ok(afterSpam.hearts === beforeSpam + initial.rewards.message, 'الرسالة المكررة لا تُحتسب مرتين', afterSpam.hearts);

    // ── 3. الحد اليومي ───────────────────────────────────────────────────
    section('الحد اليومي للقلوب');
    const capNow = afterSpam.hearts;
    await q('UPDATE love_settings SET daily_cap = $1 WHERE id = 1', [capNow]);
    await send(A, conversationId, 'رسالة عند الحد اليومي');
    const capped = await pair(A, B);
    ok(capped.hearts === capNow, 'الحد اليومي يوقف الزيادة', capped.hearts);
    await q('UPDATE love_settings SET daily_cap = $1 WHERE id = 1', [settingsBefore?.daily_cap ?? 20]);

    // ── 4. هدية داخل الدردشة ─────────────────────────────────────────────
    section('هدية داخل الدردشة');
    const gift = await one<{ id: string; price: number }>(
      'SELECT id, price FROM gifts WHERE is_active = true ORDER BY price ASC LIMIT 1'
    );
    ok(Boolean(gift), 'يوجد هدية في المتجر');
    if (gift) {
      await topUp(A.id, Number(gift.price) * 3 + 1000);
      await topUp(B.id, Number(gift.price) * 3 + 1000);
      const beforeGift = (await pair(A, B)).hearts;
      const sent = await call('/gifts/send', {
        method: 'POST',
        token: A.token,
        body: { giftId: gift.id, conversationId, requestId: `love-test-${stamp}-a` },
      });
      ok(sent.status === 200 || sent.status === 201, 'أُرسلت الهدية', sent.data);
      const afterGift = await pair(A, B);
      ok(afterGift.hearts === beforeGift + initial.rewards.gift, 'الهدية منحت قلوبها', afterGift.hearts);
    }

    // ── 5. التحدي اليومي ─────────────────────────────────────────────────
    section('التحدي اليومي المشترك');
    await q('UPDATE love_settings SET daily_cap = 200 WHERE id = 1');
    let state = await pair(A, B);
    ok(Boolean(state.challenge), 'يوجد تحدي اليوم');
    const kind = state.challenge?.challenge.kind;

    // 6 رسائل من كل طرف تكفي تحديات الرسائل والهدية والنشاط
    for (let index = 0; index < 8; index += 1) {
      await send(index % 2 === 0 ? A : B, conversationId, `رسالة التفاعل ${index} ${stamp}`);
    }
    if (gift) {
      await call('/gifts/send', {
        method: 'POST',
        token: B.token,
        body: { giftId: gift.id, conversationId, requestId: `love-test-${stamp}-b` },
      });
    }
    state = await pair(A, B);
    if (state.challenge && state.challenge.challenge.kind === 'question') {
      await call(`/love/pair/${B.id}/answer`, {
        method: 'POST',
        token: A.token,
        body: { answer: 'أول شي لاحظته هو صوتك' },
      });
      await call(`/love/pair/${A.id}/answer`, {
        method: 'POST',
        token: B.token,
        body: { answer: 'لاحظت طيبتك واهتمامك' },
      });
      state = await pair(A, B);
    }
    ok(state.challenge?.completed === true, `اكتمل تحدي (${kind})`, state.challenge);

    const claimed = await call<{ granted: number }>(`/love/pair/${B.id}/claim`, {
      method: 'POST',
      token: A.token,
    });
    ok(claimed.status === 200 && claimed.data.granted > 0, 'استُلمت مكافأة التحدي', claimed.data);
    const claimAgain = await call(`/love/pair/${A.id}/claim`, { method: 'POST', token: B.token });
    ok(claimAgain.status === 409, 'لا يمكن استلام نفس التحدي مرتين', claimAgain.data);
    const selfClaim = await call(`/love/pair/${B.id}/claim`, { method: 'POST', token: B.token });
    ok(selfClaim.status === 400, 'لا يمكن احتساب الحب مع النفس', selfClaim.data);

    // ── 6. الوصول إلى 100 ────────────────────────────────────────────────
    section('الوصول إلى 100 قلب');
    let guard = 0;
    while ((await pair(A, B)).hearts < 100 && guard < 120) {
      await send(guard % 2 === 0 ? A : B, conversationId, `رسالة بناء الحب ${guard} ${stamp}`);
      guard += 1;
    }
    const full = await pair(A, B);
    ok(full.hearts === 100, 'وصل الحب المزدوج إلى 100', full.hearts);

    // ── 7. طلب الارتباط: حجز، رفض، استرجاع ──────────────────────────────
    section('طلب الارتباط الملكي');
    const price = full.price;
    await topUp(A.id, price + 500_000);
    const balanceBefore = await balanceOf(A.id);

    const proposal = await call<{ id: string }>('/love/requests', {
      method: 'POST',
      token: A.token,
      body: { userId: B.id },
    });
    ok(proposal.status === 201, 'أُرسل طلب الارتباط', proposal.data);
    const afterHold = await balanceOf(A.id);
    ok(afterHold === balanceBefore - price, 'حُجز المبلغ من رصيد الطالب', { afterHold, balanceBefore, price });

    const duplicate = await call('/love/requests', {
      method: 'POST',
      token: A.token,
      body: { userId: B.id },
    });
    ok(duplicate.status === 409, 'لا يمكن إرسال طلب مكرر', duplicate.data);

    const rejected = await call(`/love/requests/${proposal.data.id}/reject`, {
      method: 'POST',
      token: B.token,
    });
    ok(rejected.status === 200, 'رفض الطرف الآخر الطلب');
    ok((await balanceOf(A.id)) === balanceBefore, 'أُعيد المبلغ المحجوز كاملاً بعد الرفض');

    const second = await call<{ id: string }>('/love/requests', {
      method: 'POST',
      token: A.token,
      body: { userId: B.id },
    });
    ok(second.status === 201, 'طلب ثانٍ بعد الرفض');
    const heldAgain = await balanceOf(A.id);
    const accepted = await call('/love/requests/' + second.data.id + '/accept', {
      method: 'POST',
      token: B.token,
    });
    ok(accepted.status === 200, 'قبل الطرف الآخر الارتباط', accepted.data);
    const settled = await balanceOf(A.id);
    ok(settled === heldAgain, 'الخصم النهائي مرة واحدة فقط عند القبول', { settled, heldAgain });

    const fee = await one<{ total: number }>(
      `SELECT COALESCE(SUM(-amount), 0)::int AS total FROM transactions
       WHERE user_id = $1 AND type = 'love_relationship_fee' AND ref_id = $2`,
      [A.id, second.data.id]
    );
    ok(Number(fee?.total ?? 0) === price, 'سُجلت رسوم الارتباط في دفتر العمليات', fee);

    const acceptAgain = await call(`/love/requests/${second.data.id}/accept`, {
      method: 'POST',
      token: B.token,
    });
    ok(acceptAgain.status === 409, 'لا يمكن قبول نفس الطلب مرتين', acceptAgain.data);

    // ── 8. المميزات بعد الارتباط ────────────────────────────────────────
    section('مميزات الارتباط');
    const linked = await pair(A, B);
    ok(linked.relationship?.partner.id === B.id, 'الارتباط نشط في الحب المزدوج');
    ok(Boolean(linked.relationship?.frame), 'حصل الطرفان على إطار الارتباط');

    const profile = await call<{ love: { partner: { id: string }; days: number } | null }>(
      `/users/${B.id}`,
      { token: A.token }
    );
    ok(profile.data.love?.partner.id === A.id, 'قسم «ارتباطي الملكي» يظهر في ملف الطرفين', profile.data.love);

    const inbox = await call<{ current: { id: string } | null; history: unknown[] }>('/love', {
      token: B.token,
    });
    ok(Boolean(inbox.data.current), 'قسم العلاقات يعرض الارتباط الحالي');

    const frames = await call<{ frames: { id: string }[] }>('/love/frames', { token: A.token });
    if (frames.data.frames.length > 1) {
      const equip = await call(`/love/frames/${frames.data.frames[1].id}/equip`, {
        method: 'POST',
        token: A.token,
      });
      ok(equip.status === 200, 'تفعيل إطار ارتباط آخر');
    }

    const third = await call('/love/requests', {
      method: 'POST',
      token: C.token,
      body: { userId: B.id },
    });
    ok(third.status === 409, 'لا يُسمح بارتباط ثانٍ أثناء ارتباط نشط', third.data);

    // ── 9. إنهاء الارتباط ───────────────────────────────────────────────
    section('إنهاء الارتباط');
    const ended = await call('/love/relationship/end', { method: 'POST', token: B.token, body: {} });
    ok(ended.status === 200, 'أُنهي الارتباط');
    const afterEnd = await pair(A, B);
    ok(afterEnd.relationship === null, 'زال الارتباط النشط');
    const profileAfter = await call<{ love: unknown }>(`/users/${B.id}`, { token: A.token });
    ok(profileAfter.data.love === null, 'زال قسم الارتباط من الملف');
    const history = await call<{ history: unknown[]; current: unknown }>('/love', { token: A.token });
    ok(history.data.history.length === 1 && history.data.current === null, 'بقي السجل التاريخي');

    // ── 10. منع تجاوز المتابعة ──────────────────────────────────────────
    section('منع تجاوز شرط المتابعة');
    const D = await register('d', 'male');
    const E = await register('e', 'female');
    created.push(D.id, E.id);
    await call(`/users/${E.id}/follow`, { method: 'POST', token: D.token });
    const chatDE = await call<{ conversationId: string }>('/chat/conversations', {
      method: 'POST',
      token: D.token,
      body: { userId: E.id },
    });
    ok(chatDE.status === 201, 'محادثة بعد المتابعة');
    await call(`/users/${E.id}/follow`, { method: 'POST', token: D.token }); // إلغاء المتابعة
    const blockedSend = await send(D, chatDE.data.conversationId, 'محاولة تجاوز');
    ok(blockedSend.status === 403 && blockedSend.data.code === 'follow_required', 'الرابط المباشر لا يتجاوز المتابعة', blockedSend.data);

    await call(`/users/${D.id}/follow`, { method: 'POST', token: E.token });
    const allowedSend = await send(D, chatDE.data.conversationId, 'الآن يمكنني المراسلة');
    ok(allowedSend.status === 201, 'يستقبل العضو الرسائل من الأشخاص الذين يتابعهم', allowedSend.data);
  } finally {
    // كل ما غيّره الاختبار يعود كما كان.
    await q('UPDATE love_settings SET daily_cap = $1 WHERE id = 1', [
      settingsBefore?.daily_cap ?? 20,
    ]);
    for (const userId of created) {
      await q('DELETE FROM users WHERE id = $1', [userId]);
    }
    const leftovers = await one<{ total: string }>(
      'SELECT count(*)::text AS total FROM users WHERE email LIKE $1',
      [`love.%.${stamp}@connectplus.test`]
    );
    console.log(`\n[cleanup] accounts left: ${leftovers?.total ?? 0}`);
  }

  console.log(`\n${checks - failures}/${checks} checks passed`);
  if (failures > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
