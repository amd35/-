/**
 * ROYAL LEVEL & REWARDS — end-to-end verification against the running server.
 *
 *   docker compose exec -T api npx tsx src/tests/royal.ts
 *
 * It registers throwaway accounts, delivers the real level rewards, forces a
 * confirmed recharge and a real diamond consumption row, drives a multi-level
 * promotion, the monthly review, the royal identities (5-digit → 4-digit →
 * final), the vault equip, an exceptional admin grant and the admin audit log.
 * Every account it creates is deleted at the end.
 */
import { q } from '../db';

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
  options: { method?: string; body?: unknown; token?: string; admin?: boolean } = {}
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

interface Session {
  token: string;
  id: string;
  email: string;
  password: string;
}

const stamp = Date.now().toString(36);

async function register(tag: string): Promise<Session> {
  const email = `royal.${tag}.${stamp}@connectplus.test`;
  const password = 'Passw0rd!2026';
  const response = await call('/auth/register', {
    method: 'POST',
    body: {
      email,
      password,
      displayName: `Royal ${tag}`,
      gender: 'male',
      username: `r${tag}${stamp}`.slice(0, 20),
    },
  });
  if (response.status !== 201) {
    throw new Error(`register ${tag} failed: ${response.status} ${JSON.stringify(response.data)}`);
  }
  return { token: response.data.token, id: response.data.user.id, email, password };
}

interface RoyalView {
  level: number;
  royalId: string | null;
  royalIdFinal: boolean;
  totals: { recharge: number; consumption: number; total: number };
  claims: { id: string; level: number; kind: string; name: string; amount: number }[];
  currentRewards: { id: string; kind: string; name: string; amount: number }[];
  vault: {
    items: { id: string; kind: string; name: string; equipped: boolean }[];
    cosmetics: { id: string; name: string; category: string; equipped: boolean }[];
  };
  idHistory: { royalId: string; status: string }[];
  history: { level: number; source: string }[];
}

async function royal(token: string): Promise<RoyalView> {
  const response = await call<RoyalView>('/royal', { token });
  if (response.status !== 200) {
    throw new Error(`GET /royal failed: ${response.status} ${JSON.stringify(response.data)}`);
  }
  return response.data;
}

async function wallet(token: string): Promise<{ balance: number; gold: number }> {
  const response = await call('/auth/me', { token });
  return response.data.wallet;
}

async function adminToken(): Promise<string> {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) throw new Error('ADMIN_PASSWORD is not set in the api container');
  const response = await call('/admin/login', {
    method: 'POST',
    body: { username: 'admin', password },
  });
  if (response.status !== 200) {
    throw new Error(`admin login failed: ${response.status} ${JSON.stringify(response.data)}`);
  }
  return response.data.token;
}

async function setLevel(admin: string, userId: string, level: number, pinned = false): Promise<void> {
  const response = await call(`/admin/royal/users/${userId}/level`, {
    method: 'POST',
    token: admin,
    body: { level, pinned, note: 'اختبار آلي' },
  });
  if (response.status !== 200) {
    throw new Error(`set level failed: ${response.status} ${JSON.stringify(response.data)}`);
  }
}

/** A confirmed recharge row, exactly the shape a paid order leaves behind. */
async function paidOrder(userId: string, coins: number): Promise<void> {
  await q(
    `INSERT INTO payment_orders (user_id, coins, amount, currency, provider, status, paid_at)
     VALUES ($1, $2, 0, 'IQD', 'test', 'paid', now())`,
    [userId, coins]
  );
}

async function run(): Promise<void> {
  section('Setup');
  const admin = await adminToken();
  const alice = await register('a');
  const bob = await register('b');
  ok(Boolean(admin), 'admin session ready');
  ok(Boolean(alice.id && bob.id), 'two throwaway accounts registered');

  section('Level 1 + its real reward');
  const before = await wallet(alice.token);
  const first = await royal(alice.token);
  ok(first.level === 1, 'new account starts at royal level 1', first.level);
  ok(first.royalId !== null && first.royalId.length === 5, 'level 1..30 issues a 5-digit identity', first.royalId);
  const level1 = first.currentRewards.find((reward) => reward.kind === 'diamonds');
  ok(Boolean(level1) && level1!.amount > 0, 'level 1 has a real diamond reward', level1);
  const after = await wallet(alice.token);
  ok(after.balance === before.balance + Number(level1!.amount), 'level 1 diamonds reached the real wallet', {
    before: before.balance,
    after: after.balance,
  });
  const claimsAfterFirst = first.claims.length;
  ok(first.claims.some((claim) => claim.level === 1), 'the level 1 reward is in the reward log');

  const second = await royal(alice.token);
  ok(second.claims.length === claimsAfterFirst, 'reloading /royal never pays the same reward twice', {
    before: claimsAfterFirst,
    after: second.claims.length,
  });

  section('Confirmed recharge only');
  await paidOrder(alice.id, 50_000_000);
  await q(
    `INSERT INTO payment_orders (user_id, coins, amount, currency, provider, status)
     VALUES ($1, 999999999, 0, 'IQD', 'test', 'pending')`,
    [alice.id]
  );
  await q(
    `INSERT INTO payment_orders (user_id, coins, amount, currency, provider, status)
     VALUES ($1, 888888888, 0, 'IQD', 'test', 'refunded')`,
    [alice.id]
  );
  const promoted = await royal(alice.token);
  ok(promoted.totals.recharge === 50_000_000, 'pending/refunded orders are excluded from the recharge total', promoted.totals);
  ok(promoted.level === 2, 'the confirmed recharge promoted the account to level 2', promoted.level);
  ok(promoted.claims.some((claim) => claim.level === 2), 'the level 2 reward was delivered on promotion');

  section('Real diamond consumption');
  const roomResponse = await call('/rooms', {
    method: 'POST',
    token: alice.token,
    body: { name: `غرفة اختبار ملكي ${stamp}` },
  });
  const roomId = roomResponse.data.room.id as string;
  const gift = (
    await q<{ id: string; name: string; price: number }>(
      'SELECT id, name, price FROM gifts WHERE is_active = true ORDER BY price LIMIT 1'
    )
  )[0];
  const send = (
    await q<{ id: string }>(
      `INSERT INTO gift_sends
         (request_id, gift_id, sender_id, recipient_id, coins, gift_name, room_id, currency)
       VALUES ($1, $2, $3, $4, 300000000, $5, $6, 'diamond')
       RETURNING id`,
      [`royal-test-${stamp}`, gift.id, alice.id, bob.id, gift.name, roomId]
    )
  )[0];
  await q(
    `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, ref_type, ref_id)
     VALUES ($1, 'gift_send', -300000000, 300000000, 0, 'gift_send', $2)`,
    [alice.id, send.id]
  );
  const consumed = await royal(alice.token);
  ok(consumed.totals.consumption === 300_000_000, 'real room-gift diamonds count as consumption', consumed.totals);
  ok(consumed.level >= 4, 'recharge + consumption promote across several levels at once', consumed.level);
  const jumpClaims = consumed.claims.length;
  ok(consumed.claims.some((claim) => claim.level === 3) && consumed.claims.some((claim) => claim.level === 4),
    'every crossed level received its own reward');
  const again = await royal(alice.token);
  ok(again.claims.length === jumpClaims, 'a multi-level jump is never paid twice', {
    before: jumpClaims,
    after: again.claims.length,
  });

  section('Monthly review (one level down, level 50 stays)');
  await setLevel(admin, bob.id, 10);
  const bobLevel10 = await royal(bob.token);
  ok(bobLevel10.level === 10, 'admin set the level to 10', bobLevel10.level);
  const claimsBeforeDecay = bobLevel10.claims.length;
  const vaultBeforeDecay = bobLevel10.vault.items.length + bobLevel10.vault.cosmetics.length;
  await q(
    `UPDATE user_royal_state SET cycle_start = (now() AT TIME ZONE 'Asia/Baghdad')::date - 40 WHERE user_id = $1`,
    [bob.id]
  );
  const cycle = await call('/admin/royal/run-cycle', { method: 'POST', token: admin });
  ok(cycle.status === 200 && cycle.data.reviewed >= 1, 'the monthly review ran', cycle.data);
  const decayed = await royal(bob.token);
  ok(decayed.level === 9, 'an inactive member drops exactly one level', decayed.level);
  ok(decayed.claims.length === claimsBeforeDecay, 'the monthly drop never removes a delivered reward');
  ok(
    decayed.vault.items.length + decayed.vault.cosmetics.length >= vaultBeforeDecay,
    'the vault keeps everything after a drop'
  );

  await setLevel(admin, bob.id, 50);
  await q(
    `UPDATE user_royal_state SET cycle_start = (now() AT TIME ZONE 'Asia/Baghdad')::date - 40 WHERE user_id = $1`,
    [bob.id]
  );
  await call('/admin/royal/run-cycle', { method: 'POST', token: admin });
  const top = await royal(bob.token);
  ok(top.level === 50, 'level 50 never drops in the monthly review', top.level);

  await setLevel(admin, bob.id, 10);
  await paidOrder(bob.id, 10_000_000);
  await q(
    `UPDATE user_royal_state SET cycle_start = (now() AT TIME ZONE 'Asia/Baghdad')::date - 40 WHERE user_id = $1`,
    [bob.id]
  );
  await call('/admin/royal/run-cycle', { method: 'POST', token: admin });
  const active = await royal(bob.token);
  ok(active.level >= 10, 'a member who recharged in the cycle keeps the level', active.level);

  section('Royal identities (5-digit → 4-digit → final)');
  await setLevel(admin, alice.id, 40);
  const alice40 = await royal(alice.token);
  ok(alice40.level === 40, 'level 40 applied');
  ok(Boolean(alice40.royalId) && alice40.royalId!.length === 4, 'level 40 issues a 4-digit royal identity', alice40.royalId);
  ok(alice40.idHistory.some((row) => row.status === 'replaced' && row.royalId.length === 5),
    'the previous 5-digit identity is archived, not deleted');

  await setLevel(admin, alice.id, 50);
  const alice50 = await royal(alice.token);
  ok(alice50.level === 50, 'level 50 applied');
  ok(alice50.royalIdFinal === false, 'the automatic level-50 identity is not final yet');
  const wanted = alice50.royalId === '9876' ? '9877' : '9876';
  const request = await call('/royal/id-request', {
    method: 'POST',
    token: alice.token,
    body: { royalId: wanted },
  });
  ok(request.status === 201, 'level 50 can request a chosen 4-digit identity', request.data);
  const pending = await royal(alice.token);
  ok(pending.idHistory.length >= 0 && Boolean(pending.royalIdFinal) === false, 'the request waits for the admin');
  const requests = await call<{ requests: { id: string; royal_id: string; status: string }[] }>('/admin/royal', {
    token: admin,
  });
  const mine = requests.data.requests.find((row) => row.royal_id === wanted && row.status === 'pending');
  ok(Boolean(mine), 'the request is visible in the admin panel');
  const review = await call(`/admin/royal/id-requests/${mine!.id}/review`, {
    method: 'POST',
    token: admin,
    body: { approve: true, adminNote: 'اختبار آلي' },
  });
  ok(review.status === 200, 'the admin approved the identity');
  const approved = await royal(alice.token);
  ok(approved.royalId === wanted && approved.royalIdFinal, 'the approved identity is final on the account', approved.royalId);
  const secondRequest = await call('/royal/id-request', {
    method: 'POST',
    token: alice.token,
    body: { royalId: wanted === '9876' ? '9877' : '9876' },
  });
  ok(secondRequest.status === 409, 'a final identity can never be requested again', secondRequest.status);

  const fresh = (
    await q<{ code: string }>(
      `SELECT g::text AS code FROM generate_series(1000, 9999) g
        WHERE NOT EXISTS (SELECT 1 FROM user_royal_state WHERE royal_id = g::text)
        LIMIT 1`
    )
  )[0].code;
  const setId = await call(`/admin/royal/users/${alice.id}/id`, {
    method: 'POST',
    token: admin,
    body: { royalId: fresh, final: true, reason: 'اختبار آلي' },
  });
  ok(setId.status === 200, 'the admin can set a royal identity', setId.data);
  const duplicate = await call(`/admin/royal/users/${bob.id}/id`, {
    method: 'POST',
    token: admin,
    body: { royalId: fresh, final: false, reason: 'اختبار التكرار' },
  });
  ok(duplicate.status === 409, 'the same identity can never belong to two members', duplicate.status);

  section('Rewards reached the real systems');
  const rich = await royal(alice.token);
  ok(rich.vault.items.some((item) => item.kind === 'title'), 'titles landed in the vault');
  ok(rich.vault.items.some((item) => item.kind === 'crown'), 'crowns landed in the vault');
  ok(rich.vault.cosmetics.some((item) => item.category === 'entry'), 'entry animations landed in the collection');
  ok(rich.vault.cosmetics.some((item) => item.category === 'frame'), 'frames landed in the collection');
  const bag = await q<{ quantity: number }>('SELECT quantity FROM gift_bag WHERE user_id = $1', [alice.id]);
  ok(bag.length > 0 && bag[0].quantity > 0, 'gift rewards landed in the real gift bag', bag);

  const title = rich.vault.items.find((item) => item.kind === 'title')!;
  const equip = await call(`/royal/vault/${title.id}/equip`, {
    method: 'POST',
    token: alice.token,
    body: { equipped: true },
  });
  ok(equip.status === 200, 'a vault item can be equipped', equip.data);
  const meAfterEquip = await call('/auth/me', { token: alice.token });
  const dbTitle = (await q<{ title: string | null }>('SELECT title FROM users WHERE id = $1', [alice.id]))[0];
  ok(meAfterEquip.data.user.title === title.name, 'the equipped title is worn on the account', {
    expected: title.name,
    actual: meAfterEquip.data.user.title,
    db: dbTitle?.title,
    item: title,
  });

  const entry = rich.vault.cosmetics.find((item) => item.category === 'entry')!;
  const equipEntry = await call(`/frames/${entry.id}/equip`, { method: 'POST', token: alice.token });
  ok(equipEntry.status === 200, 'an entry animation can be equipped from the vault');
  const cosmeticRow = await q('SELECT 1 FROM user_cosmetics WHERE user_id = $1 AND category = $2', [
    alice.id,
    'entry',
  ]);
  ok(cosmeticRow.length === 1, 'the equipped entry is stored for the rooms');

  section('Exceptional admin grant + audit log');
  const balanceBeforeGrant = await wallet(alice.token);
  const grant = await call(`/admin/royal/users/${alice.id}/grant`, {
    method: 'POST',
    token: admin,
    body: { kind: 'diamonds', name: 'مكافأة اختبار استثنائية', amount: 12345, reason: 'اختبار آلي' },
  });
  ok(grant.status === 201, 'the admin granted an exceptional reward', grant.data);
  const balanceAfterGrant = await wallet(alice.token);
  ok(balanceAfterGrant.balance === balanceBeforeGrant.balance + 12345, 'the exceptional grant reached the wallet');
  const logs = await call<{ logs: { action: string; reason: string | null }[] }>('/admin/royal/logs', {
    token: admin,
  });
  ok(logs.data.logs.some((row) => row.action === 'grant_reward' && row.reason === 'اختبار آلي'),
    'the grant is in the admin audit log');

  const itemToRevoke = rich.vault.items.find((item) => item.kind === 'badge');
  if (itemToRevoke) {
    const revoked = await call(`/admin/royal/users/${alice.id}/revoke-item`, {
      method: 'POST',
      token: admin,
      body: { itemId: itemToRevoke.id, source: 'item', reason: 'اختبار السحب' },
    });
    ok(revoked.status === 200, 'the admin can revoke a vault item with a reason');
    const afterRevoke = await royal(alice.token);
    ok(!afterRevoke.vault.items.some((item) => item.id === itemToRevoke.id), 'the revoked item is gone');
  }

  section('Security');
  const userOnAdmin = await call('/admin/royal', { token: alice.token });
  ok(userOnAdmin.status === 401 || userOnAdmin.status === 403, 'a member token cannot read the admin panel', userOnAdmin.status);
  const anonymous = await call('/royal');
  ok(anonymous.status === 401, 'anonymous callers are refused', anonymous.status);
  const stolenItem = rich.vault.items.find((item) => item.kind === 'background');
  if (stolenItem) {
    const foreign = await call(`/royal/vault/${stolenItem.id}/equip`, {
      method: 'POST',
      token: bob.token,
      body: { equipped: true },
    });
    ok(foreign.status === 404, "a member cannot equip another member's item", foreign.status);
  }

  section('Persistence across a new session');
  const relogin = await call('/auth/login', {
    method: 'POST',
    body: { identifier: alice.email, password: alice.password },
  });
  ok(relogin.status === 200, 'the account can sign in again');
  const persisted = await royal(relogin.data.token);
  ok(persisted.level === 50, 'the level survives a new session', persisted.level);
  ok(persisted.royalId === fresh && persisted.royalIdFinal, 'the final identity survives a new session');
  ok(persisted.claims.length >= rich.claims.length, 'the reward log survives a new session');
  const mePersisted = await call('/auth/me', { token: relogin.data.token });
  ok(mePersisted.data.user.title === title.name, 'the worn title survives a new session');

  section('Calculation mode (combined / separate) and the admin cycle window');
  const modeUser = await register('m');
  const overview = (await call('/admin/royal', { token: admin })).data;
  const originalSettings = overview.settings;
  const level2Before = overview.levels.find((row: any) => row.level === 2);

  await call('/admin/royal/levels/2', {
    method: 'PATCH',
    token: admin,
    body: { requiredRecharge: 1_000_000, requiredConsumption: 1_000_000 },
  });
  await call('/admin/royal/settings', {
    method: 'PATCH',
    token: admin,
    body: { enabled: true, cycleDays: 30, mode: 'separate' },
  });
  await paidOrder(modeUser.id, 2_000_000);
  const rechargeOnly = await royal(modeUser.token);
  ok(
    rechargeOnly.level === 1,
    'separate mode: recharge alone does not unlock a level that also needs consumption',
    rechargeOnly.level
  );
  const modeSend = (
    await q<{ id: string }>(
      `INSERT INTO gift_sends
         (request_id, gift_id, sender_id, recipient_id, coins, gift_name, room_id, currency)
       VALUES ($1, $2, $3, $4, 2000000, $5, $6, 'diamond')
       RETURNING id`,
      [`royal-mode-${stamp}`, gift.id, modeUser.id, alice.id, gift.name, roomId]
    )
  )[0];
  await q(
    `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, ref_type, ref_id)
     VALUES ($1, 'gift_send', -2000000, 2000000, 0, 'gift_send', $2)`,
    [modeUser.id, modeSend.id]
  );
  const bothMetrics = await royal(modeUser.token);
  ok(bothMetrics.level >= 2, 'separate mode: both thresholds together unlock the level', bothMetrics.level);

  // Restore the level-2 requirements and the stored calculation mode.
  await call('/admin/royal/levels/2', {
    method: 'PATCH',
    token: admin,
    body: {
      requiredRecharge: level2Before?.requiredRecharge ?? 0,
      requiredConsumption: level2Before?.requiredConsumption ?? 0,
    },
  });

  // A member whose lifetime total qualifies level 5 but who did not recharge in
  // the window must drop one level and must not be re-promoted by that total.
  const holder = await register('h');
  const level5 = overview.levels.find((row: any) => row.level === 5);
  await q(
    `INSERT INTO payment_orders (user_id, coins, amount, currency, provider, status, paid_at)
     VALUES ($1, $2, 0, 'IQD', 'test', 'paid', now() - interval '60 days')`,
    [holder.id, Number(level5.requiredDiamonds)]
  );
  const atFive = await royal(holder.token);
  ok(atFive.level === 5, 'the lifetime total still qualifies the member for level 5', atFive.level);

  const dates = (
    await q<{ start: string; end: string; today: string }>(
      `SELECT ((now() AT TIME ZONE 'Asia/Baghdad')::date - 40)::text AS start,
              ((now() AT TIME ZONE 'Asia/Baghdad')::date - 1)::text AS end,
              (now() AT TIME ZONE 'Asia/Baghdad')::date::text AS today`
    )
  )[0];
  await call('/admin/royal/settings', {
    method: 'PATCH',
    token: admin,
    body: {
      enabled: true,
      cycleDays: 30,
      mode: 'combined',
      cycleStart: dates.start,
      cycleEnd: dates.end,
    },
  });
  const windowCycle = await call('/admin/royal/run-cycle', { method: 'POST', token: admin });
  ok(
    windowCycle.status === 200 && windowCycle.data.reviewed >= 1,
    'the admin-set window review ran',
    windowCycle.data
  );
  const dropped = await royal(holder.token);
  ok(
    dropped.level === 4,
    'without a recharge inside the window the member drops exactly one level',
    dropped.level
  );
  const stillFour = await royal(holder.token);
  ok(
    stillFour.level === 4,
    'a lifetime total alone never re-promotes the member after the drop',
    stillFour.level
  );
  const advanced = (await call('/admin/royal', { token: admin })).data.settings;
  ok(
    advanced.cycleStart === dates.today,
    'the admin window advanced to a new cycle after the review',
    advanced
  );

  // Put the stored configuration back exactly as the suite found it.
  await call('/admin/royal/settings', {
    method: 'PATCH',
    token: admin,
    body: {
      enabled: originalSettings.enabled,
      cycleDays: originalSettings.cycleDays,
      mode: originalSettings.mode,
      cycleStart: originalSettings.cycleStart,
      cycleEnd: originalSettings.cycleEnd,
    },
  });

  section('Cleanup (deletes the test accounts)');
  await q('DELETE FROM rooms WHERE name = $1', [`غرفة اختبار ملكي ${stamp}`]);
  const deleteAlice = await call('/auth/me', {
    method: 'DELETE',
    token: alice.token,
    body: { password: alice.password },
  });
  const deleteBob = await call('/auth/me', {
    method: 'DELETE',
    token: bob.token,
    body: { password: bob.password },
  });
  ok(deleteAlice.status === 200 && deleteBob.status === 200, 'test accounts deleted', {
    alice: deleteAlice.status,
    bob: deleteBob.status,
  });
  for (const extra of [modeUser, holder]) {
    const removed = await call('/auth/me', {
      method: 'DELETE',
      token: extra.token,
      body: { password: extra.password },
    });
    ok(removed.status === 200, 'an extra test account was deleted', removed.status);
  }
  await q(`DELETE FROM royal_rewards WHERE meta->>'manual' = 'true' AND NOT EXISTS (
             SELECT 1 FROM royal_reward_claims c WHERE c.reward_id = royal_rewards.id)`);

  console.log(`\n${checks - failures}/${checks} checks passed`);
  if (failures) process.exitCode = 1;
}

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    setTimeout(() => process.exit(process.exitCode ?? 0), 300);
  });
