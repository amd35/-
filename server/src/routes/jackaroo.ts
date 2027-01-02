import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import { asyncHandler, HttpError, isUuid } from '../utils';
import {
  createJackarooRoom,
  jackarooLobby,
  jackarooMatchDetail,
  joinJackarooByCode,
  joinJackarooRoom,
  leaveJackarooMatch,
  moveJackarooMarble,
  passJackarooTurn,
  playJackarooCard,
  quickJackarooMatch,
} from '../jackaroo';

const router = Router();

router.use(requireAuth());

function uuidParam(raw: unknown): string {
  const id = String(raw || '');
  if (!isUuid(id)) throw new HttpError(404, 'الغرفة غير موجودة', 'match_not_found');
  return id;
}

/** Lobby: my live table, open rooms, my record and how many members are playing. */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await jackarooLobby(reqUser(req).id));
  })
);

/** Opens a room; `mode: 'private'` also mints a six-digit invite code. */
router.post(
  '/rooms',
  asyncHandler(async (req, res) => {
    res.json(await createJackarooRoom(reqUser(req).id, { mode: req.body?.mode }));
  })
);

router.post(
  '/rooms/join',
  asyncHandler(async (req, res) => {
    res.json(await joinJackarooByCode(reqUser(req).id, String(req.body?.code || '')));
  })
);

router.post(
  '/rooms/:id/join',
  asyncHandler(async (req, res) => {
    res.json(await joinJackarooRoom(reqUser(req).id, uuidParam(req.params.id)));
  })
);

/** Free practice table: three computer players fill the other seats. */
router.post(
  '/bot',
  asyncHandler(async (req, res) => {
    res.json(await quickJackarooMatch(reqUser(req).id));
  })
);

router.get(
  '/matches/:id',
  asyncHandler(async (req, res) => {
    res.json(await jackarooMatchDetail(uuidParam(req.params.id), reqUser(req).id));
  })
);

/** Step one of a turn: choose the card. Answers the marbles it may move. */
router.post(
  '/matches/:id/play',
  asyncHandler(async (req, res) => {
    res.json(await playJackarooCard(reqUser(req).id, uuidParam(req.params.id), String(req.body?.cardId || '')));
  })
);

/** Step two: move the chosen marble (or bring it out of the base). */
router.post(
  '/matches/:id/move',
  asyncHandler(async (req, res) => {
    const marble = Math.trunc(Number(req.body?.marble));
    if (!Number.isInteger(marble) || marble < 0 || marble > 3) {
      throw new HttpError(400, 'قطعة غير صحيحة', 'invalid_marble');
    }
    res.json(await moveJackarooMarble(reqUser(req).id, uuidParam(req.params.id), marble));
  })
);

/** Discard and pass — only allowed when nothing in hand can move. */
router.post(
  '/matches/:id/pass',
  asyncHandler(async (req, res) => {
    res.json(
      await passJackarooTurn(
        reqUser(req).id,
        uuidParam(req.params.id),
        req.body?.cardId ? String(req.body.cardId) : undefined
      )
    );
  })
);

router.post(
  '/matches/:id/leave',
  asyncHandler(async (req, res) => {
    res.json(await leaveJackarooMatch(reqUser(req).id, uuidParam(req.params.id)));
  })
);

export default router;
