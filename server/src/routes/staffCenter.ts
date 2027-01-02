import { Router } from 'express';
import { one, q } from '../db';
import { reqUser, requireAuth } from '../auth';
import { asyncHandler, HttpError, isUuid } from '../utils';
import {
  badgesOf,
  grantBadge,
  logStaffAction,
  primaryBadgeOf,
  requireStaffPermission,
  revokeBadge,
  staffContext,
  staffHas,
  staffSectionsFor,
} from '../staffSystem';
import { STAFF_ACTIONS, STAFF_SECTIONS } from '../staffCatalog';

const router = Router();
router.use(requireAuth());

/**
 * YALLA STAFF CONTROL CENTER — the staff dashboard API.
 *
 * A staff member signs in with the app's own account and only ever sees its own
 * dashboard: the position, the sections its permissions open, its own tasks, its
 * own action log. Every route re-checks the permission on the server, so hiding
 * a tab is a convenience, never the security boundary. Nothing here can change a
 * wallet, a balance or another staff member's position.
 */

interface StaffTaskRow {
  id: string;
  title: string;
  details: string | null;
  department: string | null;
  priority: string;
  status: string;
  assigned_to: string | null;
  created_by: string | null;
  review_note: string | null;
  due_at: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  assignee_name?: string | null;
  creator_name?: string | null;
}

function serializeTask(row: StaffTaskRow) {
  return {
    id: row.id,
    title: row.title,
    details: row.details,
    department: row.department,
    priority: row.priority,
    status: row.status,
    assignedTo: row.assigned_to,
    assigneeName: row.assignee_name ?? null,
    creatorName: row.creator_name ?? null,
    reviewNote: row.review_note,
    dueAt: row.due_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

const TASK_SELECT = `SELECT t.*, a.display_name AS assignee_name, c.display_name AS creator_name
   FROM staff_tasks t
   LEFT JOIN staff_members sm ON sm.id = t.assigned_to
   LEFT JOIN users a ON a.id = sm.user_id
   LEFT JOIN users c ON c.id = t.created_by`;

/** Records the staff session so a revocation can end it and the panel can show it. */
async function touchStaffSession(userId: string, staffId: string, sessionId: string | null, ip: string) {
  await q(
    `INSERT INTO staff_sessions (staff_id, user_id, session_id)
     VALUES ($1, $2, $3)`,
    [staffId, userId, sessionId]
  );
  await q('UPDATE staff_members SET last_login_at = now() WHERE id = $1', [staffId]);
  await q(
    `UPDATE staff_sessions SET last_seen_at = now()
      WHERE staff_id = $1 AND revoked_at IS NULL AND session_id IS NOT DISTINCT FROM $2`,
    [staffId, sessionId]
  );
  void ip;
}

router.get(
  '/me',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const ctx = await staffContext(me);

    if (!ctx.staff || ctx.staff.status !== 'active') {
      res.json({
        staff: false,
        reason: ctx.staff ? ctx.staff.status : 'not_staff',
        full: ctx.full,
        permissions: ctx.permissions,
      });
      return;
    }

    const user = await one<{
      id: string;
      username: string;
      display_name: string;
      avatar_url: string | null;
      created_at: string;
      last_login_at: string | null;
    }>('SELECT id, username, display_name, avatar_url, created_at, last_login_at FROM users WHERE id = $1', [me]);

    const [tasks, logs, counters] = await Promise.all([
      q<StaffTaskRow>(
        `${TASK_SELECT} WHERE t.assigned_to = $1 ORDER BY
           CASE t.status WHEN 'waiting_review' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'new' THEN 2 ELSE 3 END,
           t.created_at DESC LIMIT 40`,
        [ctx.staff.id]
      ),
      q<{ action: string; entity: string | null; target_label: string | null; result: string; created_at: string; reason: string | null }>(
        `SELECT action, entity, target_label, result, created_at, reason
           FROM staff_activity_logs WHERE actor_user_id = $1
          ORDER BY created_at DESC LIMIT 25`,
        [me]
      ),
      one<{ open_tasks: number; done_tasks: number; granted_badges: number }>(
        `SELECT
           (SELECT count(*)::int FROM staff_tasks WHERE assigned_to = $1 AND status IN ('new','in_progress','waiting_review')) AS open_tasks,
           (SELECT count(*)::int FROM staff_tasks WHERE assigned_to = $1 AND status = 'completed') AS done_tasks,
           (SELECT count(*)::int FROM user_badges WHERE user_id = $2 AND revoked_at IS NULL) AS granted_badges`,
        [ctx.staff.id, me]
      ),
    ]);

    await touchStaffSession(me, ctx.staff.id, null, req.ip ?? "");

    res.json({
      staff: true,
      profile: {
        id: user?.id ?? me,
        accountId: user?.username ?? '',
        displayName: user?.display_name ?? '',
        avatarUrl: user?.avatar_url ?? null,
        status: ctx.staff.status,
        department: ctx.staff.department,
        hiredAt: ctx.staff.hired_at,
        lastLoginAt: ctx.staff.last_login_at ?? user?.last_login_at ?? null,
        notes: ctx.staff.notes,
      },
      role: ctx.role
        ? {
            key: ctx.role.key,
            nameAr: ctx.role.name_ar,
            nameEn: ctx.role.name_en,
            level: ctx.role.level,
            tier: ctx.role.tier,
            color: ctx.role.color,
            badgeKey: ctx.role.badge_key,
            summary: ctx.role.summary,
          }
        : null,
      full: ctx.full,
      permissions: ctx.permissions,
      sections: await staffSectionsFor(ctx),
      granted: ctx.granted,
      revoked: ctx.revoked,
      tasks: tasks.map(serializeTask),
      activity: logs,
      counters: {
        openTasks: counters?.open_tasks ?? 0,
        doneTasks: counters?.done_tasks ?? 0,
        badges: counters?.granted_badges ?? 0,
      },
      badges: await badgesOf(me),
      primaryBadge: await primaryBadgeOf(me),
    });
  })
);

/** The staff directory — public-ish fields only, never a private detail. */
router.get(
  '/directory',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const ctx = await staffContext(me);
    if (!ctx.staff && !ctx.full) throw new HttpError(403, 'هذه الصفحة للموظفين', 'not_staff');
    const rows = await q<{
      id: string;
      role_key: string;
      role_name: string;
      tier: string;
      color: string;
      badge_key: string | null;
      status: string;
      department: string | null;
      hired_at: string;
      user_id: string;
      display_name: string;
      username: string;
      avatar_url: string | null;
      level: number;
    }>(
      `SELECT sm.id, sm.role_key, sr.name_ar AS role_name, sr.tier, sr.color, sr.badge_key,
              sm.status, sm.department, sm.hired_at, u.id AS user_id, u.display_name, u.username,
              u.avatar_url, sr.level
         FROM staff_members sm
         JOIN staff_roles sr ON sr.key = sm.role_key
         JOIN users u ON u.id = sm.user_id
        WHERE sm.status <> 'ended'
        ORDER BY sr.level ASC, sm.hired_at ASC
        LIMIT 300`
    );
    res.json({
      staff: rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        displayName: row.display_name,
        accountId: row.username,
        avatarUrl: row.avatar_url,
        roleKey: row.role_key,
        roleName: row.role_name,
        tier: row.tier,
        color: row.color,
        level: row.level,
        badgeKey: row.badge_key,
        status: row.status,
        department: row.department,
        hiredAt: row.hired_at,
      })),
    });
  })
);

router.get(
  '/tasks',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const ctx = await staffContext(me);
    if (!ctx.staff) throw new HttpError(403, 'هذه الصفحة للموظفين', 'not_staff');
    const canSeeAll = staffHas(ctx, 'staff.assign') || staffHas(ctx, 'staff.manage');
    const rows = await q<StaffTaskRow>(
      canSeeAll
        ? `${TASK_SELECT} ORDER BY t.created_at DESC LIMIT 200`
        : `${TASK_SELECT} WHERE t.assigned_to = $1 ORDER BY t.created_at DESC LIMIT 200`,
      canSeeAll ? [] : [ctx.staff.id]
    );
    res.json({ tasks: rows.map(serializeTask), canAssign: canSeeAll });
  })
);

/** A staff member moves its own task; only a manager may accept or reject it. */
router.patch(
  '/tasks/:id',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const ctx = await staffContext(me);
    if (!ctx.staff) throw new HttpError(403, 'هذه الصفحة للموظفين', 'not_staff');
    if (!isUuid(req.params.id)) throw new HttpError(404, 'المهمة غير موجودة', 'task_not_found');

    const task = await one<StaffTaskRow>('SELECT * FROM staff_tasks WHERE id = $1', [req.params.id]);
    if (!task) throw new HttpError(404, 'المهمة غير موجودة', 'task_not_found');

    const canReview = staffHas(ctx, 'staff.assign') || staffHas(ctx, 'staff.manage');
    const mine = task.assigned_to === ctx.staff.id;
    if (!mine && !canReview) throw new HttpError(403, 'هذه المهمة ليست لك', 'task_forbidden');

    const status = String(req.body?.status ?? '').trim();
    const note = req.body?.note ? String(req.body.note).slice(0, 2000) : null;
    // The review guard comes first: a staff member can never accept its own work,
    // whatever the status list says.
    if ((status === 'completed' || status === 'rejected') && !canReview) {
      throw new HttpError(403, 'اعتماد المهمة يحتاج صلاحية مراجعة', 'review_required');
    }
    const allowed = mine
      ? ['in_progress', 'waiting_review', 'cancelled']
      : ['completed', 'rejected', 'cancelled', 'in_progress', 'new'];
    if (!allowed.includes(status)) {
      throw new HttpError(400, 'حالة المهمة غير صحيحة', 'invalid_status', { allowed });
    }

    const updated = await one<StaffTaskRow>(
      `UPDATE staff_tasks SET status = $2, review_note = COALESCE($3, review_note),
              reviewed_by = CASE WHEN $2 IN ('completed','rejected') THEN $4::uuid ELSE reviewed_by END,
              completed_at = CASE WHEN $2 = 'completed' THEN now() ELSE completed_at END,
              updated_at = now()
        WHERE id = $1 RETURNING *`,
      [task.id, status, note, me]
    );

    await logStaffAction({
      actorUserId: me,
      staffId: ctx.staff.id,
      action: `task.${status}`,
      entity: 'staff_task',
      targetLabel: task.title,
      department: task.department,
      before: { status: task.status },
      after: { status },
      reason: note,
      ip: req.ip ?? null,
    });

    res.json({ task: serializeTask({ ...(updated as StaffTaskRow), assignee_name: task.assignee_name, creator_name: task.creator_name }) });
  })
);

/** The caller's own action log (never another member's). */
router.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const ctx = await staffContext(me);
    if (!ctx.staff) throw new HttpError(403, 'هذه الصفحة للموظفين', 'not_staff');
    const rows = await q<{
      id: string;
      action: string;
      entity: string | null;
      target_label: string | null;
      department: string | null;
      reason: string | null;
      result: string;
      created_at: string;
    }>(
      `SELECT id, action, entity, target_label, department, reason, result, created_at
         FROM staff_activity_logs WHERE actor_user_id = $1
        ORDER BY created_at DESC LIMIT 100`,
      [me]
    );
    res.json({ activity: rows });
  })
);

/** Real counters for the sections the account may read. */
router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const ctx = await requireStaffPermission(me, 'stats.view');
    const counts = await one<Record<string, number>>(
      `SELECT
         (SELECT count(*)::int FROM staff_members WHERE status = 'active') AS active_staff,
         (SELECT count(*)::int FROM staff_members WHERE status = 'suspended') AS suspended_staff,
         (SELECT count(*)::int FROM staff_members WHERE status = 'ended') AS ended_staff,
         (SELECT count(*)::int FROM staff_members sm JOIN staff_roles sr ON sr.key = sm.role_key
           WHERE sm.status = 'active' AND sr.tier = 'moderator') AS moderators,
         (SELECT count(*)::int FROM staff_tasks WHERE status = 'completed') AS completed_tasks,
         (SELECT count(*)::int FROM staff_tasks WHERE status IN ('new','in_progress','waiting_review')) AS open_tasks,
         (SELECT count(*)::int FROM user_badges WHERE revoked_at IS NULL) AS badges_granted,
         (SELECT count(*)::int FROM badge_grant_logs) AS badge_events,
         (SELECT count(*)::int FROM staff_activity_logs) AS audit_rows,
         (SELECT count(*)::int FROM users WHERE is_bot = false AND is_support = false) AS members,
         (SELECT count(*)::int FROM rooms WHERE is_active) AS active_rooms`
    );
    const byCategory = await q<{ category_key: string; n: number }>(
      `SELECT b.category_key, count(*)::int AS n
         FROM user_badges ub JOIN badges b ON b.key = ub.badge_key
        WHERE ub.revoked_at IS NULL GROUP BY b.category_key ORDER BY n DESC`
    );
    const byDepartment = await q<{ department: string | null; n: number }>(
      `SELECT department, count(*)::int AS n FROM staff_members WHERE status = 'active'
        GROUP BY department ORDER BY n DESC`
    );
    res.json({
      full: ctx.full,
      counters: {
        activeStaff: counts?.active_staff ?? 0,
        suspendedStaff: counts?.suspended_staff ?? 0,
        endedStaff: counts?.ended_staff ?? 0,
        moderators: counts?.moderators ?? 0,
        completedTasks: counts?.completed_tasks ?? 0,
        openTasks: counts?.open_tasks ?? 0,
        badgesGranted: counts?.badges_granted ?? 0,
        badgeEvents: counts?.badge_events ?? 0,
        auditRows: counts?.audit_rows ?? 0,
        members: counts?.members ?? 0,
        activeRooms: counts?.active_rooms ?? 0,
      },
      badgesByCategory: byCategory,
      staffByDepartment: byDepartment,
      catalog: {
        sections: STAFF_SECTIONS.map((section) => ({ key: section.key, label: section.label })),
        actions: STAFF_ACTIONS,
      },
    });
  })
);

/**
 * The one real power a staff member can hold outside the admin panel:
 * `badges.manage` lets it grant/revoke a badge — with a written reason, logged,
 * and refused on its own account (no self-granting).
 */
router.post(
  '/badges/grant',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const ctx = await requireStaffPermission(me, 'badges.manage');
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
    if (user.id === me) throw new HttpError(403, 'لا يمكنك منح نفسك وساماً', 'self_grant');

    const granted = await grantBadge({
      userId: user.id,
      badgeKey,
      actorUserId: me,
      actorName: ctx.staff ? ctx.role?.name_ar ?? 'موظف' : 'إدارة',
      source: 'staff',
      reason,
    });
    await logStaffAction({
      actorUserId: me,
      staffId: ctx.staff?.id ?? null,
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
  '/badges/revoke',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const ctx = await requireStaffPermission(me, 'badges.manage');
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
    if (user.id === me) throw new HttpError(403, 'لا يمكنك سحب وسامك بنفسك', 'self_revoke');

    const revoked = await revokeBadge({
      userId: user.id,
      badgeKey,
      actorUserId: me,
      actorName: ctx.staff ? ctx.role?.name_ar ?? 'موظف' : 'إدارة',
      reason,
    });
    await logStaffAction({
      actorUserId: me,
      staffId: ctx.staff?.id ?? null,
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

export default router;
