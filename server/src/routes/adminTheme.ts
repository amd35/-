import { Router } from 'express';
import { requireAdmin } from '../auth';
import {
  THEME_DEFAULTS,
  THEME_TOKENS,
  applyThemePreset,
  matchThemePreset,
  readTheme,
  resetTheme,
  themePresetsForClient,
  updateTheme,
} from '../theme';
import { asyncHandler } from '../utils';

const router = Router();
router.use(requireAdmin());

/** The colour board: every editable token with its current value, plus the ready templates. */
router.get(
  '/theme',
  asyncHandler(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const colors = await readTheme();
    res.json({
      tokens: THEME_TOKENS,
      colors,
      defaults: THEME_DEFAULTS,
      presets: themePresetsForClient(),
      preset: matchThemePreset(colors),
    });
  })
);

router.put(
  '/theme',
  asyncHandler(async (req, res) => {
    res.json({ colors: await updateTheme(req.body?.colors) });
  })
);

/** «قوالب جاهزة» — one tap paints the whole app with a ready-made palette. */
router.post(
  '/theme/preset/:key',
  asyncHandler(async (req, res) => {
    res.json({ colors: await applyThemePreset(String(req.params.key)) });
  })
);

router.post(
  '/theme/reset',
  asyncHandler(async (_req, res) => {
    res.json({ colors: await resetTheme() });
  })
);

export default router;
