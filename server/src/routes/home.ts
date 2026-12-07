import { Router } from 'express';
import { requireAuth } from '../auth';
import { homeLayout, listHomeBanners } from '../homeBanners';
import { asyncHandler } from '../utils';

const router = Router();

/**
 * Everything the home screen reads that the administration controls: the banner
 * rail and which sections are visible. Both come from the database, so an admin
 * change shows up on the next load without an app update.
 */
router.get(
  '/',
  requireAuth(),
  asyncHandler(async (_req, res) => {
    const [banners, layout] = await Promise.all([listHomeBanners(true), homeLayout()]);
    res.json({ banners, layout });
  })
);

export default router;
