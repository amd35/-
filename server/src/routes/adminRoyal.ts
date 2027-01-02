import { Router } from 'express';
import { one } from '../db';
import { reqAdmin, requireAdmin } from '../auth';
import {
  adminRevokeRoyalId,
  adminRoyalOverview,
  adminSetRoyalId,
  deleteRoyalReward,
  reviewRoyalIdRequest,
  royalAdminLogs,
  royalUserDetail,
  runRoyalCycle,
  saveRoyalReward,
  serializeRoyalLevel,
  setRoyalSettings,
  setUserRoyalLevel,
  type RoyalLevelRow,
} from '../royalLevels';
import { adminGrantReward, adminRevokeRoyalItem } from '../royalRewards';
import { getRoyalTiers, ROYAL_TIER_CROWNS, updateRoyalTier } from '../royalTiers';
import { HttpError, asyncHandler } from '../utils';

const router = Router();
router.use(requireAdmin());

router.get(
  '/royal',
  asyncHandler(async (_req, res) => {
    res.json(await adminRoyalOverview());
  })
);

/** «مستوى الرويال»: the five tiers, their level, privileges and switch. */
router.get(
  '/royal/tiers',
  asyncHandler(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ tiers: await getRoyalTiers(), crowns: ROYAL_TIER_CROWNS });
  })
);

router.put(
  '/royal/tiers/:tier',
  asyncHandler(async (req, res) => {
    const tier = Number(req.params.tier);
    res.json({ tiers: await updateRoyalTier(tier, (req.body ?? {}) as Record<string, unknown>) });
  })
);

router.get(
  '/royal/logs',
  asyncHandler(async (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    res.json({ logs: await royalAdminLogs(limit) });
  })
);

router.post(
  '/royal/run-cycle',
  asyncHandler(async (_req, res) => {
    const result = await runRoyalCycle();
    res.json(result);
  })
);

router.patch(
  '/royal/settings',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const settings = await setRoyalSettings({
      enabled: body.enabled === undefined ? true : Boolean(body.enabled),
      cycleDays: Number(body.cycleDays ?? 30),
      mode: body.mode === undefined ? undefined : String(body.mode),
      cycleStart:
        body.cycleStart === undefined ? undefined : body.cycleStart ? String(body.cycleStart) : null,
      cycleEnd:
        body.cycleEnd === undefined ? undefined : body.cycleEnd ? String(body.cycleEnd) : null,
      adminId: admin.id,
      adminName: admin.display_name || admin.username,
    });
    res.json({ settings });
  })
);

router.patch(
  '/royal/levels/:level',
  asyncHandler(async (req, res) => {
    const level = Number(req.params.level);
    if (!Number.isInteger(level) || level < 1 || level > 50) {
      throw new HttpError(400, 'Invalid level', 'invalid_level');
    }
    const existing = await one<RoyalLevelRow>('SELECT * FROM royal_levels WHERE level = $1', [level]);
    if (!existing) throw new HttpError(404, 'Level not found', 'level_not_found');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const nameAr = body.nameAr === undefined ? existing.name_ar : String(body.nameAr).trim().slice(0, 60);
    if (!nameAr) throw new HttpError(400, 'Level name is required', 'invalid_name');
    const required =
      body.requiredDiamonds === undefined
        ? Number(existing.required_diamonds)
        : Math.max(0, Math.round(Number(body.requiredDiamonds) || 0));
    const idDigits =
      body.idDigits === undefined
        ? Number(existing.id_digits ?? 0)
        : Math.min(6, Math.max(0, Math.round(Number(body.idDigits) || 0)));
    const reqRecharge =
      body.requiredRecharge === undefined
        ? Number(existing.required_recharge ?? 0)
        : Math.max(0, Math.round(Number(body.requiredRecharge) || 0));
    const reqConsumption =
      body.requiredConsumption === undefined
        ? Number(existing.required_consumption ?? 0)
        : Math.max(0, Math.round(Number(body.requiredConsumption) || 0));
    const updated = await one<RoyalLevelRow>(
      `UPDATE royal_levels
          SET name_ar = $2, name_en = $3, color = $4, title_ar = $5,
              required_diamonds = $6, is_active = $7, id_digits = $8,
              required_recharge = $9, required_consumption = $10, updated_at = now()
        WHERE level = $1
        RETURNING *`,
      [
        level,
        nameAr,
        body.nameEn === undefined ? existing.name_en : String(body.nameEn).slice(0, 60),
        body.color === undefined ? existing.color : String(body.color).slice(0, 24),
        body.titleAr === undefined ? existing.title_ar : body.titleAr ? String(body.titleAr).slice(0, 80) : null,
        required,
        body.isActive === undefined ? existing.is_active : Boolean(body.isActive),
        idDigits,
        reqRecharge,
        reqConsumption,
      ]
    );
    res.json({ level: updated ? serializeRoyalLevel(updated) : null });
  })
);

router.patch(
  '/royal/privileges/:key',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const row = await one<{ key: string; level: number }>(
      `UPDATE royal_privileges
          SET name_ar = COALESCE($2, name_ar),
              level = COALESCE($3, level),
              is_active = COALESCE($4, is_active)
        WHERE key = $1
        RETURNING key, level`,
      [
        String(req.params.key),
        body.nameAr === undefined ? null : String(body.nameAr).trim().slice(0, 80) || null,
        body.level === undefined ? null : Math.min(50, Math.max(1, Math.round(Number(body.level) || 1))),
        body.isActive === undefined ? null : Boolean(body.isActive),
      ]
    );
    if (!row) throw new HttpError(404, 'Privilege not found', 'privilege_not_found');
    res.json({ privilege: { key: row.key, level: Number(row.level) } });
  })
);

/* --------------------------------------------------------------- rewards CRUD */

router.post(
  '/royal/rewards',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const reward = await saveRoyalReward({
      id: body.id ? String(body.id) : null,
      level: Number(body.level),
      kind: String(body.kind ?? 'diamonds'),
      name: String(body.name ?? ''),
      amount: Number(body.amount ?? 0),
      frameSlug: body.frameSlug ? String(body.frameSlug) : null,
      giftSlug: body.giftSlug ? String(body.giftSlug) : null,
      privilegeKey: body.privilegeKey ? String(body.privilegeKey) : null,
      isActive: body.isActive === undefined ? undefined : Boolean(body.isActive),
      sortOrder: body.sortOrder === undefined ? undefined : Number(body.sortOrder),
      adminId: admin.id,
      adminName: admin.display_name || admin.username,
    });
    res.status(201).json({ reward });
  })
);

router.delete(
  '/royal/rewards/:id',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    res.json(await deleteRoyalReward(req.params.id, admin.id, admin.display_name || admin.username));
  })
);

/* ------------------------------------------------------------- member controls */

router.get(
  '/royal/users/:id',
  asyncHandler(async (req, res) => {
    res.json(await royalUserDetail(req.params.id));
  })
);

router.post(
  '/royal/users/:id/level',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const state = await setUserRoyalLevel({
      userId: String(req.params.id),
      level: Number(body.level),
      pinned: body.pinned === undefined ? undefined : Boolean(body.pinned),
      adminId: admin.id,
      adminName: admin.display_name || admin.username,
      note: body.note ? String(body.note).slice(0, 300) : null,
    });
    res.json({ level: state.level, pinned: state.pinned });
  })
);

router.post(
  '/royal/users/:id/grant',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = String(body.name ?? '').trim().slice(0, 90);
    const reason = String(body.reason ?? '').trim().slice(0, 300);
    if (!name || !reason) {
      throw new HttpError(400, 'A reward name and a reason are required', 'invalid_grant');
    }
    const result = await adminGrantReward({
      userId: String(req.params.id),
      kind: String(body.kind ?? 'diamonds'),
      name,
      amount: Number(body.amount ?? 0),
      frameSlug: body.frameSlug ? String(body.frameSlug) : null,
      giftSlug: body.giftSlug ? String(body.giftSlug) : null,
      reason,
      adminId: admin.id,
      adminName: admin.display_name || admin.username,
    });
    res.status(201).json(result);
  })
);

router.post(
  '/royal/users/:id/revoke-item',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const reason = String(body.reason ?? '').trim().slice(0, 300);
    if (!reason) throw new HttpError(400, 'A reason is required', 'reason_required');
    const result = await adminRevokeRoyalItem({
      userId: String(req.params.id),
      itemId: String(body.itemId ?? ''),
      source: body.source === 'frame' ? 'frame' : 'item',
      reason,
      adminId: admin.id,
      adminName: admin.display_name || admin.username,
    });
    res.json(result);
  })
);

router.post(
  '/royal/users/:id/id',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const reason = String(body.reason ?? '').trim().slice(0, 300);
    if (!reason) throw new HttpError(400, 'A reason is required', 'reason_required');
    const result = await adminSetRoyalId({
      userId: String(req.params.id),
      royalId: String(body.royalId ?? ''),
      final: Boolean(body.final),
      reason,
      adminId: admin.id,
      adminName: admin.display_name || admin.username,
    });
    res.json(result);
  })
);

router.delete(
  '/royal/users/:id/id',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const reason = String(body.reason ?? 'قرار إداري').trim().slice(0, 300);
    const result = await adminRevokeRoyalId({
      userId: String(req.params.id),
      reason,
      adminId: admin.id,
      adminName: admin.display_name || admin.username,
    });
    res.json(result);
  })
);

router.post(
  '/royal/id-requests/:id/review',
  asyncHandler(async (req, res) => {
    const admin = reqAdmin(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = await reviewRoyalIdRequest({
      requestId: String(req.params.id),
      approve: Boolean(body.approve),
      adminId: admin.id,
      adminName: admin.display_name || admin.username,
      adminNote: body.adminNote ? String(body.adminNote).slice(0, 300) : null,
    });
    res.json(result);
  })
);

export default router;
