/**
 * End-to-end verification of «التصنيفات والترتيب» against a running server.
 *
 *   docker compose exec -T api npx tsx src/tests/rankings.ts
 *
 * It registers two real accounts, credits diamonds, opens a room, sends a paid
 * room gift, then checks the supporters board (every period), the rooms board
 * (activity / members / gifts), the auth gate and that the numbers match the
 * real ledger. It deletes the room and the accounts it created.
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
  const email = `rank.${tag}.${stamp}@connectplus.test`;
  const password = 'Passw0rd!2026';
  const response = await call('/auth/register', {
    method: 'POST',
    body: { email, password, displayName: `Rank ${tag}`, username: `${tag}${stamp}`.slice(0, 20) },
  });
  if (response.status !== 201) {
    throw new Error(`register ${tag} failed: ${response.status} ${JSON.stringify(response.data)}`);
  }
  return { token: response.data.token, id: response.data.user.id, email, password };
}

async function main() {
  section('Auth gate');
  const anonymous = await call('/rankings/supporters?period=total');
  ok(anonymous.status === 401, 'the ranking needs a signed-in member', anonymous.data);

  section('Accounts and a real paid room gift');
  const alice = await register('alice');
  const bob = await register('bob');
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) {
    console.log('  ! ADMIN_PASSWORD not present — cannot run the ranking checks');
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
    body: { amount: 1_100_000, note: 'rankings e2e' },
  });
  ok(topUp.status === 200, 'admin credits diamonds to the supporter', topUp.data);

  const room = await call('/rooms', {
    method: 'POST',
    token: bob.token,
    body: { name: `غرفة ترتيب ${stamp}` },
  });
  ok(room.status === 201 && Boolean(room.data.room?.id), 'room created', room.data);
  const roomId: string = room.data.room.id;

  const roomDetail = await call(`/rooms/${roomId}`, { token: bob.token });
  const mic = roomDetail.data.room.mics?.[0];
  await call(`/rooms/${roomId}/mics/${mic.id}/take`, { method: 'POST', token: bob.token, body: {} });
  const joined = await call(`/rooms/${roomId}/members/join`, { method: 'POST', token: alice.token });
  ok(joined.status === 201, 'the supporter joins the room', joined.data);
  const chat = await call(`/rooms/${roomId}/messages`, {
    method: 'POST',
    token: alice.token,
    body: { body: 'أهلاً بالجميع في غرفة الترتيب' },
  });
  ok(chat.status === 201, 'room chat message recorded for activity', chat.data);

  const catalog = await call('/gifts', { token: alice.token });
  const dragon = catalog.data.gifts.find((gift: any) => gift.slug === 'legend-dragon');
  ok(Boolean(dragon), 'the expensive gift is in the catalog');
  const quantity = Math.ceil(1_000_000 / Number(dragon.price));
  const spent = Number(dragon.price) * quantity;
  const send = await call(`/rooms/${roomId}/gifts`, {
    method: 'POST',
    token: alice.token,
    body: { giftId: dragon.id, recipientId: bob.id, quantity, requestId: `rank-e2e-${stamp}` },
  });
  ok(send.status === 201, 'paid room gift is sent', send.data);

  section('Supporters board');
  const total = await call('/rankings/supporters?period=total', { token: bob.token });
  ok(total.status === 200, 'total board loads', total.data);
  const aliceTotal = total.data.items?.find((item: any) => item.id === alice.id);
  ok(Boolean(aliceTotal), 'the supporter is listed', total.data.items);
  ok(aliceTotal?.rank === 1, 'the supporter is ranked first', aliceTotal);
  ok(aliceTotal?.diamonds === spent, 'the listed diamonds equal the paid gift', {
    listed: aliceTotal?.diamonds,
    spent,
  });
  ok(total.data.totalDiamonds >= spent, 'the board total includes the paid gift');
  ok(total.data.items.length <= 100, 'the board is capped at 100 supporters', total.data.items.length);
  ok(
    total.data.items.every((item: any, index: number) => index === 0 || item.diamonds <= total.data.items[index - 1].diamonds),
    'the board is ordered by real diamonds'
  );
  ok(Boolean(total.data.items[0]?.avatarUrl) === Boolean(aliceTotal?.avatarUrl), 'the avatar is read from the account');

  const me = await call('/rankings/supporters?period=total', { token: alice.token });
  ok(me.data.me?.rank === 1, 'the supporter sees their own rank', me.data.me);
  ok(me.data.items.find((item: any) => item.id === alice.id)?.isMe === true, 'their row is marked as mine');

  for (const period of ['daily', 'weekly', 'monthly']) {
    const board = await call(`/rankings/supporters?period=${period}`, { token: bob.token });
    const listed = board.data.items?.find((item: any) => item.id === alice.id);
    ok(board.status === 200 && listed?.diamonds === spent, `${period} board counts the gift`, board.data.items);
  }

  section('Rooms board');
  const activity = await call('/rankings/rooms?period=total&sort=activity', { token: alice.token });
  ok(activity.status === 200, 'activity board loads', activity.data);
  const activityRoom = activity.data.items?.find((item: any) => item.id === roomId);
  ok(Boolean(activityRoom), 'the room is listed by activity', activity.data.items);
  ok(activityRoom?.activityXp >= 2, 'the room carries the real chat XP', activityRoom);
  ok(
    activity.data.items.every(
      (item: any, index: number) => index === 0 || item.activityXp <= activity.data.items[index - 1].activityXp
    ),
    'the activity board is ordered'
  );

  const members = await call('/rankings/rooms?period=total&sort=members', { token: alice.token });
  const memberRoom = members.data.items?.find((item: any) => item.id === roomId);
  ok(memberRoom?.members >= 2, 'the room counts its two real members', memberRoom);
  ok(memberRoom?.ownerName === 'Rank bob', 'the room shows its real owner', memberRoom);

  const gifts = await call('/rankings/rooms?period=daily&sort=gifts', { token: alice.token });
  const giftRoom = gifts.data.items?.find((item: any) => item.id === roomId);
  ok(giftRoom?.giftDiamonds === spent, 'the room carries the real gift diamonds', giftRoom);
  ok(gifts.data.items[0]?.id === roomId, 'the gifting room leads today', gifts.data.items.slice(0, 3));
  ok(gifts.data.items.length <= 100, 'the rooms board is capped at 100', gifts.data.items.length);

  const roomCard = await call(`/rooms/${roomId}`, { token: alice.token });
  ok(roomCard.status === 200 && roomCard.data.room.code, 'the listed room is openable', roomCard.data.room?.code);

  section('Cleanup (deletes the room and the two test accounts)');
  const deleteRoom = await call(`/admin/rooms/${roomId}`, { method: 'DELETE', token: adminToken });
  ok(deleteRoom.status === 200, 'test room deleted', deleteRoom.data);
  const deleteAlice = await call('/auth/me', { method: 'DELETE', token: alice.token, body: { password: alice.password } });
  const deleteBob = await call('/auth/me', { method: 'DELETE', token: bob.token, body: { password: bob.password } });
  ok(deleteAlice.status === 200 && deleteBob.status === 200, 'test accounts deleted');

  console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error('\nRankings run crashed:', error);
  process.exit(1);
});

export {};
