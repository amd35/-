import fs from 'node:fs';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { UPLOAD_DIR } from './routes/uploads';
import { HttpError } from './utils';

/**
 * YALLA PHONE — verified female earnings (نظام أرباح الإناث الموثّقات).
 *
 * Every balance here is decided by the server from stored rows: a reply to a
 * real incoming private message, or a paid diamond gift. The client can never
 * claim an amount, and the unique reference on the ledger makes a retried
 * credit a no-op, so one message or one gift can never pay twice.
 */

/** Verification videos live outside the public `/uploads` path. */
export const VERIFICATION_VIDEO_DIR = path.join(UPLOAD_DIR, 'private', 'verification');
fs.mkdirSync(VERIFICATION_VIDEO_DIR, { recursive: true });

export type VerificationStatus = 'pending' | 'verified' | 'rejected' | 'recheck';

export interface EarningsSettings {
  enabled: boolean;
  messageReward: number;
  giftReward: number;
  giftDiamondStep: number;
  dailyMessageLimit: number;
  diamondsPerUsd: number;
  minWithdrawalUsd: number;
  maxWithdrawalUsd: number;
  videoRetentionDays: number;
}

interface SettingsRow {
  enabled: boolean;
  message_reward: number;
  gift_reward: number;
  gift_diamond_step: number;
  daily_message_limit: number;
  diamonds_per_usd: string;
  min_withdrawal_usd: string;
  max_withdrawal_usd: string;
  video_retention_days: number;
}

export async function getEarningsSettings(): Promise<EarningsSettings> {
  const row = await one<SettingsRow>('SELECT * FROM female_earning_settings WHERE id = 1');
  return {
    enabled: row?.enabled ?? true,
    messageReward: Number(row?.message_reward ?? 5),
    giftReward: Number(row?.gift_reward ?? 50),
    giftDiamondStep: Math.max(1, Number(row?.gift_diamond_step ?? 1000)),
    dailyMessageLimit: Math.max(0, Number(row?.daily_message_limit ?? 200)),
    diamondsPerUsd: Math.max(1, Number(row?.diamonds_per_usd ?? 1000)),
    minWithdrawalUsd: Math.max(1, Number(row?.min_withdrawal_usd ?? 10)),
    maxWithdrawalUsd: Math.max(1, Number(row?.max_withdrawal_usd ?? 100)),
    videoRetentionDays: Math.max(1, Number(row?.video_retention_days ?? 90)),
  };
}

export interface EarningsWallet {
  userId: string;
  available: number;
  pending: number;
  totalEarned: number;
  messageEarned: number;
  giftEarned: number;
  giftProgress: number;
  withdrawnUsd: number;
  paused: boolean;
  pausedReason: string | null;
}

function walletFromRow(row: Record<string, unknown>): EarningsWallet {
  return {
    userId: String(row.user_id),
    available: Number(row.available || 0),
    pending: Number(row.pending || 0),
    totalEarned: Number(row.total_earned || 0),
    messageEarned: Number(row.message_earned || 0),
    giftEarned: Number(row.gift_earned || 0),
    giftProgress: Number(row.gift_progress || 0),
    withdrawnUsd: Number(row.withdrawn_usd || 0),
    paused: Boolean(row.paused),
    pausedReason: (row.paused_reason as string | null) ?? null,
  };
}

export async function ensureEarningsWallet(c: PoolClient, userId: string): Promise<void> {
  await c.query(
    'INSERT INTO female_earning_wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING',
    [userId]
  );
}

/** Row-locks the earnings wallet so a reward and a withdrawal can never race. */
export async function lockEarningsWallet(c: PoolClient, userId: string): Promise<EarningsWallet> {
  await ensureEarningsWallet(c, userId);
  const { rows } = await c.query(
    'SELECT * FROM female_earning_wallets WHERE user_id = $1 FOR UPDATE',
    [userId]
  );
  return walletFromRow(rows[0]);
}

export async function getEarningsWallet(userId: string): Promise<EarningsWallet> {
  const row = await one<Record<string, unknown>>(
    'SELECT * FROM female_earning_wallets WHERE user_id = $1',
    [userId]
  );
  if (row) return walletFromRow(row);
  return {
    userId,
    available: 0,
    pending: 0,
    totalEarned: 0,
    messageEarned: 0,
    giftEarned: 0,
    giftProgress: 0,
    withdrawnUsd: 0,
    paused: false,
    pausedReason: null,
  };
}

interface EarningMovement {
  userId: string;
  kind: 'message' | 'gift' | 'withdrawal_hold' | 'withdrawal_release' | 'withdrawal_paid' | 'adjustment';
  /** Signed change applied to `available`. */
  amount: number;
  refType?: string | null;
  refId?: string | null;
  meta?: Record<string, unknown>;
  /** Counted in lifetime earnings and in the matching breakdown. */
  earned?: number;
  messageEarned?: number;
  giftEarned?: number;
  /** Signed change applied to `pending` (withdrawals in review). */
  pendingDelta?: number;
  /** USD added to `withdrawn` once the administration confirms the payment. */
  withdrawnUsd?: number;
}

/**
 * Applies one movement to the earnings wallet and writes its ledger row in the
 * same transaction. A repeated (user, kind, ref) is ignored.
 */
export async function moveEarnings(
  c: PoolClient,
  entry: EarningMovement
): Promise<{ available: number; applied: boolean }> {
  const wallet = await lockEarningsWallet(c, entry.userId);
  const available = wallet.available + entry.amount;
  const pending = wallet.pending + (entry.pendingDelta ?? 0);
  if (available < 0 || pending < 0) {
    throw new HttpError(402, 'الرصيد المتاح لا يكفي', 'insufficient_earnings', {
      available: wallet.available,
    });
  }

  const insert = await c.query(
    `INSERT INTO female_earning_transactions
       (user_id, kind, amount, available_before, available_after, ref_type, ref_id, meta)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
     ON CONFLICT (user_id, kind, ref_id) WHERE ref_id IS NOT NULL DO NOTHING
     RETURNING id`,
    [
      entry.userId,
      entry.kind,
      entry.amount,
      wallet.available,
      available,
      entry.refType ?? null,
      entry.refId ?? null,
      JSON.stringify(entry.meta ?? {}),
    ]
  );
  if (!insert.rowCount) return { available: wallet.available, applied: false };

  await c.query(
    `UPDATE female_earning_wallets SET
       available = $2,
       pending = $3,
       total_earned = total_earned + $4,
       message_earned = message_earned + $5,
       gift_earned = gift_earned + $6,
       withdrawn_usd = withdrawn_usd + $7,
       updated_at = now()
     WHERE user_id = $1`,
    [
      entry.userId,
      available,
      pending,
      Math.max(0, Math.trunc(entry.earned ?? 0)),
      Math.max(0, Math.trunc(entry.messageEarned ?? 0)),
      Math.max(0, Math.trunc(entry.giftEarned ?? 0)),
      Number(entry.withdrawnUsd ?? 0),
    ]
  );
  return { available, applied: true };
}

/* ------------------------------------------------------------- verification */

export interface VerificationRow {
  user_id: string;
  status: VerificationStatus;
  video_path: string | null;
  video_mime: string | null;
  age_confirmed: boolean;
  full_name: string;
  note: string;
  admin_note: string;
  reviewed_at: Date | null;
  submitted_at: Date;
  retention_until: Date | null;
}

export async function getVerification(userId: string): Promise<VerificationRow | null> {
  return one<VerificationRow>('SELECT * FROM female_verifications WHERE user_id = $1', [userId]);
}

/** Only an approved female account earns: the status and the gender are re-read. */
export async function isVerifiedFemale(userId: string): Promise<boolean> {
  const row = await one(
    `SELECT 1 FROM female_verifications v
     JOIN users u ON u.id = v.user_id
     WHERE v.user_id = $1 AND v.status = 'verified' AND u.gender = 'female'`,
    [userId]
  );
  return Boolean(row);
}

export interface SubmitVerificationParams {
  userId: string;
  ageConfirmed: boolean;
  fullName?: string;
  note?: string;
  /** Stored file name inside VERIFICATION_VIDEO_DIR. */
  videoFile: string;
  videoMime: string;
}

export async function submitVerification(params: SubmitVerificationParams) {
  const user = await one<{ gender: string | null; is_banned: boolean }>(
    'SELECT gender, is_banned FROM users WHERE id = $1',
    [params.userId]
  );
  if (!user) throw new HttpError(404, 'الحساب غير موجود', 'user_not_found');
  if (user.is_banned) throw new HttpError(403, 'الحساب موقوف', 'account_banned');
  if (user.gender !== 'female') {
    throw new HttpError(400, 'التوثيق متاح للحسابات النسائية فقط', 'gender_not_female');
  }
  if (!params.ageConfirmed) {
    throw new HttpError(400, 'يجب تأكيد بلوغ 18 سنة أو أكثر', 'age_required');
  }

  const existing = await getVerification(params.userId);
  if (existing?.status === 'pending') {
    removeVideo(params.videoFile);
    throw new HttpError(409, 'طلبك قيد المراجعة حالياً', 'verification_pending');
  }
  if (existing?.status === 'verified') {
    removeVideo(params.videoFile);
    throw new HttpError(409, 'حسابك موثّق بالفعل', 'already_verified');
  }

  const settings = await getEarningsSettings();
  const row = await one<VerificationRow>(
    `INSERT INTO female_verifications
       (user_id, status, video_path, video_mime, age_confirmed, full_name, note,
        submitted_at, retention_until, updated_at)
     VALUES ($1, 'pending', $2, $3, true, $4, $5, now(),
             now() + ($6 || ' days')::interval, now())
     ON CONFLICT (user_id) DO UPDATE SET
       status = 'pending',
       video_path = EXCLUDED.video_path,
       video_mime = EXCLUDED.video_mime,
       age_confirmed = true,
       full_name = EXCLUDED.full_name,
       note = EXCLUDED.note,
       admin_note = '',
       reviewed_by = NULL,
       reviewed_at = NULL,
       submitted_at = now(),
       retention_until = EXCLUDED.retention_until,
       updated_at = now()
     RETURNING *`,
    [
      params.userId,
      params.videoFile,
      params.videoMime,
      String(params.fullName ?? '').slice(0, 120),
      String(params.note ?? '').slice(0, 500),
      String(settings.videoRetentionDays),
    ]
  );

  // The previous video of a resubmission is gone for good.
  if (existing?.video_path && existing.video_path !== params.videoFile) {
    removeVideo(existing.video_path);
  }
  await ensureEarningsWalletInDb(params.userId);
  return row as VerificationRow;
}

async function ensureEarningsWalletInDb(userId: string): Promise<void> {
  await q('INSERT INTO female_earning_wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [
    userId,
  ]);
}

export function verificationVideoPath(file: string): string {
  return path.join(VERIFICATION_VIDEO_DIR, path.basename(file));
}

function removeVideo(file: string | null): void {
  if (!file) return;
  try {
    fs.unlinkSync(verificationVideoPath(file));
  } catch {
    /* already gone */
  }
}

/**
 * Retention policy: a verification video is deleted once its retention window
 * has passed. The row (status and review note) stays so the history is intact.
 */
export async function purgeExpiredVerificationVideos(): Promise<number> {
  const rows = await q<{ user_id: string; video_path: string }>(
    `SELECT user_id, video_path FROM female_verifications
     WHERE video_path IS NOT NULL AND retention_until IS NOT NULL AND retention_until < now()`
  );
  for (const row of rows) {
    removeVideo(row.video_path);
    await q('UPDATE female_verifications SET video_path = NULL WHERE user_id = $1', [row.user_id]);
  }
  return rows.length;
}

/* ----------------------------------------------------------- message reward */

export interface MessageRewardResult {
  awarded: number;
  reason?: string;
}

/**
 * «أرباح الرسائل»: a verified female earns once for answering a real incoming
 * private message from a male member. Receiving alone pays nothing.
 */
export async function creditMessageReward(params: {
  conversationId: string;
  senderId: string;
  messageId: string;
}): Promise<MessageRewardResult> {
  const settings = await getEarningsSettings();
  if (!settings.enabled || settings.messageReward <= 0) return { awarded: 0, reason: 'disabled' };
  if (!(await isVerifiedFemale(params.senderId))) return { awarded: 0, reason: 'not_verified' };

  // The conversation must be a real 1:1 thread with a male member.
  const peer = await one<{
    peer_id: string;
    gender: string | null;
    is_bot: boolean;
    is_support: boolean;
    conv_type: string;
    members: number;
  }>(
    `SELECT cm2.user_id AS peer_id, u.gender, u.is_bot, u.is_support, c.type AS conv_type,
            (SELECT count(*)::int FROM conversation_members x WHERE x.conversation_id = c.id) AS members
     FROM conversations c
     JOIN conversation_members mine ON mine.conversation_id = c.id AND mine.user_id = $2
     JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm2.user_id <> $2
     JOIN users u ON u.id = cm2.user_id
     WHERE c.id = $1 LIMIT 1`,
    [params.conversationId, params.senderId]
  );
  if (!peer || peer.conv_type !== 'direct' || peer.members !== 2) {
    return { awarded: 0, reason: 'not_direct' };
  }
  if (peer.peer_id === params.senderId) return { awarded: 0, reason: 'self' };
  if (peer.gender !== 'male' || peer.is_bot || peer.is_support) {
    return { awarded: 0, reason: 'peer_not_eligible' };
  }

  // The message being answered: the newest real message from the male member,
  // written before this reply. A deleted message no longer exists, so it can
  // never pay.
  const incoming = await one<{ id: string }>(
    `SELECT m.id FROM messages m
     JOIN messages reply ON reply.id = $3
     WHERE m.conversation_id = $1
       AND m.sender_id = $2
       AND m.id <> reply.id
       AND m.type IN ('text', 'image', 'file', 'video', 'audio')
       AND m.created_at <= reply.created_at
     ORDER BY m.created_at DESC LIMIT 1`,
    [params.conversationId, peer.peer_id, params.messageId]
  );
  if (!incoming) return { awarded: 0, reason: 'no_incoming_message' };

  // The same incoming message pays once, even across separate replies.
  const already = await one(
    `SELECT 1 FROM female_earning_transactions
     WHERE user_id = $1 AND kind = 'message' AND ref_id = $2`,
    [params.senderId, incoming.id]
  );
  if (already) return { awarded: 0, reason: 'duplicate' };

  if (settings.dailyMessageLimit > 0) {
    const today = await one<{ count: string }>(
      `SELECT count(*)::text AS count FROM female_earning_transactions
       WHERE user_id = $1 AND kind = 'message'
         AND (created_at AT TIME ZONE 'Asia/Baghdad')::date
             = (now() AT TIME ZONE 'Asia/Baghdad')::date`,
      [params.senderId]
    );
    if (Number(today?.count || 0) >= settings.dailyMessageLimit) {
      return { awarded: 0, reason: 'daily_limit' };
    }
  }

  return tx(async (c) => {
    const wallet = await lockEarningsWallet(c, params.senderId);
    if (wallet.paused) return { awarded: 0, reason: 'paused' };
    const moved = await moveEarnings(c, {
      userId: params.senderId,
      kind: 'message',
      amount: settings.messageReward,
      refType: 'message',
      refId: incoming.id,
      earned: settings.messageReward,
      messageEarned: settings.messageReward,
      meta: { conversationId: params.conversationId, peerId: peer.peer_id, replyId: params.messageId },
    });
    return moved.applied
      ? { awarded: settings.messageReward }
      : { awarded: 0, reason: 'duplicate' };
  });
}

/** A reward failure must never block the chat itself. */
export async function creditMessageRewardSafe(params: {
  conversationId: string;
  senderId: string;
  messageId: string;
}): Promise<MessageRewardResult> {
  try {
    return await creditMessageReward(params);
  } catch (error) {
    console.error('[female-earnings] message reward failed', (error as Error).message);
    return { awarded: 0, reason: 'error' };
  }
}

/* -------------------------------------------------------------- gift reward */

/**
 * «أرباح الهدايا»: every 1,000 eligible gift diamonds pay 50 earnings diamonds.
 * The remainder is carried on the wallet, so no fraction is ever lost, and the
 * gift send is recorded once in `female_gift_credits`.
 */
export async function creditGiftReward(params: {
  recipientId: string;
  giftSendId: string;
  diamonds: number;
}): Promise<{ awarded: number; reason?: string }> {
  const settings = await getEarningsSettings();
  const diamonds = Math.trunc(Number(params.diamonds) || 0);
  if (!settings.enabled || diamonds <= 0 || settings.giftReward <= 0) {
    return { awarded: 0, reason: 'disabled' };
  }
  if (!(await isVerifiedFemale(params.recipientId))) return { awarded: 0, reason: 'not_verified' };

  return tx(async (c) => {
    const credit = await c.query(
      `INSERT INTO female_gift_credits (gift_send_id, user_id, diamonds)
       VALUES ($1, $2, $3)
       ON CONFLICT (gift_send_id) DO NOTHING
       RETURNING gift_send_id`,
      [params.giftSendId, params.recipientId, diamonds]
    );
    if (!credit.rowCount) return { awarded: 0, reason: 'duplicate' };

    const wallet = await lockEarningsWallet(c, params.recipientId);
    if (wallet.paused) return { awarded: 0, reason: 'paused' };

    const progress = wallet.giftProgress + diamonds;
    const steps = Math.floor(progress / settings.giftDiamondStep);
    const awarded = steps * settings.giftReward;
    const remainder = progress - steps * settings.giftDiamondStep;
    await c.query(
      'UPDATE female_earning_wallets SET gift_progress = $2, updated_at = now() WHERE user_id = $1',
      [params.recipientId, remainder]
    );
    await c.query('UPDATE female_gift_credits SET awarded = $2 WHERE gift_send_id = $1', [
      params.giftSendId,
      awarded,
    ]);
    if (awarded <= 0) return { awarded: 0, reason: 'below_step' };

    const moved = await moveEarnings(c, {
      userId: params.recipientId,
      kind: 'gift',
      amount: awarded,
      refType: 'gift_send',
      refId: params.giftSendId,
      earned: awarded,
      giftEarned: awarded,
      meta: { diamonds, steps, step: settings.giftDiamondStep, remainder },
    });
    return moved.applied ? { awarded } : { awarded: 0, reason: 'duplicate' };
  });
}

export async function creditGiftRewardSafe(params: {
  recipientId: string;
  giftSendId: string;
  diamonds: number;
}): Promise<{ awarded: number; reason?: string }> {
  try {
    return await creditGiftReward(params);
  } catch (error) {
    console.error('[female-earnings] gift reward failed', (error as Error).message);
    return { awarded: 0, reason: 'error' };
  }
}

/* --------------------------------------------------------------- withdrawal */

export interface WithdrawalRow {
  id: string;
  user_id: string;
  diamonds: number;
  usd_amount: string;
  rate: string;
  method: string;
  details: string;
  status: 'pending' | 'approved' | 'rejected' | 'paid';
  admin_note: string;
  transfer_ref: string;
  created_at: Date;
  reviewed_at: Date | null;
  paid_at: Date | null;
}

export function serializeWithdrawal(input: unknown) {
  const row = input as Record<string, unknown>;
  return {
    id: String(row.id),
    diamonds: Number(row.diamonds || 0),
    usd: Number(row.usd_amount || 0),
    rate: Number(row.rate || 0),
    method: String(row.method || ''),
    details: String(row.details || ''),
    status: String(row.status || 'pending'),
    adminNote: String(row.admin_note || ''),
    transferRef: String(row.transfer_ref || ''),
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at ?? null,
    paidAt: row.paid_at ?? null,
  };
}

export async function createWithdrawalRequest(
  userId: string,
  input: { usd: number; method: string; details: string }
) {
  const settings = await getEarningsSettings();
  if (!settings.enabled) {
    throw new HttpError(403, 'نظام الأرباح متوقف حالياً', 'earnings_disabled');
  }
  if (!(await isVerifiedFemale(userId))) {
    throw new HttpError(403, 'التوثيق المعتمد مطلوب للسحب', 'verification_required');
  }
  const usd = Math.round(Number(input.usd) * 100) / 100;
  if (!Number.isFinite(usd) || usd <= 0) {
    throw new HttpError(400, 'أدخل مبلغاً صحيحاً', 'invalid_amount');
  }
  if (usd < settings.minWithdrawalUsd) {
    throw new HttpError(400, `الحد الأدنى للسحب ${settings.minWithdrawalUsd}$`, 'below_minimum', {
      min: settings.minWithdrawalUsd,
    });
  }
  if (usd > settings.maxWithdrawalUsd) {
    throw new HttpError(400, `الحد الأعلى لكل طلب ${settings.maxWithdrawalUsd}$`, 'above_maximum', {
      max: settings.maxWithdrawalUsd,
    });
  }
  const method = String(input.method || '').trim().slice(0, 40);
  const details = String(input.details || '').trim().slice(0, 400);
  if (!method || details.length < 3) {
    throw new HttpError(400, 'أدخل وسيلة السحب ومعلومات المستلم', 'missing_details');
  }
  const diamonds = Math.ceil(usd * settings.diamondsPerUsd);

  return tx(async (c) => {
    const wallet = await lockEarningsWallet(c, userId);
    if (wallet.paused) {
      throw new HttpError(403, 'أرباحك معلّقة للمراجعة', 'earnings_paused', {
        reason: wallet.pausedReason,
      });
    }
    if (wallet.available < diamonds) {
      throw new HttpError(402, 'الرصيد المتاح لا يكفي', 'insufficient_earnings', {
        available: wallet.available,
        required: diamonds,
      });
    }
    const { rows } = await c.query<WithdrawalRow>(
      `INSERT INTO female_withdrawals (user_id, diamonds, usd_amount, rate, method, details)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [userId, diamonds, usd, settings.diamondsPerUsd, method, details]
    );
    const row = rows[0];
    await moveEarnings(c, {
      userId,
      kind: 'withdrawal_hold',
      amount: -diamonds,
      pendingDelta: diamonds,
      refType: 'female_withdrawal',
      refId: row.id,
      meta: { usd, rate: settings.diamondsPerUsd, method },
    });
    return row;
  });
}

export async function reviewWithdrawal(params: {
  id: string;
  action: 'approve' | 'reject' | 'paid';
  adminId: string;
  adminName: string;
  note?: string;
  transferRef?: string;
}) {
  const note = String(params.note ?? '').slice(0, 500);
  return tx(async (c) => {
    const current = await c.query<WithdrawalRow>(
      'SELECT * FROM female_withdrawals WHERE id = $1 FOR UPDATE',
      [params.id]
    );
    const row = current.rows[0];
    if (!row) throw new HttpError(404, 'طلب السحب غير موجود', 'withdrawal_not_found');

    if (params.action === 'approve') {
      if (row.status !== 'pending') {
        throw new HttpError(409, 'لا يمكن الموافقة على هذا الطلب', 'invalid_status', {
          status: row.status,
        });
      }
      const { rows } = await c.query<WithdrawalRow>(
        `UPDATE female_withdrawals
         SET status = 'approved', reviewed_by = $2, reviewed_at = now(), admin_note = $3
         WHERE id = $1 RETURNING *`,
        [row.id, params.adminId, note]
      );
      await audit(c, params.adminName, 'withdrawal_approved', row.user_id, {
        withdrawalId: row.id,
        usd: Number(row.usd_amount),
      });
      return rows[0];
    }

    if (params.action === 'reject') {
      if (row.status === 'paid' || row.status === 'rejected') {
        throw new HttpError(409, 'لا يمكن رفض هذا الطلب', 'invalid_status', { status: row.status });
      }
      const { rows } = await c.query<WithdrawalRow>(
        `UPDATE female_withdrawals
         SET status = 'rejected', reviewed_by = $2, reviewed_at = now(), admin_note = $3
         WHERE id = $1 RETURNING *`,
        [row.id, params.adminId, note]
      );
      await moveEarnings(c, {
        userId: row.user_id,
        kind: 'withdrawal_release',
        amount: Number(row.diamonds),
        pendingDelta: -Number(row.diamonds),
        refType: 'female_withdrawal',
        refId: row.id,
        meta: { usd: Number(row.usd_amount), reason: 'rejected' },
      });
      await audit(c, params.adminName, 'withdrawal_rejected', row.user_id, {
        withdrawalId: row.id,
        usd: Number(row.usd_amount),
      });
      return rows[0];
    }

    // Paid: only after an approval, and only here does the money leave.
    if (row.status !== 'approved') {
      throw new HttpError(409, 'يجب الموافقة على الطلب قبل تأكيد الدفع', 'invalid_status', {
        status: row.status,
      });
    }
    const { rows } = await c.query<WithdrawalRow>(
      `UPDATE female_withdrawals
       SET status = 'paid', paid_at = now(), reviewed_by = $2, reviewed_at = now(),
           admin_note = $3, transfer_ref = $4
       WHERE id = $1 RETURNING *`,
      [row.id, params.adminId, note, String(params.transferRef ?? '').slice(0, 120)]
    );
    await moveEarnings(c, {
      userId: row.user_id,
      kind: 'withdrawal_paid',
      amount: 0,
      pendingDelta: -Number(row.diamonds),
      withdrawnUsd: Number(row.usd_amount),
      refType: 'female_withdrawal',
      refId: row.id,
      meta: { usd: Number(row.usd_amount), transferRef: params.transferRef ?? '' },
    });
    await audit(c, params.adminName, 'withdrawal_paid', row.user_id, {
      withdrawalId: row.id,
      usd: Number(row.usd_amount),
    });
    return rows[0];
  });
}

/* -------------------------------------------------------------------- audit */

export async function audit(
  c: PoolClient,
  actor: string,
  action: string,
  targetUser: string | null,
  meta: Record<string, unknown> = {}
): Promise<void> {
  await c.query(
    `INSERT INTO female_earning_audit (actor, action, target_user, meta)
     VALUES ($1, $2, $3, $4::jsonb)`,
    [actor, action, targetUser, JSON.stringify(meta)]
  );
}

export async function writeAudit(
  actor: string,
  action: string,
  targetUser: string | null,
  meta: Record<string, unknown> = {}
): Promise<void> {
  await q(
    `INSERT INTO female_earning_audit (actor, action, target_user, meta)
     VALUES ($1, $2, $3, $4::jsonb)`,
    [actor, action, targetUser, JSON.stringify(meta)]
  );
}
