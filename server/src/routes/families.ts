import { Router } from 'express';
import { requireAuth, reqUser } from '../auth';
import {
  createFamily,
  decideRequest,
  familyDetail,
  familyOverview,
  familyRanking,
  kickMember,
  leaveFamily,
  requestJoin,
  sendFamilyMessage,
  setMemberRole,
  transferLeadership,
  updateFamily,
  type FamilyRole,
} from '../families';
import { asyncHandler } from '../utils';

const router = Router();
router.use(requireAuth());

/** My family, the families board and my pending request count. */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await familyOverview(reqUser(req).id));
  })
);

/** The families ranking (activity or size). */
router.get(
  '/ranking',
  asyncHandler(async (req, res) => {
    res.json({ families: await familyRanking(req.query.sort === 'members' ? 'members' : 'points') });
  })
);

/** Create a family with the caller as its leader. */
router.post(
  '/',
  asyncHandler(async (req, res) => {
    res.status(201).json(
      await createFamily(reqUser(req).id, {
        name: String(req.body?.name || ''),
        description: String(req.body?.description || ''),
        avatarUrl: req.body?.avatarUrl ? String(req.body.avatarUrl) : null,
      })
    );
  })
);

/** One family page: members, requests and chat. */
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    res.json(await familyDetail(req.params.id, reqUser(req).id));
  })
);

/** Send a join request. */
router.post(
  '/:id/join',
  asyncHandler(async (req, res) => {
    res.json(await requestJoin(reqUser(req).id, req.params.id));
  })
);

/** Accept or reject one pending request (staff only). */
router.post(
  '/requests/:requestId/:decision',
  asyncHandler(async (req, res) => {
    const accept = req.params.decision === 'accept';
    res.json(await decideRequest(reqUser(req).id, req.params.requestId, accept));
  })
);

/** Leave the family (the leader transfers first). */
router.post(
  '/:id/leave',
  asyncHandler(async (req, res) => {
    res.json(await leaveFamily(reqUser(req).id));
  })
);

/** Change one member's role. */
router.post(
  '/:id/role',
  asyncHandler(async (req, res) => {
    res.json(
      await setMemberRole(
        reqUser(req).id,
        req.params.id,
        String(req.body?.userId || ''),
        String(req.body?.role || '') as FamilyRole
      )
    );
  })
);

/** Kick a member, optionally blocking their future requests. */
router.post(
  '/:id/kick',
  asyncHandler(async (req, res) => {
    res.json(
      await kickMember(reqUser(req).id, req.params.id, String(req.body?.userId || ''), Boolean(req.body?.block))
    );
  })
);

/** Hand the leadership to another member. */
router.post(
  '/:id/transfer',
  asyncHandler(async (req, res) => {
    res.json(await transferLeadership(reqUser(req).id, req.params.id, String(req.body?.userId || '')));
  })
);

/** Rename the family, change its description or picture. */
router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    res.json(
      await updateFamily(reqUser(req).id, req.params.id, {
        name: req.body?.name !== undefined ? String(req.body.name) : undefined,
        description:
          req.body?.description !== undefined ? String(req.body.description) : undefined,
        avatarUrl: req.body?.avatarUrl !== undefined ? (req.body.avatarUrl ? String(req.body.avatarUrl) : null) : undefined,
      })
    );
  })
);

/** One family chat message. */
router.post(
  '/:id/messages',
  asyncHandler(async (req, res) => {
    res.status(201).json(await sendFamilyMessage(reqUser(req).id, req.params.id, String(req.body?.body || '')));
  })
);

export default router;
