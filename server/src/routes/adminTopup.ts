import { Router } from 'express';
import { reqAdmin, requireAdmin } from '../auth';
import { asyncHandler, intParam } from '../utils';
import {
  adminTopupOverview,
  releaseTopup,
  suspendTopup,
  updateTopupSettings,
} from '../topup';

/**
 * ICE TOPUP administration (`/api/admin/topup`).
 *
 * Mounted on its own prefix **before** the main admin router, exactly like
 * `/api/admin/push`, so `requireAdmin()` never intercepts `/api/admin/login`.
 *
 * The administration sets the price of 1,000 diamonds, the allowed range and the
 * agency share, watches every agency's volume, and can freeze a suspicious request
 * so no agency can approve it.
 */
const router = Router();
router.use(requireAdmin());

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await adminTopupOverview(intParam(req.query.limit, 80, 1, 300)));
  })
);

router.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    const settings = await updateTopupSettings(req.body ?? {});
    res.json({ settings });
  })
);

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

export default router;
