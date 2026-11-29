import { Router } from 'express';
import { requireAuth, reqUser } from '../auth';
import { royalHall, royalPalace, royalState, requestRoyalId } from '../royalLevels';
import { asyncHandler } from '../utils';

const router = Router();

/** The caller's royal level, progress, privileges and promotion history. */
router.get(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(await royalState(reqUser(req).id));
  })
);

/** Hall of fame (top 50) and the royal palace (level 50 holders). */
router.get(
  '/hall',
  requireAuth(),
  asyncHandler(async (_req, res) => {
    const [top, palace] = await Promise.all([royalHall(50), royalPalace()]);
    res.json({ top, palace });
  })
);

/** Level 50 only: ask the general admin for a permanent 4-digit royal ID. */
router.post(
  '/id-request',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = await requestRoyalId(
      reqUser(req).id,
      String(body.royalId ?? ''),
      body.note ? String(body.note).slice(0, 300) : null
    );
    res.status(201).json(result);
  })
);

export default router;
