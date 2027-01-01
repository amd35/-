import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { ensureInviteCodes, friendInviteOverview, FRIEND_INVITE_REWARD } from './friendInvites';
import { getLoginRewardState } from './loginRewards';
import { notify } from './notify';
import { moveCoins } from './wallet';
import { HttpError, iraqDateStr } from './utils';

/**
 * «مركز المزايا» و«دعوة الأصدقاء» و«هدايا الترحيب».
 *
 * The attendance calendar is the existing login_rewards system, so the two screens
 * can never pay the same day twice. Everything added here is stored and verified on
 * the server: task progress is read from the real rows (avatar, album, profile,
 * messages, invites), a claim is guarded by a primary key, and every coin movement
 * goes through the wallet ledger with a unique (user, type, ref) key.
 */

export interface RewardTask {
  key: string;
  title: string;
  description: string;
  coins: number;
  metric: 'avatar' | 'album' | 'profile' | 'messages' | 'invite';
  target: number;
  kind: 'daily' | 'weekly';
  icon: string;
  active: boolean;
}

export interface RewardBenefit {
  key: string;
  title: string;
  description: string;
  hours: number;
}

export interface RewardInviteRules {
  firstRechargeCoins: number;
  rechargePercent: number;
  rechargeCap: number;
}

export interface WelcomeGiftItem {
  key: string;
  kind: 'card' | 'frame';
  label: string;
  quantity: number;
  card?: 'chat' | 'audio_match' | 'video_match';
  slug?: string;
  days?: number;
}

export interface WelcomeGiftSettings {
  title: string;
  subtitle: string;
  lines: string[];
  items: WelcomeGiftItem[];
}

export interface RewardSettings {
  tasks: RewardTask[];
  benefits: { temporary: RewardBenefit[]; daily: RewardBenefit[]; weekly: RewardBenefit[] };
  invite: RewardInviteRules;
  welcomeGift: WelcomeGiftSettings;
  /** Coins for the seven attendance days (empty = the ladder's own values). */
  checkin: number[];
}

export const DEFAULT_SETTINGS: RewardSettings = {
  tasks: [
    { key: 'photo', title: 'رفع صورة شخصية حقيقية', description: 'ارفع صورتك الحقيقية لتظهر في الملف', coins: 10, metric: 'avatar', target: 1, kind: 'daily', icon: 'user', active: true },
    { key: 'album', title: 'إكمال الألبوم', description: 'ارفع 3 صور في ألبومك', coins: 10, metric: 'album', target: 3, kind: 'daily', icon: 'image', active: true },
    { key: 'profile', title: 'إكمال الملف الشخصي', description: 'أضف نبذتك وعمرك ودولتك', coins: 10, metric: 'profile', target: 1, kind: 'daily', icon: 'card', active: true },
    { key: 'messages', title: 'أرسل 10 رسائل', description: 'تفاعل مع أعضائك المفضلين', coins: 20, metric: 'messages', target: 10, kind: 'daily', icon: 'chat', active: true },
    { key: 'invite', title: 'ادعُ صديقاً', description: 'دعوة واحدة تُكتمل هذا الأسبوع', coins: 100, metric: 'invite', target: 1, kind: 'weekly', icon: 'gift', active: true },
  ],
  benefits: {
    temporary: [{ key: 'badge_glow', title: 'شارة الداعم', description: 'شارة متوهجة بجانب اسمك', hours: 24 }],
    daily: [{ key: 'double_xp', title: 'مضاعف الخبرة', description: 'خبرة مضاعفة في الغرف اليوم', hours: 24 }],
    weekly: [{ key: 'vip_week', title: 'تأثير دخول أسبوعي', description: 'تأثير دخول الغرفة لمدة 7 أيام', hours: 168 }],
  },
  checkin: [],
  invite: { firstRechargeCoins: 100, rechargePercent: 10, rechargeCap: 1000 },
  welcomeGift: {
    title: 'هدايا عمار الترحيبية',
    subtitle: 'مجاناً تماماً خصيصاً لك',
    lines: ['جميع أنواع هدايا', 'حسابات مميزة'],
    items: [
      { key: 'frame_7d', kind: 'frame', label: 'إطار 7 أيام', quantity: 1, slug: 'aurora', days: 7 },
      { key: 'chat_card', kind: 'card', label: 'بطاقة دردشة', quantity: 1, card: 'chat' },
      { key: 'audio_card', kind: 'card', label: 'بطاقة مطابقة الصوت', quantity: 1, card: 'audio_match' },
      { key: 'video_card', kind: 'card', label: 'بطاقة مطابقة الفيديو', quantity: 20, card: 'video_match' },
    ],
  },
};

const DAY_MS = 86_400_000;

/** The Monday-based Baghdad week key, so «أسبوعي» resets once a week, not daily. */
function weekKey(day = iraqDateStr()): string {
  const [year, month, date] = day.split('-').map(Number);
  const utc = Date.UTC(year, month - 1, date);
  const weekday = (new Date(utc).getUTCDay() + 6) % 7;
  const monday = new Date(utc - weekday * DAY_MS);
  return monday.toISOString().slice(0, 10);
}

function periodKey(task: RewardTask): string {
  return task.kind === 'weekly' ? `w:${weekKey()}` : `d:${iraqDateStr()}`;
}

function normalizeSettings(raw: Partial<RewardSettings> | null | undefined): RewardSettings {
  const merged: RewardSettings = {
    tasks: Array.isArray(raw?.tasks) && raw!.tasks.length ? raw!.tasks : DEFAULT_SETTINGS.tasks,
    benefits: {
      temporary: raw?.benefits?.temporary?.length ? raw.benefits.temporary : DEFAULT_SETTINGS.benefits.temporary,
      daily: raw?.benefits?.daily?.length ? raw.benefits.daily : DEFAULT_SETTINGS.benefits.daily,
      weekly: raw?.benefits?.weekly?.length ? raw.benefits.weekly : DEFAULT_SETTINGS.benefits.weekly,
    },
    invite: { ...DEFAULT_SETTINGS.invite, ...(raw?.invite ?? {}) },
    checkin: Array.isArray(raw?.checkin)
      ? raw!.checkin.slice(0, 7).map((value) => Math.max(0, Number(value) || 0))
      : [],
    welcomeGift: {
      ...DEFAULT_SETTINGS.welcomeGift,
      ...(raw?.welcomeGift ?? {}),
      items:
        raw?.welcomeGift?.items?.length ? raw.welcomeGift.items : DEFAULT_SETTINGS.welcomeGift.items,
    },
  };
  merged.tasks = merged.tasks
    .map((task) => ({
      ...task,
      coins: Math.max(0, Number(task.coins) || 0),
      target: Math.max(1, Number(task.target) || 1),
      kind: (task.kind === 'weekly' ? 'weekly' : 'daily') as RewardTask['kind'],
      active: task.active !== false,
    }))
    .filter((task) => task.key && task.title);
  return merged;
}

export async function getRewardSettings(): Promise<RewardSettings> {
  const row = await one<{
    tasks: unknown;
    benefits: unknown;
    invite: unknown;
    welcome_gift: unknown;
    checkin: unknown;
  }>(
    'SELECT tasks, benefits, invite, welcome_gift, checkin FROM reward_center_settings WHERE id = true'
  );
  if (!row) return DEFAULT_SETTINGS;
  return normalizeSettings({
    tasks: row.tasks as RewardTask[],
    benefits: row.benefits as RewardSettings['benefits'],
    invite: row.invite as RewardInviteRules,
    welcomeGift: row.welcome_gift as WelcomeGiftSettings,
    checkin: row.checkin as number[],
  });
}

export async function saveRewardSettings(patch: Partial<RewardSettings>): Promise<RewardSettings> {
  const current = await getRewardSettings();
  const next = normalizeSettings({
    tasks: patch.tasks ?? current.tasks,
    benefits: patch.benefits ?? current.benefits,
    invite: patch.invite ?? current.invite,
    welcomeGift: patch.welcomeGift ?? current.welcomeGift,
    checkin: patch.checkin ?? current.checkin,
  });
  await q(
    `INSERT INTO reward_center_settings (id, tasks, benefits, invite, welcome_gift, checkin, updated_at)
     VALUES (true, $1::jsonb, $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb, now())
     ON CONFLICT (id) DO UPDATE
       SET tasks = EXCLUDED.tasks, benefits = EXCLUDED.benefits, invite = EXCLUDED.invite,
           welcome_gift = EXCLUDED.welcome_gift, checkin = EXCLUDED.checkin, updated_at = now()`,
    [
      JSON.stringify(next.tasks),
      JSON.stringify(next.benefits),
      JSON.stringify(next.invite),
      JSON.stringify(next.welcomeGift),
      JSON.stringify(next.checkin),
    ]
  );
  return next;
}

/** How far the member really is on a task, read from the live tables. */
async function taskProgress(userId: string, task: RewardTask): Promise<number> {
  if (task.metric === 'avatar') {
    const row = await one<{ done: boolean }>(
      'SELECT avatar_url IS NOT NULL AS done FROM users WHERE id = $1',
      [userId]
    );
    return row?.done ? 1 : 0;
  }
  if (task.metric === 'album') {
    const row = await one<{ n: number }>(
      'SELECT count(*)::int AS n FROM user_photos WHERE user_id = $1',
      [userId]
    );
    return Number(row?.n ?? 0);
  }
  if (task.metric === 'profile') {
    const row = await one<{ filled: number }>(
      `SELECT ((bio IS NOT NULL AND length(bio) > 3)::int
             + (age IS NOT NULL)::int
             + (country IS NOT NULL AND country <> '')::int
             + (height_cm IS NOT NULL)::int
             + (occupation IS NOT NULL AND occupation <> '')::int) AS filled
       FROM users WHERE id = $1`,
      [userId]
    );
    return Number(row?.filled ?? 0);
  }
  if (task.metric === 'messages') {
    const row = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM messages
        WHERE sender_id = $1 AND created_at >= (now() AT TIME ZONE 'Asia/Baghdad')::date::timestamptz`,
      [userId]
    );
    return Number(row?.n ?? 0);
  }
  const row = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM friend_invites
      WHERE inviter_id = $1 AND accepted_at IS NOT NULL
        AND accepted_at >= date_trunc('week', now())`,
    [userId]
  );
  return Number(row?.n ?? 0);
}

async function cardsFor(userId: string) {
  const rows = await q<{ kind: string; quantity: number }>(
    'SELECT kind, quantity FROM user_gift_cards WHERE user_id = $1',
    [userId]
  );
  const map = new Map(rows.map((row) => [row.kind, Number(row.quantity)]));
  return {
    chat: map.get('chat') ?? 0,
    audioMatch: map.get('audio_match') ?? 0,
    videoMatch: map.get('video_match') ?? 0,
  };
}

export async function welcomeGiftState(userId: string) {
  const settings = await getRewardSettings();
  const claimed = await one<{ created_at: string }>(
    'SELECT created_at FROM welcome_gift_claims WHERE user_id = $1',
    [userId]
  );
  return {
    claimed: Boolean(claimed),
    claimedAt: claimed?.created_at ?? null,
    gift: settings.welcomeGift,
    cards: await cardsFor(userId),
  };
}

/**
 * «استمتع بالهدية» — the popup can be received once per account. The row insert is
 * the guard: a double tap (or a retried request) finds it already there and pays
 * nothing. Cards go to `user_gift_cards`, the frame to `user_avatar_frames`.
 */
export async function claimWelcomeGift(userId: string) {
  const settings = await getRewardSettings();
  const granted = await tx(async (c: PoolClient) => {
    const inserted = await c.query(
      `INSERT INTO welcome_gift_claims (user_id, items)
       VALUES ($1, $2::jsonb)
       ON CONFLICT (user_id) DO NOTHING
       RETURNING user_id`,
      [userId, JSON.stringify(settings.welcomeGift.items)]
    );
    if (!inserted.rowCount) {
      throw new HttpError(409, 'تم استلام هدية الترحيب مسبقاً', 'welcome_gift_claimed');
    }
    for (const item of settings.welcomeGift.items) {
      if (item.kind === 'card' && item.card) {
        await c.query(
          `INSERT INTO user_gift_cards (user_id, kind, quantity)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, kind) DO UPDATE
             SET quantity = user_gift_cards.quantity + EXCLUDED.quantity, updated_at = now()`,
          [userId, item.card, Math.max(1, Number(item.quantity) || 1)]
        );
      }
      if (item.kind === 'frame' && item.slug) {
        const frame = await c.query<{ id: string }>(
          'SELECT id FROM avatar_frames WHERE slug = $1',
          [item.slug]
        );
        const frameId = frame.rows[0]?.id;
        if (frameId) {
          const days = Math.max(1, Number(item.days) || 7);
          await c.query(
            `INSERT INTO user_avatar_frames (user_id, frame_id, expires_at)
             VALUES ($1, $2, now() + ($3 || ' days')::interval)
             ON CONFLICT (user_id, frame_id) DO UPDATE
               SET expires_at = GREATEST(COALESCE(user_avatar_frames.expires_at, now()), now() + ($3 || ' days')::interval)`,
            [userId, frameId, days]
          );
        }
      }
    }
    return true;
  });
  await notify(
    userId,
    'welcome_gift',
    'هدايا الترحيب وصلت',
    'افتح حقيبتك لتجد البطاقات والإطار',
    { items: settings.welcomeGift.items }
  );
  return { granted, state: await welcomeGiftState(userId) };
}

export async function rewardOverview(userId: string) {
  const settings = await getRewardSettings();
  const [checkin, balanceRow, claims, cards, welcome] = await Promise.all([
    getLoginRewardState(userId),
    one<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = $1', [userId]),
    q<{ task_key: string; period_key: string }>(
      'SELECT task_key, period_key FROM reward_task_claims WHERE user_id = $1',
      [userId]
    ),
    cardsFor(userId),
    welcomeGiftState(userId),
  ]);

  const claimedSet = new Set(claims.map((row) => `${row.task_key}|${row.period_key}`));
  const tasks = [];
  for (const task of settings.tasks.filter((item) => item.active)) {
    const period = periodKey(task);
    const progress = await taskProgress(userId, task);
    tasks.push({
      ...task,
      period,
      progress: Math.min(progress, task.target),
      completed: progress >= task.target,
      claimed: claimedSet.has(`${task.key}|${period}`),
      periodEndsAt: task.kind === 'weekly' ? nextWeekEnd() : nextDayEnd(),
    });
  }

  const history = await q<{
    type: string;
    amount: number;
    created_at: string;
    meta: Record<string, unknown>;
  }>(
    `SELECT type, amount, created_at, meta FROM transactions
      WHERE user_id = $1 AND amount > 0
        AND type IN ('reward_task','login_reward','welcome_gift','admin_reward',
                     'invite_recharge_bonus','referral_bonus','friend_invite')
      ORDER BY created_at DESC LIMIT 30`,
    [userId]
  );

  return {
    coins: Number(balanceRow?.balance ?? 0),
    checkin,
    tasks,
    benefits: settings.benefits,
    cards,
    welcomeGift: welcome,
    history: history.map((row) => ({
      type: row.type,
      amount: Number(row.amount),
      createdAt: row.created_at,
      meta: row.meta,
    })),
    serverNow: new Date().toISOString(),
  };
}

function nextDayEnd(): string {
  const now = new Date();
  const baghdad = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Baghdad' }));
  baghdad.setHours(24, 0, 0, 0);
  const offset = now.getTime() - new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Baghdad' })).getTime();
  return new Date(baghdad.getTime() + offset).toISOString();
}

function nextWeekEnd(): string {
  const now = new Date();
  const baghdad = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Baghdad' }));
  const weekday = (baghdad.getDay() + 6) % 7;
  baghdad.setDate(baghdad.getDate() + (7 - weekday));
  baghdad.setHours(0, 0, 0, 0);
  const offset = now.getTime() - new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Baghdad' })).getTime();
  return new Date(baghdad.getTime() + offset).toISOString();
}

/** Claims one completed task. Progress is re-read before the claim is written. */
export async function claimRewardTask(userId: string, key: string) {
  const settings = await getRewardSettings();
  const task = settings.tasks.find((item) => item.key === key && item.active);
  if (!task) throw new HttpError(404, 'المهمة غير موجودة', 'task_not_found');
  const progress = await taskProgress(userId, task);
  if (progress < task.target) {
    throw new HttpError(400, 'لم تُكمل هذه المهمة بعد', 'task_incomplete', {
      progress,
      target: task.target,
    });
  }
  const period = periodKey(task);
  const applied = await tx(async (c: PoolClient) => {
    const inserted = await c.query(
      `INSERT INTO reward_task_claims (user_id, task_key, period_key, coins)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, task_key, period_key) DO NOTHING
       RETURNING user_id`,
      [userId, task.key, period, task.coins]
    );
    if (!inserted.rowCount) {
      throw new HttpError(409, 'تم استلام مكافأة هذه المهمة', 'task_claimed');
    }
    await moveCoins(c, {
      userId,
      amount: task.coins,
      type: 'reward_task',
      refType: 'reward_task',
      refId: null,
      meta: { task: task.key, period, title: task.title },
    });
    return true;
  });
  return { granted: task.coins, task: task.key, period, applied };
}

/**
 * Invite overview: the personal code, the members who joined, what the invitations
 * paid, and the extra rewards earned when an invited friend recharged.
 */
export async function inviteOverview(userId: string) {
  const settings = await getRewardSettings();
  await ensureInviteCodes(userId);
  const [me, overview, bonuses, leaderboard, myRank] = await Promise.all([
    one<{ display_name: string; referral_code: string | null; username: string; avatar_url: string | null }>(
      'SELECT display_name, referral_code, username, avatar_url FROM users WHERE id = $1',
      [userId]
    ),
    friendInviteOverview(userId),
    q<{ kind: string; coins: number; created_at: string; invitee_name: string | null }>(
      `SELECT l.kind, l.coins, l.created_at, u.display_name AS invitee_name
         FROM invite_reward_log l JOIN users u ON u.id = l.invitee_id
        WHERE l.inviter_id = $1 ORDER BY l.created_at DESC LIMIT 30`,
      [userId]
    ),
    q<{ id: string; display_name: string; avatar_url: string | null; joins: number; earned: number }>(
      `SELECT u.id, u.display_name, u.avatar_url,
              count(fi.id)::int AS joins, COALESCE(sum(fi.reward), 0)::int AS earned
         FROM friend_invites fi JOIN users u ON u.id = fi.inviter_id
        WHERE fi.accepted_by IS NOT NULL
        GROUP BY u.id ORDER BY joins DESC, earned DESC LIMIT 20`
    ),
    one<{ rank: number }>(
      `SELECT rank FROM (
         SELECT inviter_id, RANK() OVER (ORDER BY count(*) DESC) AS rank
           FROM friend_invites WHERE accepted_by IS NOT NULL GROUP BY inviter_id
       ) ranked WHERE inviter_id = $1`,
      [userId]
    ),
  ]);

  return {
    code: me?.referral_code || me?.username || '',
    name: me?.display_name || '',
    avatarUrl: me?.avatar_url ?? null,
    signupCoins: FRIEND_INVITE_REWARD,
    firstRechargeCoins: settings.invite.firstRechargeCoins,
    rechargePercent: settings.invite.rechargePercent,
    rechargeCap: settings.invite.rechargeCap,
    stats: {
      ...overview.stats,
      rechargeBonuses: bonuses.reduce((sum, row) => sum + Number(row.coins), 0),
      rank: Number(myRank?.rank ?? 0),
    },
    invites: overview.invites,
    bonuses: bonuses.map((row) => ({
      kind: row.kind,
      coins: Number(row.coins),
      createdAt: row.created_at,
      inviteeName: row.invitee_name,
    })),
    leaderboard: leaderboard.map((row, index) => ({
      rank: index + 1,
      id: row.id,
      name: row.display_name,
      avatarUrl: row.avatar_url,
      joins: Number(row.joins),
      earned: Number(row.earned),
    })),
  };
}

/**
 * Called after a recharge is credited. The invited friend's first recharge pays the
 * inviter a flat bonus plus a share of it, once per friend — `invite_reward_log`
 * has a unique (invitee, kind) key, so a replayed webhook cannot pay twice.
 */
export async function grantInviteRechargeBonus(inviteeId: string, coins: number): Promise<void> {
  const invite = await one<{ inviter_id: string }>(
    `SELECT inviter_id FROM friend_invites
      WHERE accepted_by = $1 AND accepted_at IS NOT NULL
      ORDER BY accepted_at DESC LIMIT 1`,
    [inviteeId]
  );
  if (!invite) return;
  const settings = await getRewardSettings();
  const percent = Math.min(Math.max(0, Number(settings.invite.rechargePercent) || 0), 100);
  const share = Math.min(
    Math.round((Number(coins) || 0) * (percent / 100)),
    Math.max(0, Number(settings.invite.rechargeCap) || 0)
  );
  const payments: Array<{ kind: string; coins: number }> = [
    { kind: 'first_recharge', coins: Math.max(0, Number(settings.invite.firstRechargeCoins) || 0) },
    { kind: 'recharge_percent', coins: share },
  ];
  for (const payment of payments) {
    if (payment.coins <= 0) continue;
    const applied = await tx(async (c: PoolClient) => {
      const inserted = await c.query(
        `INSERT INTO invite_reward_log (inviter_id, invitee_id, kind, coins)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (invitee_id, kind) DO NOTHING
         RETURNING id`,
        [invite.inviter_id, inviteeId, payment.kind, payment.coins]
      );
      if (!inserted.rowCount) return false;
      await moveCoins(c, {
        userId: invite.inviter_id,
        amount: payment.coins,
        type: 'invite_recharge_bonus',
        refType: 'invite_reward',
        refId: null,
        meta: { inviteeId, kind: payment.kind },
      });
      return true;
    });
    if (applied) {
      await notify(
        invite.inviter_id,
        'invite_reward',
        'مكافأة دعوة جديدة',
        `صديقك المدعو شحن، وأُضيفت ${payment.coins.toLocaleString('en-US')} ماسة إلى محفظتك`,
        { inviteeId, kind: payment.kind, coins: payment.coins }
      );
    }
  }
}

/** Admin: grant coins straight to a member (logged in the wallet ledger). */
export async function adminGrantCoins(userId: string, coins: number, note?: string) {
  const amount = Math.round(Number(coins));
  if (!Number.isFinite(amount) || amount === 0) {
    throw new HttpError(400, 'قيمة غير صالحة', 'invalid_amount');
  }
  const result = await tx(async (c: PoolClient) =>
    moveCoins(c, {
      userId,
      amount,
      type: 'admin_reward',
      refType: 'admin_reward',
      refId: null,
      meta: { note: note ?? '' },
    })
  );
  await notify(userId, 'admin_reward', 'مكافأة من الإدارة', `${amount.toLocaleString('en-US')} ماسة`, {
    amount,
  });
  return result;
}
