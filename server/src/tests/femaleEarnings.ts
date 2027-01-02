/**
 * Real verification of «نظام أرباح الإناث الموثّقات» against a running server.
 *
 *   docker compose exec -T api npx tsx src/tests/femaleEarnings.ts
 *
 * It registers real accounts, submits a verification clip, reviews it from the
 * general admin, drives the private-chat reply rewards and the gift rewards
 * (including the carried remainder), refuses an unverified account, blocks a
 * duplicate credit, exercises the daily limit and the USD withdrawal lifecycle,
 * then restores the settings it changed and deletes every account it created.
 */
import { pool } from '../db';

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
  options: { method?: string; body?: unknown; token?: string; form?: FormData } = {}
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  let body: BodyInit | undefined;
  if (options.form) body = options.form;
  else if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const response = await fetch(`${BASE}${path}`, {
    method: options.method || (body ? 'POST' : 'GET'),
    headers,
    body,
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : {} };
}

const stamp = Date.now().toString(36);

interface Session {
  token: string;
  id: string;
  email: string;
  password: string;
}

async function register(tag: string, gender: 'female' | 'male'): Promise<Session> {
  const email = `fe-${tag}.${stamp}@connectplus.test`;
  const password = 'Passw0rd!2026';
  const response = await call('/auth/register', {
    method: 'POST',
    body: { email, password, displayName: `FE ${tag}`, gender },
  });
  if (response.status !== 201) {
    throw new Error(`register ${tag} failed: ${response.status} ${JSON.stringify(response.data)}`);
  }
  return { token: response.data.token, id: response.data.user.id, email, password };
}

async function earnings(token: string) {
  const response = await call('/female-earnings', { token });
  return response.data;
}

async function main(): Promise<void> {
  section('Health');
  const health = await call('/health');
  ok(health.status === 200 && health.data.ok === true, 'API and database are reachable', health.data);

  const adminPassword = process.env.ADMIN_PASSWORD || '';
  const adminLogin = await call('/admin/login', {
    method: 'POST',
    body: { username: 'admin', password: adminPassword },
  });
  if (adminLogin.status !== 200) throw new Error('admin login failed — set ADMIN_PASSWORD');
  const adminToken: string = adminLogin.data.token;

  const before = (await call('/admin/female-earnings', { token: adminToken })).data.settings;

  section('Accounts and verification');
  const verified = await register('verified', 'female');
  const unverified = await register('unverified', 'female');
  const male = await register('male', 'male');
  const male2 = await register('male2', 'male');
  ok(Boolean(verified.token && male.token), 'female and male accounts registered');

  const maleSubmit = await call('/female-earnings/verification', {
    method: 'POST',
    token: male.token,
    form: (() => {
      const form = new FormData();
      form.append('video', new Blob([Buffer.from('not-a-real-clip')], { type: 'video/webm' }), 'clip.webm');
      form.append('ageConfirmed', 'true');
      return form;
    })(),
  });
  ok(maleSubmit.status === 400 && maleSubmit.data.code === 'gender_not_female', 'a male account cannot request verification', maleSubmit.data);

  const noAge = await call('/female-earnings/verification', {
    method: 'POST',
    token: verified.token,
    form: (() => {
      const form = new FormData();
      form.append('video', new Blob([Buffer.from('clip')], { type: 'video/webm' }), 'clip.webm');
      return form;
    })(),
  });
  ok(noAge.status === 400 && noAge.data.code === 'age_required', 'the 18+ confirmation is mandatory', noAge.data);

  const submitted = await call('/female-earnings/verification', {
    method: 'POST',
    token: verified.token,
    form: (() => {
      const form = new FormData();
      form.append('video', new Blob([Buffer.from('verification-clip')], { type: 'video/webm' }), 'clip.webm');
      form.append('ageConfirmed', 'true');
      form.append('fullName', 'فحص التوثيق');
      return form;
    })(),
  });
  ok(submitted.status === 201 && submitted.data.verification.status === 'pending', 'the clip is submitted and the request is pending', submitted.data);

  const duplicate = await call('/female-earnings/verification', {
    method: 'POST',
    token: verified.token,
    form: (() => {
      const form = new FormData();
      form.append('video', new Blob([Buffer.from('clip2')], { type: 'video/webm' }), 'clip.webm');
      form.append('ageConfirmed', 'true');
      return form;
    })(),
  });
  ok(duplicate.status === 409 && duplicate.data.code === 'verification_pending', 'a second request while pending is refused', duplicate.data);

  const pendingEarnings = await earnings(verified.token);
  ok(pendingEarnings.verified === false, 'a pending request does not unlock earnings yet');

  const list = await call('/admin/female-earnings/verifications?status=pending', { token: adminToken });
  ok(
    list.data.verifications.some((row: any) => row.userId === verified.id && row.hasVideo),
    'the administration sees the pending request with its clip',
    list.data.verifications?.length
  );

  const approved = await call(`/admin/female-earnings/verifications/${verified.id}/review`, {
    method: 'POST',
    token: adminToken,
    body: { action: 'approve', note: 'مقبول' },
  });
  ok(approved.status === 200 && approved.data.status === 'verified', 'the general admin approves the verification', approved.data);

  const verifiedState = await earnings(verified.token);
  ok(verifiedState.verified === true, 'the approved account is now verified');
  const self = await call('/auth/me', { token: verified.token });
  ok(self.data.user.identityVerified === true, 'the gold identity badge flag travels with /auth/me', self.data.user?.identityVerified);

  section('Settings and wiring');
  const settingsPatch = await call('/admin/female-earnings/settings', {
    method: 'PATCH',
    token: adminToken,
    body: {
      enabled: true,
      messageReward: 5,
      giftReward: 50,
      giftDiamondStep: 1000,
      dailyMessageLimit: 200,
      diamondsPerUsd: 1,
      minWithdrawalUsd: 10,
      maxWithdrawalUsd: 100,
      videoRetentionDays: 90,
    },
  });
  ok(settingsPatch.status === 200 && settingsPatch.data.settings.messageReward === 5, 'the admin sets the reward rules', settingsPatch.data);

  // The chat requires a follow link; the test creates the real rows.
  await pool.query(
    `INSERT INTO follows (follower_id, following_id)
     VALUES ($1, $2), ($2, $1), ($3, $4), ($4, $3)
     ON CONFLICT DO NOTHING`,
    [male.id, verified.id, male.id, unverified.id]
  );

  const conversation = await call('/chat/conversations', {
    method: 'POST',
    token: male.token,
    body: { userId: verified.id },
  });
  const conversationId: string = conversation.data.conversationId;
  ok(conversation.status < 300 && Boolean(conversationId), 'a direct conversation opens between the male and the verified female');

  section('Message rewards (أرباح الرسائل)');
  const zero = await earnings(verified.token);
  ok(zero.wallet.totalEarned === 0, 'a new wallet starts at zero');

  const incoming = await call(`/chat/conversations/${conversationId}/messages`, {
    method: 'POST',
    token: male.token,
    body: { body: 'مرحبا، كيف حالك؟' },
  });
  ok(incoming.status === 201, 'the male sends a private message');
  const afterReceive = await earnings(verified.token);
  ok(afterReceive.wallet.totalEarned === 0, 'receiving a message alone pays nothing', afterReceive.wallet);

  const reply1 = await call(`/chat/conversations/${conversationId}/messages`, {
    method: 'POST',
    token: verified.token,
    body: { body: 'أهلاً، بخير شكراً' },
  });
  ok(reply1.status === 201, 'the verified female replies');
  const afterReply = await earnings(verified.token);
  ok(
    afterReply.wallet.messageEarned === 5 && afterReply.wallet.available === 5,
    'the reply pays exactly 5 earnings diamonds',
    afterReply.wallet
  );
  ok(
    afterReply.transactions.some(
      (row: any) => row.kind === 'message' && row.refId === incoming.data.message.id && row.amount === 5
    ),
    'the reward carries the incoming message as its unique reference',
    afterReply.transactions?.slice(0, 2)
  );

  const replyAgain = await call(`/chat/conversations/${conversationId}/messages`, {
    method: 'POST',
    token: verified.token,
    body: { body: 'رد ثانٍ على نفس الرسالة' },
  });
  ok(replyAgain.status === 201, 'a second reply is accepted as a message');
  const afterSecondReply = await earnings(verified.token);
  ok(
    afterSecondReply.wallet.messageEarned === 5,
    'the same incoming message can never pay twice',
    afterSecondReply.wallet
  );

  const incoming2 = await call(`/chat/conversations/${conversationId}/messages`, {
    method: 'POST',
    token: male.token,
    body: { body: 'رسالة جديدة' },
  });
  await call(`/chat/conversations/${conversationId}/messages`, {
    method: 'POST',
    token: verified.token,
    body: { body: 'رد على الرسالة الجديدة' },
  });
  const afterThird = await earnings(verified.token);
  ok(
    afterThird.wallet.messageEarned === 10 && Boolean(incoming2.data.message.id),
    'answering a new incoming message pays again',
    afterThird.wallet
  );

  // An unverified female answers a real message: nothing is credited.
  const conv2 = await call('/chat/conversations', {
    method: 'POST',
    token: male.token,
    body: { userId: unverified.id },
  });
  await call(`/chat/conversations/${conv2.data.conversationId}/messages`, {
    method: 'POST',
    token: male.token,
    body: { body: 'رسالة إلى حساب غير موثّق' },
  });
  await call(`/chat/conversations/${conv2.data.conversationId}/messages`, {
    method: 'POST',
    token: unverified.token,
    body: { body: 'رد من حساب غير موثّق' },
  });
  const unverifiedWallet = await earnings(unverified.token);
  ok(unverifiedWallet.wallet.totalEarned === 0, 'an unverified account earns nothing', unverifiedWallet.wallet);

  section('Gift rewards (أرباح الهدايا)');
  await call(`/admin/users/${male.id}/coins`, {
    method: 'POST',
    token: adminToken,
    body: { amount: 20000, note: 'female-earnings test' },
  });

  const giftRows = await pool.query<{ id: string; slug: string; price: number }>(
    `SELECT id, slug, price FROM gifts
     WHERE is_active AND currency = 'diamond' AND price IN (1000, 800, 500, 300)
     ORDER BY price DESC`
  );
  const giftOf = (price: number) => giftRows.rows.find((row) => Number(row.price) === price)!;
  const sendGift = (price: number, requestId: string) =>
    call('/gifts/send', {
      method: 'POST',
      token: male.token,
      body: { giftId: giftOf(price).id, conversationId, requestId },
    });

  const gift1000 = await sendGift(1000, `fe-gift-1000-${stamp}`);
  ok(gift1000.status === 201, 'a 1,000 diamond gift is sent', gift1000.data);
  const afterGift1000 = await earnings(verified.token);
  ok(
    afterGift1000.wallet.giftEarned === 50 && afterGift1000.wallet.giftProgress === 0,
    '1,000 gift diamonds pay 50 earnings diamonds',
    afterGift1000.wallet
  );

  const gift500 = await sendGift(500, `fe-gift-500-${stamp}`);
  const afterGift500 = await earnings(verified.token);
  ok(
    gift500.status === 201 && afterGift500.wallet.giftEarned === 50 && afterGift500.wallet.giftProgress === 500,
    'a 500 diamond gift keeps the remainder and pays nothing yet',
    afterGift500.wallet
  );

  const gift300 = await sendGift(300, `fe-gift-300-${stamp}`);
  const afterGift300 = await earnings(verified.token);
  ok(
    gift300.status === 201 && afterGift300.wallet.giftEarned === 50 && afterGift300.wallet.giftProgress === 800,
    'the remainder accumulates without loss',
    afterGift300.wallet
  );

  const gift800 = await sendGift(800, `fe-gift-800-${stamp}`);
  const afterGift800 = await earnings(verified.token);
  ok(
    gift800.status === 201 &&
      afterGift800.wallet.giftEarned === 100 &&
      afterGift800.wallet.giftProgress === 600,
    'crossing 1,000 pays 50 and carries the extra 600',
    afterGift800.wallet
  );

  const retry = await call('/gifts/send', {
    method: 'POST',
    token: male.token,
    body: { giftId: giftOf(800).id, conversationId, requestId: `fe-gift-800-${stamp}` },
  });
  const afterRetry = await earnings(verified.token);
  ok(
    retry.data.duplicate === true && afterRetry.wallet.giftEarned === 100,
    'a repeated gift request never credits twice',
    afterRetry.wallet
  );

  // A gift that cannot be paid: the male2 wallet is empty, so the send fails and
  // nothing may be credited.
  await pool.query(
    `INSERT INTO follows (follower_id, following_id)
     VALUES ($1, $2), ($2, $1) ON CONFLICT DO NOTHING`,
    [male2.id, verified.id]
  );
  const conv3 = await call('/chat/conversations', {
    method: 'POST',
    token: male2.token,
    body: { userId: verified.id },
  });
  const brokenGift = await call('/gifts/send', {
    method: 'POST',
    token: male2.token,
    body: {
      giftId: giftOf(1000).id,
      conversationId: conv3.data.conversationId,
      requestId: `fe-gift-broke-${stamp}`,
    },
  });
  const afterBroken = await earnings(verified.token);
  ok(
    brokenGift.status === 402 && afterBroken.wallet.giftEarned === 100,
    'a gift that cannot be paid credits nothing',
    { status: brokenGift.status, wallet: afterBroken.wallet }
  );

  section('Withdrawal (السحب بالدولار)');
  const available = afterBroken.wallet.available;
  ok(available === 110, 'the wallet holds 110 earnings diamonds (10 messages + 100 gifts)', available);

  const overMax = await call('/female-earnings/withdrawals', {
    method: 'POST',
    token: verified.token,
    body: { usd: 150, method: 'زين كاش', details: '0770 000 0000' },
  });
  ok(
    overMax.status === 400 && overMax.data.code === 'above_maximum',
    'a request above the 100$ ceiling is refused',
    overMax.data
  );

  const underMin = await call('/female-earnings/withdrawals', {
    method: 'POST',
    token: verified.token,
    body: { usd: 5, method: 'زين كاش', details: '0770 000 0000' },
  });
  ok(underMin.status === 400 && underMin.data.code === 'below_minimum', 'a request under the minimum is refused', underMin.data);

  const unverifiedWithdraw = await call('/female-earnings/withdrawals', {
    method: 'POST',
    token: unverified.token,
    body: { usd: 10, method: 'زين كاش', details: '0770 000 0000' },
  });
  ok(
    unverifiedWithdraw.status === 403 && unverifiedWithdraw.data.code === 'verification_required',
    'an unverified account cannot withdraw',
    unverifiedWithdraw.data
  );

  const request = await call('/female-earnings/withdrawals', {
    method: 'POST',
    token: verified.token,
    body: { usd: 10, method: 'زين كاش', details: '0770 000 0000' },
  });
  ok(request.status === 201 && request.data.withdrawal.status === 'pending', 'a 10$ withdrawal request is created', request.data);
  const held = await earnings(verified.token);
  ok(
    held.wallet.available === available - 10 && held.wallet.pending === 10,
    'the amount is held from the available balance at once',
    held.wallet
  );

  const approve = await call(`/admin/female-earnings/withdrawals/${request.data.withdrawal.id}/review`, {
    method: 'POST',
    token: adminToken,
    body: { action: 'approve', note: 'تم التحقق' },
  });
  ok(approve.status === 200 && approve.data.withdrawal.status === 'approved', 'the admin approves the request', approve.data);
  const approvedWallet = await earnings(verified.token);
  ok(
    approvedWallet.wallet.pending === 10 && approvedWallet.wallet.withdrawnUsd === 0,
    'approval alone never marks the money as withdrawn',
    approvedWallet.wallet
  );

  const paid = await call(`/admin/female-earnings/withdrawals/${request.data.withdrawal.id}/review`, {
    method: 'POST',
    token: adminToken,
    body: { action: 'paid', transferRef: 'TEST-TRF-1' },
  });
  ok(paid.status === 200 && paid.data.withdrawal.status === 'paid', 'the admin confirms the payment', paid.data);
  const paidWallet = await earnings(verified.token);
  ok(
    paidWallet.wallet.pending === 0 && paidWallet.wallet.withdrawnUsd === 10,
    'only a confirmed payment settles the hold',
    paidWallet.wallet
  );

  const second = await call('/female-earnings/withdrawals', {
    method: 'POST',
    token: verified.token,
    body: { usd: 10, method: 'آسيا حوالة', details: '0770 111 1111' },
  });
  const reject = await call(`/admin/female-earnings/withdrawals/${second.data.withdrawal.id}/review`, {
    method: 'POST',
    token: adminToken,
    body: { action: 'reject', note: 'بيانات غير صحيحة' },
  });
  const rejectedWallet = await earnings(verified.token);
  ok(
    reject.status === 200 &&
      rejectedWallet.wallet.pending === 0 &&
      rejectedWallet.wallet.available === available - 10,
    'a rejection releases the held amount back',
    rejectedWallet.wallet
  );

  section('Daily limit and suspension');
  await call('/admin/female-earnings/settings', {
    method: 'PATCH',
    token: adminToken,
    body: { dailyMessageLimit: 1 },
  });
  const beforeLimit = await earnings(verified.token);
  await call(`/chat/conversations/${conversationId}/messages`, {
    method: 'POST',
    token: male.token,
    body: { body: 'رسالة بعد تفعيل الحد' },
  });
  await call(`/chat/conversations/${conversationId}/messages`, {
    method: 'POST',
    token: verified.token,
    body: { body: 'رد بعد تفعيل الحد' },
  });
  const afterLimit = await earnings(verified.token);
  ok(
    afterLimit.wallet.messageEarned === beforeLimit.wallet.messageEarned,
    'the daily limit set by the admin is honoured',
    { before: beforeLimit.wallet.messageEarned, after: afterLimit.wallet.messageEarned }
  );
  await call('/admin/female-earnings/settings', {
    method: 'PATCH',
    token: adminToken,
    body: { dailyMessageLimit: 200 },
  });

  const pause = await call(`/admin/female-earnings/wallets/${verified.id}/pause`, {
    method: 'POST',
    token: adminToken,
    body: { paused: true, reason: 'اشتباه تلاعب' },
  });
  ok(pause.status === 200 && pause.data.paused === true, 'the admin suspends an account suspected of abuse');
  const beforePause = await earnings(verified.token);
  await call(`/chat/conversations/${conversationId}/messages`, {
    method: 'POST',
    token: male.token,
    body: { body: 'رسالة أثناء التعليق' },
  });
  await call(`/chat/conversations/${conversationId}/messages`, {
    method: 'POST',
    token: verified.token,
    body: { body: 'رد أثناء التعليق' },
  });
  const afterPause = await earnings(verified.token);
  ok(
    afterPause.wallet.messageEarned === beforePause.wallet.messageEarned && afterPause.wallet.paused === true,
    'a suspended account earns nothing until the admin resumes it',
    afterPause.wallet
  );
  await call(`/admin/female-earnings/wallets/${verified.id}/pause`, {
    method: 'POST',
    token: adminToken,
    body: { paused: false },
  });

  section('Administration overview');
  const overview = await call('/admin/female-earnings', { token: adminToken });
  ok(overview.status === 200 && overview.data.counts.verifiedAccounts >= 1, 'the panel reports the verified accounts', overview.data.counts);
  ok(overview.data.counts.messageTotal > 0 && overview.data.counts.giftTotal > 0, 'both reward streams are reported', overview.data.counts);
  ok(
    overview.data.audit.some((row: any) => row.action === 'verification_verified') &&
      overview.data.audit.some((row: any) => row.action === 'withdrawal_paid') &&
      overview.data.audit.some((row: any) => row.action === 'earnings_paused'),
    'every administrative action is written to the audit log',
    overview.data.audit?.map((row: any) => row.action)
  );

  const walletRow = overview.data.wallets.find((row: any) => row.userId === verified.id);
  ok(
    walletRow && walletRow.verification === 'verified' && walletRow.messageEarned > 0 && walletRow.giftEarned === 100,
    'the wallets list shows the real balances per account',
    walletRow
  );

  section('Cleanup');
  await call('/admin/female-earnings/settings', {
    method: 'PATCH',
    token: adminToken,
    body: before,
  });
  for (const account of [verified, unverified, male, male2]) {
    await call('/auth/me', { method: 'DELETE', token: account.token, body: { password: account.password } });
  }
  const gone = await pool.query('SELECT count(*)::int AS n FROM users WHERE email LIKE $1', [
    `fe-%-${stamp}@connectplus.test`,
  ]);
  ok(Number(gone.rows[0].n) === 0, 'test accounts and their rows are deleted', gone.rows[0]);
  await pool.end();

  console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed`);
  if (failures > 0) process.exit(1);
}

main().catch(async (error) => {
  console.error('\nFemale earnings run crashed:', error);
  try {
    await pool.end();
  } catch {
    /* already closed */
  }
  process.exit(1);
});
