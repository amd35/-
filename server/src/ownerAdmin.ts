import bcrypt from 'bcryptjs';
import { one, q } from './db';

/**
 * The owner's own account (the General Admin) is provisioned from the secret store:
 * `OWNER_EMAIL` + `OWNER_PASSWORD`.
 *
 * Two rows are kept in sync so the owner reaches every panel with one login:
 *  - `users`      — the app account itself, flagged `is_admin`, which renders the
 *                   admin panel inside the app (`/auth/me` → `isAdmin`) and lets its
 *                   user token call every `/api/admin/*` route.
 *  - `admin_users` — a superadmin row carrying the same e-mail, so `/admin/login`
 *                   accepts the e-mail instead of the `admin` username.
 *
 * Nothing is hardcoded here: with the two variables unset the function returns and
 * the database stays exactly as it is.
 */
export async function ensureOwnerAccount(): Promise<void> {
  const email = (process.env.OWNER_EMAIL || '').trim().toLowerCase();
  const password = process.env.OWNER_PASSWORD || '';
  if (!email || !password) return;

  const hash = await bcrypt.hash(password, 10);

  const existing = await one<{ id: string }>('SELECT id FROM users WHERE lower(email) = $1', [email]);
  if (existing) {
    await q(
      `UPDATE users SET is_admin = true, email_verified = true, password_hash = $2 WHERE id = $1`,
      [existing.id, hash]
    );
  } else {
    const created = await q<{ id: string }>(
      `INSERT INTO users (email, display_name, password_hash, email_verified, is_admin)
       VALUES ($1, $2, $3, true, true) RETURNING id`,
      [email, 'صاحب التطبيق', hash]
    );
    await q('INSERT INTO wallets (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [created[0].id]);
  }

  const admin = await one<{ id: string }>(
    `SELECT id FROM admin_users WHERE lower(email) = $1 OR lower(username) = $1 LIMIT 1`,
    [email]
  );
  if (admin) {
    await q(
      `UPDATE admin_users
          SET password_hash = $2, password_source = 'custom', email = $1, is_active = true
        WHERE id = $3`,
      [email, hash, admin.id]
    );
  } else {
    await q(
      `INSERT INTO admin_users (username, email, display_name, password_hash, password_source, role)
       VALUES ($1, $1, $2, $3, 'custom', 'superadmin')`,
      [email, 'صاحب التطبيق', hash]
    );
  }
  console.log('[owner] owner account ready');
}
