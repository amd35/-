import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import {
  createFriendInvite,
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

/** Every invitation the caller sent, who joined each one and the diamonds it paid. */
router.get(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req);
    const origin = req.get('origin') || '';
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
