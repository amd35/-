import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import { asyncHandler, HttpError, isUuid } from '../utils';
import { ludoViewerCount } from '../wsHandlers';
import { joinLudoQueue, leaveLudoQueue, ludoQueueCounts, ludoQueueStatus } from '../ludoMatchmaking';
import {
  addLudoBots,
  buyLudoCosmetic,
  createLudoRoom,
  equipLudoCosmetic,
  joinLudoByCode,
  joinLudoRoom,
  leaveLudoMatch,
  ludoLobby,
  ludoMatchDetail,
  moveLudoPiece,
  postLudoMessage,
  quickBotMatch,
  quickLudoMatch,
  rerollLudoDice,
  rollLudoDice,
  sixOutReroll,
} from '../ludo';

const router = Router();

router.use(requireAuth());

function uuidParam(raw: unknown): string {
  const id = String(raw || '');
  if (!isUuid(id)) throw new HttpError(404, 'المباراة غير موجودة', 'match_not_found');
  return id;
}

/** Lobby: settings, wallet, stats, open rooms, shop, leaderboard and my live match. */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const [lobby, waiting] = await Promise.all([ludoLobby(reqUser(req).id), ludoQueueCounts()]);
    // Real members searching right now, so the size buttons show live numbers.
    res.json({ ...lobby, matchmaking: { waiting, total: Object.values(waiting).reduce((sum, n) => sum + n, 0) } });
  })
);

/** Matchmaking: takes a place in the queue for the chosen table size. */
router.post(
  '/queue',
  asyncHandler(async (req, res) => {
    res.json(await joinLudoQueue(reqUser(req).id, { maxPlayers: req.body?.maxPlayers, fee: req.body?.fee }));
  })
);

/** Matchmaking status; the poll is also the heartbeat that keeps the seat alive. */
router.get(
  '/queue',
  asyncHandler(async (req, res) => {
    res.json(await ludoQueueStatus(reqUser(req).id));
  })
);

router.delete(
  '/queue',
  asyncHandler(async (req, res) => {
    res.json(await leaveLudoQueue(reqUser(req).id));
  })
);

/** Quick match with the requested table size (2, 3 or 4 players). */
router.post(
  '/quick',
  asyncHandler(async (req, res) => {
    res.json(
      await quickLudoMatch(reqUser(req).id, {
        maxPlayers: req.body?.maxPlayers,
        fee: req.body?.fee,
      })
    );
  })
);

/** Practice table against the computer player (always free). */
router.post(
  '/bot',
  asyncHandler(async (req, res) => {
    res.json(await quickBotMatch(reqUser(req).id, { maxPlayers: req.body?.maxPlayers }));
  })
);

router.post(
  '/rooms',
  asyncHandler(async (req, res) => {
    res.json(
      await createLudoRoom(reqUser(req).id, {
        mode: req.body?.mode,
        maxPlayers: req.body?.maxPlayers,
        fee: req.body?.fee,
      })
    );
  })
);

router.post(
  '/rooms/join',
  asyncHandler(async (req, res) => {
    res.json(await joinLudoByCode(reqUser(req).id, String(req.body?.code || '')));
  })
);

router.post(
  '/rooms/:id/join',
  asyncHandler(async (req, res) => {
    res.json(await joinLudoRoom(reqUser(req).id, uuidParam(req.params.id)));
  })
);

router.get(
  '/matches/:id',
  asyncHandler(async (req, res) => {
    const id = uuidParam(req.params.id);
    const detail = await ludoMatchDetail(id, reqUser(req).id);
    // Live viewers come from the socket layer, so the header counter is right on first paint.
    res.json({ ...detail, watchers: ludoViewerCount(id) });
  })
);

/** Seats the computer player in the free seats of a waiting table. */
router.post(
  '/matches/:id/bot',
  asyncHandler(async (req, res) => {
    res.json(await addLudoBots(reqUser(req).id, uuidParam(req.params.id)));
  })
);

router.post(
  '/matches/:id/roll',
  asyncHandler(async (req, res) => {
    res.json(await rollLudoDice(reqUser(req).id, uuidParam(req.params.id)));
  })
);

/** Paid re-roll (the admin's diamond price) of the dice that is already on the table. */
router.post(
  '/matches/:id/reroll',
  asyncHandler(async (req, res) => {
    res.json(await rerollLudoDice(reqUser(req).id, uuidParam(req.params.id)));
  })
);

/** «ثلاث ستات»: the paid re-roll inside the 10-second window, once per window. */
router.post(
  '/matches/:id/six-out-reroll',
  asyncHandler(async (req, res) => {
    res.json(await sixOutReroll(reqUser(req).id, uuidParam(req.params.id)));
  })
);

router.post(
  '/matches/:id/move',
  asyncHandler(async (req, res) => {
    const piece = Math.trunc(Number(req.body?.piece));
    if (!Number.isInteger(piece) || piece < 0 || piece > 3) {
      throw new HttpError(400, 'حجر غير صحيح', 'invalid_piece');
    }
    res.json(await moveLudoPiece(reqUser(req).id, uuidParam(req.params.id), piece));
  })
);

router.post(
  '/matches/:id/leave',
  asyncHandler(async (req, res) => {
    res.json(await leaveLudoMatch(reqUser(req).id, uuidParam(req.params.id)));
  })
);

router.post(
  '/matches/:id/messages',
  asyncHandler(async (req, res) => {
    const kind = req.body?.kind === 'emoji' ? 'emoji' : 'text';
    res.json(await postLudoMessage(reqUser(req).id, uuidParam(req.params.id), kind, String(req.body?.body || '')));
  })
);

/** Cosmetic shop: paid with diamonds through the normal wallet ledger. */
router.post(
  '/shop/:id/buy',
  asyncHandler(async (req, res) => {
    res.json(await buyLudoCosmetic(reqUser(req).id, uuidParam(req.params.id)));
  })
);

router.post(
  '/shop/:id/equip',
  asyncHandler(async (req, res) => {
    res.json(await equipLudoCosmetic(reqUser(req).id, uuidParam(req.params.id)));
  })
);

export default router;
