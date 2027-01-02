import { Router } from 'express';
import { one, q } from '../db';
import { reqUser, requireAuth } from '../auth';
import { asyncHandler, intParam, HttpError } from '../utils';
import {
  BADGE_RARITY_LIST,
  badgeCounters,
  badgesOf,
  primaryBadgeOf,
  serializeBadge,
  setPrimaryBadge,
  syncEarnedBadges,
  type BadgeRow,
} from '../staffSystem';
import { BADGE_CATEGORIES, BADGE_COUNT } from '../badgeCatalog';
import { STAFF_ROLES, roleBadgeKey } from '../staffCatalog';

const router = Router();
router.use(requireAuth());

/**
 * مركز الأوسمة — BADGE CENTER.
 *
 * The catalog is 1060 badges (17 categories, 9 rarities, 30 official position
 * badges). The catalog is read-only for a member: a badge is earned by its own
 * real condition (`syncEarnedBadges`, counters read from the tables) or granted
 * by an administrator/staff member holding `badges.manage`. The client can only
 * choose which of its **own** badges is worn.
 */

function serializeRow(row: BadgeRow) {
  return serializeBadge(row);
}

/** Public badges of one member (profile page, rooms, chat). */
router.get(
  '/users/:id',
  asyncHandler(async (req, res) => {
    const target = String(req.params.id);
    const user = await one<{ id: string; display_name: string; username: string; primary_badge_key: string | null }>(
      `SELECT id, display_name, username, primary_badge_key FROM users
        WHERE (id::text = $1 OR username = $1) AND is_bot = false AND is_support = false
        LIMIT 1`,
      [target]
    );
    if (!user) throw new HttpError(404, 'الحساب غير موجود', 'user_not_found');
    const rows = await q<BadgeRow & { granted_at: string }>(
      `SELECT b.*, ub.created_at AS granted_at
         FROM user_badges ub
         JOIN badges b ON b.key = ub.badge_key
        WHERE ub.user_id = $1 AND ub.revoked_at IS NULL
          AND (ub.expires_at IS NULL OR ub.expires_at > now())
        ORDER BY ub.is_primary DESC, b.sort_order DESC
        LIMIT 60`,
      [user.id]
    );
    res.json({
      user: { id: user.id, displayName: user.display_name, accountId: user.username },
      primary: await primaryBadgeOf(user.id),
      badges: rows.map((row) => ({ ...serializeRow(row), grantedAt: row.granted_at })),
    });
  })
);

/** The catalog + the caller's own badges. */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const page = intParam(req.query.page, 1, 1, 5000);
    const pageSize = intParam(req.query.pageSize, 48, 12, 120);
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const rarity = typeof req.query.rarity === 'string' ? req.query.rarity.trim() : '';
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const only = typeof req.query.only === 'string' ? req.query.only : '';

    const owned = await badgesOf(me);
    const ownedKeys = owned.map((row) => row.badge_key);
    const ownedSet = new Set(ownedKeys);

    const params: unknown[] = [];
    const where: string[] = ['b.is_active = true'];
    if (category) {
      params.push(category);
      where.push(`b.category_key = $${params.length}`);
    }
    if (rarity) {
      params.push(rarity);
      where.push(`b.rarity = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      where.push(`(b.name_ar ILIKE $${params.length} OR b.name_en ILIKE $${params.length})`);
    }
    if (only === 'owned') {
      params.push(ownedKeys);
      where.push(`b.key = ANY($${params.length}::text[])`);
    }
    if (only === 'locked') {
      params.push(ownedKeys);
      where.push(`NOT (b.key = ANY($${params.length}::text[]))`);
    }

    const clause = where.join(' AND ');
    const total = await one<{ n: number }>(`SELECT count(*)::int AS n FROM badges b WHERE ${clause}`, params);
    const rows = await q<BadgeRow>(
      `SELECT b.* FROM badges b WHERE ${clause}
        ORDER BY b.sort_order ASC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize]
    );

    const counts = await q<{ category_key: string; n: number }>(
      'SELECT category_key, count(*)::int AS n FROM badges WHERE is_active GROUP BY category_key'
    );
    const countMap = new Map(counts.map((row) => [row.category_key, row.n]));
    const ownedByCategory = await q<{ category_key: string; n: number }>(
      `SELECT b.category_key, count(*)::int AS n
         FROM user_badges ub JOIN badges b ON b.key = ub.badge_key
        WHERE ub.user_id = $1 AND ub.revoked_at IS NULL
        GROUP BY b.category_key`,
      [me]
    );
    const ownedMap = new Map(ownedByCategory.map((row) => [row.category_key, row.n]));

    const staffBadges = await q<{ role_key: string; badge_key: string }>(
      `SELECT sm.role_key, sr.badge_key FROM staff_members sm
         JOIN staff_roles sr ON sr.key = sm.role_key
        WHERE sm.user_id = $1 AND sm.status = 'active'`,
      [me]
    );

    res.json({
      total: BADGE_COUNT,
      catalogTotal: total?.n ?? 0,
      page,
      pageSize,
      categories: BADGE_CATEGORIES.map((item) => ({
        key: item.key,
        nameAr: item.nameAr,
        icon: item.icon,
        accent: item.accent,
        total: countMap.get(item.key) ?? item.count,
        owned: ownedMap.get(item.key) ?? 0,
      })),
      rarities: BADGE_RARITY_LIST.map((item) => ({
        key: item.key,
        label: item.label,
        metal: item.metal,
        glow: item.glow,
        order: item.order,
      })),
      badges: rows.map((row) => ({ ...serializeRow(row), owned: ownedSet.has(row.key) })),
      mine: owned,
      ownedCount: owned.length,
      // Real counters behind the auto badges, so the client can show progress
      // instead of a bare lock (never a number the member can type).
      counters: await badgeCounters(me),
      primary: await primaryBadgeOf(me),
      positionBadge: staffBadges[0]
        ? { roleKey: staffBadges[0].role_key, badgeKey: staffBadges[0].badge_key ?? roleBadgeKey(staffBadges[0].role_key) }
        : null,
    });
  })
);

/** The 30 official position badges (read-only catalog for the staff screens). */
router.get(
  '/meta/positions',
  asyncHandler(async (_req, res) => {
    res.json({
      positions: STAFF_ROLES.map((role) => ({
        key: role.key,
        nameAr: role.nameAr,
        nameEn: role.nameEn,
        level: role.level,
        tier: role.tier,
        badgeKey: roleBadgeKey(role.key),
      })),
    });
  })
);

/** One badge + how many members hold it. */
router.get(
  '/:key',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const badge = await one<BadgeRow>('SELECT * FROM badges WHERE key = $1', [String(req.params.key)]);
    if (!badge) throw new HttpError(404, 'الوسام غير موجود', 'badge_not_found');
    const [holders, mine] = await Promise.all([
      one<{ n: number }>(
        `SELECT count(*)::int AS n FROM user_badges
          WHERE badge_key = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`,
        [badge.key]
      ),
      one<{ id: string }>(
        'SELECT id FROM user_badges WHERE user_id = $1 AND badge_key = $2 AND revoked_at IS NULL',
        [me, badge.key]
      ),
    ]);
    res.json({ badge: { ...serializeRow(badge), owned: Boolean(mine) }, holders: holders?.n ?? 0 });
  })
);

/** Grants the badges whose own condition the account really meets. */
router.post(
  '/sync',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const granted = await syncEarnedBadges(me);
    res.json({ granted, mine: await badgesOf(me), primary: await primaryBadgeOf(me) });
  })
);

/** Wear one of the caller's own badges (or none). */
router.post(
  '/primary',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const raw = req.body?.badgeKey;
    const badgeKey = raw === null || raw === '' || raw === undefined ? null : String(raw);
    await setPrimaryBadge(me, badgeKey);
    res.json({ primary: await primaryBadgeOf(me) });
  })
);

export default router;
