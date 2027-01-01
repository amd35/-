/**
 * ICE TOPUP — end-to-end verification of the whole system against a running server.
 *
 *   docker compose exec -T api npx tsx src/tests/topup.ts
 *
 * It registers four real accounts (two members, two agencies), assigns both agencies
 * with the admin token, and drives every flow that matters:
 *  - the public directory, the blue verification badge and the agency contact details,
 *  - the server price quote and the min/max limits,
 *  - buying stock from the administration (nothing is added before the approval),
 *  - a member request → proof → «تأكيد استلام المبلغ» → «تنفيذ الشحن»,
 *  - the wallet credited once, the stock deducted once, the invoice number,
 *  - an insufficient stock refusal, an unconfirmed shipment refusal,
 *  - privacy between agencies, the admin freeze, ratings and reports.
 * Everything it creates is deleted at the end.
 */
export {};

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
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method: options.method || (options.body !== undefined || options.form ? 'POST' : 'GET'),
    headers,
    body: options.form ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : {} };
}

interface Session {
  token: string;
  id: string;
  email: string;
  password: string;
  username: string;
}

const stamp = Date.now().toString(36);

async function register(tag: string): Promise<Session> {
  const email = `topup.${tag}.${stamp}@connectplus.test`;
  const password = 'Passw0rd!2026';
  const response = await call('/auth/register', {
    method: 'POST',
    body: { email, password, displayName: `Ice ${tag}`, gender: 'female' },
  });
  if (response.status !== 201) {
    throw new Error(`register ${tag} failed: ${response.status} ${JSON.stringify(response.data)}`);
  }
  const token = response.data.token;
  const me = await call('/auth/me', { token });
  return { token, id: response.data.user.id, email, password, username: me.data.user.username };
}

async function me(token: string) {
  return (await call('/auth/me', { token })).data;
}

function pngBlob(): Blob {
  const bytes = Uint8Array.from(
    atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    ),
    (char) => char.charCodeAt(0)
  );
  return new Blob([bytes], { type: 'image/png' });
}

async function main(): Promise<void> {
  section('Health');
  const health = await call('/health');
  ok(health.status === 200 && health.data.ok === true, 'API and database are reachable', health.data);

  section('Accounts');
  const member = await register('ice');
  const other = await register('iceb');
  const agency = await register('agnt');
  const rival = await register('agntb');
  ok(Boolean(member.token && other.token && agency.token && rival.token), 'four real accounts registered');

  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) {
    console.error('\nICE TOPUP needs the admin password to assign an agency.');
    process.exit(1);
  }
  const login = await call('/admin/login', {
    method: 'POST',
    body: { username: 'admin', password: adminPassword },
  });
  const adminToken: string = login.data.token;
  ok(login.status === 200 && Boolean(adminToken), 'admin signs in with the configured password');

  section('Agencies');
  const assigned = await call('/admin/agents', {
    method: 'POST',
    token: adminToken,
    body: { userId: agency.id, commissionPercent: 10 },
  });
  ok(assigned.status === 201, 'the administration assigned the first agency', assigned.data);
  const assignedRival = await call('/admin/agents', {
    method: 'POST',
    token: adminToken,
    body: { userId: rival.id, commissionPercent: 10 },
  });
  ok(assignedRival.status === 201, 'the administration assigned the second agency');

  const profile = await call('/topup/agent/profile', {
    method: 'PATCH',
    token: agency.token,
    body: { whatsapp: '07701234567', telegram: '@yalla_agent', bio: 'شحن سريع 24 ساعة' },
  });
  ok(
    profile.status === 200 && profile.data.profile?.whatsapp === '07701234567',
    'the agency saved its own contact details',
    profile.data
  );

  const directory = await call('/topup/agents', { token: member.token });
  const card = (directory.data.agents ?? []).find((row: { id: string }) => row.id === agency.id);
  ok(Boolean(card), 'the agency appears in the public directory', directory.data.agents);
  ok(card?.whatsapp === '07701234567' && card?.telegram === '@yalla_agent', 'the card carries the contact handles', card);
  ok(card?.verified === false, 'a new agency is not verified', card);
  ok(
    card && card.stock === undefined && card.purchases === undefined,
    'the public card exposes no financial data about the agency'
  );

  const notVerifiedFilter = await call('/topup/agents?verified=1', { token: member.token });
  ok(
    !(notVerifiedFilter.data.agents ?? []).some((row: { id: string }) => row.id === agency.id),
    'the verified filter excludes an unverified agency'
  );

  const verify = await call(`/admin/topup/agents/${agency.id}/verify`, {
    method: 'POST',
    token: adminToken,
    body: { verified: true },
  });
  ok(verify.status === 200 && verify.data.agent?.verified === true, 'the administration granted the blue badge', verify.data);

  const verifiedFilter = await call('/topup/agents?verified=1', { token: member.token });
  ok(
    (verifiedFilter.data.agents ?? []).some((row: { id: string }) => row.id === agency.id),
    'the verified agency is listed under the badge filter'
  );

  const selfVerify = await call(`/admin/topup/agents/${agency.id}/verify`, {
    method: 'POST',
    token: agency.token,
    body: { verified: true },
  });
  ok(selfVerify.status === 401 || selfVerify.status === 403, 'an agency cannot verify itself', selfVerify.data);

  section('Desk, quote and limits');
  const desk = await call('/topup/desk', { token: member.token });
  const settings = desk.data.settings;
  ok(desk.status === 200 && settings?.pricePer1000Iqd > 0, 'desk returns the live rate', settings);
  ok(desk.data.me?.accountId === member.username, 'desk carries the caller account ID automatically', desk.data.me);
  ok(desk.data.me?.balance === 0, 'a new wallet starts at 0 diamonds', desk.data.me);

  const rate = settings.pricePer1000Iqd as number;
  const minDiamonds = settings.minDiamonds as number;
  const maxDiamonds = settings.maxDiamonds as number;

  const quoted = await call('/topup/quote', { token: member.token, body: { diamonds: 1000 } });
  ok(quoted.data.amountIqd === Math.round((1000 * rate) / 1000), 'the server prices 1000 diamonds', quoted.data);
  const belowMin = await call('/topup/quote', {
    token: member.token,
    body: { diamonds: Math.max(1, minDiamonds - 1) },
  });
  ok(belowMin.status === 400 && belowMin.data.code === 'below_min', 'an amount below the minimum is refused', belowMin.data);
  const aboveMax = await call('/topup/quote', { token: member.token, body: { diamonds: maxDiamonds + 1 } });
  ok(aboveMax.status === 400 && aboveMax.data.code === 'above_max', 'an amount above the maximum is refused', aboveMax.data);

  section('Agency stock: buying from the administration');
  const buy = await call('/topup/agent/purchases', {
    method: 'POST',
    token: agency.token,
    body: { diamonds: 20_000, method: 'زين كاش' },
  });
  ok(buy.status === 201 && Boolean(buy.data.purchase?.id), 'the agency sent a stock purchase', buy.data);
  const purchaseId: string = buy.data.purchase.id;

  const duplicateBuy = await call('/topup/agent/purchases', {
    method: 'POST',
    token: agency.token,
    body: { diamonds: 5_000 },
  });
  ok(duplicateBuy.status === 409 && duplicateBuy.data.code === 'purchase_pending', 'a second open purchase is refused', duplicateBuy.data);

  const purchaseForm = new FormData();
  purchaseForm.append('file', pngBlob(), 'buy.png');
  const buyProof = await call(`/topup/agent/purchases/${purchaseId}/proof`, {
    method: 'POST',
    token: agency.token,
    form: purchaseForm,
  });
  ok(buyProof.status === 201, 'the agency uploaded the payment proof', buyProof.data);

  const stockBefore = await call('/topup/agent/stock', { token: agency.token });
  ok(stockBefore.data.stock?.diamonds === 0, 'nothing reaches the stock before the approval', stockBefore.data.stock);

  const memberApprove = await call(`/admin/topup/purchases/${purchaseId}/approve`, {
    method: 'POST',
    token: member.token,
  });
  ok(memberApprove.status === 401 || memberApprove.status === 403, 'a member cannot approve a purchase', memberApprove.data);

  const approvedBuy = await call(`/admin/topup/purchases/${purchaseId}/approve`, {
    method: 'POST',
    token: adminToken,
    body: { note: 'تم استلام المبلغ' },
  });
  ok(approvedBuy.status === 200 && approvedBuy.data.status === 'approved', 'the administration approved the purchase', approvedBuy.data);
  ok(Boolean(approvedBuy.data.invoiceNo), 'the purchase got an invoice number', approvedBuy.data);

  const stockAfter = await call('/topup/agent/stock', { token: agency.token });
  ok(stockAfter.data.stock?.diamonds === 20_000, 'the stock received exactly the purchased diamonds', stockAfter.data.stock);
  ok(stockAfter.data.stock?.purchased === 20_000, 'the purchased total was recorded', stockAfter.data.stock);
  const buyLedger = (stockAfter.data.ledger ?? [])[0];
  ok(
    buyLedger?.kind === 'purchase' && buyLedger?.before === 0 && buyLedger?.after === 20_000,
    'the stock ledger records the balance before and after',
    buyLedger
  );

  const approveAgain = await call(`/admin/topup/purchases/${purchaseId}/approve`, {
    method: 'POST',
    token: adminToken,
  });
  ok(approveAgain.status === 409, 'a purchase can never be credited twice', approveAgain.data);
  const stockUnchanged = await call('/topup/agent/stock', { token: agency.token });
  ok(stockUnchanged.data.stock?.diamonds === 20_000, 'the refused retry left the stock unchanged');

  section('Member request → proof → confirm → ship');
  const diamonds = 5000;
  const created = await call('/topup/requests', {
    method: 'POST',
    token: member.token,
    body: { agentId: agency.id, diamonds, note: 'شحن تجريبي', contact: '07700000000' },
  });
  ok(created.status === 201 && Boolean(created.data.request?.id), 'the member created a top-up request', created.data);
  const requestId: string = created.data.request.id;
  ok(
    created.data.request.amountIqd === Math.round((diamonds * rate) / 1000),
    'the request price is the server price',
    created.data.request
  );

  const duplicate = await call('/topup/requests', {
    method: 'POST',
    token: member.token,
    body: { agentId: agency.id, diamonds },
  });
  ok(duplicate.status === 409 && duplicate.data.code === 'request_pending', 'a second open request is refused', duplicate.data);

  const form = new FormData();
  form.append('file', pngBlob(), 'proof.png');
  const proof = await call(`/topup/requests/${requestId}/proof`, {
    method: 'POST',
    token: member.token,
    form,
  });
  ok(proof.status === 201 && proof.data.status === 'reviewing', 'a real payment proof was uploaded', proof.data);

  const queue = await call('/topup/agent', { token: agency.token });
  ok(
    (queue.data.queue ?? []).some((row: { id: string }) => row.id === requestId),
    'the request appears in the agency queue',
    queue.data.queue
  );
  ok(
    (queue.data.queue ?? []).some(
      (row: { user?: { username?: string } }) => row.user?.username === member.username
    ),
    'the queue shows the member real account ID'
  );
  ok(queue.data.stock?.diamonds === 20_000, 'the queue payload carries the agency stock', queue.data.stock);

  const rivalQueue = await call('/topup/agent', { token: rival.token });
  ok(
    !(rivalQueue.data.queue ?? []).some((row: { id: string }) => row.id === requestId),
    'another agency never sees this request',
    rivalQueue.data.queue
  );

  const outsider = await call(`/topup/agent/requests/${requestId}/confirm`, {
    method: 'POST',
    token: member.token,
  });
  ok(outsider.status === 403 && outsider.data.code === 'not_agent', 'a member cannot confirm a request', outsider.data);

  const rivalShip = await call(`/topup/agent/requests/${requestId}/ship`, {
    method: 'POST',
    token: rival.token,
  });
  ok(rivalShip.status === 404, 'another agency cannot ship this request', rivalShip.data);

  const earlyShip = await call(`/topup/agent/requests/${requestId}/ship`, {
    method: 'POST',
    token: agency.token,
  });
  ok(earlyShip.status === 409 && earlyShip.data.code === 'not_confirmed', 'shipping needs the payment confirmation first', earlyShip.data);

  const confirmed = await call(`/topup/agent/requests/${requestId}/confirm`, {
    method: 'POST',
    token: agency.token,
    body: { agentNote: 'تم التحقق من الدفع' },
  });
  ok(confirmed.status === 200 && confirmed.data.status === 'confirmed', 'the agency confirmed receiving the payment', confirmed.data);
  const afterConfirm = await me(member.token);
  ok(afterConfirm.wallet.balance === 0, 'confirming alone credits nothing', afterConfirm.wallet);

  const shipped = await call(`/topup/agent/requests/${requestId}/ship`, {
    method: 'POST',
    token: agency.token,
  });
  ok(shipped.status === 200 && shipped.data.status === 'approved', 'the agency shipped the request', shipped.data);
  ok(shipped.data.diamonds === diamonds, 'the shipped amount is the requested diamonds', shipped.data);
  ok(Boolean(shipped.data.invoiceNo), 'the shipment got an invoice number', shipped.data);

  const afterShip = await me(member.token);
  ok(afterShip.wallet.balance === diamonds, `the wallet received exactly ${diamonds} diamonds`, afterShip.wallet);

  const stockShipped = await call('/topup/agent/stock', { token: agency.token });
  ok(
    stockShipped.data.stock?.diamonds === 20_000 - diamonds,
    'the diamonds left the agency stock',
    stockShipped.data.stock
  );
  ok(stockShipped.data.stock?.shipped === diamonds, 'the shipped total was recorded', stockShipped.data.stock);

  const shipAgain = await call(`/topup/agent/requests/${requestId}/ship`, {
    method: 'POST',
    token: agency.token,
  });
  ok(shipAgain.status === 409, 'a shipment can never be executed twice', shipAgain.data);
  const afterRetry = await me(member.token);
  ok(afterRetry.wallet.balance === diamonds, 'the refused retry credited nothing', afterRetry.wallet);
  const stockAfterRetry = await call('/topup/agent/stock', { token: agency.token });
  ok(
    stockAfterRetry.data.stock?.diamonds === 20_000 - diamonds,
    'the refused retry deducted nothing from the stock'
  );

  const ledger = await call('/wallet/transactions?limit=20', { token: member.token });
  const topupRow = (ledger.data.transactions ?? []).find((row: { type: string }) => row.type === 'topup');
  ok(Boolean(topupRow), 'the credit is a real wallet ledger row', topupRow);

  section('Insufficient stock');
  const bigRequest = await call('/topup/requests', {
    method: 'POST',
    token: other.token,
    body: { agentId: agency.id, diamonds: 100_000 },
  });
  ok(bigRequest.status === 201, 'a second member opened a large request', bigRequest.data);
  const bigId: string = bigRequest.data.request.id;
  await call(`/topup/agent/requests/${bigId}/confirm`, { method: 'POST', token: agency.token });
  const noStock = await call(`/topup/agent/requests/${bigId}/ship`, {
    method: 'POST',
    token: agency.token,
  });
  ok(noStock.status === 402 && noStock.data.code === 'insufficient_stock', 'shipping is refused without enough stock', noStock.data);
  const otherWallet = await me(other.token);
  ok(otherWallet.wallet.balance === 0, 'the member received nothing when the stock was short', otherWallet.wallet);
  const stockIntact = await call('/topup/agent/stock', { token: agency.token });
  ok(stockIntact.data.stock?.diamonds === 20_000 - diamonds, 'the stock was not touched by the refusal');

  section('Reject, cancel and the admin freeze');
  // A confirmed request stays live, so a new one is opened by the other member only
  // after their request is closed; the member drives the rest of the flows.
  const rejected = await call('/topup/requests', {
    method: 'POST',
    token: member.token,
    body: { agentId: agency.id, diamonds: 1000 },
  });
  const rejectedId: string = rejected.data.request.id;
  const rejectResult = await call(`/topup/agent/requests/${rejectedId}/reject`, {
    method: 'POST',
    token: agency.token,
    body: { agentNote: 'الإثبات غير واضح' },
  });
  ok(rejectResult.status === 200 && rejectResult.data.status === 'rejected', 'the agency rejected the request', rejectResult.data);
  const afterReject = await me(member.token);
  ok(afterReject.wallet.balance === diamonds, 'a rejected request credits nothing', afterReject.wallet);

  const third = await call('/topup/requests', {
    method: 'POST',
    token: member.token,
    body: { agentId: agency.id, diamonds: 2000 },
  });
  const thirdId: string = third.data.request.id;
  const cancelled = await call(`/topup/requests/${thirdId}/cancel`, { method: 'POST', token: member.token });
  ok(cancelled.status === 200 && cancelled.data.status === 'cancelled', 'the member cancelled the request', cancelled.data);
  const confirmCancelled = await call(`/topup/agent/requests/${thirdId}/confirm`, {
    method: 'POST',
    token: agency.token,
  });
  ok(confirmCancelled.status === 409, 'a cancelled request cannot be confirmed', confirmCancelled.data);

  const fourth = await call('/topup/requests', {
    method: 'POST',
    token: member.token,
    body: { agentId: agency.id, diamonds: 1500 },
  });
  const fourthId: string = fourth.data.request.id;
  const frozen = await call(`/admin/topup/requests/${fourthId}/suspend`, {
    method: 'POST',
    token: adminToken,
    body: { note: 'مراجعة' },
  });
  ok(frozen.status === 200 && frozen.data.status === 'suspended', 'the administration froze the request', frozen.data);
  const frozenConfirm = await call(`/topup/agent/requests/${fourthId}/confirm`, {
    method: 'POST',
    token: agency.token,
  });
  ok(
    frozenConfirm.status === 409 && frozenConfirm.data.code === 'request_suspended',
    'a frozen request cannot be processed',
    frozenConfirm.data
  );
  const released = await call(`/admin/topup/requests/${fourthId}/release`, {
    method: 'POST',
    token: adminToken,
  });
  ok(released.status === 200, 'the administration released the request', released.data);

  section('Ratings and reports');
  const earlyRating = await call(`/topup/requests/${fourthId}/rating`, {
    method: 'POST',
    token: member.token,
    body: { stars: 5 },
  });
  ok(
    earlyRating.status === 403 && earlyRating.data.code === 'topup_not_completed',
    'a rating needs a completed top-up',
    earlyRating.data
  );

  const rating = await call(`/topup/requests/${requestId}/rating`, {
    method: 'POST',
    token: member.token,
    body: { stars: 5, comment: 'شحن سريع وممتاز' },
  });
  ok(rating.status === 201 && rating.data.stars === 5, 'the member rated the completed top-up', rating.data);

  const ratingAgain = await call(`/topup/requests/${requestId}/rating`, {
    method: 'POST',
    token: member.token,
    body: { stars: 1 },
  });
  ok(ratingAgain.status === 409 && ratingAgain.data.code === 'already_rated', 'a top-up can be rated once', ratingAgain.data);

  const otherRate = await call(`/topup/requests/${requestId}/rating`, {
    method: 'POST',
    token: other.token,
    body: { stars: 1 },
  });
  ok(otherRate.status === 404, 'another member cannot rate that operation', otherRate.data);

  const ratedCard = await call(`/topup/agents/${agency.id}`, { token: member.token });
  ok(
    ratedCard.data.agent?.rating?.average === 5 && ratedCard.data.agent?.rating?.count === 1,
    'the public card shows the real rating',
    ratedCard.data.agent?.rating
  );
  const ratingsList = await call(`/topup/agents/${agency.id}/ratings`, { token: member.token });
  ok(
    (ratingsList.data.ratings ?? [])[0]?.comment === 'شحن سريع وممتاز',
    'the rating appears in the public list',
    ratingsList.data.ratings
  );

  const report = await call(`/topup/agents/${agency.id}/report`, {
    method: 'POST',
    token: member.token,
    body: { reason: 'تأخر في الرد', requestId: fourthId },
  });
  ok(report.status === 201, 'a member reported the agency', report.data);

  const panel = await call('/admin/topup', { token: adminToken });
  ok(panel.status === 200 && (panel.data.reports ?? []).length > 0, 'the administration sees the report', panel.data.reports?.length);
  const reportId = panel.data.reports[0].id;
  const resolved = await call(`/admin/topup/reports/${reportId}/resolve`, {
    method: 'POST',
    token: adminToken,
    body: { status: 'resolved' },
  });
  ok(resolved.status === 200 && resolved.data.status === 'resolved', 'the administration resolved the report', resolved.data);
  ok(
    (panel.data.ratings ?? []).some((row: { stars: number }) => row.stars === 5),
    'the administration sees the ratings'
  );
  ok(
    (panel.data.agents ?? []).some((row: { id: string; stock: number }) => row.id === agency.id && row.stock === 15_000),
    'the panel shows each agency stock',
    panel.data.agents
  );

  section('Settings and celebration levels');
  const saved = await call('/admin/topup/settings', {
    method: 'PATCH',
    token: adminToken,
    body: { celebrationMediumFrom: 4000, celebrationEpicFrom: 90_000 },
  });
  ok(
    saved.data.settings?.celebrationMediumFrom === 4000 && saved.data.settings?.celebrationEpicFrom === 90_000,
    'the administration changed the celebration levels',
    saved.data.settings
  );
  await call('/admin/topup/settings', {
    method: 'PATCH',
    token: adminToken,
    body: { celebrationMediumFrom: 5000, celebrationEpicFrom: 100_000 },
  });

  const auto = await call('/topup/auto', { method: 'POST', token: member.token });
  ok(
    auto.status === 503 && auto.data.code === 'auto_unavailable',
    'automated top-up refuses to pretend without a configured provider',
    auto.data
  );

  section('Cleanup (deletes the four test accounts)');
  const deletions = await Promise.all(
    [member, other, agency, rival].map((session) =>
      call('/auth/me', {
        method: 'DELETE',
        token: session.token,
        body: { password: session.password },
      })
    )
  );
  ok(
    deletions.every((result) => result.status === 200),
    'test accounts deleted'
  );

  console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error('\nICE TOPUP run crashed:', error);
  process.exit(1);
});
