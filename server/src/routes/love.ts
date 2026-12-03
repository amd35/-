import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import {
  acceptLoveRequest,
  answerChallenge,
  claimChallenge,
  closeLoveRequest,
  createLoveRequest,
  endLoveRelationship,
  equipLoveFrame,
  listLoveFrames,
  loveInbox,
  pairState,
} from '../love';
import { HttpError, asyncHandler, isUuid } from '../utils';

const router = Router();
router.use(requireAuth());

function userParam(value: string): string {
  if (!isUuid(value)) throw new HttpError(404, 'User not found', 'user_not_found');
  return value;
}

/** My relationship inbox: active, incoming/outgoing proposals, history, frames. */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await loveInbox(reqUser(req).id));
  })
);

/** The couple's live state with one member (hearts, level, challenge, proposal). */
router.get(
  '/pair/:userId',
  asyncHandler(async (req, res) => {
    res.json(await pairState(reqUser(req).id, userParam(req.params.userId)));
  })
);

router.post(
  '/pair/:userId/answer',
  asyncHandler(async (req, res) => {
    const answer = String(req.body?.answer ?? '');
    res.json({
      challenge: await answerChallenge(reqUser(req).id, userParam(req.params.userId), answer),
    });
  })
);

router.post(
  '/pair/:userId/claim',
  asyncHandler(async (req, res) => {
    res.json(await claimChallenge(reqUser(req).id, userParam(req.params.userId)));
  })
);

/** Send the royal proposal (100 hearts + the price is held from the wallet). */
router.post(
  '/requests',
  asyncHandler(async (req, res) => {
    const userId = String(req.body?.userId ?? '');
    if (!isUuid(userId)) throw new HttpError(400, 'Invalid user', 'invalid_target');
    res.status(201).json(await createLoveRequest(reqUser(req).id, userId));
  })
);

router.post(
  '/requests/:id/accept',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'Request not found', 'request_not_found');
    res.json(await acceptLoveRequest(reqUser(req).id, req.params.id));
  })
);

router.post(
  '/requests/:id/reject',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'Request not found', 'request_not_found');
    res.json(await closeLoveRequest(reqUser(req).id, req.params.id, 'reject'));
  })
);

router.post(
  '/requests/:id/cancel',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'Request not found', 'request_not_found');
    res.json(await closeLoveRequest(reqUser(req).id, req.params.id, 'cancel'));
  })
);

router.post(
  '/relationship/end',
  asyncHandler(async (req, res) => {
    const reason = req.body?.reason ? String(req.body.reason) : null;
    res.json(await endLoveRelationship(reqUser(req).id, reason));
  })
);

router.get(
  '/frames',
  asyncHandler(async (_req, res) => {
    res.json({ frames: await listLoveFrames() });
  })
);

router.post(
  '/frames/:id/equip',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'Frame not found', 'frame_not_found');
    res.json(await equipLoveFrame(reqUser(req).id, req.params.id));
  })
);

export default router;
