import WebSocket from 'ws';
import { q } from '../db';
import { signUserToken } from '../auth';

/**
 * «نظام الأعضاء الخمسة + قائمة العين + الكتم» — real end-to-end checks against a
 * running server:
 *
 *   docker compose exec -T api npx tsx src/tests/roomPeople.ts
 *
 * It registers real accounts, joins them over the real websocket in order, drives
 * the mute restrictions through the real routes, reconnects a muted member, checks
 * the promotion from the eye list and the 100-person strip, then deletes
 * everything it created (room, mutes, presence, accounts).
 */
const BASE = process.env.API_BASE || 'http://127.0.0.1:4000/api';
const WS_BASE = process.env.WS_BASE || 'ws://127.0.0.1:4000/ws';

let checks = 0;
let failures = 0;

function ok(condition: boolean, label: string, extra?: unknown): void {
  checks += 1;
  if (condition) console.log(`  \u2713 ${label}`);
  else {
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

interface Session {
  token: string;
  id: string;
  email: string;
  password: string;
}

const stamp = Date.now().toString(36);

async function register(tag: string): Promise<Session> {
  const email = `rp.${tag}.${stamp}@connectplus.test`;
  const password = 'Passw0rd!2026';
  const response = await call('/auth/register', {
    method: 'POST',
    body: { email, password, displayName: `RP ${tag}`, gender: 'male' },
  });
  if (response.status !== 201) throw new Error(`register ${tag}: ${response.status} ${JSON.stringify(response.data)}`);
  return { token: response.data.token, id: response.data.user.id, email, password };
}

/** Opens a real socket and sends room:join, exactly like the app does. */
async function joinRoom(token: string, roomId: string): Promise<WebSocket> {
  const ws = new WebSocket(`${WS_BASE}?token=${encodeURIComponent(token)}`);
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  ws.send(JSON.stringify({ event: 'room:join', data: { roomId } }));
  return ws;
}

async function closeSocket(ws: WebSocket): Promise<void> {
  if (ws.readyState === WebSocket.CLOSED) return;
  await new Promise<void>((resolve) => {
    ws.once('close', () => resolve());
    ws.close();
  });
}

async function waitFor(check: () => Promise<boolean>, timeout = 8000): Promise<boolean> {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if (await check()) return true;
    await sleep(150);
  }
  return false;
}

interface People {
  featured: { id: string; displayName: string; muted: boolean; role: string }[];
  others: { id: string; displayName: string; muted: boolean; role: string }[];
  total: number;
  featuredLimit: number;
}

async function people(token: string, roomId: string): Promise<People> {
  return (await call<People>(`/rooms/${roomId}/people`, { token })).data;
}

async function main(): Promise<void> {
  const sessions: Session[] = [];
  const sockets: WebSocket[] = [];
  let roomId = '';
  const syntheticIds: string[] = [];

  try {
    section('Accounts + room');
    const owner = await register('owner');
    sessions.push(owner);
    const members: Session[] = [];
    for (let i = 1; i <= 7; i += 1) {
      const member = await register(`m${i}`);
      members.push(member);
      sessions.push(member);
    }
    ok(sessions.length === 8, 'eight real accounts registered');

    const created = await call<{ room: { id: string } }>('/rooms', {
      method: 'POST',
      token: owner.token,
      body: { name: `غرفة اختبار ${stamp}`, description: 'room people test' },
    });
    roomId = created.data.room?.id ?? '';
    ok(created.status === 201 && Boolean(roomId), 'owner opens a real room', created.data);
    const roomDetail = await call<{ room: { mics: { id: string }[] } }>(`/rooms/${roomId}`, {
      token: owner.token,
    });
    const firstMic = roomDetail.data.room?.mics?.[0]?.id ?? '';

    section('Five-member strip and the eye list');
    // Real entry order: owner, then M1 … M7 one by one.
    sockets.push(await joinRoom(owner.token, roomId));
    for (const member of members) {
      sockets.push(await joinRoom(member.token, roomId));
      await sleep(120);
    }
    const joinedAll = await waitFor(async () => (await people(owner.token, roomId)).total === 8);
    ok(joinedAll, 'all eight accounts are really inside the room');

    let list = await people(owner.token, roomId);
    ok(list.featured.length === 5 && list.featuredLimit === 5, 'the strip shows exactly five members', list);
    ok(
      list.featured.map((p) => p.id).join(',') === [owner, ...members.slice(0, 4)].map((s) => s.id).join(','),
      'the five are the first five in real entry order'
    );
    ok(
      list.others.map((p) => p.id).join(',') === members.slice(4).map((s) => s.id).join(','),
      'the sixth and later members are in the eye list, in order'
    );
    ok(list.total === 8, 'the eye count is the real number of people inside', list.total);
    const ids = [...list.featured, ...list.others].map((p) => p.id);
    ok(new Set(ids).size === ids.length, 'no duplicated member or avatar in either list');

    const m1 = members[0];
    const m2 = members[1];
    const m3 = members[2];

    section('«كتم» — server-side restriction');
    const baseline = await call(`/rooms/${roomId}/messages`, {
      method: 'POST',
      token: m1.token,
      body: { body: 'مرحبا بالجميع' },
    });
    ok(baseline.status === 201, 'a normal member can chat before the mute', baseline.data);

    const memberMute = await call(`/rooms/${roomId}/mutes`, {
      method: 'POST',
      token: m2.token,
      body: { userId: m3.id, reason: 'test' },
    });
    ok(memberMute.status === 403 && memberMute.data.code === 'not_moderator', 'a regular member cannot mute anyone', memberMute.data);

    const muted = await call(`/rooms/${roomId}/mutes`, {
      method: 'POST',
      token: owner.token,
      body: { userId: m1.id, reason: 'إساءة في الدردشة', durationMinutes: null },
    });
    ok(muted.status === 201 && muted.data.mute?.permanent === true, 'the owner mutes a featured member until lifted', muted.data);

    list = await people(owner.token, roomId);
    const featuredM1 = list.featured.find((p) => p.id === m1.id);
    ok(Boolean(featuredM1?.muted), 'the 🚫 badge state reaches the five-member strip');
    ok(list.featured.length === 5, 'a muted member keeps their place and photo');

    const mutedChat = await call(`/rooms/${roomId}/messages`, {
      method: 'POST',
      token: m1.token,
      body: { body: 'هل أستطيع الكلام؟' },
    });
    ok(mutedChat.status === 403 && mutedChat.data.code === 'room_muted', 'muted member cannot send a room message', mutedChat.data);

    const mutedMic = await call(`/rooms/${roomId}/mics/${firstMic}/take`, { method: 'POST', token: m1.token });
    ok(mutedMic.status === 403 && mutedMic.data.code === 'room_muted', 'muted member cannot take a mic', mutedMic.data);

    const mutedGift = await call(`/rooms/${roomId}/gifts`, {
      method: 'POST',
      token: m1.token,
      body: { giftId: '', recipientId: '' },
    });
    ok(mutedGift.status === 403 && mutedGift.data.code === 'room_muted', 'muted member cannot send a room gift', mutedGift.data);

    const mutedGame = await call(`/room-games/${roomId}/jackpot/play`, {
      method: 'POST',
      token: m1.token,
      body: { bet: 1, pick: 'x' },
    });
    ok(mutedGame.status === 403 && mutedGame.data.code === 'room_muted', 'muted member cannot play room games', mutedGame.data);

    const mutedInvite = await call(`/rooms/${roomId}/invite`, {
      method: 'POST',
      token: m1.token,
      body: { userId: m2.id },
    });
    ok(mutedInvite.status === 403 && mutedInvite.data.code === 'room_muted', 'muted member cannot invite others', mutedInvite.data);

    const mutedBilliards = await call(`/rooms/${roomId}/billiards/challenge`, {
      method: 'POST',
      token: m1.token,
      body: { opponentId: m2.id },
    });
    ok(mutedBilliards.status === 403 && mutedBilliards.data.code === 'room_muted', 'muted member cannot open a room game table', mutedBilliards.data);

    const log = await call<{ mutes: { userId: string; reason: string | null; mutedByName: string | null }[] }>(
      `/rooms/${roomId}/mutes`,
      { token: owner.token }
    );
    const logRow = log.data.mutes?.find((row) => row.userId === m1.id);
    ok(Boolean(logRow?.mutedByName) && logRow?.reason === 'إساءة في الدردشة', 'the mute log keeps the moderator name, time and reason', logRow);

    section('إلغاء الكتم restores the member');
    const unmuted = await call(`/rooms/${roomId}/mutes/${m1.id}`, { method: 'DELETE', token: owner.token });
    ok(unmuted.status === 200, 'the owner lifts the mute', unmuted.data);
    const chatAgain = await call(`/rooms/${roomId}/messages`, {
      method: 'POST',
      token: m1.token,
      body: { body: 'عدت للكلام' },
    });
    ok(chatAgain.status === 201, 'the unmuted member can chat again', chatAgain.data);
    list = await people(owner.token, roomId);
    ok(!list.featured.find((p) => p.id === m1.id)?.muted, 'the 🚫 badge disappears at once');

    section('Mute survives a reconnect');
    const muted2 = await call(`/rooms/${roomId}/mutes`, {
      method: 'POST',
      token: owner.token,
      body: { userId: m1.id, reason: 'مدة محددة', durationMinutes: 10 },
    });
    ok(muted2.status === 201 && muted2.data.mute?.permanent === false, 'a timed mute is stored with its expiry', muted2.data);
    const m1Index = members.indexOf(m1);
    await closeSocket(sockets[1 + m1Index]);
    await waitFor(async () => (await people(owner.token, roomId)).total === 7);
    sockets[1 + m1Index] = await joinRoom(m1.token, roomId);
    await waitFor(async () => (await people(owner.token, roomId)).total === 8);
    const afterReconnect = await people(owner.token, roomId);
    const reconnected = [...afterReconnect.featured, ...afterReconnect.others].find((p) => p.id === m1.id);
    ok(Boolean(reconnected?.muted), 'reconnecting does not clear the active mute');
    const stillBlocked = await call(`/rooms/${roomId}/messages`, {
      method: 'POST',
      token: m1.token,
      body: { body: 'محاولة بعد إعادة الاتصال' },
    });
    ok(stillBlocked.status === 403 && stillBlocked.data.code === 'room_muted', 'the muted member is still blocked after reconnecting', stillBlocked.data);

    section('Eye-list member: badge + automatic promotion');
    // M1 rejoined, so the eye list is now M6, M7, M1 — mute a real eye member.
    const eyeMember = members[5];
    const eyeMute = await call(`/rooms/${roomId}/mutes`, {
      method: 'POST',
      token: owner.token,
      body: { userId: eyeMember.id, reason: 'كتم عضو في العين', durationMinutes: 30 },
    });
    ok(eyeMute.status === 201, 'an eye-list member can be muted too', eyeMute.data);
    list = await people(owner.token, roomId);
    ok(Boolean(list.others.find((p) => p.id === eyeMember.id)?.muted), 'the 🚫 badge reaches the eye list');

    // Leaving the first five promotes the first member of the eye list.
    const firstOtherId = list.others[0]?.id ?? '';
    const m2Index = members.indexOf(m2);
    await closeSocket(sockets[1 + m2Index]);
    const promoted = await waitFor(async () => {
      const current = await people(owner.token, roomId);
      return current.featured.length === 5 && !current.featured.some((p) => p.id === m2.id);
    });
    ok(promoted, 'the strip refills when one of the five leaves');
    list = await people(owner.token, roomId);
    ok(list.total === 7, 'the eye count drops when a member leaves', list.total);
    ok(
      Boolean(firstOtherId) && list.featured.some((p) => p.id === firstOtherId),
      'the first member of the eye list is promoted into the strip'
    );
    const promotedIds = [...list.featured, ...list.others].map((p) => p.id);
    ok(new Set(promotedIds).size === promotedIds.length, 'promotion never duplicates a member');

    section('Permissions: supervisor vs owner');
    const granted = await call(`/rooms/${roomId}/roles`, {
      method: 'POST',
      token: owner.token,
      body: { userId: m3.id, role: 'supervisor' },
    });
    ok(granted.status === 200, 'the owner appoints a supervisor', granted.data);
    const supervisorMutesOwner = await call(`/rooms/${roomId}/mutes`, {
      method: 'POST',
      token: m3.token,
      body: { userId: owner.id, reason: 'test', durationMinutes: 30 },
    });
    ok(
      supervisorMutesOwner.status === 403 && supervisorMutesOwner.data.code === 'cannot_mute_owner',
      'a supervisor cannot mute the room owner',
      supervisorMutesOwner.data
    );
    const supervisorNoDuration = await call(`/rooms/${roomId}/mutes`, {
      method: 'POST',
      token: m3.token,
      body: { userId: members[3].id, reason: 'test' },
    });
    ok(supervisorNoDuration.status === 403, 'a supervisor must pick a duration', supervisorNoDuration.data);
    const supervisorMute = await call(`/rooms/${roomId}/mutes`, {
      method: 'POST',
      token: m3.token,
      body: { userId: members[3].id, reason: 'إزعاج', durationMinutes: 30 },
    });
    ok(supervisorMute.status === 201, 'a supervisor mutes a regular member within their limits', supervisorMute.data);
    await call(`/rooms/${roomId}/mutes/${members[3].id}`, { method: 'DELETE', token: owner.token });

    section('100 people inside — the strip stays five');
    const synth = await q<{ id: string }>(
      `INSERT INTO users (username, display_name, gender)
       SELECT '7700' || lpad(g::text, 6, '0'), 'RP Synthetic ' || g, 'male'
         FROM generate_series(1, 94) AS g
       ON CONFLICT (username) DO NOTHING
       RETURNING id`
    );
    syntheticIds.push(...synth.map((row) => row.id));
    for (const row of synth) {
      // A socket only opens for a live session (one account, one session).
      const [session] = await q<{ id: string }>(
        `INSERT INTO user_sessions (user_id, method, device)
         VALUES ($1, 'test', 'presence test') RETURNING id`,
        [row.id]
      );
      const token = signUserToken(row.id, 0, session.id);
      sockets.push(await joinRoom(token, roomId));
    }
    const reachedHundred = await waitFor(
      async () => (await people(owner.token, roomId)).total >= 100,
      20000
    );
    list = await people(owner.token, roomId);
    ok(reachedHundred && list.total >= 100, `the room really holds ${list.total} people`, list.total);
    ok(list.featured.length === 5, 'the main strip still shows exactly five photos', list.featured.length);
    ok(list.others.length === list.total - 5, 'everyone else is in the eye list', list.others.length);
    const hundredIds = [...list.featured, ...list.others].map((p) => p.id);
    ok(new Set(hundredIds).size === hundredIds.length, '100 people never produce a duplicate entry');
  } finally {
    section('Cleanup (sockets, room, mutes, presence, accounts)');
    for (const socket of sockets) await closeSocket(socket).catch(() => undefined);
    if (roomId) await q('DELETE FROM rooms WHERE id = $1', [roomId]);
    const ids = [...sessions.map((session) => session.id), ...syntheticIds];
    if (ids.length) await q('DELETE FROM users WHERE id = ANY($1::uuid[])', [ids]);
    const leftovers = await q<{ count: string }>(
      `SELECT count(*)::text AS count FROM users WHERE email LIKE $1 OR username LIKE '7700%'`,
      [`rp.%.${stamp}@connectplus.test`]
    );
    ok(Number(leftovers[0]?.count ?? 0) === 0, 'no test account or room was left behind', leftovers[0]);
  }

  console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error('\nRoom people run crashed:', error);
  process.exit(1);
});
