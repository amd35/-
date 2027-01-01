import { Router, type Request } from 'express';
import bcrypt from 'bcryptjs';
import { one, q } from '../db';
import {
  assertNotThrottled,
  reqUser,
  requireAuth,
  signUserToken,
} from '../auth';
import { closeUserSessions } from '../realtime';
import { createSession } from '../sessions';
import { getSettings } from '../settings';
import { HttpError, asyncHandler, assertPassword, isValidEmail, normalizeEmail } from '../utils';
import {
  b64url,
  fromB64url,
  startChallenge,
  takeChallenge,
  verifyAssertion,
  verifyRegistration,
} from '../webauthn';
import { buildMe } from './auth';

/**
 * «شاشة تسجيل الدخول» server side: the email lookup behind «الدخول بالبريد
 * الإلكتروني», the guest → permanent upgrade, the support contact and the real
 * WebAuthn (fingerprint) ceremonies. Mounted on the same `/api/auth` prefix.
 */
const router = Router();

const GENDERS = ['male', 'female'] as const;
type Gender = (typeof GENDERS)[number];

function normalizeGender(value: unknown): Gender | null {
  const gender = String(value ?? '').trim().toLowerCase();
  return (GENDERS as readonly string[]).includes(gender) ? (gender as Gender) : null;
}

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
 * The relying party is the origin the page is actually served from, exactly as the
 * browser reports it in `clientDataJSON`. The browser itself refuses to use a
 * credential on any other origin (the rpId is bound at enrolment), and a sign-in is
 * additionally pinned to the `rp_id` stored with that credential — so the ceremony
 * cannot be replayed from another site even though this app runs on more than one
 * host (preview, production, the Android WebView's `https://localhost`).
 */
function ceremonyOrigin(req: Request): { origin: string; rpId: string } {
  const raw = String(req.headers.origin || '').trim();
  if (!raw) throw new HttpError(400, 'Origin header required', 'missing_origin');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, 'Invalid origin', 'invalid_origin');
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (!local && url.protocol !== 'https:') {
    throw new HttpError(403, 'Origin not allowed', 'origin_not_allowed');
  }
  return { origin: url.origin, rpId: url.hostname };
}

interface CredentialRow {
  id: string;
  user_id: string;
  credential_id: string;
  public_key: string;
  counter: string | number;
  rp_id: string | null;
  label: string | null;
  created_at: string;
  last_used_at: string | null;
}

/** «الدخول بالبريد الإلكتروني» — does this address already have an account? */
router.post(
  '/email/lookup',
  asyncHandler(async (req, res) => {
    const email = normalizeEmail(String(req.body?.email || ''));
    if (!isValidEmail(email)) throw new HttpError(400, 'Invalid email address', 'invalid_email');
    await assertNotThrottled(email, 'email_lookup');
    const row = await one<{ id: string; password_hash: string | null }>(
      'SELECT id, password_hash FROM users WHERE lower(email) = $1 AND is_guest = false LIMIT 1',
      [email]
    );
    res.json({ exists: Boolean(row), hasPassword: Boolean(row?.password_hash) });
  })
);

/** «المساعدة والدعم» — the support contact the app publishes. */
router.get(
  '/support',
  asyncHandler(async (_req, res) => {
    const settings = await getSettings();
    res.json({ contact: settings.support_contact || '' });
  })
);

/**
 * «تحويل حساب الزائر إلى حساب دائم»: the same users row keeps its history, its
 * wallet and its chats, and becomes a normal account with an email + password.
 */
router.post(
  '/guest/upgrade',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const current = await one<{ is_guest: boolean }>('SELECT is_guest FROM users WHERE id = $1', [me]);
    if (!current) throw new HttpError(404, 'Account not found', 'account_missing');
    if (!current.is_guest) throw new HttpError(400, 'This account is not a guest', 'not_guest');

    const email = normalizeEmail(String(req.body?.email || ''));
    const displayName = String(req.body?.displayName || '').trim();
    const password = assertPassword(req.body?.password);
    const gender = normalizeGender(req.body?.gender);
    if (!isValidEmail(email)) throw new HttpError(400, 'Invalid email address', 'invalid_email');
    if (!displayName || displayName.length < 2) {
      throw new HttpError(400, 'Please enter your name', 'invalid_display_name');
    }
    if (!gender) throw new HttpError(400, 'Please choose your gender', 'gender_required');
    const taken = await one('SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2', [email, me]);
    if (taken) throw new HttpError(409, 'This email is already registered', 'email_taken');

    const passwordHash = await bcrypt.hash(password, 10);
    await q(
      `UPDATE users
       SET email = $2, display_name = $3, password_hash = $4, gender = $5, provider = 'password',
           is_guest = false, guest_expires_at = NULL, email_verified = false
       WHERE id = $1`,
      [me, email, displayName.slice(0, 60), passwordHash, gender]
    );
    await recordLogin(me, 'guest_upgrade', req);
    const session = await createSession(me, req);
    closeUserSessions(me, session.sessionId);
    res.json({
      token: signUserToken(me, session.version, session.sessionId),
      ...(await buildMe(me)),
    });
  })
);

/** Which fingerprints this account already enrolled (for the login screen). */
router.get(
  '/webauthn/credentials',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const rows = await q<CredentialRow>(
      `SELECT id, label, created_at, last_used_at FROM webauthn_credentials
       WHERE user_id = $1 ORDER BY created_at DESC`,
      [reqUser(req).id]
    );
    res.json({
      credentials: rows.map((row) => ({
        id: row.id,
        label: row.label,
        createdAt: row.created_at,
        lastUsedAt: row.last_used_at,
      })),
    });
  })
);

router.delete(
  '/webauthn/credentials/:id',
  requireAuth(),
  asyncHandler(async (req, res) => {
    await q('DELETE FROM webauthn_credentials WHERE id = $1 AND user_id = $2', [
      req.params.id,
      reqUser(req).id,
    ]);
    res.json({ ok: true });
  })
);

/** Step 1 of enrolling the device's fingerprint. */
router.post(
  '/webauthn/register/options',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const { rpId } = ceremonyOrigin(req);
    const user = await one<{ username: string; display_name: string }>(
      'SELECT username, display_name FROM users WHERE id = $1',
      [me]
    );
    if (!user) throw new HttpError(404, 'Account not found', 'account_missing');
    const existing = await q<{ credential_id: string }>(
      'SELECT credential_id FROM webauthn_credentials WHERE user_id = $1',
      [me]
    );
    const { flowId, challenge } = startChallenge({ kind: 'register', userId: me, rpId });
    res.json({
      flowId,
      options: {
        challenge,
        rp: { id: rpId, name: 'Yalla Phone' },
        user: {
          id: b64url(Buffer.from(me)),
          name: user.username,
          displayName: user.display_name || user.username,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        timeout: 60_000,
        attestation: 'none',
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        excludeCredentials: existing.map((row) => ({ type: 'public-key', id: row.credential_id })),
      },
    });
  })
);

/** Step 2: the authenticator answered — store only its public key. */
router.post(
  '/webauthn/register/verify',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const pending = takeChallenge(String(req.body?.flowId || ''), 'register');
    if (pending.userId !== me) throw new HttpError(400, 'Ceremony mismatch', 'webauthn_mismatch');
    const { origin, rpId } = ceremonyOrigin(req);
    const response = req.body?.response ?? {};
    let result: { credentialId: string; publicKey: Buffer; counter: number };
    try {
      result = verifyRegistration({
        attestationObject: fromB64url(String(response.attestationObject || '')),
        clientDataJSON: fromB64url(String(response.clientDataJSON || '')),
        expectedChallenge: pending.challenge,
        rpId,
        origins: [origin],
      });
    } catch (error) {
      console.error('[webauthn] registration refused', (error as Error).message);
      throw new HttpError(400, 'تعذر تسجيل البصمة على هذا الجهاز', 'webauthn_failed');
    }
    const saved = await one<{ id: string }>(
      `INSERT INTO webauthn_credentials (user_id, credential_id, public_key, counter, label, rp_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (credential_id) DO NOTHING
       RETURNING id`,
      [
        me,
        result.credentialId,
        result.publicKey.toString('base64'),
        result.counter,
        String(req.body?.label || '').slice(0, 60) || null,
        rpId,
      ]
    );
    if (!saved) throw new HttpError(409, 'هذه البصمة مسجّلة مسبقاً', 'credential_exists');
    res.status(201).json({ ok: true, id: saved.id });
  })
);

/** Step 1 of a fingerprint sign-in. */
router.post(
  '/webauthn/login/options',
  asyncHandler(async (req, res) => {
    const { rpId } = ceremonyOrigin(req);
    const email = req.body?.email ? normalizeEmail(String(req.body.email)) : '';
    let userId: string | null = null;
    let allow: { type: 'public-key'; id: string }[] = [];
    if (email && isValidEmail(email)) {
      const user = await one<{ id: string }>('SELECT id FROM users WHERE lower(email) = $1 LIMIT 1', [
        email,
      ]);
      if (user) {
        userId = user.id;
        const rows = await q<{ credential_id: string }>(
          'SELECT credential_id FROM webauthn_credentials WHERE user_id = $1',
          [user.id]
        );
        allow = rows.map((row) => ({ type: 'public-key', id: row.credential_id }));
      }
    }
    const { flowId, challenge } = startChallenge({ kind: 'login', userId, rpId });
    res.json({
      flowId,
      options: {
        challenge,
        rpId,
        timeout: 60_000,
        userVerification: 'required',
        allowCredentials: allow,
      },
    });
  })
);

/** Step 2 of a fingerprint sign-in: verify the assertion, then open a real session. */
router.post(
  '/webauthn/login/verify',
  asyncHandler(async (req, res) => {
    const pending = takeChallenge(String(req.body?.flowId || ''), 'login');
    const { origin, rpId } = ceremonyOrigin(req);
    const credentialId = String(req.body?.id || '');
    if (!credentialId) throw new HttpError(400, 'Missing credential', 'missing_credential');
    const credential = await one<CredentialRow>(
      'SELECT * FROM webauthn_credentials WHERE credential_id = $1',
      [credentialId]
    );
    if (!credential) throw new HttpError(401, 'هذه البصمة غير مسجّلة', 'unknown_credential');
    if (pending.userId && pending.userId !== credential.user_id) {
      throw new HttpError(401, 'Ceremony mismatch', 'webauthn_mismatch');
    }
    // A credential only ever signs for the origin it was enrolled on.
    if (credential.rp_id && credential.rp_id !== rpId) {
      throw new HttpError(401, 'هذه البصمة مسجّلة على عنوان آخر', 'unknown_credential');
    }
    const user = await one<{ id: string; is_banned: boolean; is_guest: boolean; token_version: number }>(
      'SELECT id, is_banned, is_guest, token_version FROM users WHERE id = $1',
      [credential.user_id]
    );
    if (!user) throw new HttpError(401, 'Account not found', 'account_missing');
    if (user.is_banned) throw new HttpError(403, 'Account banned', 'banned');
    if (user.is_guest) throw new HttpError(403, 'Guest accounts cannot use fingerprints', 'guest_read_only');

    const response = req.body?.response ?? {};
    let counter: number;
    try {
      counter = verifyAssertion({
        clientDataJSON: fromB64url(String(response.clientDataJSON || '')),
        authenticatorData: fromB64url(String(response.authenticatorData || '')),
        signature: fromB64url(String(response.signature || '')),
        publicKey: Buffer.from(credential.public_key, 'base64'),
        expectedChallenge: pending.challenge,
        rpId,
        origins: [origin],
        previousCounter: Number(credential.counter || 0),
      });
    } catch (error) {
      console.error('[webauthn] assertion refused', (error as Error).message);
      throw new HttpError(401, 'تعذر التحقق من البصمة — استخدم كلمة المرور', 'webauthn_failed');
    }

    await q('UPDATE webauthn_credentials SET counter = $2, last_used_at = now() WHERE id = $1', [
      credential.id,
      counter,
    ]);
    await recordLogin(user.id, 'webauthn', req);
    const session = await createSession(user.id, req);
    closeUserSessions(user.id, session.sessionId);
    res.json({
      token: signUserToken(user.id, session.version, session.sessionId),
      ...(await buildMe(user.id)),
    });
  })
);

export default router;
