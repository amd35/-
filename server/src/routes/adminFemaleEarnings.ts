import fs from 'node:fs';
import { Router } from 'express';
import { one, q } from '../db';
import { reqAdmin, requireAdmin, requireRole } from '../auth';
import { notify } from '../notify';
import {
  getEarningsSettings,
  reviewWithdrawal,
  serializeWithdrawal,
  verificationVideoPath,
  writeAudit,
} from '../femaleEarnings';
import { HttpError, asyncHandler } from '../utils';

/**
 * «إدارة أرباح الإناث» — the general administration's screen: verification
 * review (video included), verified accounts, both reward streams, every wallet,
 * withdrawal review and payment confirmation, the reward/rate settings, a
 * per-account suspension and an append-only admin log.
 *
 * Money routes require the general manager or the accountant; the plain
 * moderator can review identity but never touch a balance.
 */

const router = Router();
router.use(requireAdmin());

const MONEY_ROLES = ['superadmin', 'accountant'] as const;
const REVIEW_ROLES = ['superadmin', 'moderator'] as const;

function text(value: unknown, max = 200): string {
  return String(value ?? '').trim().slice(0, max);
}

function money(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed * 100) / 100));
}

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const [settings, counts, wallets, audit] = await Promise.all([
      getEarningsSettings(),
      one<Record<string, unknown>>(
        `SELECT
           (SELECT count(*)::int FROM female_verifications WHERE status = 'pending') AS pending_verifications,
           (SELECT count(*)::int FROM female_verifications WHERE status = 'verified') AS verified_accounts,
           (SELECT count(*)::int FROM female_verifications WHERE status = 'recheck') AS recheck_accounts,
           (SELECT count(*)::int FROM female_withdrawals WHERE status = 'pending') AS pending_withdrawals,
           (SELECT count(*)::int FROM female_withdrawals WHERE status = 'approved') AS approved_withdrawals,
           (SELECT COALESCE(SUM(available), 0)::text FROM female_earning_wallets) AS available_total,
           (SELECT COALESCE(SUM(pending), 0)::text FROM female_earning_wallets) AS pending_total,
           (SELECT COALESCE(SUM(total_earned), 0)::text FROM female_earning_wallets) AS earned_total,
           (SELECT COALESCE(SUM(message_earned), 0)::text FROM female_earning_wallets) AS message_total,
           (SELECT COALESCE(SUM(gift_earned), 0)::text FROM female_earning_wallets) AS gift_total,
           (SELECT COALESCE(SUM(withdrawn_usd), 0)::text FROM female_earning_wallets) AS withdrawn_usd`
      ),
      q(
        `SELECT w.*, u.display_name, u.username, u.avatar_url, u.gender, v.status AS verification_status
         FROM female_earning_wallets w
         JOIN users u ON u.id = w.user_id
         LEFT JOIN female_verifications v ON v.user_id = w.user_id
         ORDER BY w.total_earned DESC LIMIT 100`
      ),
      q(
        `SELECT a.*, u.display_name AS target_name
         FROM female_earning_audit a LEFT JOIN users u ON u.id = a.target_user
         ORDER BY a.created_at DESC LIMIT 60`
      ),
    ]);

    res.json({
      settings,
      counts: {
        pendingVerifications: Number(counts?.pending_verifications || 0),
        verifiedAccounts: Number(counts?.verified_accounts || 0),
        recheckAccounts: Number(counts?.recheck_accounts || 0),
        pendingWithdrawals: Number(counts?.pending_withdrawals || 0),
        approvedWithdrawals: Number(counts?.approved_withdrawals || 0),
        availableTotal: Number(counts?.available_total || 0),
        pendingTotal: Number(counts?.pending_total || 0),
        earnedTotal: Number(counts?.earned_total || 0),
        messageTotal: Number(counts?.message_total || 0),
        giftTotal: Number(counts?.gift_total || 0),
        withdrawnUsd: Number(counts?.withdrawn_usd || 0),
      },
      wallets: wallets.map((row) => ({
        userId: row.user_id,
        displayName: row.display_name,
        username: row.username,
        avatarUrl: row.avatar_url,
        gender: row.gender,
        verification: row.verification_status ?? 'none',
        available: Number(row.available || 0),
        pending: Number(row.pending || 0),
        totalEarned: Number(row.total_earned || 0),
        messageEarned: Number(row.message_earned || 0),
        giftEarned: Number(row.gift_earned || 0),
        giftProgress: Number(row.gift_progress || 0),
        withdrawnUsd: Number(row.withdrawn_usd || 0),
        paused: Boolean(row.paused),
        pausedReason: row.paused_reason ?? null,
      })),
      audit: audit.map((row) => ({
        id: row.id,
        actor: row.actor,
        action: row.action,
        targetUser: row.target_user,
        targetName: row.target_name ?? null,
        meta: row.meta,
        createdAt: row.created_at,
      })),
    });
  })
);

router.get(
  '/verifications',
  asyncHandler(async (req, res) => {
    const status = text(req.query.status, 20);
    const params: unknown[] = [];
    let where = '';
    if (status && ['pending', 'verified', 'rejected', 'recheck'].includes(status)) {
      params.push(status);
      where = 'WHERE v.status = $1';
    }
    const rows = await q(
      `SELECT v.user_id, v.status, v.age_confirmed, v.full_name, v.note, v.admin_note,
              v.submitted_at, v.reviewed_at, v.retention_until,
              (v.video_path IS NOT NULL) AS has_video,
              u.display_name, u.username, u.avatar_url, u.gender, u.created_at AS joined_at
       FROM female_verifications v JOIN users u ON u.id = v.user_id
       ${where}
       ORDER BY (v.status = 'pending') DESC, v.submitted_at DESC LIMIT 200`,
      params
    );
    res.json({
      verifications: rows.map((row) => ({
        userId: row.user_id,
        status: row.status,
        ageConfirmed: row.age_confirmed,
        fullName: row.full_name,
        note: row.note,
        adminNote: row.admin_note,
        submittedAt: row.submitted_at,
        reviewedAt: row.reviewed_at,
        retentionUntil: row.retention_until,
        hasVideo: row.has_video,
        displayName: row.display_name,
        username: row.username,
        avatarUrl: row.avatar_url,
        gender: row.gender,
        joinedAt: row.joined_at,
      })),
    });
  })
);

/** The verification clip: administrators only, never a public URL. */
router.get(
  '/verifications/:userId/video',
  asyncHandler(async (req, res) => {
    const row = await one<{ video_path: string | null; video_mime: string | null }>(
      'SELECT video_path, video_mime FROM female_verifications WHERE user_id = $1',
      [req.params.userId]
    );
    if (!row?.video_path) throw new HttpError(404, 'لا يوجد فيديو محفوظ', 'video_not_found');
    const file = verificationVideoPath(row.video_path);
    if (!fs.existsSync(file)) throw new HttpError(404, 'لا يوجد فيديو محفوظ', 'video_not_found');
    const admin = reqAdmin(req);
    await writeAudit(admin.username, 'verification_video_viewed', req.params.userId, {});
    res.setHeader('Content-Type', row.video_mime || 'video/webm');
    res.setHeader('Cache-Control', 'private, no-store');
    fs.createReadStream(file).pipe(res);
  })
);

router.post(
  '/verifications/:userId/review',
  requireRole(...REVIEW_ROLES),
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const action = text(req.body?.action, 20);
    const note = text(req.body?.note, 500);
    if (!['approve', 'reject', 'recheck'].includes(action)) {
      throw new HttpError(400, 'إجراء غير معروف', 'invalid_action');
    }
    const status = action === 'approve' ? 'verified' : action === 'reject' ? 'rejected' : 'recheck';
    const row = await one<{ user_id: string; status: string }>(
      `UPDATE female_verifications
       SET status = $2, admin_note = $3, reviewed_by = $4, reviewed_at = now(), updated_at = now()
       WHERE user_id = $1
       RETURNING user_id, status`,
      [req.params.userId, status, note, admin.id]
    );
    if (!row) throw new HttpError(404, 'طلب التوثيق غير موجود', 'verification_not_found');

    await writeAudit(admin.username, `verification_${status}`, row.user_id, { note });
    const title =
      status === 'verified'
        ? 'تم توثيق حسابك ✓'
        : status === 'rejected'
          ? 'تم رفض طلب التوثيق'
          : 'مطلوب إعادة التحقق';
    const body =
      status === 'verified'
        ? 'أصبح حسابك موثّقاً — يمكنك الآن استلام أرباح الرسائل والهدايا'
        : note || 'يرجى مراجعة الشروط وإعادة إرسال فيديو التحقق';
    await notify(row.user_id, 'female_verification', title, body, { status, link: '/earnings' });

    res.json({ ok: true, status });
  })
);

router.post(
  '/wallets/:userId/pause',
  requireRole(...MONEY_ROLES),
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const paused = Boolean(req.body?.paused);
    const reason = text(req.body?.reason, 300);
    await q('INSERT INTO female_earning_wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [
      req.params.userId,
    ]);
    const row = await one<{ user_id: string }>(
      'UPDATE female_earning_wallets SET paused = $2, paused_reason = $3, updated_at = now() WHERE user_id = $1 RETURNING user_id',
      [req.params.userId, paused, paused ? reason || 'مراجعة إدارية' : null]
    );
    if (!row) throw new HttpError(404, 'المحفظة غير موجودة', 'wallet_not_found');
    await writeAudit(admin.username, paused ? 'earnings_paused' : 'earnings_resumed', row.user_id, {
      reason,
    });
    await notify(
      row.user_id,
      'female_earnings',
      paused ? 'تم تعليق الأرباح مؤقتاً' : 'تم إعادة تفعيل الأرباح',
      paused ? reason || 'مراجعة إدارية للأرباح' : 'يمكنك متابعة استلام الأرباح',
      { paused }
    );
    res.json({ ok: true, paused });
  })
);

router.get(
  '/transactions',
  asyncHandler(async (req, res) => {
    const kind = text(req.query.kind, 20);
    const params: unknown[] = [];
    let where = '';
    if (kind && ['message', 'gift', 'withdrawal_hold', 'withdrawal_release', 'withdrawal_paid', 'adjustment'].includes(kind)) {
      params.push(kind);
      where = 'WHERE t.kind = $1';
    }
    const rows = await q(
      `SELECT t.*, u.display_name, u.username
       FROM female_earning_transactions t JOIN users u ON u.id = t.user_id
       ${where}
       ORDER BY t.created_at DESC LIMIT 200`,
      params
    );
    res.json({
      transactions: rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        displayName: row.display_name,
        username: row.username,
        kind: row.kind,
        amount: Number(row.amount),
        availableAfter: Number(row.available_after),
        refType: row.ref_type,
        refId: row.ref_id,
        meta: row.meta,
        createdAt: row.created_at,
      })),
    });
  })
);

router.get(
  '/withdrawals',
  asyncHandler(async (req, res) => {
    const status = text(req.query.status, 20);
    const params: unknown[] = [];
    let where = '';
    if (status && ['pending', 'approved', 'rejected', 'paid'].includes(status)) {
      params.push(status);
      where = 'WHERE w.status = $1';
    }
    const rows = await q(
      `SELECT w.*, u.display_name, u.username, u.avatar_url
       FROM female_withdrawals w JOIN users u ON u.id = w.user_id
       ${where}
       ORDER BY (w.status = 'pending') DESC, (w.status = 'approved') DESC, w.created_at DESC
       LIMIT 200`,
      params
    );
    res.json({
      withdrawals: rows.map((row) => ({
        ...serializeWithdrawal(row),
        userId: row.user_id,
        displayName: row.display_name,
        username: row.username,
        avatarUrl: row.avatar_url,
      })),
    });
  })
);

router.post(
  '/withdrawals/:id/review',
  requireRole(...MONEY_ROLES),
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const action = text(req.body?.action, 20);
    if (!['approve', 'reject', 'paid'].includes(action)) {
      throw new HttpError(400, 'إجراء غير معروف', 'invalid_action');
    }
    const row = await reviewWithdrawal({
      id: req.params.id,
      action: action as 'approve' | 'reject' | 'paid',
      adminId: admin.id,
      adminName: admin.username,
      note: text(req.body?.note, 500),
      transferRef: text(req.body?.transferRef, 120),
    });
    const title =
      action === 'approve'
        ? 'تمت الموافقة على طلب السحب'
        : action === 'reject'
          ? 'تم رفض طلب السحب'
          : 'تم تنفيذ الدفع ✓';
    await notify(row.user_id, 'earnings_withdrawal', title, `طلب ${Number(row.usd_amount)}$ — ${title}`, {
      withdrawalId: row.id,
      status: row.status,
    });
    res.json({ withdrawal: serializeWithdrawal(row) });
  })
);

router.patch(
  '/settings',
  requireRole('superadmin'),
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const current = await getEarningsSettings();
    const body = req.body ?? {};
    const next = {
      enabled: body.enabled === undefined ? current.enabled : Boolean(body.enabled),
      messageReward: Math.trunc(money(body.messageReward, current.messageReward, 0, 1_000_000)),
      giftReward: Math.trunc(money(body.giftReward, current.giftReward, 0, 1_000_000)),
      giftDiamondStep: Math.trunc(money(body.giftDiamondStep, current.giftDiamondStep, 1, 10_000_000)),
      dailyMessageLimit: Math.trunc(money(body.dailyMessageLimit, current.dailyMessageLimit, 0, 100_000)),
      diamondsPerUsd: money(body.diamondsPerUsd, current.diamondsPerUsd, 1, 100_000_000),
      minWithdrawalUsd: money(body.minWithdrawalUsd, current.minWithdrawalUsd, 1, 100_000),
      maxWithdrawalUsd: money(body.maxWithdrawalUsd, current.maxWithdrawalUsd, 1, 100),
      videoRetentionDays: Math.trunc(money(body.videoRetentionDays, current.videoRetentionDays, 1, 3650)),
    };
    if (next.minWithdrawalUsd > next.maxWithdrawalUsd) {
      throw new HttpError(400, 'الحد الأدنى أكبر من الحد الأعلى', 'invalid_limits');
    }
    const row = await one<Record<string, unknown>>(
      `UPDATE female_earning_settings SET
         enabled = $1, message_reward = $2, gift_reward = $3, gift_diamond_step = $4,
         daily_message_limit = $5, diamonds_per_usd = $6, min_withdrawal_usd = $7,
         max_withdrawal_usd = $8, video_retention_days = $9, updated_at = now()
       WHERE id = 1 RETURNING *`,
      [
        next.enabled,
        next.messageReward,
        next.giftReward,
        next.giftDiamondStep,
        next.dailyMessageLimit,
        next.diamondsPerUsd,
        next.minWithdrawalUsd,
        next.maxWithdrawalUsd,
        next.videoRetentionDays,
      ]
    );
    await writeAudit(admin.username, 'settings_updated', null, next);
    res.json({
      settings: {
        enabled: Boolean(row?.enabled),
        messageReward: Number(row?.message_reward || 0),
        giftReward: Number(row?.gift_reward || 0),
        giftDiamondStep: Number(row?.gift_diamond_step || 0),
        dailyMessageLimit: Number(row?.daily_message_limit || 0),
        diamondsPerUsd: Number(row?.diamonds_per_usd || 0),
        minWithdrawalUsd: Number(row?.min_withdrawal_usd || 0),
        maxWithdrawalUsd: Number(row?.max_withdrawal_usd || 0),
        videoRetentionDays: Number(row?.video_retention_days || 0),
      },
    });
  })
);

export default router;
