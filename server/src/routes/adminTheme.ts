import { Router } from 'express';
import { requireAdmin } from '../auth';
import { THEME_DEFAULTS, THEME_TOKENS, readTheme, resetTheme, updateTheme } from '../theme';
import { asyncHandler } from '../utils';

const router = Router();
router.use(requireAdmin());

/** The colour board: every editable token with its current value. */
router.get(
  '/theme',
  asyncHandler(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ tokens: THEME_TOKENS, colors: await readTheme(), defaults: THEME_DEFAULTS });
  })
);

router.put(
  '/theme',
  asyncHandler(async (req, res) => {
    res.json({ colors: await updateTheme(req.body?.colors) });
  })
);

router.post(
  '/theme/reset',
  asyncHandler(async (_req, res) => {
    res.json({ colors: await resetTheme() });
  })
);

export default router;
