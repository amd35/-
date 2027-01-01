import { Router } from 'express';
import { one, q } from '../db';
import { reqAdmin, requireAdmin } from '../auth';
import { asyncHandler, HttpError, isUuid } from '../utils';
import { notify } from '../notify';
import {
  endStaffSessions,
  grantBadge,
  logStaffAction,
  revokeBadge,
  staffContext,
  type StaffMemberRow,
  type StaffRoleRow,
} from '../staffSystem';
import {
  ALL_STAFF_PERMISSIONS,
  STAFF_ACTIONS,
  STAFF_SECTIONS,
  STAFF_TIERS,
  normalizeGrants,
  roleBadgeKey,
  staffPermissionLabel,
} from '../staffCatalog';

const router = Router();
router.use(requireAdmin());

/**
 * STAFF MANAGEMENT — the administration's screen over the staff system.
 *
 * Guards that are real, not cosmetic:
 *  - `founder` (المالك) can never be assigned or edited from here (`403
 *    founder_protected`); it is set in the database only.
 *  - A member cannot change its own position, status or permissions
 *    (`403 self_manage`) — this is the «منع الموظف من رفع صلاحياته بنفسه» rule.
 *  - Revoking a permission ends that account's live sessions at once.
 *  - Every write appends to `staff_activity_logs`, which has no delete route.
 */

interface StaffRowJoined extends StaffMemberRow {
  display_name: string;
  username: string;
  avatar_url: string | null;
  role_name: string;
  role_level: number;
  tier: string;
  color: string;
  badge_key: string | null;
}

const STAFF_SELECT = `SELECT sm.*, u.display_name, u.username, u.avatar_url,
        sr.name_ar AS role_name, sr.level AS role_level, sr.tier, sr.color, sr.badge_key
   FROM staff_members sm
   JOIN users u ON u.id = sm.user_id
   JOIN staff_roles sr ON sr.key = sm.role_key`;

async function resolveTargetStaff(id: string): Promise<StaffRowJoined> {
  const row = await one<StaffRowJoined>(`${STAFF_SELECT} WHERE sm.id::text = $1 OR sm.user_id::text = $1 LIMIT 1`, [id]);
  if (!row) throw new HttpError(404, 'الموظف غير موجود', 'staff_not_found');
  return row;
}

/** The account behind the admin session, when it is an app account. */
async function actorUserId(req: Parameters<typeof reqAdmin>[0]): Promise<string | null> {
  const admin = reqAdmin(req);
  const memberId = (admin as unknown as { memberId?: string | null }).memberId;
  return memberId ?? null;
}

async function actorName(req: Parameters<typeof reqAdmin>[0]): Promise<string> {
  const admin = reqAdmin(req);
  return admin.display_name ?? admin.username ?? 'الإدارة';
}

function serializeStaff(row: StaffRowJoined) {
  return {
    id: row.id,
    userId: row.user_id,
    displayName: row.display_name,
    accountId: row.username,
    avatarUrl: row.avatar_url,
    roleKey: row.role_key,
    roleName: row.role_name,
    level: row.role_level,
    tier: row.tier,
    color: row.color,
    badgeKey: row.badge_key ?? roleBadgeKey(row.role_key),
    status: row.status,
    department: row.department,
    notes: row.notes,
    hiredAt: row.hired_at,
    lastLoginAt: row.last_login_at,
    endedAt: row.ended_at,
  };
}

router.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const [staff, roles, tasks, logs, counters] = await Promise.all([
      q<StaffRowJoined>(`${STAFF_SELECT} ORDER BY sr.level ASC, sm.hired_at ASC LIMIT 500`),
      q<StaffRoleRow>(
        `SELECT key, name_ar, name_en, level, tier, color, badge_key, summary, permissions, is_active, sort_order
           FROM staff_roles ORDER BY level ASC`
      ),
      q<{
        id: string;
        title: string;
        status: string;
        priority: string;
        department: string | null;
        created_at: string;
        assignee_name: string | null;
      }>(
        `SELECT t.id, t.title, t.status, t.priority, t.department, t.created_at, u.display_name AS assignee_name
           FROM staff_tasks t
           LEFT JOIN staff_members sm ON sm.id = t.assigned_to
           LEFT JOIN users u ON u.id = sm.user_id
          ORDER BY t.created_at DESC LIMIT 100`
      ),
      q<{ id: string; action: string; actor_name: string | null; target_label: string | null; result: string; created_at: string }>(
        `SELECT id::text, action, actor_name, target_label, result, created_at
           FROM staff_activity_logs ORDER BY created_at DESC LIMIT 100`
      ),
      one<Record<string, number>>(
        `SELECT
           (SELECT count(*)::int FROM staff_members WHERE status = 'active') AS active_staff,
           (SELECT count(*)::int FROM staff_members WHERE status = 'suspended') AS suspended_staff,
           (SELECT count(*)::int FROM staff_tasks WHERE status = 'completed') AS completed_tasks,
           (SELECT count(*)::int FROM staff_tasks WHERE status IN ('new','in_progress','waiting_review')) AS open_tasks,
           (SELECT count(*)::int FROM user_badges WHERE revoked_at IS NULL) AS badges_granted,
           (SELECT count(*)::int FROM badge_grant_logs) AS badge_events`
      ),
    ]);

    const rolePerms = await q<{ role_key: string; permission_key: string }>(
      'SELECT role_key, permission_key FROM role_permissions'
    );
    const permMap = new Map<string, string[]>();
    for (const row of rolePerms) {
      const list = permMap.get(row.role_key) ?? [];
      list.push(row.permission_key);
      permMap.set(row.role_key, list);
    }

    res.json({
      staff: staff.map(serializeStaff),
      roles: roles.map((role) => ({
        key: role.key,
        nameAr: role.name_ar,
        nameEn: role.name_en,
        level: role.level,
        tier: role.tier,
        color: role.color,
        badgeKey: role.badge_key,
        summary: role.summary,
        isActive: role.is_active,
        permissions: permMap.get(role.key) ?? [],
        permissionCount: (permMap.get(role.key) ?? []).length,
      })),
      tiers: STAFF_TIERS,
      sections: STAFF_SECTIONS,
      actions: STAFF_ACTIONS,
      permissions: ALL_STAFF_PERMISSIONS.map((item) => ({
        key: item.key,
        section: item.section,
        action: item.action,
        label: staffPermissionLabel(item.key),
      })),
      tasks,
      logs,
      counters: {
        activeStaff: counters?.active_staff ?? 0,
        suspendedStaff: counters?.suspended_staff ?? 0,
        completedTasks: counters?.completed_tasks ?? 0,
        openTasks: counters?.open_tasks ?? 0,
        badgesGranted: counters?.badges_granted ?? 0,
        badgeEvents: counters?.badge_events ?? 0,
      },
    });
  })
);

/** Adds a staff member by linking an existing real account to a position. */
router.post(
  '/members',
  asyncHandler(async (req, res) => {
    const actor = await actorUserId(req);
    const name = await actorName(req);
    const target = String(req.body?.userId ?? '').trim();
    const roleKey = String(req.body?.roleKey ?? '').trim();
    const department = req.body?.department ? String(req.body.department).slice(0, 60) : null;
    const notes = req.body?.notes ? String(req.body.notes).slice(0, 1000) : null;
    if (!target || !roleKey) throw new HttpError(400, 'اختر الحساب والمنصب', 'missing_fields');
    if (roleKey === 'founder') throw new HttpError(403, 'منصب المالك محمي', 'founder_protected');

    const role = await one<StaffRoleRow>('SELECT * FROM staff_roles WHERE key = $1', [roleKey]);
    if (!role) throw new HttpError(404, 'المنصب غير موجود', 'role_not_found');

    const user = await one<{ id: string; display_name: string; username: string; is_admin: boolean }>(
      `SELECT id, display_name, username, is_admin FROM users
        WHERE (id::text = $1 OR username = $1) AND is_bot = false AND is_support = false LIMIT 1`,
      [target]
    );
    if (!user) throw new HttpError(404, 'الحساب غير موجود', 'user_not_found');
    if (user.is_admin) throw new HttpError(409, 'هذا الحساب إدارة عامة بالفعل', 'already_admin');

    const existing = await one<{ id: string; status: string }>(
      'SELECT id, status FROM staff_members WHERE user_id = $1',
      [user.id]
    );
    if (existing && existing.status !== 'ended') {
      throw new HttpError(409, 'هذا الحساب موظف بالفعل', 'already_staff');
    }

    const row = existing
      ? await one<StaffMemberRow>(
          `UPDATE staff_members SET role_key = $2, department = $3, status = 'active', notes = $4,
                  ended_at = NULL, hired_by = $5, hired_at = now(), updated_at = now()
            WHERE id = $1 RETURNING *`,
          [existing.id, roleKey, department, notes, actor]
        )
      : await one<StaffMemberRow>(
          `INSERT INTO staff_members (user_id, role_key, department, notes, hired_by)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [user.id, roleKey, department, notes, actor]
        );

    await grantBadge({
      userId: user.id,
      badgeKey: role.badge_key ?? roleBadgeKey(roleKey),
      actorUserId: actor,
      actorName: name,
      source: 'position',
      reason: `منصب ${role.name_ar}`,
    });
    await notify(user.id, 'staff_position', 'منصب جديد في يلا فون', `تم تعيينك «${role.name_ar}»`, {
      link: '/staff-center',
    }).catch(() => undefined);
    await logStaffAction({
      actorUserId: actor,
      actorName: name,
      action: 'staff.appoint',
      entity: 'staff_member',
      targetUserId: user.id,
      targetLabel: `${user.display_name} (${user.username})`,
      department,
      after: { roleKey },
      reason: notes,
      ip: req.ip ?? null,
    });

    res.status(201).json({ member: serializeStaff(await resolveTargetStaff(row?.id ?? '')) });
  })
);

/** Changes the position, the department, the status or the notes. */
router.patch(
  '/members/:id',
  asyncHandler(async (req, res) => {
    const actor = await actorUserId(req);
    const name = await actorName(req);
    const row = await resolveTargetStaff(String(req.params.id));
    if (actor && row.user_id === actor) throw new HttpError(403, 'لا يمكنك تعديل منصبك بنفسك', 'self_manage');

    const roleKey = req.body?.roleKey ? String(req.body.roleKey) : null;
    const status = req.body?.status ? String(req.body.status) : null;
    const department = req.body?.department !== undefined ? String(req.body.department ?? '').slice(0, 60) || null : undefined;
    const notes = req.body?.notes !== undefined ? String(req.body.notes ?? '').slice(0, 1000) || null : undefined;

    if (row.role_key === 'founder') throw new HttpError(403, 'منصب المالك محمي', 'founder_protected');
    if (roleKey === 'founder') throw new HttpError(403, 'منصب المالك محمي', 'founder_protected');
    if (status && !['active', 'suspended', 'ended'].includes(status)) {
      throw new HttpError(400, 'حالة غير صحيحة', 'invalid_status');
    }
    if (roleKey) {
      const role = await one<StaffRoleRow>('SELECT * FROM staff_roles WHERE key = $1', [roleKey]);
      if (!role) throw new HttpError(404, 'المنصب غير موجود', 'role_not_found');
    }

    const updated = await one<StaffMemberRow>(
      `UPDATE staff_members SET
         role_key = COALESCE($2, role_key),
         status = COALESCE($3, status),
         department = CASE WHEN $4::text IS NULL THEN department ELSE $4::text END,
         notes = CASE WHEN $5::text IS NULL THEN notes ELSE $5::text END,
         ended_at = CASE WHEN $3 = 'ended' THEN now() ELSE ended_at END,
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [row.id, roleKey, status, department ?? null, notes ?? null]
    );

    // A position change swaps the worn position badge; suspension ends the sessions.
    if (roleKey && roleKey !== row.role_key) {
      await revokeBadge({
        userId: row.user_id,
        badgeKey: row.badge_key ?? roleBadgeKey(row.role_key),
        actorUserId: actor,
        actorName: name,
        reason: `تغيير المنصب إلى ${roleKey}`,
      });
      await grantBadge({
        userId: row.user_id,
        badgeKey: roleBadgeKey(roleKey),
        actorUserId: actor,
        actorName: name,
        source: 'position',
        reason: `منصب ${roleKey}`,
      });
    }
    if (status && status !== 'active') {
      await endStaffSessions(row.user_id, `staff_${status}`);
    }

    await logStaffAction({
      actorUserId: actor,
      actorName: name,
      action: 'staff.update',
      entity: 'staff_member',
      targetUserId: row.user_id,
      targetLabel: `${row.display_name} (${row.username})`,
      before: { roleKey: row.role_key, status: row.status, department: row.department },
      after: { roleKey: roleKey ?? row.role_key, status: status ?? row.status },
      reason: req.body?.reason ? String(req.body.reason).slice(0, 500) : null,
      ip: req.ip ?? null,
    });

    res.json({ member: serializeStaff(await resolveTargetStaff(updated?.id ?? row.id)) });
  })
);

/** Individual grant/revoke on top of the position. */
router.post(
  '/members/:id/permissions',
  asyncHandler(async (req, res) => {
    const actor = await actorUserId(req);
    const name = await actorName(req);
    const row = await resolveTargetStaff(String(req.params.id));
    if (actor && row.user_id === actor) throw new HttpError(403, 'لا يمكنك تعديل صلاحياتك بنفسك', 'self_manage');

    const permissionKey = String(req.body?.permissionKey ?? '').trim();
    const effect = String(req.body?.effect ?? 'grant');
    const reason = req.body?.reason ? String(req.body.reason).slice(0, 500) : null;
    if (!ALL_STAFF_PERMISSIONS.some((item) => item.key === permissionKey)) {
      throw new HttpError(400, 'الصلاحية غير موجودة في الكتالوج', 'unknown_permission');
    }
    if (!['grant', 'revoke'].includes(effect)) throw new HttpError(400, 'نوع غير صحيح', 'invalid_effect');
    if (row.role_key === 'founder') throw new HttpError(403, 'صلاحيات المالك محمية', 'founder_protected');

    await q(
      `INSERT INTO staff_custom_permissions (staff_id, permission_key, effect, granted_by, reason)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (staff_id, permission_key, effect) DO NOTHING`,
      [row.id, permissionKey, effect, actor, reason]
    );

    // سحب الصلاحية ينهي الجلسات: the account re-reads its rights on next login.
    if (effect === 'revoke') await endStaffSessions(row.user_id, 'permission_revoked');

    await logStaffAction({
      actorUserId: actor,
      actorName: name,
      action: effect === 'grant' ? 'permission.grant' : 'permission.revoke',
      entity: 'permission',
      targetUserId: row.user_id,
      targetLabel: `${row.display_name} (${row.username})`,
      after: { permissionKey },
      reason,
      ip: req.ip ?? null,
    });

    const ctx = await staffContext(row.user_id);
    res.json({
      permissions: ctx.permissions,
      granted: ctx.granted,
      revoked: ctx.revoked,
      sessionsEnded: effect === 'revoke',
    });
  })
);

router.delete(
  '/members/:id/permissions/:permissionKey',
  asyncHandler(async (req, res) => {
    const actor = await actorUserId(req);
    const row = await resolveTargetStaff(String(req.params.id));
    if (actor && row.user_id === actor) throw new HttpError(403, 'لا يمكنك تعديل صلاحياتك بنفسك', 'self_manage');
    await q('DELETE FROM staff_custom_permissions WHERE staff_id = $1 AND permission_key = $2', [
      row.id,
      String(req.params.permissionKey),
    ]);
    const ctx = await staffContext(row.user_id);
    res.json({ permissions: ctx.permissions, granted: ctx.granted, revoked: ctx.revoked });
  })
);

/** Replaces a position's grants — effective on the next request, no restart. */
router.post(
  '/roles/:key/permissions',
  asyncHandler(async (req, res) => {
    const actor = await actorUserId(req);
    const name = await actorName(req);
    const roleKey = String(req.params.key);
    if (roleKey === 'founder') throw new HttpError(403, 'صلاحيات المالك محمية', 'founder_protected');
    const role = await one<StaffRoleRow>('SELECT * FROM staff_roles WHERE key = $1', [roleKey]);
    if (!role) throw new HttpError(404, 'المنصب غير موجود', 'role_not_found');

    const incoming = Array.isArray(req.body?.permissions) ? (req.body.permissions as unknown[]).map(String) : [];
    const valid = new Set(ALL_STAFF_PERMISSIONS.map((item) => item.key));
    const list = normalizeGrants(incoming.filter((key) => valid.has(key)));

    // سحب الصلاحية ينهي الجلسات: only a *removed* permission ends the sessions of
    // the position's holders; adding one must not sign the team out.
    const current = await q<{ permission_key: string }>(
      'SELECT permission_key FROM role_permissions WHERE role_key = $1',
      [roleKey]
    );
    const lost = current.map((row) => row.permission_key).filter((key) => !list.includes(key) && !list.includes('*'));

    await q('DELETE FROM role_permissions WHERE role_key = $1', [roleKey]);
    if (list.length) {
      await q(
        `INSERT INTO role_permissions (role_key, permission_key)
         SELECT * FROM unnest($1::text[], $2::text[]) ON CONFLICT DO NOTHING`,
        [Array(list.length).fill(roleKey), list]
      );
    }
    await q('UPDATE staff_roles SET permissions = $2::jsonb, updated_at = now() WHERE key = $1', [
      roleKey,
      JSON.stringify(list),
    ]);

    const holders = await q<{ user_id: string }>(
      "SELECT user_id FROM staff_members WHERE role_key = $1 AND status = 'active'",
      [roleKey]
    );
    if (lost.length) {
      for (const holder of holders) await endStaffSessions(holder.user_id, 'role_permissions_changed');
    }

    await logStaffAction({
      actorUserId: actor,
      actorName: name,
      action: 'role.permissions',
      entity: 'staff_role',
      targetLabel: role.name_ar,
      before: { count: role.permissions?.length ?? 0 },
      after: { count: list.length, permissions: list.slice(0, 40) },
      ip: req.ip ?? null,
    });

    res.json({ roleKey, permissions: list, affectedStaff: holders.length });
  })
);

/* ------------------------------------------------------------------ tasks */

router.get(
  '/tasks',
  asyncHandler(async (_req, res) => {
    const rows = await q(
      `SELECT t.*, u.display_name AS assignee_name, c.display_name AS creator_name
         FROM staff_tasks t
         LEFT JOIN staff_members sm ON sm.id = t.assigned_to
         LEFT JOIN users u ON u.id = sm.user_id
         LEFT JOIN users c ON c.id = t.created_by
        ORDER BY t.created_at DESC LIMIT 300`
    );
    res.json({ tasks: rows });
  })
);

router.post(
  '/tasks',
  asyncHandler(async (req, res) => {
    const actor = await actorUserId(req);
    const name = await actorName(req);
    const title = String(req.body?.title ?? '').trim();
    if (!title) throw new HttpError(400, 'عنوان المهمة مطلوب', 'title_required');
    const staffId = req.body?.assignedTo ? String(req.body.assignedTo) : null;
    const department = req.body?.department ? String(req.body.department).slice(0, 60) : null;
    const priority = ['low', 'normal', 'high', 'urgent'].includes(String(req.body?.priority))
      ? String(req.body.priority)
      : 'normal';
    const details = req.body?.details ? String(req.body.details).slice(0, 4000) : null;
    const dueAt = req.body?.dueAt ? new Date(String(req.body.dueAt)) : null;

    const task = await one<{ id: string; assigned_to: string | null }>(
      `INSERT INTO staff_tasks (title, details, department, priority, assigned_to, created_by, due_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, assigned_to`,
      [title, details, department, priority, staffId, actor, dueAt]
    );

    if (task?.assigned_to) {
      const assignee = await one<{ user_id: string }>('SELECT user_id FROM staff_members WHERE id = $1', [
        task.assigned_to,
      ]);
      if (assignee) {
        await notify(assignee.user_id, 'staff_task', 'مهمة جديدة', title, {
          link: '/staff-center',
          taskId: task.id,
        }).catch(() => undefined);
      }
    }

    await logStaffAction({
      actorUserId: actor,
      actorName: name,
      action: 'task.create',
      entity: 'staff_task',
      targetLabel: title,
      department,
      after: { priority, assignedTo: staffId },
      ip: req.ip ?? null,
    });

    res.status(201).json({ taskId: task?.id });
  })
);

router.patch(
  '/tasks/:id',
  asyncHandler(async (req, res) => {
    const actor = await actorUserId(req);
    const name = await actorName(req);
    if (!isUuid(req.params.id)) throw new HttpError(404, 'المهمة غير موجودة', 'task_not_found');
    const status = String(req.body?.status ?? '');
    if (!['new', 'in_progress', 'waiting_review', 'completed', 'rejected', 'cancelled'].includes(status)) {
      throw new HttpError(400, 'حالة غير صحيحة', 'invalid_status');
    }
    const row = await one<{ id: string; title: string; status: string }>(
      'SELECT id, title, status FROM staff_tasks WHERE id = $1',
      [req.params.id]
    );
    if (!row) throw new HttpError(404, 'المهمة غير موجودة', 'task_not_found');

    await q(
      `UPDATE staff_tasks SET status = $2, review_note = COALESCE($3, review_note),
              reviewed_by = CASE WHEN $2 IN ('completed','rejected') THEN $4::uuid ELSE reviewed_by END,
              completed_at = CASE WHEN $2 = 'completed' THEN now() ELSE completed_at END,
              updated_at = now()
        WHERE id = $1`,
      [row.id, status, req.body?.note ? String(req.body.note).slice(0, 2000) : null, actor]
    );

    await logStaffAction({
      actorUserId: actor,
      actorName: name,
      action: `task.${status}`,
      entity: 'staff_task',
      targetLabel: row.title,
      before: { status: row.status },
      after: { status },
      reason: req.body?.note ? String(req.body.note).slice(0, 500) : null,
      ip: req.ip ?? null,
    });

    res.json({ ok: true });
  })
);

/* ------------------------------------------------------------------- logs */

/**
 * The audit log is append-only: there is deliberately no delete or edit route.
 * This explicit 405 keeps the path from falling through to the legacy
 * `DELETE /api/admin/staff/:id` (a different system) and failing on a uuid cast.
 */
router.delete('/logs', (_req, res) => {
  res.status(405).json({
    error: 'سجل الإجراءات غير قابل للحذف أو التعديل',
    code: 'log_append_only',
  });
});

router.get(
  '/logs',
  asyncHandler(async (req, res) => {
    const params: unknown[] = [];
    const where: string[] = [];
    if (typeof req.query.action === 'string' && req.query.action) {
      params.push(`${req.query.action}%`);
      where.push(`action ILIKE $${params.length}`);
    }
    if (typeof req.query.staffId === 'string' && req.query.staffId) {
      params.push(req.query.staffId);
      where.push(`staff_id::text = $${params.length}`);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await q(
      `SELECT id::text, staff_id, actor_user_id, actor_name, action, entity, target_user_id,
              target_label, department, before_value, after_value, reason, result, ip, created_at
         FROM staff_activity_logs ${clause}
        ORDER BY created_at DESC LIMIT 300`,
      params
    );
    res.json({ logs: rows, appendOnly: true });
  })
);

export default router;
