import { Router } from 'express';
import { reqUser, requireAuth } from '../auth';
import {
  FAMILY_PERMISSIONS,
  FAMILY_PERMISSION_LABELS,
  FAMILY_MAX_MEMBERS,
  createFamily,
  decideRequest,
  dissolveFamily,
  familyDetail,
  familyLeaderboard,
  familyList,
  familyMessages,
  familyMembership,
  familyPendingRequests,
  kickMember,
  leaveFamily,
  myFamily,
  requestJoin,
  sendFamilyMessage,
  setMemberRole,
  transferLeadership,
  updateFamily,
  type FamilyRole,
} from '../families';
import { asyncHandler, uuidParam } from '../utils';

const router = Router();

// A mistyped or shared family id reads as 404, never a uuid cast error.
router.param('id', uuidParam());

/** Every family route is for signed-in players. */
router.use(requireAuth());

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const period = String(req.query.period ?? 'all');
    const [families, mine] = await Promise.all([
      familyList(period, String(req.query.q ?? '')),
      myFamily(me),
    ]);
    res.json({
      families,
      myFamily: mine.family,
      membership: mine.membership,
      maxMembers: FAMILY_MAX_MEMBERS,
      permissions: FAMILY_PERMISSIONS.map((key) => ({ key, label: FAMILY_PERMISSION_LABELS[key] })),
    });
  })
);

router.get(
  '/leaderboard',
  asyncHandler(async (req, res) => {
    const period = String(req.query.period ?? 'all');
    const sort = String(req.query.sort ?? 'power');
    const families = await familyLeaderboard(period, sort);
    res.json({ period, sort, families });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const detail = await createFamily(me, {
      name: String(req.body?.name ?? ''),
      description: String(req.body?.description ?? ''),
      logoUrl: req.body?.logoUrl ? String(req.body.logoUrl) : null,
    });
    res.status(201).json(detail);
  })
);

router.get(
  '/mine',
  asyncHandler(async (req, res) => {
    res.json(await myFamily(reqUser(req).id, String(req.query.period ?? 'all')));
  })
);

router.post(
  '/requests/:requestId/decide',
  asyncHandler(async (req, res) => {
    await decideRequest(req.params.requestId, reqUser(req).id, req.body?.accept !== false);
    res.json({ ok: true });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    res.json(await familyDetail(req.params.id, { viewerId: reqUser(req).id, period: String(req.query.period ?? 'all') }));
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    await updateFamily(req.params.id, reqUser(req).id, {
      name: req.body?.name,
      description: req.body?.description,
      logoUrl: req.body?.logoUrl,
      badgeUrl: req.body?.badgeUrl,
    });
    res.json(await familyDetail(req.params.id, { viewerId: reqUser(req).id }));
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    await dissolveFamily(req.params.id, reqUser(req).id);
    res.json({ ok: true });
  })
);

router.post(
  '/:id/join',
  asyncHandler(async (req, res) => {
    await requestJoin(req.params.id, reqUser(req).id, String(req.body?.message ?? ''));
    res.status(201).json({ ok: true });
  })
);

router.get(
  '/:id/requests',
  asyncHandler(async (req, res) => {
    const mine = await familyMembership(reqUser(req).id);
    if (!mine || mine.family_id !== req.params.id) {
      res.status(403).json({ error: 'Not a member', code: 'not_member' });
      return;
    }
    res.json({ requests: await familyPendingRequests(req.params.id) });
  })
);

router.post(
  '/:id/leave',
  asyncHandler(async (req, res) => {
    const mine = await familyMembership(reqUser(req).id);
    if (!mine || mine.family_id !== req.params.id) {
      res.status(403).json({ error: 'Not a member', code: 'not_member' });
      return;
    }
    await leaveFamily(reqUser(req).id);
    res.json({ ok: true });
  })
);

router.post(
  '/:id/kick',
  asyncHandler(async (req, res) => {
    await kickMember(req.params.id, reqUser(req).id, String(req.body?.userId ?? ''), {
      ban: req.body?.ban === true,
      reason: String(req.body?.reason ?? ''),
    });
    res.json({ ok: true });
  })
);

router.post(
  '/:id/role',
  asyncHandler(async (req, res) => {
    await setMemberRole(
      req.params.id,
      reqUser(req).id,
      String(req.body?.userId ?? ''),
      String(req.body?.role ?? 'member') as FamilyRole,
      Array.isArray(req.body?.permissions) ? req.body.permissions.map(String) : []
    );
    res.json({ ok: true });
  })
);

router.post(
  '/:id/transfer',
  asyncHandler(async (req, res) => {
    await transferLeadership(req.params.id, reqUser(req).id, String(req.body?.userId ?? ''));
    res.json({ ok: true });
  })
);

router.get(
  '/:id/messages',
  asyncHandler(async (req, res) => {
    res.json({ messages: await familyMessages(req.params.id, reqUser(req).id) });
  })
);

router.post(
  '/:id/messages',
  asyncHandler(async (req, res) => {
    const message = await sendFamilyMessage(req.params.id, reqUser(req).id, String(req.body?.body ?? ''));
    res.status(201).json({ message });
  })
);

export default router;
