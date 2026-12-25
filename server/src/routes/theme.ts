import { Router } from 'express';
import { readTheme } from '../theme';
import { asyncHandler } from '../utils';

const router = Router();

/**
 * The live app palette for every client, including the signed-out welcome and
 * login screens, so it stays public. The admin panel writes it through
 * /api/admin/theme; regular users can only read.
 */
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ colors: await readTheme() });
  })
);

export default router;
