import { Router } from 'express';
import { one } from '../db';
import { reqAdmin, requireAdmin } from '../auth';
import {
  adminRoyalOverview,
  reviewRoyalIdRequest,
  serializeRoyalLevel,
  setUserRoyalLevel,
  type RoyalLevelRow,
} from '../royalLevels';
import { HttpError, asyncHandler } from '../utils';

const router = Router();
router.use(requireAdmin());

router.get(
  '/royal',
  asyncHandler(async (_req, res) => {
    res.json(await adminRoyalOverview());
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
    const updated = await one<RoyalLevelRow>(
      `UPDATE royal_levels
          SET name_ar = $2, name_en = $3, color = $4, title_ar = $5,
              required_diamonds = $6, is_active = $7, updated_at = now()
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

export default router;
