import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import {
  acceptInviteByCode,
  createFriendInvite,
  ensureInviteCodes,
  friendInviteOverview,
  FRIEND_INVITE_REWARD,
} from '../friendInvites';
import { appBaseUrl } from '../mail';
import { asyncHandler } from '../utils';

const router = Router();

/** The shared link a friend opens; `ref` is the code the signup already sends back. */
function inviteLink(code: string, origin: string): string {
  const base = appBaseUrl(origin);
  return `${base}/?ref=${code}`;
}

/** Creates one personal invitation (its own unique link) for the signed-in member. */
router.post(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req);
    const invite = await createFriendInvite(me.id, req.body?.note);
    res.status(201).json({
      invite: {
        id: invite.id,
        code: invite.code,
        note: invite.note,
        status: 'pending',
        reward: 0,
        createdAt: invite.created_at,
        acceptedAt: null,
        invitee: null,
        link: inviteLink(invite.code, req.get('origin') || ''),
      },
      reward: FRIEND_INVITE_REWARD,
    });
  })
);

/**
 * «الصق كود الدعوة» — the signed-in member claims a friend's code from inside the
 * app. The inviter is paid once, exactly as on the signup path.
 */
router.post(
  '/accept',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req);
    res.json(await acceptInviteByCode(me.id, req.body?.code));
  })
);

/** Every invitation the caller sent, who joined each one and the diamonds it paid. */
router.get(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req);
    const origin = req.get('origin') || '';
    // Every member has a few ready codes, so the sheet always shows something to copy.
    await ensureInviteCodes(me.id);
    const overview = await friendInviteOverview(me.id);
    res.json({
      ...overview,
      invites: overview.invites.map((invite) => ({
        ...invite,
        link: inviteLink(invite.code, origin),
      })),
    });
  })
);

export default router;
