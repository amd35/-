import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import {
  listYouTubeLibrary,
  parseVideoId,
  recordYouTubeWatch,
  removeYouTubeVideo,
  setYouTubeFavorite,
} from '../youtube';
import { asyncHandler, HttpError } from '../utils';

const router = Router();

/** The signed-in member's own history and favourites. */
router.get(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(await listYouTubeLibrary(reqUser(req).id));
  })
);

/** Records a video the member started watching (refused when YouTube reports it gone). */
router.post(
  '/watch',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const videoId = parseVideoId(req.body?.videoId);
    if (!videoId) throw new HttpError(400, 'invalid_video', 'invalid_video');
    const outcome = await recordYouTubeWatch(reqUser(req).id, videoId);
    res.status(outcome.entry ? 201 : 200).json(outcome);
  })
);

/** Adds or removes one video from the member's favourites. */
router.post(
  '/:videoId/favorite',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const videoId = parseVideoId(req.params.videoId);
    if (!videoId) throw new HttpError(400, 'invalid_video', 'invalid_video');
    const entry = await setYouTubeFavorite(reqUser(req).id, videoId, req.body?.favorite !== false);
    res.json({ entry });
  })
);

/** Deletes one video from the member's history (and favourites). */
router.delete(
  '/:videoId',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const videoId = parseVideoId(req.params.videoId);
    if (!videoId) throw new HttpError(400, 'invalid_video', 'invalid_video');
    const removed = await removeYouTubeVideo(reqUser(req).id, videoId);
    res.json({ removed });
  })
);

export default router;
