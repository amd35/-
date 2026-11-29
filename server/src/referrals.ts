import type { PoolClient } from 'pg';
import { one } from './db';
import { notifyWith } from './notify';
import { moveCoins } from './wallet';

/**
 * «رابط الحالة» — every member can share a personal link. Each new account that
 * signs up through it pays the owner this bonus in diamonds (the wallet balance).
 */
export const REFERRAL_REWARD = 50_000;

/**
 * The link code is the account's own short code kept in `users.referral_code`:
 * 4 letters + 4 digits (e.g. `YALA4821`), case-insensitive. Legacy numeric
 * account IDs are still accepted so links shared before the short code existed
 * keep working.
 */
export function normalizeReferralCode(value: unknown): string {
  const code = String(value ?? '').trim();
  if (/^[A-Za-z]{4}[0-9]{4}$/.test(code)) return code.toUpperCase();
  return /^[0-9]{1,12}$/.test(code) ? code : '';
}

/** Resolves the member behind a shared link; unknown/legacy codes resolve to null. */
export async function findReferrer(code: string) {
  const clean = normalizeReferralCode(code);
  if (!clean) return null;
  const byCode = await one<{ id: string; display_name: string }>(
    'SELECT id, display_name FROM users WHERE referral_code = $1 AND is_bot = false',
    [clean]
  );
  if (byCode) return byCode;
  // Legacy links carried the numeric account ID in `username`.
  if (!/^[0-9]{1,12}$/.test(clean)) return null;
  return one<{ id: string; display_name: string }>(
    'SELECT id, display_name FROM users WHERE username = $1 AND is_bot = false',
    [clean]
  );
}

/**
 * Credits the owner once per new account. `referrals.referred_id` is unique and
 * the wallet ledger is keyed by that same id, so a retried signup never pays twice.
 */
export async function grantReferralBonus(
  c: PoolClient,
  referrerId: string,
  referredId: string
): Promise<boolean> {
  const inserted = await c.query(
    `INSERT INTO referrals (referrer_id, referred_id, reward)
     VALUES ($1, $2, $3)
     ON CONFLICT (referred_id) DO NOTHING
     RETURNING id`,
    [referrerId, referredId, REFERRAL_REWARD]
  );
  if (!inserted.rowCount) return false;

  await moveCoins(c, {
    userId: referrerId,
    amount: REFERRAL_REWARD,
    type: 'referral_bonus',
    refType: 'referral',
    refId: referredId,
    meta: { referredId },
  });
  await notifyWith(
    c,
    referrerId,
    'referral_bonus',
    'دخل عضو جديد من رابط حالتك',
    `أُضيفت ${REFERRAL_REWARD.toLocaleString('en-US')} ماسة إلى محفظتك`,
    { amount: REFERRAL_REWARD, referredId }
  );
  return true;
}

/** The caller's own link counters: how many members joined and what it paid. */
export async function referralStats(userId: string) {
  const row = await one<{ joins: number; earned: number }>(
    `SELECT count(*)::int AS joins, coalesce(sum(reward), 0) AS earned
       FROM referrals WHERE referrer_id = $1`,
    [userId]
  );
  return {
    joins: row?.joins ?? 0,
    earned: Number(row?.earned ?? 0),
    reward: REFERRAL_REWARD,
  };
}
