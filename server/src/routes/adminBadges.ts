import { Router } from 'express';
import { one, q } from '../db';
import { reqAdmin, requireAdmin } from '../auth';
import { asyncHandler, HttpError, intParam } from '../utils';
import {
  grantBadge,
  logStaffAction,
  revokeBadge,
  serializeBadge,
  syncEarnedBadges,
  type BadgeRow,
} from '../staffSystem';
import { BADGE_CATEGORIES, BADGE_RARITIES, BADGE_SHAPES, BADGE_ORNAMENTS, BADGE_PATTERNS } from '../badgeCatalog';
import type { BadgeConditionKind } from '../badgeCatalog';

const router = Router();
router.use(requireAdmin());

/**
 * BADGES ADMIN — the administration's screen over the 1060-badge catalog.
 *
 * It creates/edits a badge, uploads its artwork, changes its rarity, grants or
 * revokes it with a written reason, and lists its holders. A badge is display
 * only: granting one never changes a permission, a wallet or a balance.
 */

const CONDITION_KINDS: BadgeConditionKind[] = [
  'manual',
  'messages',
  'calls',
  'gifts_sent',
  'rooms_created',
  'ludo_wins',
  'jackaroo_wins',
  'carrom_wins',
  'royal_level',
  'staff_role',
  'account_days',
];

async function actor(req: Parameters<typeof reqAdmin>[0]) {
  const admin = reqAdmin(req);
  const memberId = (admin as unknown as { memberId?: string | null }).memberId;
  return { id: memberId ?? null, name: admin.display_name ?? admin.username ?? 'الإدارة' };
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = intParam(req.query.page, 1, 1, 5000);
    const pageSize = intParam(req.query.pageSize, 40, 10, 120);
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const rarity = typeof req.query.rarity === 'string' ? req.query.rarity.trim() : '';
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const params: unknown[] = [];
    const where: string[] = [];
    if (category) {
      params.push(category);
      where.push(`category_key = $${params.length}`);
    }
    if (rarity) {
      params.push(rarity);
      where.push(`rarity = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      where.push(`(name_ar ILIKE $${params.length} OR key ILIKE $${params.length})`);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const [total, rows, counts, holders] = await Promise.all([
      one<{ n: number }>(`SELECT count(*)::int AS n FROM badges ${clause}`, params),
      q<BadgeRow>(`SELECT * FROM badges ${clause} ORDER BY sort_order ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [
        ...params,
        pageSize,
        (page - 1) * pageSize,
      ]),
      one<{ granted: number; events: number }>(
        `SELECT (SELECT count(*)::int FROM user_badges WHERE revoked_at IS NULL) AS granted,
                (SELECT count(*)::int FROM badge_grant_logs) AS events`
      ),
      q<{ badge_key: string; n: number }>(
        `SELECT badge_key, count(*)::int AS n FROM user_badges
          WHERE revoked_at IS NULL GROUP BY badge_key ORDER BY n DESC LIMIT 12`
      ),
    ]);

    const categoryCounts = await q<{ category_key: string; n: number }>(
      'SELECT category_key, count(*)::int AS n FROM badges GROUP BY category_key'
    );

    res.json({
      total: total?.n ?? 0,
      page,
      pageSize,
      badges: rows.map((row) => ({
        ...serializeBadge(row),
        imageUrl: row.image_url,
      })),
      categories: BADGE_CATEGORIES.map((item) => ({
        key: item.key,
        nameAr: item.nameAr,
        icon: item.icon,
        accent: item.accent,
        total: categoryCounts.find((row) => row.category_key === item.key)?.n ?? 0,
      })),
      rarities: BADGE_RARITIES,
      designOptions: { shapes: BADGE_SHAPES, ornaments: BADGE_ORNAMENTS, patterns: BADGE_PATTERNS },
      conditionKinds: CONDITION_KINDS,
      counters: { granted: counts?.granted ?? 0, events: counts?.events ?? 0 },
      topBadges: holders,
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const who = await actor(req);
    const nameAr = String(req.body?.nameAr ?? '').trim();
    const category = String(req.body?.category ?? '').trim();
    const rarity = String(req.body?.rarity ?? 'common').trim();
    if (!nameAr) throw new HttpError(400, 'اسم الوسام مطلوب', 'name_required');
    if (!BADGE_CATEGORIES.some((item) => item.key === category)) {
      throw new HttpError(400, 'التصنيف غير موجود', 'unknown_category');
    }
    if (!BADGE_RARITIES.some((item) => item.key === rarity)) {
      throw new HttpError(400, 'درجة الندرة غير موجودة', 'unknown_rarity');
    }

    const key = String(req.body?.key ?? '').trim() || `badge-custom-${Date.now().toString(36)}`;
    const design = req.body?.design && typeof req.body.design === 'object' ? req.body.design : {};
    const conditionKind = CONDITION_KINDS.includes(String(req.body?.conditionKind) as BadgeConditionKind)
      ? (String(req.body.conditionKind) as BadgeConditionKind)
      : 'manual';
    const target = Number(req.body?.conditionTarget ?? 0) || 0;

    const row = await one<BadgeRow>(
      `INSERT INTO badges (key, name_ar, name_en, category_key, rarity, design, image_url,
                           condition_kind, condition_text, condition_target, is_temporary, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,
               COALESCE((SELECT max(sort_order) + 1 FROM badges), 0))
       RETURNING *`,
      [
        key,
        nameAr,
        req.body?.nameEn ? String(req.body.nameEn).slice(0, 120) : null,
        category,
        rarity,
        JSON.stringify(design),
        req.body?.imageUrl ? String(req.body.imageUrl) : null,
        conditionKind,
        req.body?.conditionText ? String(req.body.conditionText).slice(0, 300) : null,
        target,
        Boolean(req.body?.isTemporary),
      ]
    );

    await logStaffAction({
      actorUserId: who.id,
      actorName: who.name,
      action: 'badge.create',
      entity: 'badge',
      targetLabel: nameAr,
      after: { key, category, rarity },
      ip: req.ip ?? null,
    });

    res.status(201).json({ badge: row ? serializeBadge(row) : null });
  })
);

router.patch(
  '/:key',
  asyncHandler(async (req, res) => {
    const who = await actor(req);
    const before = await one<BadgeRow>('SELECT * FROM badges WHERE key = $1', [String(req.params.key)]);
    if (!before) throw new HttpError(404, 'الوسام غير موجود', 'badge_not_found');

    const rarity = req.body?.rarity ? String(req.body.rarity) : null;
    if (rarity && !BADGE_RARITIES.some((item) => item.key === rarity)) {
      throw new HttpError(400, 'درجة الندرة غير موجودة', 'unknown_rarity');
    }

    const row = await one<BadgeRow>(
      `UPDATE badges SET
         name_ar = COALESCE($2, name_ar),
         rarity = COALESCE($3, rarity),
         image_url = CASE WHEN $4::text IS NULL THEN image_url ELSE $4::text END,
         condition_text = CASE WHEN $5::text IS NULL THEN condition_text ELSE $5::text END,
         condition_target = COALESCE($6, condition_target),
         is_active = COALESCE($7, is_active),
         is_temporary = COALESCE($8, is_temporary),
         design = CASE WHEN $9::jsonb IS NULL THEN design ELSE $9::jsonb END,
         updated_at = now()
       WHERE key = $1 RETURNING *`,
      [
        before.key,
        req.body?.nameAr ? String(req.body.nameAr).slice(0, 120) : null,
        rarity,
        req.body?.imageUrl !== undefined ? String(req.body.imageUrl ?? '') || null : null,
        req.body?.conditionText !== undefined ? String(req.body.conditionText ?? '').slice(0, 300) || null : null,
        req.body?.conditionTarget !== undefined ? Number(req.body.conditionTarget) || 0 : null,
        req.body?.isActive === undefined ? null : Boolean(req.body.isActive),
        req.body?.isTemporary === undefined ? null : Boolean(req.body.isTemporary),
        req.body?.design && typeof req.body.design === 'object' ? JSON.stringify(req.body.design) : null,
      ]
    );

    await logStaffAction({
      actorUserId: who.id,
      actorName: who.name,
      action: 'badge.update',
      entity: 'badge',
      targetLabel: before.name_ar,
      before: { rarity: before.rarity, isActive: before.is_active },
      after: { rarity: row?.rarity, isActive: row?.is_active },
      ip: req.ip ?? null,
    });

    res.json({ badge: row ? serializeBadge(row) : null });
  })
);

router.get(
  '/:key/holders',
  asyncHandler(async (req, res) => {
    const badge = await one<BadgeRow>('SELECT * FROM badges WHERE key = $1', [String(req.params.key)]);
    if (!badge) throw new HttpError(404, 'الوسام غير موجود', 'badge_not_found');
    const rows = await q<{
      user_id: string;
      display_name: string;
      username: string;
      avatar_url: string | null;
      source: string;
      reason: string | null;
      created_at: string;
    }>(
      `SELECT ub.user_id, u.display_name, u.username, u.avatar_url, ub.source, ub.reason, ub.created_at
         FROM user_badges ub JOIN users u ON u.id = ub.user_id
        WHERE ub.badge_key = $1 AND ub.revoked_at IS NULL
        ORDER BY ub.created_at DESC LIMIT 200`,
      [badge.key]
    );
    res.json({
      badge: serializeBadge(badge),
      holders: rows.map((row) => ({
        userId: row.user_id,
        displayName: row.display_name,
        accountId: row.username,
        avatarUrl: row.avatar_url,
        source: row.source,
        reason: row.reason,
        grantedAt: row.created_at,
      })),
    });
  })
);

router.post(
  '/grant',
  asyncHandler(async (req, res) => {
    const who = await actor(req);
    const badgeKey = String(req.body?.badgeKey ?? '').trim();
    const target = String(req.body?.userId ?? '').trim();
    const reason = req.body?.reason ? String(req.body.reason).slice(0, 500) : null;
    if (!badgeKey || !target) throw new HttpError(400, 'اختر الوسام والحساب', 'missing_fields');

    const user = await one<{ id: string; display_name: string; username: string }>(
      `SELECT id, display_name, username FROM users
        WHERE (id::text = $1 OR username = $1) AND is_bot = false LIMIT 1`,
      [target]
    );
    if (!user) throw new HttpError(404, 'الحساب غير موجود', 'user_not_found');

    const granted = await grantBadge({
      userId: user.id,
      badgeKey,
      actorUserId: who.id,
      actorName: who.name,
      source: 'admin',
      reason,
      expiresAt: req.body?.expiresAt ? new Date(String(req.body.expiresAt)) : null,
    });

    await logStaffAction({
      actorUserId: who.id,
      actorName: who.name,
      action: granted ? 'badge.grant' : 'badge.grant.duplicate',
      entity: 'badge',
      targetUserId: user.id,
      targetLabel: `${user.display_name} (${user.username})`,
      after: { badgeKey },
      reason,
      ip: req.ip ?? null,
    });

    res.json({ granted, badgeKey, userId: user.id });
  })
);

router.post(
  '/revoke',
  asyncHandler(async (req, res) => {
    const who = await actor(req);
    const badgeKey = String(req.body?.badgeKey ?? '').trim();
    const target = String(req.body?.userId ?? '').trim();
    const reason = req.body?.reason ? String(req.body.reason).slice(0, 500) : null;
    if (!reason) throw new HttpError(400, 'سبب السحب مطلوب', 'reason_required');

    const user = await one<{ id: string; display_name: string; username: string }>(
      `SELECT id, display_name, username FROM users
        WHERE (id::text = $1 OR username = $1) AND is_bot = false LIMIT 1`,
      [target]
    );
    if (!user) throw new HttpError(404, 'الحساب غير موجود', 'user_not_found');

    const revoked = await revokeBadge({
      userId: user.id,
      badgeKey,
      actorUserId: who.id,
      actorName: who.name,
      reason,
    });

    await logStaffAction({
      actorUserId: who.id,
      actorName: who.name,
      action: revoked ? 'badge.revoke' : 'badge.revoke.missing',
      entity: 'badge',
      targetUserId: user.id,
      targetLabel: `${user.display_name} (${user.username})`,
      before: { badgeKey },
      reason,
      ip: req.ip ?? null,
    });

    res.json({ revoked, badgeKey, userId: user.id });
  })
);

/** Grants every condition-earned badge to one account (a repair tool). */
router.post(
  '/sync/:userId',
  asyncHandler(async (req, res) => {
    const who = await actor(req);
    const user = await one<{ id: string; display_name: string; username: string }>(
      `SELECT id, display_name, username FROM users WHERE (id::text = $1 OR username = $1) LIMIT 1`,
      [String(req.params.userId)]
    );
    if (!user) throw new HttpError(404, 'الحساب غير موجود', 'user_not_found');
    const granted = await syncEarnedBadges(user.id);
    await logStaffAction({
      actorUserId: who.id,
      actorName: who.name,
      action: 'badge.sync',
      entity: 'badge',
      targetUserId: user.id,
      targetLabel: `${user.display_name} (${user.username})`,
      after: { granted: granted.length },
      ip: req.ip ?? null,
    });
    res.json({ granted });
  })
);

/** Deletes a badge that nobody holds; one already granted is only suspended. */
router.delete(
  '/:key',
  asyncHandler(async (req, res) => {
    const who = await actor(req);
    const badge = await one<BadgeRow>('SELECT * FROM badges WHERE key = $1', [String(req.params.key)]);
    if (!badge) throw new HttpError(404, 'الوسام غير موجود', 'badge_not_found');
    const held = await one<{ n: number }>(
      'SELECT count(*)::int AS n FROM user_badges WHERE badge_key = $1 AND revoked_at IS NULL',
      [badge.key]
    );
    if ((held?.n ?? 0) > 0) {
      await q('UPDATE badges SET is_active = false, updated_at = now() WHERE key = $1', [badge.key]);
      res.json({ deleted: false, suspended: true, holders: held?.n ?? 0 });
      return;
    }
    await q('DELETE FROM badges WHERE key = $1', [badge.key]);
    await logStaffAction({
      actorUserId: who.id,
      actorName: who.name,
      action: 'badge.delete',
      entity: 'badge',
      targetLabel: badge.name_ar,
      before: { key: badge.key, rarity: badge.rarity },
      ip: req.ip ?? null,
    });
    res.json({ deleted: true, suspended: false });
  })
);

export default router;
