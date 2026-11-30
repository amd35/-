import { Router } from 'express';
import { one } from '../db';
import { reqUser, requireAuth } from '../auth';
import { getSettings } from '../settings';
import { asyncHandler, HttpError } from '../utils';
import { cancelSearch, searchRandomCall, searchStatus, waitingCount } from '../randomCalls';

const router = Router();

/** What the random-call screen may offer this member right now. */
router.get(
  '/config',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req);
    const settings = await getSettings();
    const row = await one<{ gender: string | null; level: number; random_calls_allowed: boolean }>(
      'SELECT gender, level, random_calls_allowed FROM users WHERE id = $1',
      [me.id]
    );
    const level = Number(row?.level ?? 1);
    res.json({
      enabled: settings.random_call_enabled,
      voiceEnabled: settings.random_call_voice_enabled,
      videoEnabled: settings.random_call_video_enabled,
      genderFilter: settings.random_call_gender_filter_enabled,
      minLevel: settings.random_call_min_level,
      myLevel: level,
      myGender: row?.gender ?? null,
      allowed:
        settings.random_call_enabled &&
        (row?.random_calls_allowed ?? true) &&
        level >= settings.random_call_min_level,
      waitingNow: waitingCount(),
      status: searchStatus(me.id),
    });
  })
);

router.post(
  '/search',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const outcome = await searchRandomCall(me, req.body?.kind, req.body?.gender);
    res.status(outcome.status === 'matched' ? 201 : 200).json(outcome);
  })
);

router.post(
  '/cancel',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(cancelSearch(reqUser(req).id));
  })
);

router.get(
  '/status',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const status = searchStatus(reqUser(req).id);
    if (!status.searching) {
      // A member who is already talking (a partner found them) is not "expired".
      const active = await one<{ id: string }>(
        `SELECT id FROM calls WHERE (caller_id = $1 OR callee_id = $1)
           AND status IN ('ringing', 'accepted') LIMIT 1`,
        [reqUser(req).id]
      );
      res.json({ ...status, inCall: Boolean(active) });
      return;
    }
    res.json({ ...status, inCall: false });
  })
);

export default router;
