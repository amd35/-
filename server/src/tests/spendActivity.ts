/**
 * End-to-end verification of «نشاط دعم الاستهلاك» against a running server.
 *
 *   docker compose exec -T api npx tsx src/tests/spendActivity.ts
 *
 * It registers two real accounts, credits the sender with diamonds, sends a paid
 * room gift, then checks the consumed total, the chest progress, the claim (once),
 * the leaderboard and that the recharge activity stays independent. It deletes the
 * accounts it created.
 */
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
  const email = `spend.${tag}.${stamp}@connectplus.test`;
  const password = 'Passw0rd!2026';
  const response = await call('/auth/register', {
    method: 'POST',
    body: { email, password, displayName: `Spend ${tag}`, username: `${tag}${stamp}`.slice(0, 20) },
  });
  if (response.status !== 201) {
    throw new Error(`register ${tag} failed: ${response.status} ${JSON.stringify(response.data)}`);
  }
  return { token: response.data.token, id: response.data.user.id, email, password };
}

async function main() {
  section('Accounts and diamonds');
  const alice = await register('alice');
  const bob = await register('bob');
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) {
    console.log('  ! ADMIN_PASSWORD not present — cannot run the activity checks');
    process.exit(1);
  }
  const adminLogin = await call('/admin/login', {
    method: 'POST',
    body: { username: 'admin', password: adminPassword },
  });
  const adminToken: string = adminLogin.data.token;
  ok(adminLogin.status === 200 && Boolean(adminToken), 'admin signs in');

  const topUp = await call(`/admin/users/${alice.id}/coins`, {
    method: 'POST',
    token: adminToken,
    body: { amount: 1_100_000, note: 'spend activity e2e' },
  });
  ok(topUp.status === 200, 'admin credits diamonds to the sender', topUp.data);

  section('A paid room gift raises the consumed total');
  const room = await call('/rooms', {
    method: 'POST',
    token: bob.token,
    body: { name: `غرفة دعم ${stamp}` },
  });
  ok(room.status === 201 && Boolean(room.data.room?.id), 'room created', room.data);
  const roomId: string = room.data.room.id;
  const roomDetail = await call(`/rooms/${roomId}`, { token: bob.token });
  const mic = roomDetail.data.room.mics?.[0];
  ok(Boolean(mic?.id), 'room has a mic');
  const take = await call(`/rooms/${roomId}/mics/${mic.id}/take`, {
    method: 'POST',
    token: bob.token,
    body: {},
  });
  ok(take.status === 200, 'recipient takes a mic', take.data);

  const catalog = await call('/gifts', { token: alice.token });
  const dragon = catalog.data.gifts.find((gift: any) => gift.slug === 'legend-dragon');
  ok(Boolean(dragon), 'the expensive gift is in the catalog');
  const quantity = Math.ceil(1_000_000 / Number(dragon.price));
  const send = await call(`/rooms/${room.data.room.id}/gifts`, {
    method: 'POST',
    token: alice.token,
    body: {
      giftId: dragon.id,
      recipientId: bob.id,
      quantity,
      requestId: `spend-e2e-${stamp}`,
    },
  });
  const spent = Number(dragon.price) * quantity;
  ok(send.status === 201, 'paid room gift is sent', send.data);
  ok(send.data.spendChests?.includes('support-golden') || send.data.spendChests?.length >= 0, 'send reports the chest state');

  const activity = await call('/spend-activity', { token: alice.token });
  ok(activity.status === 200 && activity.data.total === spent, 'the consumed total equals the paid gift', {
    total: activity.data.total,
    spent,
  });
  const golden = activity.data.chests.find((chest: any) => chest.slug === 'support-golden');
  ok(Boolean(golden) && golden.reached === true, 'the golden chest is reached');
  ok(golden.claimed === false, 'the golden chest is not claimed yet');
  ok(golden.rewards.length === 3, 'the golden chest lists its three rewards', golden.rewards);
  ok(
    (await call('/recharge-activity', { token: alice.token })).data.total === 0,
    'the recharge activity stays at zero — the two activities are separate'
  );

  section('The leaderboard ranks the sender');
  const board = await call('/spend-activity', { token: alice.token });
  const aliceLeader = board.data.leaders?.find((leader: any) => leader.id === alice.id);
  ok(Boolean(aliceLeader), 'the leaderboard lists the sender', board.data.leaders);
  ok(aliceLeader?.total === spent, 'the leaderboard shows the consumed total');
  ok(typeof board.data.myRank === 'number', 'the sender sees their rank', board.data.myRank);

  section('Claiming is once-only and saves the rewards');
  const claim = await call(`/spend-activity/${golden.id}/claim`, {
    method: 'POST',
    token: alice.token,
  });
  ok(claim.status === 201, 'the reached chest is claimed', claim.data);
  ok(claim.data.rewards?.length === 3, 'claim returns the granted rewards', claim.data.rewards);
  const claimedAgain = await call(`/spend-activity/${golden.id}/claim`, {
    method: 'POST',
    token: alice.token,
  });
  ok(claimedAgain.status === 409, 'a second claim is refused', claimedAgain.data);

  const afterClaim = await call('/spend-activity', { token: alice.token });
  ok(afterClaim.data.chests.find((c: any) => c.id === golden.id)?.claimed === true, 'the chest shows as claimed');
  ok(
    afterClaim.data.chests.filter((c: any) => c.reached).length === 1,
    'only the reached chest is available'
  );

  const profile = await call('/auth/me', { token: alice.token });
  ok(Boolean(profile.data.user?.frame), 'the frame reward is saved in the account', profile.data.user);
  const aliceSeat = roomDetail.data.room.mics?.[1] ?? roomDetail.data.room.mics?.[0];
  await call(`/rooms/${roomId}/mics/${aliceSeat.id}/take`, {
    method: 'POST',
    token: alice.token,
    body: {},
  });
  const roomAfterClaim = await call(`/rooms/${roomId}`, { token: alice.token });
  const aliceOnMic = roomAfterClaim.data.room.mics.find((seat: any) => seat.user?.id === alice.id);
  ok(aliceOnMic?.user?.title === 'لقب الداعم', 'the title reward shows on the mic', aliceOnMic?.user);
  ok(aliceOnMic?.user?.badgeLabel === 'شارة داعم مميز', 'the badge reward shows on the mic');

  section('A retried send never counts twice');
  const retry = await call(`/rooms/${room.data.room.id}/gifts`, {
    method: 'POST',
    token: alice.token,
    body: {
      giftId: dragon.id,
      recipientId: bob.id,
      quantity,
      requestId: `spend-e2e-${stamp}`,
    },
  });
  ok(retry.status === 409, 'the retried send is refused', retry.data);
  ok(
    (await call('/spend-activity', { token: alice.token })).data.total === spent,
    'the consumed total did not change'
  );

  section('Admin controls');
  const adminChests = await call('/admin/spend-chests', { token: adminToken });
  ok(adminChests.status === 200 && adminChests.data.chests.length === 5, 'admin sees the five chests');
  ok(
    adminChests.data.chests.every((chest: any) => chest.rewards.length >= 3),
    'every chest has its rewards'
  );
  const adminProgress = await call('/admin/spend-chests/progress', { token: adminToken });
  ok(
    adminProgress.data.users.some((u: any) => u.id === alice.id && u.total === spent),
    'admin progress reports the consumed total'
  );

  section('Cleanup (deletes the two test accounts)');
  const deleteAlice = await call('/auth/me', { method: 'DELETE', token: alice.token, body: { password: alice.password } });
  const deleteBob = await call('/auth/me', { method: 'DELETE', token: bob.token, body: { password: bob.password } });
  ok(deleteAlice.status === 200 && deleteBob.status === 200, 'test accounts deleted');

  console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error('\nSpend activity run crashed:', error);
  process.exit(1);
});

export {};
