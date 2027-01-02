import { Router } from 'express';
import { requireAuth, reqUser } from '../auth';
import {
  royalHall,
  royalPalace,
  royalPalaceDetail,
  royalState,
  requestRoyalId,
} from '../royalLevels';
import { equipRoyalItem } from '../royalRewards';
import { royalTierView } from '../royalTiers';
import { asyncHandler } from '../utils';

const router = Router();

/** The caller's royal level, progress, privileges, rewards, vault and history. */
router.get(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(await royalState(reqUser(req).id));
  })
);

/** «مستوى الرويال»: the five original crown tiers and the caller's own tier. */
router.get(
  '/tiers',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await royalTierView(reqUser(req).id));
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

/** The royal palace page of one emperor (level 50 only, real ledger totals). */
router.get(
  '/palace/:id',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(await royalPalaceDetail(req.params.id));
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

/** Wear or take off one vault item the member already owns. */
router.post(
  '/vault/:itemId/equip',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const vault = await equipRoyalItem(reqUser(req).id, req.params.itemId, body.equipped !== false);
    res.json({ vault });
  })
);

export default router;
