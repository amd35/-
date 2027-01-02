import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import { one } from '../db';
import { asyncHandler, HttpError, intParam } from '../utils';
import { requireAgent } from '../agents';
import { imageUpload } from './uploads';
import {
  agentTopupPanel,
  autoTopupStatus,
  cancelTopup,
  confirmTopup,
  createTopup,
  attachProof,
  myTopups,
  quote,
  rejectTopup,
  shipTopup,
  topupDesk,
  topupSettings,
  parseDiamonds,
} from '../topup';
import {
  agentRatings,
  publicAgent,
  publicAgents,
  rateTopup,
  reportAgent,
  updateAgentProfile,
} from '../topupAgents';
import {
  agentStockPanel,
  attachPurchaseProof,
  createPurchase,
  stockOf,
} from '../topupStock';

/**
 * ICE TOPUP routes (`/api/topup`).
 *
 * Member side: the directory of approved agencies, the desk (limits, live price,
 * own account ID), a server price quote, creating a request, the payment proof,
 * cancelling, the history, a rating after a completed top-up and a report.
 * Agency side: its own queue, confirming the payment, shipping from its stock, its
 * private stock/purchases/invoices and its contact settings.
 *
 * Every amount and every price is computed on the server; no route here lets an
 * agency write a member's balance outside the approved request flow.
 */
const router = Router();

/* ------------------------------------------------------------- directory --- */

/** «الوكلاء المعتمدون من يلا فون» — public to every signed-in member. */
router.get(
  '/agents',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const agents = await publicAgents({
      q: String(req.query.q || ''),
      onlyAvailable: req.query.available === '1',
      onlyVerified: req.query.verified === '1',
      sort: String(req.query.sort || 'rating') as 'rating' | 'name' | 'recent',
    });
    res.json({ agents });
  })
);

router.get(
  '/agents/:id/ratings',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json({ ratings: await agentRatings(String(req.params.id), intParam(req.query.limit, 20, 1, 100)) });
  })
);

router.get(
  '/agents/:id',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json({ agent: await publicAgent(String(req.params.id)) });
  })
);

router.post(
  '/agents/:id/report',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    res.status(201).json(
      await reportAgent({
        userId: me,
        agentId: String(req.params.id),
        requestId: req.body?.requestId ? String(req.body.requestId) : null,
        reason: String(req.body?.reason || ''),
      })
    );
  })
);

/* ------------------------------------------------------------------ desk --- */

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
        WHERE user_id = $1 AND status IN ('pending','reviewing','confirmed') LIMIT 1`,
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

/** A rating is allowed only on the member's own completed top-up, once. */
router.post(
  '/requests/:id/rating',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    res.status(201).json(
      await rateTopup({
        userId: me,
        requestId: String(req.params.id),
        stars: req.body?.stars,
        comment: req.body?.comment,
      })
    );
  })
);

/** Automated top-up: only when a real provider is configured on the server. */
router.post(
  '/auto',
  requireAuth(),
  asyncHandler(async (_req, res) => {
    const auto = autoTopupStatus();
    if (!auto.available) {
      throw new HttpError(503, 'الشحن الآلي غير مفعّل — استخدم وكيل الشحن الرسمي', 'auto_unavailable');
    }
    throw new HttpError(
      501,
      'تكامل الشحن الآلي بانتظار اعتماد المزوّد — استخدم وكيل الشحن حالياً',
      'auto_not_wired'
    );
  })
);

/* ---------------------------------------------------------------- agency --- */

router.get(
  '/agent',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const panel = await agentTopupPanel(me);
    res.json({ ...panel, profile: await publicAgent(me) });
  })
);

router.get(
  '/agent/stock',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const panel = await agentStockPanel(me);
    const settings = await topupSettings();
    res.json({
      ...panel,
      pricePer1000Iqd: settings.pricePer1000Iqd,
      minDiamonds: settings.minDiamonds,
      maxDiamonds: settings.maxDiamonds,
    });
  })
);

router.post(
  '/agent/purchases',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const settings = await topupSettings();
    const diamonds = parseDiamonds(req.body?.diamonds, settings);
    const amountIqd = Math.max(1, Math.round((diamonds * settings.pricePer1000Iqd) / 1000));
    const created = await createPurchase({
      agentId: me,
      diamonds,
      amountIqd,
      pricePer1000Iqd: settings.pricePer1000Iqd,
      method: req.body?.method ? String(req.body.method).slice(0, 40) : null,
      note: req.body?.note ? String(req.body.note).slice(0, 300) : null,
    });
    res.status(201).json({ purchase: created });
  })
);

router.post(
  '/agent/purchases/:id/proof',
  requireAuth(),
  imageUpload.single('file'),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    if (!req.file) throw new HttpError(400, 'أرفق صورة إثبات الدفع', 'missing_file');
    await attachPurchaseProof({
      agentId: me,
      purchaseId: String(req.params.id),
      url: `/uploads/${req.file.filename}`,
    });
    res.status(201).json({ url: `/uploads/${req.file.filename}` });
  })
);

router.patch(
  '/agent/profile',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    res.json({ profile: await updateAgentProfile(me, req.body ?? {}) });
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

/** «تم تأكيد استلام المبلغ» — no money moves, it unlocks shipping. */
router.post(
  '/agent/requests/:id/confirm',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    res.json(
      await confirmTopup({
        agentId: me,
        requestId: String(req.params.id),
        agentNote: req.body?.agentNote ? String(req.body.agentNote).slice(0, 300) : null,
      })
    );
  })
);

/** «تنفيذ الشحن» — the only path that moves diamonds out of the stock. */
router.post(
  '/agent/requests/:id/ship',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    res.json(
      await shipTopup({
        agentId: me,
        requestId: String(req.params.id),
        agentNote: req.body?.agentNote ? String(req.body.agentNote).slice(0, 300) : null,
      })
    );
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

/** The agency's own stock balance, for the panel header. */
router.get(
  '/agent/balance',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    await requireAgent(me);
    res.json(await stockOf(me));
  })
);

export default router;
