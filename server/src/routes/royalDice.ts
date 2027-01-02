import { Router } from 'express';
import { asyncHandler } from '../utils';
import { publicRoyalDice } from '../royalDice';

/**
 * The published ROYAL DICE payload — what every client draws the dice with.
 * No auth: it carries no account data, only the design the admin published.
 * The short `max-age` lets a phone reuse it while a publish still reaches
 * everyone within half a minute (the in-process cache matches that window).
 */
const router = Router();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.set('Cache-Control', 'public, max-age=30');
    res.json(await publicRoyalDice());
  })
);

export default router;
