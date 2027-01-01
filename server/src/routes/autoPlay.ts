import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import { autoPlayEnabled, isAutoPlayGame, setAutoPlay } from '../smartAuto';
import { asyncHandler } from '../utils';

const router = Router();
router.use(requireAuth());

/** هل الروبوت يلعب الآن عني في هذه المباراة؟ */
router.get(
  '/:game/:matchId',
  asyncHandler(async (req, res) => {
    const game = String(req.params.game);
    const enabled = isAutoPlayGame(game)
      ? await autoPlayEnabled(game, String(req.params.matchId), reqUser(req).id)
      : false;
    res.json({ enabled });
  })
);

/** تشغيل/إيقاف «اللعب الآلي الذكي» لجلستي في هذه المباراة. */
router.post(
  '/:game/:matchId',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as { enabled?: unknown };
    res.json(await setAutoPlay(reqUser(req).id, String(req.params.game), req.params.matchId, body.enabled));
  })
);

export default router;
