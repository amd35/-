import { Router, type Request } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { one, q, tx } from '../db';
import {
  JWT_SECRET,
  assertNotThrottled,
  clearAttempts,
  currentUser,
  recordAttempt,
  reqUser,
  requireAuth,
  signUserToken,
} from '../auth';
import { assertAnimatedAvatarAllowed } from '../animatedAvatar';
import { equippedCosmetics, equippedFrameInfo } from '../frames';
import { agentFor, commissionRate } from '../agents';
import { adminLookForUser } from '../adminLook';
import { getFreeCallState } from '../freecalls';
import { notify } from '../notify';
import { findReferrer, grantReferralBonus } from '../referrals';
import { acceptFriendInvite } from '../friendInvites';
import { activeVip, awardDailyActivity, getLevelState } from '../progression';
import { activeRankFor, isOfficialAdmin, serializeRankInfo } from '../ranks';
import { directPermissions, expandPermissions } from '../permissions';
import { getPublicUser } from '../serializers';
import { createSession } from '../sessions';
import { closeUserSessions } from '../realtime';
import { getSettings } from '../settings';
import { sendSms, smsConfigured } from '../sms';
import { appBaseUrl, mailConfigured, resetEmail, sendMail, verificationEmail } from '../mail';
import { sendWhatsappOtp, whatsappConfigured } from '../whatsapp';
import {
  assertCapability,
  moderateAttachmentForUser,
  moderateTextForUser,
} from '../security/service';
import {
  HttpError,
  asyncHandler,
  assertPassword,
  isValidEmail,
  normalizeEmail,
  normalizePhone,
  randomNumericCode,
} from '../utils';

const router = Router();
const isPreview = process.env.BASE44_PREVIEW_MODE === '1';

/**
 * Pays the owner of the shared «رابط الحالة» when a new account signs up through it.
 * Never blocks the signup itself: an unknown code or a failed bonus is only logged.
 */
async function applyReferral(code: unknown, newUserId: string): Promise<void> {
  const raw = String(code ?? '').trim();
  if (!raw) return;
  try {
    // A «دعوة الأصدقاء» link carries its own invite code: claiming it pays the inviter.
    if (await tx((c) => acceptFriendInvite(c, raw, newUserId))) return;
    const referrer = await findReferrer(raw);
    if (!referrer || referrer.id === newUserId) return;
    await tx((c) => grantReferralBonus(c, referrer.id, newUserId));
  } catch (error) {
    console.error('[referral] bonus failed', (error as Error).message);
  }
}

interface UserRow {
  id: string;
  email: string | null;
  phone: string | null;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  gender: string | null;
  country: string | null;
  age: number | null;
  /** بطاقة الاكتشاف: الطول والمدينة والمهنة. */
  height_cm?: number | null;
  city?: string | null;
  occupation?: string | null;
  title?: string | null;
  is_admin: boolean;
  is_banned: boolean;
  ban_reason?: string | null;
  security_strikes?: number;
  suspended_until?: string | null;
  provider: string;
  created_at: string;
  last_login_at?: string | null;
  token_version?: number;
  google_sub?: string | null;
  phone_verified?: boolean;
  email_verified?: boolean;
  random_calls_allowed?: boolean;
  /** «دخول زائر»: a temporary read-only account (never a real member). */
  is_guest?: boolean;
  guest_expires_at?: string | null;
  /** The administration handed out a temporary password; it must be replaced first. */
  must_change_password?: boolean;
}

function serializeSelf(row: UserRow, frame: Awaited<ReturnType<typeof equippedFrameInfo>>) {
  return {
    frame,
    id: row.id,
    email: row.email,
    phone: row.phone,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    gender: row.gender,
    country: row.country,
    age: row.age ?? null,
    heightCm: row.height_cm != null ? Number(row.height_cm) : null,
    city: row.city ?? null,
    occupation: row.occupation ?? null,
    // The royal/activity title the member wears (shown under the name in rooms).
    title: row.title ?? null,
    isAdmin: row.is_admin,
    security: {
      strikes: Number(row.security_strikes ?? 0),
      suspendedUntil: row.suspended_until ?? null,
      banned: Boolean(row.is_banned),
      banReason: row.ban_reason ?? null,
    },
    provider: row.provider,
    createdAt: row.created_at,
    verified: Boolean(row.phone_verified || row.email_verified),
    emailVerified: Boolean(row.email_verified),
    phoneVerified: Boolean(row.phone_verified),
    googleLinked: Boolean(row.google_sub),
    randomCallsAllowed: row.random_calls_allowed !== false,
    lastLoginAt: row.last_login_at ?? null,
    // «دخول زائر» + «كلمة مرور مؤقتة»: the client renders the guest banner (with the
    // upgrade button) and the forced password screen from these two flags.
    isGuest: Boolean(row.is_guest),
    guestExpiresAt: row.guest_expires_at ?? null,
    mustChangePassword: Boolean(row.must_change_password),
  };
}

/**
 * «دخول زائر» — a temporary read-only account, created on the spot. It is a real
 * users row (so the interface, realtime and profile load normally) with no password,
 * no wallet credit and no permissions: currentUser() refuses every write and the room
 * stage for it, and it expires by itself.
 */
const GUEST_TTL_HOURS = 12;

router.post(
  '/guest',
  asyncHandler(async (req, res) => {
    const created = await tx(async (c) => {
      const { rows } = await c.query<UserRow>(
        `INSERT INTO users (display_name, provider, is_guest, guest_expires_at)
         VALUES ('زائر', 'guest', true, now() + ($1 || ' hours')::interval)
         RETURNING *`,
        [GUEST_TTL_HOURS]
      );
      await c.query('INSERT INTO wallets (user_id) VALUES ($1)', [rows[0].id]);
      return rows[0];
    });
    await recordLogin(created.id, 'guest', req);
    const session = await createSession(created.id, req);
    res.status(201).json({
      token: signUserToken(created.id, session.version, session.sessionId),
      ...(await buildMe(created.id)),
    });
  })
);

/** When set, an unverified email blocks password login. */
const REQUIRE_EMAIL_VERIFICATION = process.env.REQUIRE_EMAIL_VERIFICATION === '1';

/** The only genders an account can hold; anything else is refused. */
const GENDERS = ['male', 'female'] as const;
type Gender = (typeof GENDERS)[number];

function normalizeGender(value: unknown): Gender | null {
  const gender = String(value ?? '').trim().toLowerCase();
  return (GENDERS as readonly string[]).includes(gender) ? (gender as Gender) : null;
}

/** Records a successful sign-in for the admin accounts section. */
async function recordLogin(userId: string, method: string, req: Request): Promise<void> {
  await q('UPDATE users SET last_login_at = now(), last_seen_at = now() WHERE id = $1', [userId]);
  await q('INSERT INTO login_events (user_id, method, ip, user_agent) VALUES ($1, $2, $3, $4)', [
    userId,
    method,
    req.ip || null,
    String(req.headers['user-agent'] || '').slice(0, 300) || null,
  ]);
}

/**
 * Creates a one-shot confirmation link for `email` and mails it. In a preview
 * sandbox without a mail provider the link comes back so the flow can finish.
 */
function requestOrigin(req: Request): string {
  const origin = String(req.headers.origin || '');
  if (origin) return origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  if (!host) return '';
  return `${String(req.headers['x-forwarded-proto'] || 'http')}://${host}`;
}

async function issueEmailVerification(userId: string, email: string, origin = '') {
  const token = crypto.randomBytes(32).toString('hex');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  // Only the newest link stays valid.
  await q(
    'UPDATE email_verifications SET consumed_at = now() WHERE user_id = $1 AND consumed_at IS NULL',
    [userId]
  );
  await q(
    `INSERT INTO email_verifications (user_id, email, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + interval '24 hours')`,
    [userId, email, hash]
  );
  const link = `${appBaseUrl(origin)}/verify-email?token=${token}`;
  let sent = false;
  if (mailConfigured()) {
    try {
      sent = await sendMail({ to: email, ...verificationEmail(link, email) });
    } catch (error) {
      console.error('[auth] verification mail failed', (error as Error).message);
    }
  }
  return {
    sent,
    delivery: sent ? 'email' : 'unconfigured',
    devLink: isPreview && !sent ? link : undefined,
  };
}

/** Google `tokeninfo` check shared by Google sign-in and Google linking. */
async function googleIdentity(idToken: string, accessToken: string) {
  const clientId = publicGoogleClientId();
  if (!clientId) {
    throw new HttpError(503, 'Google sign-in is not configured', 'google_not_configured');
  }
  if (!idToken && !accessToken) throw new HttpError(400, 'Missing Google credential', 'missing_token');
  const query = idToken
    ? `id_token=${encodeURIComponent(idToken)}`
    : `access_token=${encodeURIComponent(accessToken)}`;
  const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?${query}`);
  if (!response.ok) throw new HttpError(401, 'Google token rejected', 'invalid_google_token');
  const info = (await response.json()) as {
    aud?: string;
    sub?: string;
    email?: string;
    email_verified?: string | boolean;
    name?: string;
    picture?: string;
  };
  if (info.aud !== clientId || !info.email) {
    throw new HttpError(401, 'Google token does not match this app', 'invalid_google_token');
  }
  return info;
}

export async function buildMe(userId: string) {
  const row = await one<UserRow>('SELECT * FROM users WHERE id = $1', [userId]);
  if (!row) throw new HttpError(404, 'Account not found', 'account_missing');
  const wallet = await one<{
    balance: number;
    reserved: number;
    earned: number;
    spent: number;
    gold: number;
  }>('SELECT balance, reserved, earned, spent, gold FROM wallets WHERE user_id = $1', [userId]);
  const profit = await one<{ available: number }>(
    'SELECT available FROM profit_wallets WHERE user_id = $1',
    [userId]
  );
  const free = await getFreeCallState(userId);
  const unread = await one<{ count: string }>(
    'SELECT count(*)::text AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL',
    [userId]
  );
  const requests = await one<{ count: string }>(
    `SELECT count(*)::text AS count FROM friendships WHERE addressee_id = $1 AND status = 'pending'`,
    [userId]
  );
  const messages = await one<{ count: string }>(
    `SELECT count(*)::text AS count FROM messages m
     JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $1
     WHERE m.sender_id <> $1 AND m.read_at IS NULL`,
    [userId]
  );
  const settings = await getSettings();
  const rank = await activeRankFor(userId);
  // «لوحة الطاقم»: the sections this account may open, taken from its active
  // rank. `*` means the official administration. The server re-checks every
  // request, so this list only drives which tabs the client renders.
  const granted = await directPermissions(userId);
  // `expandPermissions` also returns the finer permissions a broad grant covers
  // (holding `manage_gifts` covers `manage_gift_codes`…), so the panel never
  // hides a section the server would allow.
  const staffPermissions: string[] = row.is_admin || isOfficialAdmin(rank)
    ? ['*']
    : expandPermissions([...(Array.isArray(rank?.permissions) ? rank.permissions : []), ...granted]);
  // Daily activity XP is awarded once per Baghdad day, on the first app load.
  await awardDailyActivity(userId);
  const level = await getLevelState(userId);
  const vip = await activeVip(userId);
  // «المستوى الملكي»: the client needs it to show which looks (an animated
  // picture, for example) the account may use before it tries them.
  const royal = await one<{ level: number }>(
    'SELECT level FROM user_royal_state WHERE user_id = $1',
    [userId]
  );
  const agent = await agentFor(userId);
  // «توثيق الحساب»: the member's own verification state drives the gold badge
  // and the earnings screen, so it travels with every /auth/me.
  const identity = await one<{ status: string }>(
    'SELECT status FROM female_verifications WHERE user_id = $1',
    [userId]
  );
  return {
    user: {
      ...serializeSelf(row, await equippedFrameInfo(userId)),
      identityVerified: identity?.status === 'verified',
      identityStatus: identity?.status ?? 'none',
    },
    rank: rank ? serializeRankInfo(rank) : null,
    staffPermissions,
    level,
    royalLevel: Number(royal?.level ?? 1),
    vip,
    cosmetics: await equippedCosmetics(userId),
    adminLook: await adminLookForUser(userId),
    wallet: {
      ...(wallet ?? { balance: 0, reserved: 0, earned: 0, spent: 0, gold: 0 }),
      // Beans are the withdrawable gift profits (profit_wallets.available).
      beans: Number(profit?.available ?? 0),
    },
    // Recharge agency (null for a regular user). The panel is only rendered when active.
    agent: agent && agent.status !== 'revoked'
      ? {
          status: agent.status,
          commissionPercent: commissionRate(agent),
          coinsBalance: Number(agent.coins_balance),
          goldBalance: Number(agent.gold_balance),
          dueCommission: Number(agent.total_commission) - Number(agent.paid_commission),
        }
      : null,
    freeCalls: free,
    unreadNotifications: Number(unread?.count || 0),
    friendRequests: Number(requests?.count || 0),
    unreadMessages: Number(messages?.count || 0),
    config: {
      appName: settings.app_name,
      voicePrice: settings.voice_price,
      videoPrice: settings.video_price,
      freeCallsPerDay: settings.free_calls_per_day,
      freeCallsEnabled: settings.free_calls_enabled,
      paidCallsEnabled: settings.paid_calls_enabled,
      minWithdrawalCoins: settings.min_withdrawal_coins,
      coinToIqdRate: settings.coin_to_iqd_rate,
      supportContact: settings.support_contact,
    },
  };
}

// Public: which social sign-in providers are actually configured, so the
// welcome screen can show them without offering a button that cannot work.
// The browser needs the public OAuth *client id*. A client secret pasted by
// mistake (GOCSPX-…) must never be echoed back, and cannot power the button.
function publicGoogleClientId(): string | null {
  const id = (process.env.GOOGLE_CLIENT_ID || '').trim();
  return id.endsWith('.apps.googleusercontent.com') ? id : null;
}

router.get('/providers', (_req, res) => {
  res.json({
    google: Boolean(publicGoogleClientId()),
    googleClientId: publicGoogleClientId(),
    apple: false,
  });
});

router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const email = req.body?.email ? normalizeEmail(req.body.email) : null;
    const phoneRaw = req.body?.phone ? normalizePhone(req.body.phone) : null;
    const password = assertPassword(req.body?.password);
    const displayName = String(req.body?.displayName || req.body?.name || '').trim();
    const avatarUrl = req.body?.avatarUrl ? String(req.body.avatarUrl) : null;
    const country = req.body?.country ? String(req.body.country).trim().slice(0, 60) || null : null;
    // الجنس حقل إلزامي: the account is stored once with the gender its owner picked.
    const gender = normalizeGender(req.body?.gender);

    if (!email && !phoneRaw) {
      throw new HttpError(400, 'Email or phone number is required', 'missing_identifier');
    }
    if (email && !isValidEmail(email)) throw new HttpError(400, 'Invalid email address', 'invalid_email');
    if (!displayName || displayName.length < 2) {
      throw new HttpError(400, 'Please enter your name', 'invalid_display_name');
    }
    if (!gender) throw new HttpError(400, 'Please choose your gender', 'gender_required');

    let phoneTokenPayload: { phone: string } | null = null;
    if (phoneRaw) {
      const phoneToken = String(req.body?.phoneToken || '');
      if (!phoneToken) {
        throw new HttpError(400, 'Phone verification is required', 'phone_unverified');
      }
      try {
        const decoded = jwt.verify(phoneToken, JWT_SECRET) as { phone?: string; kind?: string };
        if (decoded.kind !== 'phone_verified' || decoded.phone !== phoneRaw) throw new Error('mismatch');
        phoneTokenPayload = { phone: phoneRaw };
      } catch {
        throw new HttpError(400, 'Phone verification expired, please request a new code', 'phone_token_invalid');
      }
    }

    if (email) {
      const existing = await one('SELECT 1 FROM users WHERE email = $1', [email]);
      if (existing) throw new HttpError(409, 'This email is already registered', 'email_taken');
    }
    if (phoneTokenPayload) {
      const existing = await one('SELECT 1 FROM users WHERE phone = $1', [phoneTokenPayload.phone]);
      if (existing) throw new HttpError(409, 'This phone number is already registered', 'phone_taken');
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const created = await tx(async (c) => {
      // The 6-digit account ID is generated by the column default (user_code_seq).
      const { rows } = await c.query<UserRow>(
        `INSERT INTO users (email, phone, display_name, password_hash, avatar_url, phone_verified, country, gender, provider)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'password') RETURNING *`,
        [
          email,
          phoneTokenPayload?.phone ?? null,
          displayName.slice(0, 60),
          passwordHash,
          avatarUrl,
          Boolean(phoneTokenPayload),
          country,
          gender,
        ]
      );
      await c.query('INSERT INTO wallets (user_id) VALUES ($1)', [rows[0].id]);
      return rows[0];
    });

    await applyReferral(req.body?.ref, created.id);

    // Email signups get a real confirmation link; phone signups are already verified by OTP.
    const emailVerification = email
      ? await issueEmailVerification(created.id, email, requestOrigin(req))
      : null;

    await notify(
      created.id,
      'welcome',
      'مرحباً بك في يلا فون',
      'لديك 5 محاولات مجانية يومياً لمكالمات الصوت والفيديو',
      { freeCalls: (await getSettings()).free_calls_per_day }
    );
    await recordLogin(created.id, 'register', req);

    // One active session per account: the new device takes over, any older one ends.
    const session = await createSession(created.id, req);
    closeUserSessions(created.id, session.sessionId);
    res.status(201).json({
      token: signUserToken(created.id, session.version, session.sessionId),
      ...(await buildMe(created.id)),
      emailVerification,
    });
  })
);

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const identifierRaw = String(req.body?.identifier || req.body?.email || req.body?.phone || '').trim();
    const password = String(req.body?.password || '');
    if (!identifierRaw || !password) {
      throw new HttpError(400, 'Enter your account and password', 'missing_credentials');
    }
    const identifier = identifierRaw.toLowerCase();
    await assertNotThrottled(identifier, 'login');

    const email = normalizeEmail(identifierRaw);
    const phone = normalizePhone(identifierRaw);
    const user = await one<UserRow & { password_hash: string | null }>(
      `SELECT * FROM users
       WHERE lower(email) = $1 OR phone = $2 OR username = $1
       LIMIT 1`,
      [email, phone]
    );

    const passwordOk = user?.password_hash
      ? await bcrypt.compare(password, user.password_hash)
      : false;
    if (!user || !passwordOk) {
      await recordAttempt(identifier, 'login');
      throw new HttpError(401, 'Wrong account or password', 'invalid_credentials');
    }
    // Optional strict mode: an account whose email is still unconfirmed cannot sign in.
    if (REQUIRE_EMAIL_VERIFICATION && user.email && !user.email_verified) {
      throw new HttpError(403, 'Verify your email address first', 'email_unverified');
    }
    await clearAttempts(identifier, 'login');
    await recordLogin(user.id, 'password', req);
    const session = await createSession(user.id, req);
    closeUserSessions(user.id, session.sessionId);
    res.json({
      token: signUserToken(user.id, session.version, session.sessionId),
      ...(await buildMe(user.id)),
    });
  })
);

router.post(
  '/otp/request',
  asyncHandler(async (req, res) => {
    const phone = normalizePhone(req.body?.phone || '');
    if (!phone || phone.length < 8) throw new HttpError(400, 'Invalid phone number', 'invalid_phone');
    const purposeRaw = String(req.body?.purpose || 'register');
    const purpose = ['register', 'login', 'link'].includes(purposeRaw) ? purposeRaw : 'register';
    await assertNotThrottled(phone, 'otp');

    const code = randomNumericCode(6);
    const hash = await bcrypt.hash(code, 8);
    // One live code per phone: issuing a new one cancels the previous code.
    await q(
      'UPDATE otp_codes SET consumed_at = now() WHERE phone = $1 AND purpose = $2 AND consumed_at IS NULL',
      [phone, purpose]
    );
    await q(
      `INSERT INTO otp_codes (phone, code_hash, purpose, expires_at)
       VALUES ($1, $2, $3, now() + interval '5 minutes')`,
      [phone, hash, purpose]
    );
    await recordAttempt(phone, 'otp');

    // WhatsApp Cloud API first (the official number), then the optional SMS gateway.
    let delivery: 'whatsapp' | 'sms' | 'unconfigured' = 'unconfigured';
    if (whatsappConfigured()) {
      try {
        await sendWhatsappOtp(phone, code);
        delivery = 'whatsapp';
      } catch (error) {
        console.error('[auth] whatsapp delivery failed', (error as Error).message);
      }
    }
    if (delivery === 'unconfigured' && smsConfigured()) {
      try {
        await sendSms(phone, `${code} is your Yalla Phone verification code. It expires in 5 minutes.`);
        delivery = 'sms';
      } catch (error) {
        console.error('[auth] sms delivery failed', (error as Error).message);
        throw new HttpError(502, 'Could not send the verification code, please try again', 'sms_failed');
      }
    }
    if (delivery === 'unconfigured' && !isPreview) {
      throw new HttpError(
        502,
        'No verification channel is configured (WhatsApp or SMS)',
        'otp_unavailable'
      );
    }

    res.json({
      sent: true,
      expiresInSeconds: 300,
      delivery,
      // Preview-only convenience: without a provider the code is echoed to the app.
      devCode: isPreview && delivery === 'unconfigured' ? code : undefined,
    });
  })
);

router.post(
  '/otp/verify',
  asyncHandler(async (req, res) => {
    const phone = normalizePhone(req.body?.phone || '');
    const code = String(req.body?.code || '').trim();
    if (!phone || !code) throw new HttpError(400, 'Phone and code are required', 'missing_code');
    const purposeRaw = String(req.body?.purpose || 'register');
    const purpose = ['register', 'login', 'link'].includes(purposeRaw) ? purposeRaw : 'register';

    const row = await one<{ id: string; code_hash: string; attempts: number }>(
      `SELECT id, code_hash, attempts FROM otp_codes
       WHERE phone = $1 AND purpose = $2 AND consumed_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC LIMIT 1`,
      [phone, purpose]
    );
    if (!row) throw new HttpError(400, 'Code expired, request a new one', 'code_expired');
    if (row.attempts >= 5) throw new HttpError(429, 'Too many attempts for this code', 'code_locked');

    const ok = await bcrypt.compare(code, row.code_hash);
    await q('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1', [row.id]);
    if (!ok) throw new HttpError(400, 'Wrong verification code', 'invalid_code');

    await q('UPDATE otp_codes SET consumed_at = now() WHERE id = $1', [row.id]);
    const phoneToken = jwt.sign({ phone, kind: 'phone_verified' }, JWT_SECRET, { expiresIn: '15m' });
    res.json({ verified: true, phone, phoneToken });
  })
);

// ------------------------------------------------------------ email confirmation
router.post(
  '/verify-email',
  asyncHandler(async (req, res) => {
    const token = String(req.body?.token || '').trim();
    if (!token) throw new HttpError(400, 'Missing verification link', 'missing_token');
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    const row = await one<{ id: string; user_id: string; email: string }>(
      `SELECT id, user_id, email FROM email_verifications
       WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > now() LIMIT 1`,
      [hash]
    );
    if (!row) {
      throw new HttpError(400, 'This verification link is invalid or expired', 'invalid_token');
    }
    const taken = await one('SELECT 1 FROM users WHERE lower(email) = $2 AND id <> $1', [
      row.user_id,
      row.email,
    ]);
    if (taken) throw new HttpError(409, 'This email is already used by another account', 'email_taken');
    await tx(async (c) => {
      await c.query('UPDATE users SET email = $2, email_verified = true WHERE id = $1', [
        row.user_id,
        row.email,
      ]);
      await c.query('UPDATE email_verifications SET consumed_at = now() WHERE id = $1', [row.id]);
    });
    res.json({ verified: true, email: row.email });
  })
);

router.post(
  '/verify-email/resend',
  asyncHandler(async (req, res) => {
    // Signed in: the account's own address. Signed out: the address typed on the form.
    let user: { id: string; email: string | null; email_verified: boolean } | null = null;
    try {
      const me = await currentUser(req);
      user = await one('SELECT id, email, email_verified FROM users WHERE id = $1', [me.id]);
    } catch {
      user = null;
    }
    const email = user ? user.email : normalizeEmail(req.body?.email || '');
    if (user?.email_verified) {
      res.json({ sent: false, alreadyVerified: true });
      return;
    }
    if (!email || !isValidEmail(email)) {
      throw new HttpError(400, 'Invalid email address', 'invalid_email');
    }
    await assertNotThrottled(`verify:${email}`, 'verify_email');
    await recordAttempt(`verify:${email}`, 'verify_email');

    let target = user;
    if (!target) {
      target = await one('SELECT id, email, email_verified FROM users WHERE lower(email) = $1', [
        email,
      ]);
    }
    // Unknown address: answer as if sent, so the form cannot probe accounts.
    if (!target) {
      res.json({ sent: true, delivery: mailConfigured() ? 'email' : 'unconfigured' });
      return;
    }
    res.json(await issueEmailVerification(target.id, target.email || email, requestOrigin(req)));
  })
);

// --------------------------------------------------------- linked sign-in methods
router.get(
  '/methods',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const row = await one<{
      email: string | null;
      email_verified: boolean;
      phone: string | null;
      phone_verified: boolean;
      google_sub: string | null;
      password_hash: string | null;
    }>(
      `SELECT email, email_verified, phone, phone_verified, google_sub, password_hash
       FROM users WHERE id = $1`,
      [reqUser(req).id]
    );
    res.json({
      email: row?.email ?? null,
      emailVerified: Boolean(row?.email_verified),
      phone: row?.phone ?? null,
      phoneVerified: Boolean(row?.phone_verified),
      googleLinked: Boolean(row?.google_sub),
      hasPassword: Boolean(row?.password_hash),
    });
  })
);

router.post(
  '/link/email',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const email = normalizeEmail(req.body?.email || '');
    if (!isValidEmail(email)) throw new HttpError(400, 'Invalid email address', 'invalid_email');
    const own = await one<{ password_hash: string | null }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [me]
    );
    // Changing the address on an existing account needs the current password.
    if (own?.password_hash) {
      const ok = await bcrypt.compare(String(req.body?.password || ''), own.password_hash);
      if (!ok) throw new HttpError(401, 'Password is wrong', 'invalid_credentials');
    }
    const taken = await one('SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2', [email, me]);
    if (taken) throw new HttpError(409, 'This email is already registered', 'email_taken');
    await assertNotThrottled(`verify:${email}`, 'verify_email');
    await recordAttempt(`verify:${email}`, 'verify_email');
    res.json(await issueEmailVerification(me, email, requestOrigin(req)));
  })
);

router.post(
  '/link/phone/request',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const phone = normalizePhone(req.body?.phone || '');
    if (!phone || phone.length < 8) throw new HttpError(400, 'Invalid phone number', 'invalid_phone');
    const taken = await one('SELECT 1 FROM users WHERE phone = $1 AND id <> $2', [phone, me]);
    if (taken) throw new HttpError(409, 'This phone number is already registered', 'phone_taken');
    await assertNotThrottled(phone, 'otp');
    const code = randomNumericCode(6);
    await q(
      'UPDATE otp_codes SET consumed_at = now() WHERE phone = $1 AND purpose = $2 AND consumed_at IS NULL',
      [phone, 'link']
    );
    await q(
      `INSERT INTO otp_codes (phone, code_hash, purpose, expires_at)
       VALUES ($1, $2, 'link', now() + interval '5 minutes')`,
      [phone, await bcrypt.hash(code, 8)]
    );
    await recordAttempt(phone, 'otp');
    let delivery: 'whatsapp' | 'sms' | 'unconfigured' = 'unconfigured';
    if (whatsappConfigured()) {
      try {
        await sendWhatsappOtp(phone, code);
        delivery = 'whatsapp';
      } catch (error) {
        console.error('[auth] whatsapp delivery failed', (error as Error).message);
      }
    }
    if (delivery === 'unconfigured' && smsConfigured()) {
      await sendSms(phone, `${code} is your Yalla Phone verification code. It expires in 5 minutes.`);
      delivery = 'sms';
    }
    if (delivery === 'unconfigured' && !isPreview) {
      throw new HttpError(502, 'No verification channel is configured', 'otp_unavailable');
    }
    res.json({
      sent: true,
      expiresInSeconds: 300,
      delivery,
      devCode: isPreview && delivery === 'unconfigured' ? code : undefined,
    });
  })
);

router.post(
  '/link/phone/verify',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const phone = normalizePhone(req.body?.phone || '');
    const code = String(req.body?.code || '').trim();
    if (!phone || !code) throw new HttpError(400, 'Phone and code are required', 'missing_code');
    const row = await one<{ id: string; code_hash: string; attempts: number }>(
      `SELECT id, code_hash, attempts FROM otp_codes
       WHERE phone = $1 AND purpose = 'link' AND consumed_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC LIMIT 1`,
      [phone]
    );
    if (!row) throw new HttpError(400, 'Code expired, request a new one', 'code_expired');
    if (row.attempts >= 5) throw new HttpError(429, 'Too many attempts for this code', 'code_locked');
    const ok = await bcrypt.compare(code, row.code_hash);
    await q('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1', [row.id]);
    if (!ok) throw new HttpError(400, 'Wrong verification code', 'invalid_code');
    const taken = await one('SELECT 1 FROM users WHERE phone = $1 AND id <> $2', [phone, me]);
    if (taken) throw new HttpError(409, 'This phone number is already registered', 'phone_taken');
    await tx(async (c) => {
      await c.query('UPDATE users SET phone = $2, phone_verified = true WHERE id = $1', [me, phone]);
      await c.query('UPDATE otp_codes SET consumed_at = now() WHERE id = $1', [row.id]);
    });
    res.json({ verified: true, phone });
  })
);

router.post(
  '/link/google',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const info = await googleIdentity(String(req.body?.idToken || ''), String(req.body?.accessToken || ''));
    const googleSub = info.sub ? String(info.sub) : null;
    const email = normalizeEmail(info.email || '');
    if (!googleSub) throw new HttpError(401, 'Google token rejected', 'invalid_google_token');
    const linkedElsewhere = await one('SELECT 1 FROM users WHERE google_sub = $1 AND id <> $2', [
      googleSub,
      me,
    ]);
    if (linkedElsewhere) {
      throw new HttpError(409, 'This Google account is linked to another user', 'google_taken');
    }
    const emailElsewhere = await one('SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2', [
      email,
      me,
    ]);
    if (emailElsewhere) {
      throw new HttpError(409, 'This email is already registered', 'email_taken');
    }
    const own = await one<{ email: string | null }>('SELECT email FROM users WHERE id = $1', [me]);
    await q(
      `UPDATE users SET google_sub = $2,
         email = COALESCE(email, $3), email_verified = (email_verified OR email IS NULL OR email = $3)
       WHERE id = $1`,
      [me, googleSub, own?.email ? null : email]
    );
    res.json({ linked: true, email: own?.email || email });
  })
);

// «الخروج من جميع الأجهزة»: every other session ends; this device gets a fresh one.
router.post(
  '/logout-all',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const session = await createSession(me, req, 'logout_all');
    closeUserSessions(me, session.sessionId);
    res.json({ token: signUserToken(me, session.version, session.sessionId) });
  })
);

router.post(
  '/google',
  asyncHandler(async (req, res) => {
    const idToken = String(req.body?.idToken || '');
    const accessToken = String(req.body?.accessToken || '');
    const info = await googleIdentity(idToken, accessToken);
    const email = normalizeEmail(info.email || '');
    const googleSub = info.sub ? String(info.sub) : null;
    // One Google identity maps to exactly one account: match the subject first, then the email.
    let user = googleSub
      ? await one<UserRow>('SELECT * FROM users WHERE google_sub = $1', [googleSub])
      : null;
    if (!user) user = await one<UserRow>('SELECT * FROM users WHERE lower(email) = $1', [email]);
    let newUserId: string | null = null;
    if (!user) {
      const created = await tx(async (c) => {
        const { rows } = await c.query<UserRow>(
          `INSERT INTO users (email, display_name, avatar_url, provider, email_verified, google_sub)
           VALUES ($1, $2, $3, 'google', true, $4) RETURNING *`,
          [
            email,
            (info.name || email.split('@')[0]).slice(0, 60),
            info.picture || null,
            googleSub,
          ]
        );
        await c.query('INSERT INTO wallets (user_id) VALUES ($1)', [rows[0].id]);
        return rows[0];
      });
      user = created;
      newUserId = created.id;
    } else if (!user.google_sub && googleSub) {
      // Same verified email: attach the Google identity to the existing UID.
      await q('UPDATE users SET google_sub = $2, email_verified = true WHERE id = $1', [
        user.id,
        googleSub,
      ]);
    }
    if (newUserId) await applyReferral(req.body?.ref, newUserId);
    if (user.is_banned) throw new HttpError(403, 'This account is banned', 'banned');
    await recordLogin(user.id, 'google', req);
    const session = await createSession(user.id, req);
    closeUserSessions(user.id, session.sessionId);
    res.json({
      token: signUserToken(user.id, session.version, session.sessionId),
      ...(await buildMe(user.id)),
    });
  })
);

router.post(
  '/forgot-password',
  asyncHandler(async (req, res) => {
    const email = normalizeEmail(req.body?.email || '');
    if (!isValidEmail(email)) throw new HttpError(400, 'Invalid email address', 'invalid_email');
    await assertNotThrottled(email, 'reset');

    const user = await one<{ id: string }>('SELECT id FROM users WHERE lower(email) = $1', [email]);
    if (!user) {
      // Do not reveal whether an account exists.
      res.json({ sent: true });
      return;
    }
    const token = crypto.randomBytes(32).toString('hex');
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    await q(
      `INSERT INTO password_resets (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() + interval '30 minutes')`,
      [user.id, hash]
    );
    await recordAttempt(email, 'reset');

    // The mailed link opens the reset form with the token already filled in.
    const link = `${appBaseUrl(requestOrigin(req))}/forgot?token=${token}`;
    let sent = false;
    if (mailConfigured()) {
      try {
        sent = await sendMail({ to: email, ...resetEmail(link) });
      } catch (error) {
        console.error('[auth] reset mail failed', (error as Error).message);
      }
    }
    res.json({
      sent: true,
      expiresInSeconds: 1800,
      delivery: sent ? 'email' : 'unconfigured',
      devToken: isPreview && !sent ? token : undefined,
    });
  })
);

router.post(
  '/reset-password',
  asyncHandler(async (req, res) => {
    const token = String(req.body?.token || '');
    const password = assertPassword(req.body?.password);
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    const row = await one<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM password_resets
       WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > now() LIMIT 1`,
      [hash]
    );
    if (!row) throw new HttpError(400, 'This reset link is invalid or expired', 'invalid_reset');
    const passwordHash = await bcrypt.hash(password, 10);
    await tx(async (c) => {
      await c.query('UPDATE users SET password_hash = $2 WHERE id = $1', [row.user_id, passwordHash]);
      await c.query('UPDATE password_resets SET consumed_at = now() WHERE id = $1', [row.id]);
    });
    res.json({ ok: true });
  })
);

router.post(
  '/change-password',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const user = reqUser(req);
    const current = String(req.body?.currentPassword || '');
    const next = assertPassword(req.body?.newPassword);
    const row = await one<{ password_hash: string | null }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [user.id]
    );
    if (!row?.password_hash || !(await bcrypt.compare(current, row.password_hash))) {
      throw new HttpError(401, 'Current password is wrong', 'invalid_credentials');
    }
    // A temporary password stops being temporary the moment the member replaces it.
    await q('UPDATE users SET password_hash = $2, must_change_password = false WHERE id = $1', [
      user.id,
      await bcrypt.hash(next, 10),
    ]);
    res.json({ ok: true });
  })
);

/** A readable, high-entropy password (no look-alike characters). */
function generatePassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#$%&*';
  return Array.from(crypto.randomBytes(14))
    .map((byte) => alphabet[byte % alphabet.length])
    .join('');
}

/**
 * «توليد كلمة مرور» from inside the account, after proving identity with the current
 * password. The new password is shown to its owner exactly once and only its bcrypt
 * hash is stored.
 */
router.post(
  '/generate-password',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const user = reqUser(req);
    const current = String(req.body?.currentPassword || '');
    const row = await one<{ password_hash: string | null }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [user.id]
    );
    if (!row?.password_hash) {
      throw new HttpError(400, 'هذا الحساب بلا كلمة مرور — استخدم «نسيت كلمة المرور»', 'no_password');
    }
    if (!(await bcrypt.compare(current, row.password_hash))) {
      throw new HttpError(401, 'Current password is wrong', 'invalid_credentials');
    }
    const password = generatePassword();
    await q('UPDATE users SET password_hash = $2, must_change_password = false WHERE id = $1', [
      user.id,
      await bcrypt.hash(password, 10),
    ]);
    res.json({ password });
  })
);

router.get(
  '/me',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const user = reqUser(req);
    res.json(await buildMe(user.id));
  })
);

// "وضع الأدمن" داخل التطبيق: يحوّل حساب التطبيق إلى أدمن بعد إدخال كلمة سر
// لوحة التحكم مرة واحدة، فيقدر يدير كل شيء من داخل التطبيق بدون فتح اللوحة.
router.post(
  '/admin-mode',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const password = String(req.body?.password || '');
    if (!password) throw new HttpError(400, 'أدخل كلمة سر الأدمن', 'missing_password');
    await assertNotThrottled(`admin-mode:${me}`, 'admin_mode');
    const admin = await one<{ password_hash: string }>(
      "SELECT password_hash FROM admin_users WHERE username = 'admin' LIMIT 1"
    );
    const valid = admin ? await bcrypt.compare(password, admin.password_hash) : false;
    if (!valid) {
      await recordAttempt(`admin-mode:${me}`, 'admin_mode');
      throw new HttpError(401, 'كلمة سر الأدمن غير صحيحة', 'invalid_credentials');
    }
    await clearAttempts(`admin-mode:${me}`, 'admin_mode');
    await q('UPDATE users SET is_admin = true WHERE id = $1', [me]);
    res.json({ isAdmin: true });
  })
);

router.delete(
  '/admin-mode',
  requireAuth(),
  asyncHandler(async (req, res) => {
    await q('UPDATE users SET is_admin = false WHERE id = $1', [reqUser(req).id]);
    res.json({ isAdmin: false });
  })
);

router.patch(
  '/me',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const user = reqUser(req);
    await assertCapability(user.id, 'account');
    const displayName = req.body?.displayName ? String(req.body.displayName).trim().slice(0, 60) : null;
    const bio = req.body?.bio !== undefined ? String(req.body.bio).slice(0, 300) : null;
    const avatarUrl = req.body?.avatarUrl !== undefined ? String(req.body.avatarUrl || '') || null : null;
    // undefined = keep the stored gender; a present value must be male or female.
    const gender =
      req.body?.gender === undefined || req.body.gender === null
        ? null
        : normalizeGender(req.body.gender);
    if (req.body?.gender !== undefined && req.body.gender !== null && !gender) {
      throw new HttpError(400, 'Gender must be male or female', 'invalid_gender');
    }
    const country = req.body?.country !== undefined ? String(req.body.country || '') || null : null;
    // الخصوصية: «استقبال المكالمات العشوائية» — the matcher honours this switch.
    const randomCallsAllowed =
      req.body?.randomCallsAllowed === undefined ? null : Boolean(req.body.randomCallsAllowed);
    let age: number | null = null;
    if (req.body?.age !== undefined && req.body.age !== null && req.body.age !== '') {
      age = Number(req.body.age);
      if (!Number.isInteger(age) || age < 13 || age > 120) {
        throw new HttpError(400, 'Age must be between 13 and 120', 'invalid_age');
      }
    }
    if (displayName !== null && displayName.length < 2) {
      throw new HttpError(400, 'Name is too short', 'invalid_display_name');
    }
    // بطاقة الاكتشاف: الطول والمدينة والمهنة تظهر بجانب العمر والدولة.
    const heightCm =
      req.body?.heightCm === undefined || req.body.heightCm === null || req.body.heightCm === ''
        ? null
        : Number(req.body.heightCm);
    if (heightCm !== null && (!Number.isInteger(heightCm) || heightCm < 100 || heightCm > 250)) {
      throw new HttpError(400, 'Height must be between 100 and 250', 'invalid_height');
    }
    const city =
      req.body?.city !== undefined ? String(req.body.city || '').trim().slice(0, 60) || null : null;
    const occupation =
      req.body?.occupation !== undefined
        ? String(req.body.occupation || '').trim().slice(0, 60) || null
        : null;

    // YALLA PHONE AI SECURITY — profile name, bio and avatar are checked server-side.
    if ((displayName && displayName.trim()) || (bio && bio.trim())) {
      const check = await moderateTextForUser({
        userId: user.id,
        text: `${displayName ?? ''} ${bio ?? ''}`.trim(),
        surface: 'profile',
      });
      if (!check.allowed) {
        throw new HttpError(422, check.reason || 'الاسم أو الوصف مخالف لسياسة السلامة', 'content_blocked', {
          category: check.category,
          strike: check.strike,
          until: check.until,
        });
      }
    }
    if (avatarUrl) {
      await assertCapability(user.id, 'avatar');
      // «صورة متحركة» — GIF avatars open at royal level 4 (and every level above it).
      await assertAnimatedAvatarAllowed(user.id, avatarUrl);
      const media = await moderateAttachmentForUser({
        userId: user.id,
        url: avatarUrl,
        surface: 'avatar',
      });
      if (!media.allowed) {
        throw new HttpError(422, media.reason || 'تم رفض الصورة الشخصية', 'content_blocked', {
          category: 'media_blocked',
        });
      }
    }

    await q(
      `UPDATE users SET
         display_name = COALESCE($2, display_name),
         bio = COALESCE($3, bio),
         avatar_url = COALESCE($4, avatar_url),
         gender = COALESCE($5, gender),
         country = COALESCE($6, country),
         age = COALESCE($7, age),
         random_calls_allowed = COALESCE($8::boolean, random_calls_allowed),
         height_cm = COALESCE($9, height_cm),
         city = COALESCE($10, city),
         occupation = COALESCE($11, occupation)
       WHERE id = $1`,
      [user.id, displayName, bio, avatarUrl, gender, country, age, randomCallsAllowed, heightCm, city, occupation]
    );
    res.json(await buildMe(user.id));
  })
);

router.delete(
  '/me',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const user = reqUser(req);
    const password = String(req.body?.password || '');
    const row = await one<{ password_hash: string | null }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [user.id]
    );
    if (row?.password_hash && !(await bcrypt.compare(password, row.password_hash))) {
      throw new HttpError(401, 'Password is wrong', 'invalid_credentials');
    }
    // A conversation has no owner column, so deleting the account leaves the
    // threads it belonged to without any member — they can never be opened
    // again and used to pile up. Only those threads are removed.
    const threads = await q<{ conversation_id: string }>(
      'SELECT conversation_id FROM conversation_members WHERE user_id = $1',
      [user.id]
    );
    await q('DELETE FROM users WHERE id = $1', [user.id]);
    if (threads.length > 0) {
      await q(
        `DELETE FROM conversations c
          WHERE c.id = ANY($1::uuid[])
            AND NOT EXISTS (SELECT 1 FROM conversation_members m WHERE m.conversation_id = c.id)`,
        [threads.map((row) => row.conversation_id)]
      );
    }
    res.json({ deleted: true });
  })
);

router.get(
  '/sessions',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const user = reqUser(req);
    const me = await currentUser(req);
    const publicUser = await getPublicUser(user.id);
    res.json({ session: me.username, user: publicUser });
  })
);

export default router;
