import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import { one } from '../db';
import { asyncHandler, HttpError, intParam } from '../utils';
import { requireAgent } from '../agents';
import { imageUpload } from './uploads';
import {
  agentTopupPanel,
  approveTopup,
  attachProof,
  autoTopupStatus,
  cancelTopup,
  createTopup,
  myTopups,
  quote,
  rejectTopup,
  serializeTopup,
  topupDesk,
  topupSettings,
  parseDiamonds,
} from '../topup';

/**
 * ICE TOPUP routes (`/api/topup`).
 *
 * Member side: the desk (limits, live price, agencies, own account ID), a server
 * price quote, creating a request, uploading the payment proof, cancelling it and
 * reading the history.
 * Agency side: the queue, approving (the only path that credits a wallet) and
 * rejecting. Every amount and every price is computed on the server.
 */
const router = Router();

router.get(
  '/desk',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const desk = await topupDesk();
    const user = await one<{ username: string; display_name: string; avatar_url: string | null }>(
      'SELECT username, display_name, avatar_url FROM users WHERE id = $1',
      [me]
    );
    const wallet = await one<{ balance: number | string }>(
      'SELECT balance FROM wallets WHERE user_id = $1',
      [me]
    );
    const active = await one<{ id: string }>(
      `SELECT id FROM topup_requests
        WHERE user_id = $1 AND status IN ('pending','reviewing') LIMIT 1`,
      [me]
    );
    res.json({
      ...desk,
      me: {
        id: me,
        accountId: user?.username ?? null,
        displayName: user?.display_name ?? null,
        avatarUrl: user?.avatar_url ?? null,
        balance: Number(wallet?.balance ?? 0),
      },
      activeRequestId: active?.id ?? null,
    });
  })
);

router.post(
  '/quote',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const settings = await topupSettings();
    const diamonds = parseDiamonds(req.body?.diamonds, settings);
    res.json(quote(settings, diamonds));
  })
);

router.get(
  '/requests',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    res.json({ requests: await myTopups(me, intParam(req.query.limit, 40, 1, 100)) });
  })
);

router.post(
  '/requests',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const created = await createTopup({
      userId: me,
      agentId: String(req.body?.agentId || ''),
      diamonds: req.body?.diamonds,
      note: req.body?.note ? String(req.body.note).slice(0, 300) : null,
      contact: req.body?.contact ? String(req.body.contact).slice(0, 120) : null,
    });
    res.status(201).json({ request: created });
  })
);

router.post(
  '/requests/:id/proof',
  requireAuth(),
  imageUpload.single('file'),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    if (!req.file) throw new HttpError(400, 'أرفق صورة إثبات الدفع', 'missing_file');
    const result = await attachProof({
      userId: me,
      requestId: String(req.params.id),
      url: `/uploads/${req.file.filename}`,
      note: req.body?.note ? String(req.body.note).slice(0, 300) : null,
    });
    res.status(201).json({ ...result, url: `/uploads/${req.file.filename}` });
  })
);

router.post(
  '/requests/:id/cancel',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    res.json(await cancelTopup(me, String(req.params.id)));
  })
);

/** Automated top-up: only when a real provider is configured on the server. */
router.post(
  '/auto',
  requireAuth(),
  asyncHandler(async (_req, res) => {
    const auto = autoTopupStatus();
    if (!auto.available) {
      throw new HttpError(
        503,
        'الشحن الآلي غير مفعّل — استخدم وكيل الشحن الرسمي',
        'auto_unavailable'
      );
    }
    throw new HttpError(
      501,
      'تكامل الشحن الآلي بانتظار اعتماد المزوّد — استخدم وكيل الشحن حالياً',
      'auto_not_wired'
    );
  })
);

/* --------------------------------------------------------------- agency ---- */

router.get(
  '/agent',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    res.json(await agentTopupPanel(me));
  })
);

router.get(
  '/agent/lookup',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    await requireAgent(me);
    const raw = String(req.query.q || '').trim();
    if (!raw) throw new HttpError(400, 'اكتب رقم حساب العضو', 'missing_query');
    const row = await one<{
      id: string;
      username: string;
      display_name: string;
      avatar_url: string | null;
      is_banned: boolean;
      is_bot: boolean;
    }>(
      `SELECT id, username, display_name, avatar_url, is_banned, is_bot
         FROM users WHERE username = $1 OR id::text = $1 LIMIT 1`,
      [raw]
    );
    if (!row || row.is_bot) throw new HttpError(404, 'لا يوجد عضو بهذا الرقم', 'user_not_found');
    const wallet = await one<{ balance: number | string }>(
      'SELECT balance FROM wallets WHERE user_id = $1',
      [row.id]
    );
    res.json({
      user: {
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_url,
        banned: row.is_banned,
        balance: Number(wallet?.balance ?? 0),
        isSelf: row.id === me,
      },
    });
  })
);

router.post(
  '/agent/requests/:id/approve',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const result = await approveTopup({
      agentId: me,
      requestId: String(req.params.id),
      agentNote: req.body?.agentNote ? String(req.body.agentNote).slice(0, 300) : null,
    });
    res.json(result);
  })
);

router.post(
  '/agent/requests/:id/reject',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const result = await rejectTopup({
      agentId: me,
      requestId: String(req.params.id),
      agentNote: req.body?.agentNote ? String(req.body.agentNote).slice(0, 300) : null,
    });
    res.json(result);
  })
);

export { serializeTopup };
export default router;
