import crypto from 'node:crypto';
import { one, q } from './db';
import { isOnline } from './realtime';
import { getSettings } from './settings';
import { HttpError } from './utils';

/**
 * Real Firebase Cloud Messaging (HTTP v1) push for Yalla Phone.
 *
 * The server holds the service-account credentials (`FCM_SERVICE_ACCOUNT_JSON`,
 * or the three split fields) and signs a JWT itself — no SDK, no secret ever
 * reaches the client. Every send is recorded in `push_deliveries`, and the
 * `(dedupe_key, token)` unique index makes a repeated event impossible to send
 * twice. When the credentials are absent the module reports `configured: false`
 * instead of pretending a notification was delivered.
 */

export type PushCategory =
  | 'messages'
  | 'calls'
  | 'rooms'
  | 'gifts'
  | 'friends'
  | 'vip'
  | 'rewards'
  | 'admin'
  | 'events';

export const PUSH_CATEGORY_LABELS: Record<PushCategory, string> = {
  messages: 'الرسائل الخاصة',
  calls: 'المكالمات',
  rooms: 'دعوات الغرف',
  gifts: 'الهدايا',
  friends: 'طلبات الصداقة',
  vip: 'VIP والاشتراكات',
  rewards: 'المكافآت والمستويات',
  admin: 'إشعارات الإدارة',
  events: 'الفعاليات والمسابقات',
};

export const PUSH_CATEGORIES = Object.keys(PUSH_CATEGORY_LABELS) as PushCategory[];

/** Android channels created by the app; the server targets the same ids. */
const CHANNEL_BY_CATEGORY: Record<PushCategory, string> = {
  messages: 'yalal_messages',
  calls: 'yalal_calls',
  rooms: 'yalal_rooms',
  gifts: 'yalal_gifts',
  friends: 'yalal_friends',
  vip: 'yalal_vip',
  rewards: 'yalal_rewards',
  admin: 'yalal_admin',
  events: 'yalal_events',
};

const CATEGORY_BY_TYPE: Record<string, PushCategory> = {
  message: 'messages',
  incoming_call: 'calls',
  call_incoming: 'calls',
  call_missed: 'calls',
  call_no_answer: 'calls',
  call_ended: 'calls',
  call_failed: 'calls',
  room_invite: 'rooms',
  room_role: 'rooms',
  gift_received: 'gifts',
  gift_bag: 'gifts',
  friend_request: 'friends',
  friend_accepted: 'friends',
  new_follower: 'friends',
  vip_expiring: 'vip',
  vip_expired: 'vip',
  vip_granted: 'vip',
  vip_revoked: 'vip',
  royal_reward: 'rewards',
  xp_granted: 'rewards',
  level_up: 'rewards',
  login_reward: 'rewards',
  recharge_confirmed: 'rewards',
  earning_received: 'rewards',
  admin_broadcast: 'admin',
  staff_message: 'admin',
  support_reply: 'admin',
  support_message: 'admin',
  support_status: 'admin',
  support_broadcast: 'admin',
};

export function categoryForType(type: string): PushCategory {
  return CATEGORY_BY_TYPE[type] ?? 'admin';
}

/** The in-app screen a tapped notification opens (null → the notifications list). */
export function routeForNotification(type: string, data: Record<string, unknown>): string | null {
  const link = typeof data.link === 'string' && data.link.startsWith('/') ? data.link : null;
  if (link) return link;
  if (typeof data.aiPersonaId === 'string' && data.aiPersonaId) {
    return `/ai-chat/${data.aiPersonaId}`;
  }
  if (type === 'room_invite' && typeof data.roomId === 'string' && data.roomId) {
    return `/rooms/${data.roomId}`;
  }
  if (typeof data.conversationId === 'string' && data.conversationId) {
    return `/chats/${data.conversationId}`;
  }
  if (type.startsWith('call_') || type === 'incoming_call') return '/calls';
  if (type.startsWith('vip_')) return '/levels';
  if (type === 'gift_received' || type === 'gift_bag') return '/wallet';
  if (type === 'royal_reward' || type === 'xp_granted' || type === 'level_up' || type === 'login_reward') {
    return '/activities';
  }
  if (type === 'friend_request' || type === 'friend_accepted' || type === 'new_follower') {
    return typeof data.userId === 'string' && data.userId ? `/u/${data.userId}` : '/notifications';
  }
  return null;
}

/* ------------------------------------------------------------ FCM config */

interface ServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

let configCache: ServiceAccount | null | undefined;

function readServiceAccount(): ServiceAccount | null {
  const raw = (process.env.FCM_SERVICE_ACCOUNT_JSON || '').trim();
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, string>;
      const projectId = parsed.project_id;
      const clientEmail = parsed.client_email;
      const privateKey = String(parsed.private_key || '').replace(/\\n/g, '\n');
      if (projectId && clientEmail && privateKey) return { projectId, clientEmail, privateKey };
    } catch {
      console.warn('[push] FCM_SERVICE_ACCOUNT_JSON is not valid JSON');
    }
  }
  const projectId = (process.env.FCM_PROJECT_ID || '').trim();
  const clientEmail = (process.env.FCM_CLIENT_EMAIL || '').trim();
  const privateKey = (process.env.FCM_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  if (projectId && clientEmail && privateKey) return { projectId, clientEmail, privateKey };
  return null;
}

export function fcmConfig(): ServiceAccount | null {
  if (configCache === undefined) configCache = readServiceAccount();
  return configCache;
}

export function pushConfigured(): boolean {
  return Boolean(fcmConfig());
}

/* --------------------------------------------------------- access token */

let tokenCache: { value: string; expiresAt: number } | null = null;

function base64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=+$/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function accessToken(account: ServiceAccount): Promise<string> {
  if (tokenCache && tokenCache.expiresAt > Date.now() + 30_000) return tokenCache.value;
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({
      iss: account.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  );
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const signature = base64url(signer.sign(account.privateKey));
  const assertion = `${header}.${claims}.${signature}`;

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
  };
  if (!response.ok || !payload.access_token) {
    throw new Error(payload.error_description || `FCM auth failed (${response.status})`);
  }
  tokenCache = {
    value: payload.access_token,
    expiresAt: Date.now() + Math.max(60, Number(payload.expires_in || 3600) - 300) * 1000,
  };
  return tokenCache.value;
}

/* ------------------------------------------------------------- sending */

export interface PushPayload {
  title: string;
  body: string;
  category: PushCategory;
  route?: string | null;
  imageUrl?: string | null;
  kind?: string;
  priority?: 'high' | 'normal';
  data?: Record<string, unknown>;
}

export interface PushResult {
  configured: boolean;
  targeted: number;
  sent: number;
  failed: number;
}

/** Absolute URL for FCM's image field; FCM only loads public https URLs. */
function publicImageUrl(url: string | null | undefined): string | null {
  const value = String(url || '').trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  const base = (process.env.APP_PUBLIC_URL || process.env.PUBLIC_URL || '').replace(/\/+$/, '');
  if (value.startsWith('/') && base) return `${base}${value}`;
  return null;
}

interface FcmSendOutcome {
  ok: boolean;
  error?: string;
  invalidToken?: boolean;
}

async function sendToToken(
  account: ServiceAccount,
  token: string,
  payload: PushPayload
): Promise<FcmSendOutcome> {
  try {
    const access = await accessToken(account);
    const data: Record<string, string> = {
      category: payload.category,
      kind: payload.kind || '',
      route: payload.route || '',
    };
    for (const [key, value] of Object.entries(payload.data || {})) {
      if (value === null || value === undefined) continue;
      data[key] = typeof value === 'object' ? JSON.stringify(value) : String(value);
    }
    const image = publicImageUrl(payload.imageUrl);
    const message = {
      message: {
        token,
        notification: {
          title: payload.title,
          body: payload.body,
          ...(image ? { image } : {}),
        },
        data,
        android: {
          priority: payload.priority === 'normal' ? 'NORMAL' : 'HIGH',
          ttl: '86400s',
          notification: {
            channel_id: CHANNEL_BY_CATEGORY[payload.category],
            icon: 'ic_stat_yalal',
            color: '#ff3ea5',
            sound: 'default',
            click_action: 'FCM_PLUGIN_ACTIVITY',
            ...(image ? { image } : {}),
          },
        },
      },
    };
    const response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${account.projectId}/messages:send`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(message),
      }
    );
    if (response.ok) return { ok: true };
    const text = (await response.text().catch(() => '')).slice(0, 300);
    return {
      ok: false,
      error: text || `FCM responded ${response.status}`,
      invalidToken: /UNREGISTERED|NOT_FOUND|SENDER_ID_MISMATCH/.test(text),
    };
  } catch (error) {
    return { ok: false, error: (error as Error).message.slice(0, 300) };
  }
}

interface DeviceRow {
  token: string;
  user_id: string;
  notify_prefs: Record<string, boolean> | null;
}

function categoryAllowed(
  prefs: Record<string, boolean> | null | undefined,
  category: PushCategory
): boolean {
  if (!prefs || typeof prefs !== 'object') return true;
  return prefs[category] !== false;
}

/**
 * Sends one payload to every active device of the given accounts.
 * `dedupeKey` makes the send idempotent per device.
 */
export async function pushToUsers(
  userIds: string[],
  payload: PushPayload,
  options: { dedupeKey?: string; campaignId?: string } = {}
): Promise<PushResult> {
  const account = fcmConfig();
  if (!account) return { configured: false, targeted: 0, sent: 0, failed: 0 };
  const settings = await getSettings();
  if (!settings.push_enabled) return { configured: true, targeted: 0, sent: 0, failed: 0 };

  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return { configured: true, targeted: 0, sent: 0, failed: 0 };

  const devices = await q<DeviceRow>(
    `SELECT dt.token, dt.user_id, u.notify_prefs
       FROM device_tokens dt
       JOIN users u ON u.id = dt.user_id
      WHERE dt.is_active AND u.is_banned = false AND dt.user_id = ANY($1::uuid[])`,
    [ids]
  );
  const eligible = devices.filter((row) => categoryAllowed(row.notify_prefs, payload.category));

  let sent = 0;
  let failed = 0;
  const concurrency = 15;

  for (let start = 0; start < eligible.length; start += concurrency) {
    const chunk = eligible.slice(start, start + concurrency);
    await Promise.all(
      chunk.map(async (device) => {
        let deliveryId: string | null = null;
        if (options.dedupeKey) {
          const inserted = await one<{ id: string }>(
            `INSERT INTO push_deliveries (campaign_id, user_id, token, dedupe_key, status)
             VALUES ($1, $2, $3, $4, 'pending')
             ON CONFLICT (dedupe_key, token) DO NOTHING
             RETURNING id::text`,
            [options.campaignId ?? null, device.user_id, device.token, options.dedupeKey]
          );
          if (!inserted) return; // already sent for this device
          deliveryId = inserted.id;
        } else {
          const inserted = await one<{ id: string }>(
            `INSERT INTO push_deliveries (campaign_id, user_id, token, status)
             VALUES ($1, $2, $3, 'pending') RETURNING id::text`,
            [options.campaignId ?? null, device.user_id, device.token]
          );
          deliveryId = inserted?.id ?? null;
        }

        const outcome = await sendToToken(account, device.token, payload);
        if (outcome.ok) sent += 1;
        else failed += 1;

        if (deliveryId) {
          await q('UPDATE push_deliveries SET status = $2, error = $3 WHERE id = $1::bigint', [
            deliveryId,
            outcome.ok ? 'sent' : 'failed',
            outcome.error ?? null,
          ]).catch(() => undefined);
        }
        if (outcome.invalidToken) {
          await q('UPDATE device_tokens SET is_active = false, updated_at = now() WHERE token = $1', [
            device.token,
          ]).catch(() => undefined);
        }
      })
    );
  }

  return { configured: true, targeted: eligible.length, sent, failed };
}

/**
 * Push for a real in-app event (message, call, gift, friend request, VIP…).
 * The account's own preferences decide; a connected socket already received the
 * event live, so an online member is not pushed twice.
 */
export async function pushForNotification(
  userId: string,
  type: string,
  title: string,
  body: string,
  data: Record<string, unknown> = {},
  notificationId?: string
): Promise<void> {
  if (!pushConfigured()) return;
  if (isOnline(userId)) return;
  const category = categoryForType(type);
  await pushToUsers(
    [userId],
    {
      title,
      body,
      category,
      kind: type,
      route: routeForNotification(type, data),
      priority: category === 'calls' || category === 'messages' ? 'high' : 'normal',
      data: { ...data, type, notificationId: notificationId || '' },
    },
    { dedupeKey: notificationId ? `notif:${notificationId}` : undefined }
  );
}

/* ----------------------------------------------------------- audiences */

export type AudienceType = 'all' | 'users' | 'segment' | 'offline';

export interface Audience {
  type: AudienceType;
  userIds?: string[];
  segment?: string;
}

const SEGMENT_SQL: Record<string, string> = {
  vip: `AND EXISTS (SELECT 1 FROM user_vips v WHERE v.user_id = u.id AND v.is_active AND (v.expires_at IS NULL OR v.expires_at > now()))`,
  premium: `AND (EXISTS (SELECT 1 FROM premium_ids p WHERE p.sold_to = u.id)
               OR EXISTS (SELECT 1 FROM user_royal_state s WHERE s.user_id = u.id AND s.level > 1))`,
  new: `AND u.created_at > now() - interval '7 days'`,
  active: `AND u.last_seen_at > now() - interval '7 days'`,
  inactive: `AND (u.last_seen_at IS NULL OR u.last_seen_at < now() - interval '30 days')`,
  agents: `AND EXISTS (SELECT 1 FROM agents ag WHERE ag.user_id = u.id AND ag.status = 'active')`,
  female: `AND u.gender = 'female'`,
  male: `AND u.gender = 'male'`,
  royal: `AND EXISTS (SELECT 1 FROM user_royal_state s WHERE s.user_id = u.id AND s.level >= 10)`,
};

export const AUDIENCE_SEGMENTS = [
  { key: 'vip', label: 'أعضاء VIP النشطون' },
  { key: 'premium', label: 'الأرقام المميزة والملكية' },
  { key: 'new', label: 'الحسابات الجديدة (٧ أيام)' },
  { key: 'active', label: 'النشطون هذا الأسبوع' },
  { key: 'inactive', label: 'غير النشطين (٣٠ يوماً)' },
  { key: 'agents', label: 'وكلاء الشحن' },
  { key: 'female', label: 'الإناث' },
  { key: 'male', label: 'الذكور' },
  { key: 'royal', label: 'المستوى الملكي ١٠+' },
];

export async function resolveAudience(audience: unknown): Promise<string[]> {
  const source = (audience && typeof audience === 'object' ? audience : {}) as Record<string, unknown>;
  const type = String(source.type || 'all') as AudienceType;
  if (type === 'users') {
    const ids = Array.isArray(source.userIds)
      ? [...new Set(source.userIds.map(String).filter((id) => /^[0-9a-f-]{36}$/i.test(id)))]
      : [];
    if (!ids.length) return [];
    const rows = await q<{ id: string }>(
      `SELECT u.id FROM users u
        WHERE u.is_banned = false AND u.is_bot = false AND u.id = ANY($1::uuid[])
        LIMIT 5000`,
      [ids]
    );
    return rows.map((row) => row.id);
  }

  let filter = '';
  if (type === 'segment') {
    filter = SEGMENT_SQL[String(source.segment || '')] || '';
    if (!filter) return [];
  } else if (type === 'offline') {
    filter = `AND (u.last_seen_at IS NULL OR u.last_seen_at < now() - interval '2 minutes')`;
  }

  const rows = await q<{ id: string }>(
    `SELECT u.id FROM users u
      WHERE u.is_banned = false AND u.is_bot = false ${filter}
      ORDER BY u.created_at DESC
      LIMIT 50000`
  );
  return rows.map((row) => row.id);
}

/* ----------------------------------------------------------- campaigns */

export interface CampaignRow {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  route: string | null;
  kind: string;
  priority: string;
  audience: unknown;
  status: string;
  scheduled_at: string | null;
  sent_at: string | null;
  created_by_name: string | null;
  target_count: number;
  success_count: number;
  failure_count: number;
  last_error: string | null;
  created_at: string;
}

export interface CampaignResult {
  status: string;
  targeted: number;
  sent: number;
  failed: number;
  /** false when the server has no FCM credentials — nothing was delivered. */
  configured: boolean;
}

const KIND_CATEGORY: Record<string, PushCategory> = {
  admin: 'admin',
  urgent: 'admin',
  update: 'admin',
  maintenance: 'admin',
  return: 'admin',
  warning: 'admin',
  event: 'events',
  reward: 'rewards',
  promo: 'events',
};

export function categoryForKind(kind: string): PushCategory {
  return KIND_CATEGORY[kind] ?? 'admin';
}

/** Inserts the in-app bell row for every recipient (one statement per chunk). */
async function insertInboxRows(
  userIds: string[],
  campaign: CampaignRow,
  type: string
): Promise<void> {
  const data = JSON.stringify({
    campaignId: campaign.id,
    kind: campaign.kind,
    imageUrl: campaign.image_url,
    link: campaign.route,
  });
  for (let start = 0; start < userIds.length; start += 1000) {
    const chunk = userIds.slice(start, start + 1000);
    await q(
      `INSERT INTO notifications (user_id, type, title, body, data)
       SELECT unnest($1::uuid[]), $2, $3, $4, $5::jsonb`,
      [chunk, type, campaign.title, campaign.body, data]
    ).catch(() => undefined);
  }
}

/** Claims and sends one campaign. Safe to call twice: only the first claim wins. */
export async function runCampaign(id: string): Promise<CampaignResult> {
  // A paused engine keeps scheduled campaigns waiting instead of burning them.
  const settings = await getSettings();
  if (!settings.push_enabled) {
    throw new HttpError(409, 'Notification delivery is paused', 'push_paused');
  }
  const campaign = await one<CampaignRow>(
    `UPDATE push_campaigns SET status = 'sending', updated_at = now()
      WHERE id = $1 AND status IN ('scheduled', 'paused', 'draft')
      RETURNING *`,
    [id]
  );
  if (!campaign) {
    throw new HttpError(409, 'This notification is not waiting to be sent', 'campaign_not_pending');
  }

  try {
    const users = await resolveAudience(campaign.audience);
    const category = categoryForKind(campaign.kind);
    const result = await pushToUsers(
      users,
      {
        title: campaign.title,
        body: campaign.body,
        category,
        route: campaign.route,
        imageUrl: campaign.image_url,
        kind: campaign.kind,
        priority: campaign.priority === 'normal' ? 'normal' : 'high',
        data: { campaignId: campaign.id, kind: campaign.kind },
      },
      { dedupeKey: `campaign:${campaign.id}`, campaignId: campaign.id }
    );

    const status = result.configured
      ? result.failed > 0 && result.sent === 0
        ? 'failed'
        : 'sent'
      : 'failed';
    const lastError = result.configured
      ? null
      : 'FCM غير مهيأ على الخادم — أضف مفتاح الخدمة FCM_SERVICE_ACCOUNT_JSON';
    if (result.configured && users.length) {
      await insertInboxRows(users, campaign, 'admin_broadcast');
    }
    await q(
      `UPDATE push_campaigns
          SET status = $2, sent_at = now(), target_count = $3, success_count = $4,
              failure_count = $5, last_error = $6, updated_at = now()
        WHERE id = $1`,
      [campaign.id, status, result.targeted, result.sent, result.failed, lastError]
    );
    return {
      status,
      targeted: result.targeted,
      sent: result.sent,
      failed: result.failed,
      configured: result.configured,
    };
  } catch (error) {
    await q(
      `UPDATE push_campaigns SET status = 'failed', last_error = $2, updated_at = now() WHERE id = $1`,
      [campaign.id, (error as Error).message.slice(0, 300)]
    ).catch(() => undefined);
    throw error;
  }
}

/* ------------------------------------------------------------- scheduler */

let schedulerTimer: NodeJS.Timeout | null = null;

async function tick(): Promise<void> {
  const settings = await getSettings();
  if (!settings.push_enabled) return;
  const due = await q<{ id: string }>(
    `SELECT id FROM push_campaigns
      WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= now()
      ORDER BY scheduled_at ASC LIMIT 5`
  ).catch(() => []);
  for (const row of due) {
    await runCampaign(row.id).catch((error) => {
      console.warn('[push] campaign failed:', (error as Error).message);
    });
  }
  await vipExpiryReminders().catch(() => undefined);
}

/** «اقتراب انتهاء VIP» — one reminder per subscription, never repeated. */
export async function vipExpiryReminders(): Promise<number> {
  if (!pushConfigured()) return 0;
  const rows = await q<{ id: string; user_id: string; tier: number; expires_at: string }>(
    `SELECT id, user_id, tier, expires_at FROM user_vips
      WHERE is_active AND expires_at IS NOT NULL AND expiry_reminded_at IS NULL
        AND expires_at > now() AND expires_at <= now() + interval '24 hours'
      ORDER BY expires_at ASC LIMIT 200`
  );
  let sent = 0;
  for (const row of rows) {
    const claimed = await one<{ id: string }>(
      `UPDATE user_vips SET expiry_reminded_at = now()
        WHERE id = $1 AND expiry_reminded_at IS NULL RETURNING id`,
      [row.id]
    );
    if (!claimed) continue;
    const { notify } = await import('./notify');
    await notify(
      row.user_id,
      'vip_expiring',
      'اشتراكك VIP ينتهي قريباً ⏳',
      'ينتهي اشتراكك خلال أقل من ٢٤ ساعة — جدّد الآن حتى لا تفقد مزاياك الملكية.',
      { tier: row.tier, expiresAt: row.expires_at }
    );
    sent += 1;
  }
  return sent;
}

export function startPushScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    void tick().catch(() => undefined);
  }, 30_000);
  schedulerTimer.unref?.();
  void tick().catch(() => undefined);
}
