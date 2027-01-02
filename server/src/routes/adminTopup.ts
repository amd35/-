import { Router } from 'express';
import { reqAdmin, requireAdmin } from '../auth';
import { asyncHandler, intParam } from '../utils';
import {
  adminTopupOverview,
  releaseTopup,
  suspendTopup,
  updateTopupSettings,
} from '../topup';
import { adminRatings, adminReports, resolveReport, setAgentListed, setAgentVerified } from '../topupAgents';
import { allPurchases, approvePurchase, rejectPurchase } from '../topupStock';

/**
 * ICE TOPUP administration (`/api/admin/topup`).
 *
 * Mounted on its own prefix **before** the main admin router, exactly like
 * `/api/admin/push`, so `requireAdmin()` never intercepts `/api/admin/login`.
 *
 * The administration sets the price of 1,000 diamonds, the allowed range and the
 * celebration levels, verifies an agency (the blue badge) and hides it from the
 * public list, reviews the agencies' stock purchases (nothing is added before this
 * approval), watches every agency's volume, freezes a suspicious request so no
 * agency can ship it, and reviews ratings and reports.
 */
const router = Router();
router.use(requireAdmin());

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const limit = intParam(req.query.limit, 80, 1, 300);
    const [overview, purchases, ratings, reports] = await Promise.all([
      adminTopupOverview(limit),
      allPurchases(limit),
      adminRatings(60),
      adminReports(60),
    ]);
    res.json({ ...overview, purchases, ratings, reports });
  })
);

router.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    const settings = await updateTopupSettings(req.body ?? {});
    res.json({ settings });
  })
);

/* --------------------------------------------------------------- agencies --- */

/** التوثيق الأزرق: the only writer of `agents.verified`. */
router.post(
  '/agents/:id/verify',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const agent = await setAgentVerified({
      agentId: String(req.params.id),
      verified: Boolean(req.body?.verified),
      actor: admin?.username ?? 'admin',
    });
    res.json({ agent });
  })
);

/** إخفاء/إظهار الوكيل في القائمة العامة — the row itself is never deleted. */
router.post(
  '/agents/:id/listed',
  asyncHandler(async (req, res) => {
    res.json(await setAgentListed(String(req.params.id), Boolean(req.body?.listed)));
  })
);

/* -------------------------------------------------------------- purchases --- */

router.post(
  '/purchases/:id/approve',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const result = await approvePurchase({
      purchaseId: String(req.params.id),
      actor: admin?.username ?? 'admin',
      note: req.body?.note ? String(req.body.note).slice(0, 300) : null,
    });
    res.json(result);
  })
);

router.post(
  '/purchases/:id/reject',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const result = await rejectPurchase({
      purchaseId: String(req.params.id),
      actor: admin?.username ?? 'admin',
      note: req.body?.note ? String(req.body.note).slice(0, 300) : null,
    });
    res.json(result);
  })
);

/* ------------------------------------------------------- requests & flags --- */

router.post(
  '/requests/:id/suspend',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const result = await suspendTopup({
      requestId: String(req.params.id),
      actorId: admin?.id ?? null,
      note: req.body?.note ? String(req.body.note).slice(0, 300) : null,
    });
    res.json(result);
  })
);

router.post(
  '/requests/:id/release',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const result = await releaseTopup({
      requestId: String(req.params.id),
      actorId: admin?.id ?? null,
      note: req.body?.note ? String(req.body.note).slice(0, 300) : null,
    });
    res.json(result);
  })
);

router.post(
  '/reports/:id/resolve',
  asyncHandler(async (req, res) => {
    res.json(
      await resolveReport({
        reportId: String(req.params.id),
        status: req.body?.status === 'dismissed' ? 'dismissed' : 'resolved',
        note: req.body?.note ? String(req.body.note).slice(0, 300) : null,
      })
    );
  })
);

export default router;
