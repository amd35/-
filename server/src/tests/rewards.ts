/**
 * REWARD CENTER · FRIEND INVITES · ADMIN REWARDS PANEL · SEEDED MEMBERS
 * — end-to-end verification against the running server.
 *
 *   docker compose exec -T api npx tsx src/tests/rewards.ts
 *
 * Registers throwaway accounts and drives the real screens' API: the reward
 * overview, the welcome gift, every task claim with its duplicate guard, the
 * attendance calendar (including the admin coin override), the friend-invite
 * codes/links, the first-recharge bonus through a confirmed order, and the admin
 * panel's settings/grant/logs. It then reads the 10,000 seeded member accounts
 * back to prove their data flow is stable. Every account it creates is deleted.
 */
import { one, q } from '../db';

const BASE = process.env.API_BASE || 'http://127.0.0.1:4000/api';
const SEED_MARK = 'seed.%@yalaphone.app';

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
  displayName: string;
}

const stamp = Date.now().toString(36);

async function register(tag: string): Promise<Session> {
  const email = `rewards.${tag}.${stamp}@connectplus.test`;
  const password = 'Passw0rd!2026';
  const displayName = `Reward ${tag} ${stamp}`;
  const response = await call('/auth/register', {
    method: 'POST',
    body: { email, password, displayName, gender: 'male' },
  });
  if (response.status !== 201) {
    throw new Error(`register ${tag} failed: ${response.status} ${JSON.stringify(response.data)}`);
  }
  return { token: response.data.token, id: response.data.user.id, email, password, displayName };
}

async function wallet(token: string): Promise<number> {
  const response = await call('/auth/me', { token });
  return Number(response.data?.wallet?.balance ?? 0);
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

interface RewardTaskView {
  key: string;
  title: string;
  coins: number;
  progress: number;
  target: number;
  completed: boolean;
  claimed: boolean;
}

async function taskOf(token: string, key: string): Promise<RewardTaskView> {
  const response = await call('/rewards', { token });
  const tasks: RewardTaskView[] = response.data?.tasks ?? [];
  const found = tasks.find((task) => task.key === key);
  if (!found) throw new Error(`task ${key} is missing from /rewards`);
  return found;
}

async function run(): Promise<void> {
  section('Setup');
  const admin = await adminToken();
  const inviter = await register('inv');
  const friend = await register('fr');
  const spare = await register('sp');
  ok(Boolean(admin), 'admin session ready');
  ok(Boolean(inviter.id && friend.id && spare.id), 'three throwaway accounts registered');
  const panel0 = await call('/admin/rewards', { token: admin });
  const originalSettings = panel0.data?.settings;
  ok(
    panel0.status === 200 && Array.isArray(originalSettings?.tasks),
    'the admin rewards tab loads its stored settings',
    panel0.status
  );

  section('مركز المزايا — overview');
  const overview = await call('/rewards', { token: inviter.token });
  ok(overview.status === 200, 'GET /rewards answers for a member', overview.status);
  const keys: string[] = (overview.data.tasks ?? []).map((task: RewardTaskView) => task.key);
  ok(
    ['photo', 'album', 'profile', 'messages', 'invite'].every((key) => keys.includes(key)),
    'the reward center lists every task',
    keys
  );
  const freshPhoto: RewardTaskView | undefined = (overview.data.tasks ?? []).find(
    (task: RewardTaskView) => task.key === 'photo'
  );
  ok(
    Boolean(freshPhoto) &&
      freshPhoto!.progress === 0 &&
      freshPhoto!.completed === false &&
      freshPhoto!.claimed === false,
    'a fresh account starts with no task progress',
    freshPhoto
  );
  ok(
    Array.isArray(overview.data.benefits?.daily) && overview.data.benefits.daily.length > 0,
    'the benefits ladder is returned'
  );
  ok(overview.data.welcomeGift?.claimed === false, 'the welcome gift is unclaimed on a new account');
  ok(Array.isArray(overview.data.history), 'the reward history is returned');
  ok(Array.isArray(overview.data.checkin?.days), 'the attendance calendar is part of the overview');
  const anonymous = await call('/rewards');
  ok(anonymous.status === 401, 'the reward center requires a session', anonymous.status);

  section('هدية الترحيب');
  const walletBeforeGift = await wallet(inviter.token);
  const giftClaim = await call('/rewards/welcome-gift/claim', {
    method: 'POST',
    token: inviter.token,
  });
  ok(giftClaim.status === 201 && giftClaim.data.granted === true, 'the welcome gift is granted', giftClaim.status);
  const giftItems: Array<{ kind: string; card?: string; quantity: number }> =
    giftClaim.data?.state?.gift?.items ?? [];
  const expectedCard = (kind: string) =>
    giftItems
      .filter((item) => item.kind === 'card' && item.card === kind)
      .reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const cards = giftClaim.data?.state?.cards ?? {};
  ok(
    Number(cards.chat ?? 0) === expectedCard('chat') && Number(cards.chat ?? 0) > 0,
    'the chat cards reached the account',
    cards
  );
  ok(
    Number(cards.videoMatch ?? 0) === expectedCard('video_match') && Number(cards.videoMatch ?? 0) > 0,
    'the video-match cards reached the account',
    cards
  );
  const frames = await one<{ n: number }>(
    'SELECT count(*)::int AS n FROM user_avatar_frames WHERE user_id = $1',
    [inviter.id]
  );
  ok(Number(frames?.n ?? 0) >= 1, 'the 7-day frame was added to the account', frames);
  const giftAgain = await call('/rewards/welcome-gift/claim', {
    method: 'POST',
    token: inviter.token,
  });
  ok(
    giftAgain.status === 409 && giftAgain.data.code === 'welcome_gift_claimed',
    'a second welcome-gift claim is refused',
    giftAgain.data
  );
  const giftState = await call('/rewards/welcome-gift', { token: inviter.token });
  ok(giftState.data.claimed === true, 'the popup now reports the gift as received');
  ok((await wallet(inviter.token)) === walletBeforeGift, 'the welcome gift costs the member nothing');

  section('مهام المكافآت — الصورة والألبوم والملف');
  const early = await call('/rewards/tasks/photo/claim', { method: 'POST', token: inviter.token });
  ok(
    early.status === 400 && early.data.code === 'task_incomplete',
    'an unfinished task cannot be claimed',
    early.data
  );
  const avatarPatch = await call('/auth/me', {
    method: 'PATCH',
    token: inviter.token,
    body: { avatarUrl: '/uploads/tests/rewards-avatar.jpg' },
  });
  ok(avatarPatch.status === 200, 'the profile picture was saved', avatarPatch.status);
  const photoTask = await taskOf(inviter.token, 'photo');
  ok(photoTask.completed === true && photoTask.progress === 1, 'the photo task reads the real picture', photoTask);
  const walletBeforePhoto = await wallet(inviter.token);
  const photoClaim = await call('/rewards/tasks/photo/claim', { method: 'POST', token: inviter.token });
  ok(
    photoClaim.status === 201 && Number(photoClaim.data.granted) === photoTask.coins,
    'the photo task pays its own coins',
    photoClaim.data
  );
  ok(
    (await wallet(inviter.token)) === walletBeforePhoto + photoTask.coins,
    'the task coins reached the real wallet'
  );
  const photoAgain = await call('/rewards/tasks/photo/claim', { method: 'POST', token: inviter.token });
  ok(
    photoAgain.status === 409 && photoAgain.data.code === 'task_claimed',
    'a task can never be paid twice',
    photoAgain.data
  );

  for (const index of [1, 2, 3]) {
    const photo = await call('/users/me/photos', {
      method: 'POST',
      token: inviter.token,
      body: { url: `/uploads/tests/rewards-album-${index}.jpg` },
    });
    ok(photo.status === 201, `album photo ${index} was stored`, photo.status);
  }
  const albumTask = await taskOf(inviter.token, 'album');
  ok(
    albumTask.progress === albumTask.target && albumTask.completed === true,
    'the album task counts the real photos',
    albumTask
  );
  const albumClaim = await call('/rewards/tasks/album/claim', { method: 'POST', token: inviter.token });
  ok(albumClaim.status === 201, 'the album task pays', albumClaim.status);

  const profilePatch = await call('/auth/me', {
    method: 'PATCH',
    token: inviter.token,
    body: {
      bio: 'نبذة اختبار آلي لمركز المزايا',
      age: 27,
      country: 'IQ',
      heightCm: 172,
      city: 'بغداد',
      occupation: 'مهندس',
    },
  });
  ok(profilePatch.status === 200, 'the profile fields were saved', profilePatch.status);
  const profileTask = await taskOf(inviter.token, 'profile');
  ok(profileTask.completed === true, 'the profile task reads the real fields', profileTask);
  const profileClaim = await call('/rewards/tasks/profile/claim', {
    method: 'POST',
    token: inviter.token,
  });
  ok(profileClaim.status === 201, 'the profile task pays', profileClaim.status);

  section('مهمة الرسائل — من محادثة حقيقية');
  await call(`/users/${friend.id}/follow`, { method: 'POST', token: inviter.token });
  const conversation = await call('/chat/conversations', {
    method: 'POST',
    token: inviter.token,
    body: { userId: friend.id },
  });
  const conversationId = conversation.data?.conversationId;
  ok(
    (conversation.status === 201 || conversation.status === 200) && Boolean(conversationId),
    'a direct conversation was opened',
    { status: conversation.status, conversationId }
  );
  let sent = 0;
  for (let index = 1; index <= 10; index += 1) {
    const message = await call(`/chat/conversations/${conversationId}/messages`, {
      method: 'POST',
      token: inviter.token,
      body: { body: `رسالة اختبار رقم ${index}` },
    });
    if (message.status === 201 || message.status === 200) sent += 1;
  }
  ok(sent === 10, 'ten real messages were sent', sent);
  const messageTask = await taskOf(inviter.token, 'messages');
  ok(
    messageTask.progress >= messageTask.target && messageTask.completed === true,
    "the messages task counts today's real messages",
    messageTask
  );
  const messageClaim = await call('/rewards/tasks/messages/claim', {
    method: 'POST',
    token: inviter.token,
  });
  ok(messageClaim.status === 201, 'the messages task pays', messageClaim.status);

  section('الحضور اليومي — مع تجاوز الأدمن');
  const calendar = await call('/login-rewards', { token: spare.token });
  ok(
    calendar.status === 200 && calendar.data.canClaim === true && calendar.data.days?.length === 7,
    'the 7-day attendance calendar loads',
    calendar.status
  );
  const override = await call('/admin/rewards/settings', {
    method: 'PUT',
    token: admin,
    body: { checkin: [321, 222, 333, 444, 555, 666, 777] },
  });
  ok(
    override.status === 200 && Number(override.data.settings?.checkin?.[0]) === 321,
    'the admin can override the attendance coins',
    override.data.settings?.checkin
  );
  const overridden = await call('/login-rewards', { token: spare.token });
  const dayOneCoins = Number(
    (overridden.data.days?.[0]?.items ?? []).find((item: { kind: string }) => item.kind === 'coins')?.amount ?? 0
  );
  ok(dayOneCoins === 321, 'the member calendar follows the admin value', dayOneCoins);
  const walletBeforeAttendance = await wallet(spare.token);
  const attendance = await call('/login-rewards/claim', { method: 'POST', token: spare.token });
  ok(attendance.status === 201, "today's attendance reward is claimed", attendance.status);
  ok(
    (await wallet(spare.token)) === walletBeforeAttendance + 321,
    'the attendance reward pays the configured coins'
  );
  const attendanceAgain = await call('/login-rewards/claim', { method: 'POST', token: spare.token });
  ok(attendanceAgain.status === 409, 'the same day cannot be claimed twice', attendanceAgain.status);
  await call('/admin/rewards/settings', {
    method: 'PUT',
    token: admin,
    body: { checkin: originalSettings?.checkin ?? [] },
  });

  section('دعوة الأصدقاء — الكود والرابط والمكافأة');
  const created = await call('/friend-invites', {
    method: 'POST',
    token: inviter.token,
    body: { note: 'اختبار آلي للدعوات' },
  });
  ok(created.status === 201, 'a personal invitation is created', created.status);
  const invite = created.data.invite ?? {};
  ok(/^[A-Z]{4}\d{4}$/.test(String(invite.code)), 'the invitation code has the share-link shape', invite.code);
  ok(String(invite.link ?? '').includes(`?ref=${invite.code}`), 'the invitation carries its own link', invite.link);
  const reward = Number(created.data.reward);
  ok(reward > 0, 'the invitation has a real reward', reward);
  const list = await call('/friend-invites', { token: inviter.token });
  ok(
    list.status === 200 && (list.data.invites ?? []).length >= 3,
    'a member always has ready codes to copy',
    list.data.invites?.length
  );
  ok(Number(list.data.stats?.reward) === reward, 'the sheet reads the same reward', list.data.stats);

  const walletBeforeInvite = await wallet(inviter.token);
  const accepted = await call('/friend-invites/accept', {
    method: 'POST',
    token: friend.token,
    body: { code: invite.code },
  });
  ok(
    accepted.status === 200 && Number(accepted.data.reward) === reward,
    'a friend claims the code from inside the app',
    accepted.data
  );
  ok(
    (await wallet(inviter.token)) === walletBeforeInvite + reward,
    'the inviter was paid in the real wallet'
  );
  const inviteLedger = await one<{ n: number; coins: number }>(
    `SELECT count(*)::int AS n, COALESCE(sum(amount), 0)::int AS coins
       FROM transactions WHERE user_id = $1 AND type = 'friend_invite'`,
    [inviter.id]
  );
  ok(
    Number(inviteLedger?.n ?? 0) === 1 && Number(inviteLedger?.coins ?? 0) === reward,
    'the payout is exactly one friend_invite ledger row',
    inviteLedger
  );
  const joinedList = await call('/friend-invites', { token: inviter.token });
  const joinedRow = (joinedList.data.invites ?? []).find((row: { id: string }) => row.id === invite.id);
  ok(
    joinedRow?.status === 'joined' && joinedRow?.invitee?.id === friend.id && Number(joinedRow?.reward) === reward,
    'the sheet shows which friend joined and what it paid',
    joinedRow
  );
  ok(
    Number(joinedList.data.stats?.joined) >= 1 && Number(joinedList.data.stats?.earned) >= reward,
    'the totals follow the real invitations',
    joinedList.data.stats
  );

  const usedTwice = await call('/friend-invites/accept', {
    method: 'POST',
    token: friend.token,
    body: { code: invite.code },
  });
  ok(usedTwice.status === 409, 'one account accepts one invitation', usedTwice.status);
  const ownCode = await call('/friend-invites/accept', {
    method: 'POST',
    token: inviter.token,
    body: { code: invite.code },
  });
  ok(
    ownCode.status === 400 && ownCode.data.code === 'own_invite',
    'a member cannot accept their own code',
    ownCode.data
  );
  const usedCode = await call('/friend-invites/accept', {
    method: 'POST',
    token: spare.token,
    body: { code: invite.code },
  });
  ok(
    usedCode.status === 409 && usedCode.data.code === 'invite_used',
    'a used code is refused',
    usedCode.data
  );
  const unknownCode = await call('/friend-invites/accept', {
    method: 'POST',
    token: spare.token,
    body: { code: 'ZZZZ9999' },
  });
  ok(
    unknownCode.status === 404 && unknownCode.data.code === 'invite_not_found',
    'an unknown code is refused',
    unknownCode.data
  );
  const anonymousInvites = await call('/friend-invites');
  ok(anonymousInvites.status === 401, 'invitations require a session', anonymousInvites.status);

  section('شاشة الدعوات — الرصيد والتصنيف والمهمة الأسبوعية');
  const inviteView = await call('/rewards/invite', { token: inviter.token });
  ok(inviteView.status === 200, 'the friend-invite screen loads', inviteView.status);
  ok(
    Boolean(inviteView.data.code) && Number(inviteView.data.signupCoins) === reward,
    'the screen shows the personal code and the signup reward',
    { code: inviteView.data.code, signupCoins: inviteView.data.signupCoins }
  );
  ok(
    Number(inviteView.data.stats?.joined) >= 1,
    'the screen counts the real joins',
    inviteView.data.stats
  );
  ok(
    (inviteView.data.leaderboard ?? []).some(
      (row: { id: string; joins: number }) => row.id === inviter.id && Number(row.joins) >= 1
    ),
    'the inviter appears on the invitation leaderboard'
  );
  ok(
    (inviteView.data.invites ?? []).some(
      (row: { status: string; invitee?: { displayName?: string } }) =>
        row.status === 'joined' && Boolean(row.invitee?.displayName)
    ),
    'the joined friend is listed with their name'
  );
  const inviteTask = await taskOf(inviter.token, 'invite');
  ok(
    inviteTask.completed === true && inviteTask.progress >= inviteTask.target,
    'the weekly invite task reads the real join',
    inviteTask
  );
  const inviteTaskClaim = await call('/rewards/tasks/invite/claim', {
    method: 'POST',
    token: inviter.token,
  });
  ok(inviteTaskClaim.status === 201, 'the weekly invite task pays', inviteTaskClaim.status);

  section('مكافأة أول شحن — عبر طلب مؤكد حقيقي');
  const rules = inviteView.data;
  const rechargeCoins = 20_000;
  const pending = await one<{ id: string }>(
    `INSERT INTO payment_orders (user_id, coins, amount, currency, provider, status)
     VALUES ($1, $2, 0, 'IQD', 'test', 'pending') RETURNING id`,
    [friend.id, rechargeCoins]
  );
  const walletBeforeBonus = await wallet(inviter.token);
  const confirm = await call(`/admin/orders/${pending!.id}/confirm`, {
    method: 'POST',
    token: admin,
    body: { providerRef: `rewards-test-${stamp}` },
  });
  ok(confirm.status === 200 && confirm.data.credited === true, 'the confirmed recharge is credited', confirm.status);
  const expectedBonus =
    Number(rules.firstRechargeCoins) +
    Math.min(
      Math.round(rechargeCoins * (Number(rules.rechargePercent) / 100)),
      Number(rules.rechargeCap)
    );
  ok(
    (await wallet(inviter.token)) === walletBeforeBonus + expectedBonus,
    'the inviter earns the first-recharge bonus',
    { expectedBonus }
  );
  const bonusLog = await q<{ kind: string; coins: number }>(
    'SELECT kind, coins FROM invite_reward_log WHERE inviter_id = $1 AND invitee_id = $2 ORDER BY kind',
    [inviter.id, friend.id]
  );
  ok(
    bonusLog.length === 2 && bonusLog.some((row) => row.kind === 'first_recharge'),
    'the bonus is logged once per kind',
    bonusLog
  );
  const bonusLedger = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM transactions
      WHERE user_id = $1 AND type = 'invite_recharge_bonus'`,
    [inviter.id]
  );
  ok(Number(bonusLedger?.n ?? 0) === 2, 'the bonus is a real ledger row', bonusLedger);
  const replay = await call(`/admin/orders/${pending!.id}/confirm`, { method: 'POST', token: admin });
  ok(
    replay.status === 200 && replay.data.credited === false,
    'a replayed confirmation credits nothing',
    replay.data
  );
  ok(
    (await wallet(inviter.token)) === walletBeforeBonus + expectedBonus,
    'the wallet is unchanged after the replay'
  );
  const bonusView = await call('/rewards/invite', { token: inviter.token });
  ok(
    Number(bonusView.data.stats?.rechargeBonuses) >= expectedBonus,
    'the invite screen shows the recharge bonuses',
    bonusView.data.stats
  );

  section('لوحة التحكم — تبويب المكافآت');
  const noAuth = await call('/admin/rewards');
  ok(noAuth.status === 401, 'the rewards tab is admin-only', noAuth.status);
  const memberPanel = await call('/admin/rewards', { token: inviter.token });
  ok(
    memberPanel.status === 401 || memberPanel.status === 403,
    'a member token cannot open the rewards tab',
    memberPanel.status
  );
  const panel = await call('/admin/rewards', { token: admin });
  ok(
    panel.status === 200 && Boolean(panel.data.settings) && Boolean(panel.data.stats),
    'the tab returns settings and counters',
    panel.status
  );
  const stats = panel.data.stats ?? {};
  ok(
    Number(stats.welcomeClaims) >= 1 && Number(stats.inviteRewards) >= 2 && Number(stats.taskClaimsToday) >= 5,
    'the counters read the real rows',
    stats
  );
  const saved = await call('/admin/rewards/settings', {
    method: 'PUT',
    token: admin,
    body: { invite: { firstRechargeCoins: 777, rechargePercent: 25, rechargeCap: 900 } },
  });
  ok(
    saved.status === 200 && Number(saved.data.settings?.invite?.firstRechargeCoins) === 777,
    'the admin can save the invitation rules',
    saved.data.settings?.invite
  );
  const memberRules = await call('/rewards/invite', { token: inviter.token });
  ok(
    Number(memberRules.data.firstRechargeCoins) === 777 && Number(memberRules.data.rechargePercent) === 25,
    'the member screen follows the saved rules',
    {
      firstRechargeCoins: memberRules.data.firstRechargeCoins,
      rechargePercent: memberRules.data.rechargePercent,
    }
  );
  const walletBeforeGrant = await wallet(spare.token);
  const grant = await call('/admin/rewards/grant', {
    method: 'POST',
    token: admin,
    body: { userId: spare.id, coins: 500, note: 'اختبار آلي للمكافآت' },
  });
  ok(grant.status === 201, 'the admin can grant coins to a member', grant.status);
  ok((await wallet(spare.token)) === walletBeforeGrant + 500, 'the grant reached the real wallet');
  const grantLedger = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM transactions WHERE user_id = $1 AND type = 'admin_reward'`,
    [spare.id]
  );
  ok(Number(grantLedger?.n ?? 0) === 1, 'the grant is a real admin_reward ledger row', grantLedger);
  const logs = await call('/admin/rewards/logs', { token: admin });
  ok(logs.status === 200, 'the logs load', logs.status);
  ok(
    (logs.data.tasks ?? []).some((row: { task_key: string }) => row.task_key === 'photo'),
    'the task log lists the claim'
  );
  ok(
    (logs.data.welcomes ?? []).some(
      (row: { display_name: string }) => row.display_name === inviter.displayName
    ),
    'the welcome-gift log lists the claim'
  );
  ok(
    (logs.data.invites ?? []).some((row: { invitee: string }) => row.invitee === friend.displayName),
    'the invitation log lists the recharge bonus'
  );
  ok(
    (logs.data.grants ?? []).some((row: { amount: number }) => Number(row.amount) === 500),
    'the grant log lists the admin grant'
  );
  const badUser = await call('/admin/rewards/grant', {
    method: 'POST',
    token: admin,
    body: { userId: 'not-a-uuid', coins: 10 },
  });
  ok(
    badUser.status === 400 && badUser.data.code === 'invalid_user',
    'an invalid member id is refused',
    badUser.data
  );
  const zeroGrant = await call('/admin/rewards/grant', {
    method: 'POST',
    token: admin,
    body: { userId: spare.id, coins: 0 },
  });
  ok(
    zeroGrant.status === 400 && zeroGrant.data.code === 'invalid_amount',
    'a zero grant is refused',
    zeroGrant.data
  );

  section('استقرار بيانات الأعضاء المبذورين');
  const seedCount = await one<{ n: number }>(
    'SELECT count(*)::int AS n FROM users WHERE email LIKE $1',
    [SEED_MARK]
  );
  const seeded = Number(seedCount?.n ?? 0);
  ok(seeded > 0, 'seeded member accounts exist', seeded);
  const presence = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM users
      WHERE email LIKE $1 AND last_seen_at > now() - interval '120 seconds'`,
    [SEED_MARK]
  );
  const onlineShare = seeded ? Number(presence?.n ?? 0) / seeded : 0;
  ok(
    onlineShare > 0.9,
    'the presence sweep keeps the seeded accounts online',
    { online: presence?.n, total: seeded }
  );
  const cardGaps = await one<{ missing: number; no_photo: number }>(
    `SELECT count(*) FILTER (WHERE city IS NULL OR occupation IS NULL OR height_cm IS NULL)::int AS missing,
            count(*) FILTER (WHERE avatar_url IS NULL)::int AS no_photo
       FROM users WHERE email LIKE $1`,
    [SEED_MARK]
  );
  ok(Number(cardGaps?.missing ?? -1) === 0, 'every seeded account carries its discovery card', cardGaps);
  ok(Number(cardGaps?.no_photo ?? -1) === 0, 'every seeded account has a portrait', cardGaps);
  const seededWallets = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM wallets w JOIN users u ON u.id = w.user_id WHERE u.email LIKE $1`,
    [SEED_MARK]
  );
  ok(Number(seededWallets?.n ?? 0) === seeded, 'every seeded account has its wallet row', seededWallets);
  const seededLedger = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM transactions t JOIN users u ON u.id = t.user_id WHERE u.email LIKE $1`,
    [SEED_MARK]
  );
  ok(Number(seededLedger?.n ?? -1) === 0, 'seeded accounts never write a ledger row', seededLedger);
  const seededBots = await one<{ n: number }>(
    'SELECT count(*)::int AS n FROM users WHERE email LIKE $1 AND is_bot = true',
    [SEED_MARK]
  );
  ok(Number(seededBots?.n ?? -1) === 0, 'seeded accounts are members, not bots', seededBots);

  const feed = await call('/users?filter=recommended&gender=female&limit=60', {
    token: inviter.token,
  });
  ok(
    feed.status === 200 && (feed.data.users ?? []).length === 60,
    'the discovery feed serves a full page',
    { status: feed.status, rows: feed.data.users?.length }
  );
  ok(Number(feed.data.total) >= seeded, 'the directory total covers the seeded members', feed.data.total);
  const feedRows: Array<{
    online: boolean;
    city: string | null;
    occupation: string | null;
    heightCm: number | null;
    photoCount: number;
  }> = feed.data.users ?? [];
  ok(
    feedRows.length > 0 &&
      feedRows.every((row) => Boolean(row.city) && Boolean(row.occupation) && Number(row.heightCm) > 0),
    'every discovery row carries city, job and height'
  );
  ok(
    feedRows.every((row) => Number.isFinite(Number(row.photoCount))),
    'the discovery rows carry their photo count',
    feedRows[0]?.photoCount
  );
  ok(feedRows[0]?.online === true, 'the recommended tab opens with an online member', feedRows[0]?.online);
  const onlineTab = await call('/users?filter=online&limit=60', { token: inviter.token });
  ok(
    (onlineTab.data.users ?? []).length > 0 &&
      (onlineTab.data.users ?? []).every((row: { online: boolean }) => row.online === true),
    'the «متصل الآن» tab returns only online members',
    onlineTab.data.users?.length
  );
  const page1 = await call('/users?filter=new&limit=50&offset=0', { token: inviter.token });
  const page1b = await call('/users?filter=new&limit=50&offset=0', { token: inviter.token });
  const ids1 = (page1.data.users ?? []).map((row: { id: string }) => row.id);
  const ids1b = (page1b.data.users ?? []).map((row: { id: string }) => row.id);
  ok(ids1.length === 50, 'the directory page is full', ids1.length);
  ok(JSON.stringify(ids1) === JSON.stringify(ids1b), 'the directory paging is stable between reads');
  const page2 = await call('/users?filter=new&limit=50&offset=50', { token: inviter.token });
  const overlap = (page2.data.users ?? []).filter((row: { id: string }) => ids1.includes(row.id)).length;
  ok(overlap === 0, 'two pages never repeat a member', overlap);
  const activityMessages = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM messages m JOIN users u ON u.id = m.sender_id WHERE u.email LIKE $1`,
    [SEED_MARK]
  );
  const orphanMessages = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM messages m JOIN users u ON u.id = m.sender_id
      WHERE u.email LIKE $1
        AND NOT EXISTS (
          SELECT 1 FROM conversation_members cm
           WHERE cm.conversation_id = m.conversation_id AND cm.user_id = m.sender_id)`,
    [SEED_MARK]
  );
  ok(
    Number(orphanMessages?.n ?? -1) === 0,
    'every automated member message belongs to its own conversation',
    { messages: activityMessages?.n, orphans: orphanMessages?.n }
  );

  section('إعادة الإعدادات وحذف الحسابات');
  const restored = await call('/admin/rewards/settings', {
    method: 'PUT',
    token: admin,
    body: originalSettings,
  });
  ok(restored.status === 200, 'the original reward settings were restored', restored.status);
  const backToOriginal = await call('/admin/rewards', { token: admin });
  ok(
    JSON.stringify(backToOriginal.data.settings?.invite) === JSON.stringify(originalSettings?.invite),
    'the invitation rules are exactly as the suite found them'
  );
  for (const session of [inviter, friend, spare]) {
    const removed = await call('/auth/me', {
      method: 'DELETE',
      token: session.token,
      body: { password: session.password },
    });
    ok(removed.status === 200, `test account ${session.displayName} was deleted`, removed.status);
  }
  const seedAfter = await one<{ n: number }>(
    'SELECT count(*)::int AS n FROM users WHERE email LIKE $1',
    [SEED_MARK]
  );
  ok(
    Number(seedAfter?.n ?? 0) === seeded,
    'deleting the test accounts left the seeded community untouched',
    { before: seeded, after: seedAfter?.n }
  );
  const leftovers = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM friend_invites fi JOIN users u ON u.id = fi.inviter_id
      WHERE u.email LIKE 'rewards.%@connectplus.test'`
  );
  ok(Number(leftovers?.n ?? -1) === 0, 'no invitation rows were left behind', leftovers);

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
