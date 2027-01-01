/**
 * YALLA PREMIUM ROOM — end-to-end verification of the new room system.
 *
 *   docker compose exec -T api npx tsx src/tests/roomPro.ts
 *
 * Registers four real accounts (owner, supervisor, member, outsider) and drives
 * every server rule of the premium room: the 12 moderator permissions, the seat
 * queue, reservations, lock-all, seat moves, polls, events, the privacy gate
 * (invite-only + password), follows, analytics, the activity log and reports.
 * The room and the four accounts are deleted at the end.
 */
export {};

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
  password: string;
  username: string;
}

const stamp = Date.now().toString(36);

async function register(tag: string): Promise<Session> {
  const email = `roompro.${tag}.${stamp}@connectplus.test`;
  const password = 'Passw0rd!2026';
  const response = await call('/auth/register', {
    method: 'POST',
    body: { email, password, displayName: `Room ${tag}`, gender: 'male' },
  });
  if (response.status !== 201) throw new Error(`register ${tag} failed: ${response.status} ${JSON.stringify(response.data)}`);
  const me = await call('/auth/me', { token: response.data.token });
  return { token: response.data.token, id: response.data.user.id, email, password, username: me.data.user.username };
}

async function main(): Promise<void> {
  section('Health');
  const health = await call('/health');
  ok(health.status === 200 && health.data.ok === true, 'API and database are reachable', health.data);

  section('Accounts and a room');
  const owner = await register('own');
  const mod = await register('mod');
  const member = await register('mem');
  const outsider = await register('out');
  ok(Boolean(owner.token && mod.token && member.token && outsider.token), 'four real accounts registered');

  const created = await call('/rooms', { method: 'POST', token: owner.token, body: { name: `غرفة اختبار ${stamp}`, description: 'اختبار' } });
  const roomId: string = created.data?.room?.id;
  ok(created.status === 201 && Boolean(roomId), 'owner creates a real room', created.data);
  if (!roomId) throw new Error('no room');

  section('Premium settings (owner only)');
  const denied = await call(`/rooms/${roomId}/premium-settings`, {
    method: 'PATCH',
    token: member.token,
    body: { privacy: 'private' },
  });
  ok(denied.status === 403, 'an ordinary member cannot change the room settings', denied.data);

  const settings = await call(`/rooms/${roomId}/premium-settings`, {
    method: 'PATCH',
    token: owner.token,
    body: {
      roomType: 'podcast',
      privacy: 'public',
      mode: 'podcast',
      maxSeats: 20,
      micTemplate: 'crystal',
      allowGifts: true,
      entrySound: false,
    },
  });
  ok(
    settings.status === 200 && settings.data.roomType === 'podcast' && settings.data.micTemplate === 'crystal',
    'the owner saves the room type, mode and mic template',
    settings.data
  );
  const badTemplate = await call(`/rooms/${roomId}/premium-settings`, {
    method: 'PATCH',
    token: owner.token,
    body: { micTemplate: 'hologram', mode: 'nonsense' },
  });
  ok(
    badTemplate.status === 200 && badTemplate.data.micTemplate === 'crystal' && badTemplate.data.mode === 'podcast',
    'an unknown template/mode is ignored instead of stored',
    badTemplate.data
  );

  section('Seats and the mic request queue');
  const seats = await call(`/rooms/${roomId}/seats`, { token: member.token });
  ok(seats.status === 200 && Array.isArray(seats.data.seats) && seats.data.seats.length > 0, 'the room reports its real seats', seats.data?.seats?.length);
  const seatList: { id: string; position: number; state: string }[] = seats.data.seats;

  const request = await call(`/rooms/${roomId}/mic-requests`, { method: 'POST', token: member.token, body: { note: 'أريد الغناء' } });
  ok(request.status === 201 && request.data.duplicate === false, 'a member asks for a mic seat', request.data);
  const duplicate = await call(`/rooms/${roomId}/mic-requests`, { method: 'POST', token: member.token, body: {} });
  ok(duplicate.status === 201 && duplicate.data.duplicate === true, 'a second request is recognised as a duplicate', duplicate.data);

  const queue = await call(`/rooms/${roomId}/seats`, { token: owner.token });
  ok(queue.data.requests.length === 1 && queue.data.requests[0].userId === member.id, 'the owner sees the pending request', queue.data.requests);
  const requestId: string = queue.data.requests[0].id;

  const memberApprove = await call(`/rooms/${roomId}/mic-requests/${requestId}/approve`, { method: 'POST', token: member.token });
  ok(memberApprove.status === 403, 'a member cannot approve their own request', memberApprove.data);

  const approve = await call(`/rooms/${roomId}/mic-requests/${requestId}/approve`, { method: 'POST', token: owner.token });
  ok(approve.status === 200 && Number(approve.data.position) > 0, 'the owner approves it and a seat is assigned', approve.data);
  const afterApprove = await call(`/rooms/${roomId}/seats`, { token: owner.token });
  const seated = afterApprove.data.seats.find((seat: any) => seat.userId === member.id);
  ok(Boolean(seated) && seated.state === 'occupied', 'the member really sits on that seat', seated);
  const approveAgain = await call(`/rooms/${roomId}/mic-requests/${requestId}/approve`, { method: 'POST', token: owner.token });
  ok(approveAgain.status === 409, 'the same request cannot be approved twice', approveAgain.data);

  const secondRequest = await call(`/rooms/${roomId}/mic-requests`, { method: 'POST', token: outsider.token, body: {} });
  const queue2 = await call(`/rooms/${roomId}/seats`, { token: owner.token });
  const outsiderRequest = queue2.data.requests.find((row: any) => row.userId === outsider.id);
  const reject = await call(`/rooms/${roomId}/mic-requests/${outsiderRequest.id}/reject`, {
    method: 'POST',
    token: owner.token,
    body: { reason: 'غير مسموح' },
  });
  ok(secondRequest.status === 201 && reject.status === 200, 'the owner can reject a request with a reason', reject.data);
  const queue3 = await call(`/rooms/${roomId}/seats`, { token: owner.token });
  ok(queue3.data.requests.length === 0, 'a rejected request leaves the queue', queue3.data.requests);

  section('Lock all, reservations and seat moves');
  const lockAll = await call(`/rooms/${roomId}/seats/lock-all`, { method: 'POST', token: owner.token, body: { locked: true } });
  ok(lockAll.status === 200 && lockAll.data.locked === true, 'the owner locks every free seat at once', lockAll.data.locked);
  const lockedRequest = await call(`/rooms/${roomId}/mic-requests`, { method: 'POST', token: outsider.token, body: {} });
  ok(lockedRequest.status === 409 && lockedRequest.data.code === 'all_seats_locked', 'a locked room refuses new mic requests', lockedRequest.data);
  await call(`/rooms/${roomId}/seats/lock-all`, { method: 'POST', token: owner.token, body: { locked: false } });

  const freeSeat = afterApprove.data.seats.find((seat: any) => !seat.userId && seat.position > 1);
  const reserve = await call(`/rooms/${roomId}/seats/reserve`, {
    method: 'POST',
    token: owner.token,
    body: { position: freeSeat.position, userId: outsider.id, minutes: 30 },
  });
  const reservedSeat = reserve.data.seats.find((seat: any) => seat.position === freeSeat.position);
  ok(
    reserve.status === 200 && reservedSeat.state === 'reserved' && reservedSeat.reservedFor.userId === outsider.id,
    'a seat can be reserved for a member',
    reservedSeat
  );
  const release = await call(`/rooms/${roomId}/seats/${freeSeat.position}/reserve`, { method: 'DELETE', token: owner.token });
  ok(release.status === 200 && release.data.seats.find((seat: any) => seat.position === freeSeat.position).state === 'available', 'the reservation is released', release.data);

  const moveTarget = afterApprove.data.seats.find((seat: any) => !seat.userId && seat.position !== freeSeat.position);
  const move = await call(`/rooms/${roomId}/seats/${moveTarget.id}/move`, { method: 'POST', token: owner.token, body: { userId: member.id } });
  ok(
    move.status === 200 && move.data.seats.some((seat: any) => seat.id === moveTarget.id && seat.userId === member.id),
    'the owner moves the member to another seat',
    move.data?.seats?.filter((seat: any) => seat.userId === member.id)
  );
  const unseat = await call(`/rooms/${roomId}/seats/${member.id}/unseat`, { method: 'POST', token: owner.token });
  ok(unseat.status === 200 && !unseat.data.seats.some((seat: any) => seat.userId === member.id), 'a member can be taken off the mic', unseat.data?.seats?.length);

  section('The 12 moderator permissions');
  const appoint = await call(`/rooms/${roomId}/roles`, { method: 'POST', token: owner.token, body: { userId: mod.id, role: 'supervisor' } });
  ok(appoint.status === 200 || appoint.status === 201, 'the owner appoints a supervisor', appoint.data);

  const modPerms = await call(`/rooms/${roomId}/permissions`, { token: mod.token });
  ok(modPerms.status === 200 && modPerms.data.catalog.length === 12, 'the permission catalog has exactly 12 keys', modPerms.data?.catalog?.length);
  ok(
    modPerms.data.me.role === 'supervisor' && modPerms.data.me.permissions.includes('manage_mics') && !modPerms.data.me.permissions.includes('edit_settings'),
    'a supervisor starts with the least-privilege default set',
    modPerms.data.me
  );
  const ownerPerms = await call(`/rooms/${roomId}/permissions`, { token: owner.token });
  ok(ownerPerms.data.me.all === true && ownerPerms.data.staff.length === 1, 'the owner holds everything and sees the staff list', ownerPerms.data.me);

  const selfChange = await call(`/rooms/${roomId}/moderators/${owner.id}/permissions`, {
    method: 'POST',
    token: owner.token,
    body: { permission: 'edit_settings', granted: true },
  });
  ok(selfChange.status === 400, 'nobody can grant themselves a permission through the owner slot', selfChange.data);

  const revoke = await call(`/rooms/${roomId}/moderators/${mod.id}/permissions`, {
    method: 'POST',
    token: owner.token,
    body: { permission: 'accept_mic_requests', granted: false },
  });
  ok(
    revoke.status === 200 && !revoke.data.permissions.includes('accept_mic_requests'),
    'the owner revokes one permission from that supervisor only',
    revoke.data.permissions
  );

  const request3 = await call(`/rooms/${roomId}/mic-requests`, { method: 'POST', token: outsider.token, body: {} });
  const queue4 = await call(`/rooms/${roomId}/seats`, { token: owner.token });
  const pending3 = queue4.data.requests[0];
  const modApprove = await call(`/rooms/${roomId}/mic-requests/${pending3.id}/approve`, { method: 'POST', token: mod.token });
  ok(request3.status === 201 && modApprove.status === 403 && modApprove.data.code === 'room_permission_denied', 'the revoked permission really blocks the action', modApprove.data);
  const modReject = await call(`/rooms/${roomId}/mic-requests/${pending3.id}/reject`, { method: 'POST', token: mod.token, body: { reason: 'ممنوع' } });
  ok(modReject.status === 200, 'a permission the supervisor still holds keeps working', modReject.data);

  const grantBack = await call(`/rooms/${roomId}/moderators/${mod.id}/permissions`, {
    method: 'POST',
    token: owner.token,
    body: { permission: 'accept_mic_requests', granted: true },
  });
  ok(grantBack.status === 200 && grantBack.data.permissions.includes('accept_mic_requests'), 'the owner grants it back', grantBack.data.permissions);
  const modGrant = await call(`/rooms/${roomId}/moderators/${mod.id}/permissions`, {
    method: 'POST',
    token: mod.token,
    body: { permission: 'edit_settings', granted: true },
  });
  ok(modGrant.status === 403, 'a supervisor cannot grant permissions to anyone', modGrant.data);

  section('Polls and events');
  const poll = await call(`/rooms/${roomId}/polls`, {
    method: 'POST',
    token: owner.token,
    body: { question: 'ما الأغنية القادمة؟', options: ['أغنية ١', 'أغنية ٢'], minutes: 30 },
  });
  const pollId: string = poll.data?.polls?.[0]?.id;
  ok(poll.status === 201 && Boolean(pollId), 'the owner opens a poll', poll.data?.polls?.[0]);
  const badPoll = await call(`/rooms/${roomId}/polls`, { method: 'POST', token: member.token, body: { question: 'سؤال', options: ['أ', 'ب'] } });
  ok(badPoll.status === 403, 'a member without manage_events cannot open a poll', badPoll.data);

  const vote = await call(`/rooms/${roomId}/polls/${pollId}/vote`, { method: 'POST', token: member.token, body: { option: 1 } });
  ok(vote.status === 200 && vote.data.polls[0].options[1].votes === 1 && vote.data.polls[0].myVote === 1, 'a member votes once and sees the real count', vote.data.polls[0]);
  const voteTwice = await call(`/rooms/${roomId}/polls/${pollId}/vote`, { method: 'POST', token: member.token, body: { option: 0 } });
  ok(voteTwice.status === 409 && voteTwice.data.code === 'already_voted', 'the same member cannot vote twice', voteTwice.data);
  const close = await call(`/rooms/${roomId}/polls/${pollId}/close`, { method: 'POST', token: owner.token });
  ok(close.status === 200 && close.data.polls[0].closed === true, 'the owner closes the poll', close.data.polls[0]);
  const voteClosed = await call(`/rooms/${roomId}/polls/${pollId}/vote`, { method: 'POST', token: outsider.token, body: { option: 0 } });
  ok(voteClosed.status === 409 && voteClosed.data.code === 'poll_closed', 'a closed poll accepts no votes', voteClosed.data);

  const event = await call(`/rooms/${roomId}/events`, {
    method: 'POST',
    token: owner.token,
    body: { title: 'بودكاست الليلة', kind: 'podcast', startsAt: new Date(Date.now() + 3600_000).toISOString(), description: 'حلقة' },
  });
  const eventId: string = event.data?.events?.[0]?.id;
  ok(event.status === 201 && Boolean(eventId) && event.data.events[0].kind === 'podcast', 'the owner creates a podcast event', event.data?.events?.[0]);
  const live = await call(`/rooms/${roomId}/events/${eventId}/status`, { method: 'POST', token: owner.token, body: { status: 'live' } });
  ok(live.status === 200 && live.data.events[0].status === 'live', 'the event moves to live', live.data.events[0]);
  const badKind = await call(`/rooms/${roomId}/events`, {
    method: 'POST',
    token: owner.token,
    body: { title: 'فعالية عامة', kind: 'nonsense' },
  });
  const generalEvent = (badKind.data?.events ?? []).find((row: any) => row.title === 'فعالية عامة');
  ok(badKind.status === 201 && generalEvent?.kind === 'community', 'an unknown event kind falls back to community', generalEvent);
  const shortTitle = await call(`/rooms/${roomId}/events`, { method: 'POST', token: owner.token, body: { title: 'x' } });
  ok(shortTitle.status === 400, 'an event without a real title is refused', shortTitle.data);

  section('Privacy gate (invite-only and password)');
  const join = await call(`/rooms/${roomId}/members/join`, { method: 'POST', token: member.token });
  ok(join.status === 201, 'a member joins the public room', join.data);

  const toInvite = await call(`/rooms/${roomId}/premium-settings`, { method: 'PATCH', token: owner.token, body: { privacy: 'invite' } });
  ok(toInvite.status === 200 && toInvite.data.privacy === 'invite', 'the owner switches the room to invite-only', toInvite.data);
  const blocked = await call(`/rooms/${roomId}`, { token: outsider.token });
  ok(blocked.status === 403 && blocked.data.code === 'invite_only', 'an outsider is refused by the server', blocked.data);
  const insider = await call(`/rooms/${roomId}`, { token: member.token });
  ok(insider.status === 200 && Boolean(insider.data.room?.id), 'a real member still opens it', insider.data?.room?.id);

  const toPassword = await call(`/rooms/${roomId}/premium-settings`, {
    method: 'PATCH',
    token: owner.token,
    body: { privacy: 'private', password: 'secret123' },
  });
  ok(toPassword.status === 200 && toPassword.data.hasPassword === true, 'the owner sets a join password', toPassword.data);
  const noPassword = await call(`/rooms/${roomId}`, { token: outsider.token });
  ok(noPassword.status === 403 && noPassword.data.code === 'room_password_required', 'the password is required', noPassword.data);
  const wrong = await call(`/rooms/${roomId}/entry`, { method: 'POST', token: outsider.token, body: { password: 'nope' } });
  ok(wrong.status === 403 && wrong.data.code === 'room_password_wrong', 'a wrong password is refused', wrong.data);
  const right = await call(`/rooms/${roomId}/entry`, { method: 'POST', token: outsider.token, body: { password: 'secret123' } });
  ok(right.status === 200 && right.data.allowed === true, 'the right password opens the gate', right.data);
  const afterGate = await call(`/rooms/${roomId}`, { token: outsider.token });
  ok(afterGate.status === 200 && Boolean(afterGate.data.room?.id), 'the member who passed the gate can enter', afterGate.data?.room?.id);

  section('Follow, analytics, activity log and reports');
  const follow = await call(`/rooms/${roomId}/follow`, { method: 'POST', token: member.token });
  ok(follow.status === 200 && follow.data.following === true, 'a member follows the room', follow.data);
  const unfollow = await call(`/rooms/${roomId}/follow`, { method: 'POST', token: member.token });
  ok(unfollow.status === 200 && unfollow.data.following === false, 'and can unfollow it', unfollow.data);

  const analytics = await call(`/rooms/${roomId}/analytics?range=day`, { token: owner.token });
  ok(
    analytics.status === 200 && typeof analytics.data.visits === 'number' && typeof analytics.data.messages === 'number',
    'the owner reads the real analytics',
    analytics.data
  );
  const memberAnalytics = await call(`/rooms/${roomId}/analytics`, { token: member.token });
  ok(memberAnalytics.status === 403, 'an ordinary member cannot read them', memberAnalytics.data);

  const logs = await call(`/rooms/${roomId}/activity`, { token: owner.token });
  const actions: string[] = (logs.data?.logs ?? []).map((row: any) => row.action);
  ok(
    logs.status === 200 && logs.data.appendOnly === true && actions.includes('settings_update') && actions.includes('mic_request_approve'),
    'the activity log records the real actions',
    actions.slice(0, 6)
  );

  const report = await call(`/rooms/${roomId}/reports`, {
    method: 'POST',
    token: member.token,
    body: { targetType: 'room', reason: 'محتوى غير مناسب', details: 'اختبار' },
  });
  ok(report.status === 201 && report.data.status === 'open', 'a member files a report', report.data);
  const badReport = await call(`/rooms/${roomId}/reports`, { method: 'POST', token: member.token, body: { targetType: 'user' } });
  ok(badReport.status === 400, 'a report without a target/reason is refused', badReport.data);

  section('Discovery');
  const discovery = await call('/rooms/discovery?sort=active&limit=10', { token: member.token });
  ok(
    discovery.status === 200 && Array.isArray(discovery.data.rooms) && discovery.data.rooms.every((room: any) => room.id && room.name),
    'discovery lists real rooms only',
    discovery.data?.rooms?.length
  );
  const filtered = await call('/rooms/discovery?type=podcast&limit=20', { token: member.token });
  ok(filtered.status === 200 && filtered.data.rooms.every((room: any) => room.roomType === 'podcast'), 'the type filter is applied on the server', filtered.data?.rooms?.length);

  section('Cleanup (deletes the test room and the four accounts)');
  await q('DELETE FROM rooms WHERE id = $1', [roomId]);
  const gone = await call(`/rooms/${roomId}`, { token: owner.token });
  ok(gone.status === 404, 'the test room is gone', gone.status);
  const deletions = await Promise.all(
    [owner, mod, member, outsider].map((session) =>
      call('/auth/me', { method: 'DELETE', token: session.token, body: { password: session.password } })
    )
  );
  ok(deletions.every((result) => result.status === 200), 'test accounts deleted');

  console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error('\nRoom PRO run crashed:', error);
  process.exit(1);
});
