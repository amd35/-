import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { one, q } from '../db';
import { reqUser, requireAuth } from '../auth';
import { notify } from '../notify';
import {
  VERIFICATION_VIDEO_DIR,
  createWithdrawalRequest,
  getEarningsSettings,
  getEarningsWallet,
  getVerification,
  isVerifiedFemale,
  serializeWithdrawal,
  submitVerification,
  verificationVideoPath,
} from '../femaleEarnings';
import { HttpError, asyncHandler } from '../utils';

/**
 * «أرباح الإناث الموثّقات» — the member's own side: verification, the earnings
 * wallet, the reward history and USD withdrawal requests. Every amount here is
 * read from the server's own ledger; the client never sends a balance.
 */

const router = Router();
router.use(requireAuth());

const VIDEO_EXT = new Set(['.mp4', '.webm', '.mov', '.m4v', '.3gp']);

const videoStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, VERIFICATION_VIDEO_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().slice(0, 6);
    cb(null, `verif-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${VIDEO_EXT.has(ext) ? ext : '.webm'}`);
  },
});

const videoUpload = multer({
  storage: videoStorage,
  limits: { fileSize: 40 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const type = String(file.mimetype || '');
    if (!VIDEO_EXT.has(ext) && !type.startsWith('video/')) {
      cb(new HttpError(400, 'أرسل مقطع فيديو صالحاً', 'invalid_video'));
      return;
    }
    cb(null, true);
  },
});

function verificationPayload(row: Awaited<ReturnType<typeof getVerification>>) {
  return {
    status: row?.status ?? 'none',
    ageConfirmed: Boolean(row?.age_confirmed),
    submittedAt: row?.submitted_at ?? null,
    reviewedAt: row?.reviewed_at ?? null,
    adminNote: row?.admin_note ?? '',
    hasVideo: Boolean(row?.video_path),
    retentionUntil: row?.retention_until ?? null,
  };
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const [verification, wallet, settings, verified, transactions, withdrawals, meRow] = await Promise.all([
      getVerification(me),
      getEarningsWallet(me),
      getEarningsSettings(),
      isVerifiedFemale(me),
      q(
        `SELECT id, kind, amount, available_after, ref_type, ref_id, meta, created_at
         FROM female_earning_transactions WHERE user_id = $1
         ORDER BY created_at DESC LIMIT 60`,
        [me]
      ),
      q('SELECT * FROM female_withdrawals WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30', [me]),
      one<{ gender: string | null }>('SELECT gender FROM users WHERE id = $1', [me]),
    ]);

    res.json({
      gender: meRow?.gender ?? null,
      verified,
      verification: verificationPayload(verification),
      wallet,
      settings: {
        enabled: settings.enabled,
        messageReward: settings.messageReward,
        giftReward: settings.giftReward,
        giftDiamondStep: settings.giftDiamondStep,
        dailyMessageLimit: settings.dailyMessageLimit,
        diamondsPerUsd: settings.diamondsPerUsd,
        minWithdrawalUsd: settings.minWithdrawalUsd,
        maxWithdrawalUsd: settings.maxWithdrawalUsd,
      },
      transactions: transactions.map((row) => ({
        id: row.id,
        kind: row.kind,
        amount: Number(row.amount),
        availableAfter: Number(row.available_after),
        refType: row.ref_type,
        refId: row.ref_id,
        meta: row.meta,
        createdAt: row.created_at,
      })),
      withdrawals: withdrawals.map(serializeWithdrawal),
    });
  })
);

router.post(
  '/verification',
  videoUpload.single('video'),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const file = req.file;
    if (!file) throw new HttpError(400, 'سجّل فيديو التحقق أولاً', 'missing_video');
    try {
      const row = await submitVerification({
        userId: me,
        ageConfirmed: req.body?.ageConfirmed === true || req.body?.ageConfirmed === 'true',
        fullName: String(req.body?.fullName ?? ''),
        note: String(req.body?.note ?? ''),
        videoFile: file.filename,
        videoMime: file.mimetype || 'video/webm',
      });
      res.status(201).json({ verification: verificationPayload(row) });
    } catch (error) {
      // A refused submission must not leave an orphan video on disk.
      try {
        fs.unlinkSync(file.path);
      } catch {
        /* already removed */
      }
      throw error;
    }
  })
);

/** The owner can review their own submitted clip; nobody else can reach it. */
router.get(
  '/verification/video',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const row = await getVerification(me);
    if (!row?.video_path) throw new HttpError(404, 'لا يوجد فيديو محفوظ', 'video_not_found');
    const file = verificationVideoPath(row.video_path);
    if (!fs.existsSync(file)) throw new HttpError(404, 'لا يوجد فيديو محفوظ', 'video_not_found');
    res.setHeader('Content-Type', row.video_mime || 'video/webm');
    res.setHeader('Cache-Control', 'private, no-store');
    fs.createReadStream(file).pipe(res);
  })
);

router.post(
  '/withdrawals',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const row = await createWithdrawalRequest(me, {
      usd: Number(req.body?.usd),
      method: String(req.body?.method ?? ''),
      details: String(req.body?.details ?? ''),
    });
    await notify(
      me,
      'earnings_withdrawal',
      'تم إرسال طلب السحب',
      `طلبك بمبلغ ${Number(row.usd_amount)}$ قيد المراجعة الإدارية`,
      { withdrawalId: row.id }
    );
    res.status(201).json({ withdrawal: serializeWithdrawal(row) });
  })
);

export default router;
