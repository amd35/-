/**
 * الأوسمة والموظفون والصلاحيات — end-to-end verification against a running server.
 *
 *   docker compose exec -T api npx tsx src/tests/staff.ts
 *
 * It checks the catalog itself (30 positions, 360 permissions, 1060 badges),
 * then drives the whole RBAC/badge system with real accounts:
 *  - the founder position is protected, a member is not staff,
 *  - appointing a position grants its official badge automatically,
 *  - the staff control center returns only what the position really allows,
 *  - an individual grant/revoke changes the effective permissions at once,
 *  - revoking ends the account's sessions (its token stops working),
 *  - a staff member cannot grant itself a badge or change its own position,
 *  - a badge is granted only when its own real condition is met,
 *  - the worn badge shows on the public profile payload,
 *  - the audit log records every write and has no delete route,
 *  - tasks move through their real states with the review guard.
 * Everything it creates is deleted at the end (the accounts cascade their rows).
 */
export {};

const BASE = process.env.API_BASE || 'http://127.0.0.1:4000/api';

let checks = 0;
let failures = 0;

function ok(condition: boolean, label: string, extra?: unknown): void {
  checks += 1;
  if (condition) {
    console.log(`  \u2713 ${label}`);
  } else {
    failures += 1;
    console.error(`  \u2717 ${label}`, extra === undefined ? '' : JSON.stringify(extra));
  }
}

function section(title: string): void {
  console.log(`\n== ${title}`);
}

interface ApiResult<T = any> {
  status: number;
  data: T;
}

async function call<T = any>(
  path: string,
  options: { method?: string; body?: unknown; token?: string } = {}
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method: options.method || (options.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : {} };
}

interface Session {
  token: string;
  id: string;
  email: string;
  password: string;
  username: string;
}

const stamp = Date.now().toString(36);

async function register(tag: string): Promise<Session> {
  const email = `staff.${tag}.${stamp}@connectplus.test`;
  const password = 'Passw0rd!2026';
  const response = await call('/auth/register', {
    method: 'POST',
    body: { email, password, displayName: `Staff ${tag}`, gender: 'male' },
  });
  if (response.status !== 201) {
    throw new Error(`register ${tag} failed: ${response.status} ${JSON.stringify(response.data)}`);
  }
  const token = response.data.token;
  const me = await call('/auth/me', { token });
  return { token, id: response.data.user.id, email, password, username: me.data.user.username };
}

async function signIn(session: Session): Promise<string> {
  const response = await call('/auth/login', {
    method: 'POST',
    body: { identifier: session.email, password: session.password },
  });
  return response.data?.token ?? '';
}

async function main(): Promise<void> {
  section('Health & catalog');
  const health = await call('/health');
  ok(health.status === 200 && health.data.ok === true, 'API and database are reachable', health.data);

  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) {
    console.error('\nThis suite needs the admin password (ADMIN_PASSWORD) to manage staff.');
    process.exit(1);
  }
  const login = await call('/admin/login', {
    method: 'POST',
    body: { username: 'admin', password: adminPassword },
  });
  const adminToken: string = login.data.token;
  ok(login.status === 200 && Boolean(adminToken), 'admin signs in with the configured password');

  const overview = await call('/admin/staff/overview', { token: adminToken });
  ok(overview.status === 200, 'staff overview answers', overview.data);
  const roles: any[] = overview.data.roles ?? [];
  ok(roles.length === 30, '30 official positions exist', roles.length);
  ok(
    (overview.data.permissions ?? []).length === 360,
    '360 permissions exist (30 sections × 12 actions)',
    (overview.data.permissions ?? []).length
  );
  ok((overview.data.sections ?? []).length === 30, '30 controllable sections exist', (overview.data.sections ?? []).length);
  ok((overview.data.actions ?? []).length === 12, '12 permission actions exist', (overview.data.actions ?? []).length);
  const founder = roles.find((role) => role.key === 'founder');
  ok(Boolean(founder) && founder.level === 1, 'the Founder position is the highest (level 1)', founder?.level);
  const roomsManager = roles.find((role) => role.key === 'rooms_manager');
  ok(
    Boolean(roomsManager) &&
      roomsManager.permissions.includes('rooms.manage') &&
      !roomsManager.permissions.includes('wallets.edit'),
    'the Rooms Manager manages rooms but holds no wallet edit permission'
  );
  const finance = roles.find((role) => role.key === 'finance_officer');
  ok(
    Boolean(finance) && finance.permissions.includes('wallets.view') && !finance.permissions.includes('wallets.edit'),
    'the Finance Officer reviews wallets without editing balances'
  );

  const badgesPage = await call('/admin/badges?pageSize=10', { token: adminToken });
  ok(badgesPage.status === 200, 'badge admin catalog answers', badgesPage.data);
  ok(badgesPage.data.total === 1060, '1060 badges exist in the catalog', badgesPage.data.total);
  ok((badgesPage.data.categories ?? []).length === 17, '17 badge categories exist', (badgesPage.data.categories ?? []).length);
  ok((badgesPage.data.rarities ?? []).length === 9, '9 rarity tiers exist', (badgesPage.data.rarities ?? []).length);

  section('Accounts');
  const manager = await register('mgr');
  const member = await register('mem');
  ok(Boolean(manager.token && member.token), 'two real accounts registered');

  const memberCenter = await call('/staff-center/me', { token: member.token });
  ok(memberCenter.status === 200 && memberCenter.data.staff === false, 'a plain member is not staff', memberCenter.data);
  const memberDirectory = await call('/staff-center/directory', { token: member.token });
  ok(memberDirectory.status === 403, 'a plain member cannot open the staff directory', memberDirectory.status);

  section('Appointing a position');
  const founderAttempt = await call('/admin/staff/members', {
    method: 'POST',
    token: adminToken,
    body: { userId: manager.id, roleKey: 'founder' },
  });
  ok(
    founderAttempt.status === 403 && founderAttempt.data.code === 'founder_protected',
    'the Founder position cannot be assigned from the panel',
    founderAttempt.data
  );

  const appoint = await call('/admin/staff/members', {
    method: 'POST',
    token: adminToken,
    body: { userId: manager.id, roleKey: 'rooms_manager', department: 'rooms', notes: 'QA appointment' },
  });
  ok(appoint.status === 201, 'the Rooms Manager position is assigned', appoint.data);
  const staffId: string = appoint.data.member?.id ?? '';
  ok(Boolean(staffId), 'the appointment returns the staff id', appoint.data.member?.id);

  const positionBadges = await call(`/badges/users/${manager.id}`, { token: manager.token });
  ok(
    (positionBadges.data.badges ?? []).some((badge: any) => badge.key === 'badge-staff-rooms_manager'),
    'the position badge was granted automatically with the appointment',
    (positionBadges.data.badges ?? []).map((badge: any) => badge.key)
  );

  const center = await call('/staff-center/me', { token: manager.token });
  ok(center.status === 200 && center.data.staff === true, 'the staff control center opens for the position', center.data.staff);
  ok(center.data.role?.key === 'rooms_manager', 'it reports the real position', center.data.role?.key);
  const sections: any[] = center.data.sections ?? [];
  const roomsSection = sections.find((item) => item.key === 'rooms');
  ok(Boolean(roomsSection) && roomsSection.actions.includes('manage'), 'the rooms section is allowed with manage');
  ok(!sections.find((item) => item.key === 'wallets'), 'the wallet section is not returned (no wallet permission)');
  ok(
    !(center.data.permissions ?? []).includes('wallets.edit'),
    'the position grants no wallet edit permission',
    center.data.permissions
  );

  const statsAllowed = await call('/staff-center/stats', { token: manager.token });
  ok(statsAllowed.status === 200, 'the position that holds stats.view reads the reports', statsAllowed.status);
  ok((statsAllowed.data.counters?.activeStaff ?? 0) >= 1, 'the reports are built from real data', statsAllowed.data.counters);
  ok((statsAllowed.data.counters?.badgesGranted ?? 0) >= 1, 'the badge counter is real', statsAllowed.data.counters);

  section('Individual permissions');
  const grantWallet = await call(`/admin/staff/members/${staffId}/permissions`, {
    method: 'POST',
    token: adminToken,
    body: { permissionKey: 'wallets.view', effect: 'grant', reason: 'QA review access' },
  });
  ok(grantWallet.status === 200, 'an individual permission is granted', grantWallet.data);
  ok((grantWallet.data.permissions ?? []).includes('wallets.view'), 'the effective permissions include it at once');
  ok((grantWallet.data.permissions ?? []).includes('rooms.manage'), 'the position permission is still there');

  const afterGrant = await call('/staff-center/me', { token: manager.token });
  ok(
    (afterGrant.data.sections ?? []).some((item: any) => item.key === 'wallets'),
    'the wallet section now appears for that account only'
  );

  const revokeWallet = await call(`/admin/staff/members/${staffId}/permissions`, {
    method: 'POST',
    token: adminToken,
    body: { permissionKey: 'wallets.view', effect: 'revoke', reason: 'QA revoke' },
  });
  ok(
    revokeWallet.status === 200 && revokeWallet.data.sessionsEnded === true,
    'revoking a permission ends the sessions',
    revokeWallet.data
  );
  const afterRevoke = await call('/staff-center/me', { token: manager.token });
  ok(
    afterRevoke.status === 401 || (afterRevoke.status === 200 && afterRevoke.data.staff === false),
    'the ended session can no longer open the dashboard',
    afterRevoke.data
  );
  const managerToken = await signIn(manager);
  ok(Boolean(managerToken), 'the account signs in again after the revocation');
  const afterRelogin = await call('/staff-center/me', { token: managerToken });
  ok(
    !(afterRelogin.data.sections ?? []).some((item: any) => item.key === 'wallets'),
    'the revoked permission is gone after signing in again'
  );

  section('Position permissions');
  const original = roomsManager.permissions as string[];
  const edited = await call('/admin/staff/roles/rooms_manager/permissions', {
    method: 'POST',
    token: adminToken,
    body: { permissions: [...original, 'badges.manage'] },
  });
  ok(edited.status === 200 && (edited.data.permissions ?? []).includes('badges.manage'), 'a position permission is added', edited.data);
  const stillValid = await call('/staff-center/me', { token: managerToken });
  ok(stillValid.status === 200, 'adding a permission does not sign the team out', stillValid.status);
  ok(
    (stillValid.data.permissions ?? []).includes('badges.manage'),
    'the position change is effective immediately (no restart)'
  );
  const restore = await call('/admin/staff/roles/rooms_manager/permissions', {
    method: 'POST',
    token: adminToken,
    body: { permissions: original },
  });
  ok(restore.status === 200 && !(restore.data.permissions ?? []).includes('badges.manage'), 'the position permissions are restored', restore.data);
  const deadAfterRemoval = await call('/staff-center/me', { token: managerToken });
  ok(
    deadAfterRemoval.status === 401 || deadAfterRemoval.data.staff === false,
    'removing a permission ends the holders sessions',
    deadAfterRemoval.status
  );
  const token2 = await signIn(manager);
  ok(Boolean(token2), 'the manager signs in with the restored position');

  section('Self-management is refused');
  const grantBadgePermission = await call(`/admin/staff/members/${staffId}/permissions`, {
    method: 'POST',
    token: adminToken,
    body: { permissionKey: 'badges.manage', effect: 'grant', reason: 'QA badge duty' },
  });
  ok((grantBadgePermission.data.permissions ?? []).includes('badges.manage'), 'the account really holds badges.manage', grantBadgePermission.data);

  const selfGrant = await call('/staff-center/badges/grant', {
    token: token2,
    body: { badgeKey: 'badge-staff-founder', userId: manager.id, reason: 'self' },
  });
  ok(selfGrant.status === 403 && selfGrant.data.code === 'self_grant', 'a staff member cannot grant itself a badge', selfGrant.data);
  const selfRevoke = await call('/staff-center/badges/revoke', {
    token: token2,
    body: { badgeKey: 'badge-staff-rooms_manager', userId: manager.id, reason: 'self' },
  });
  ok(selfRevoke.status === 403 && selfRevoke.data.code === 'self_revoke', 'a staff member cannot revoke its own badge', selfRevoke.data);

  const staffGrant = await call('/staff-center/badges/grant', {
    token: token2,
    body: { badgeKey: 'badge-users-001', userId: member.username, reason: 'QA staff grant' },
  });
  ok(staffGrant.status === 200 && staffGrant.data.granted === true, 'the same staff member grants a badge to a member', staffGrant.data);

  const adminMode = await call('/auth/admin-mode', { method: 'POST', token: token2, body: { password: adminPassword } });
  ok(adminMode.status === 200, 'the account is flagged as in-app admin for the self-management guard', adminMode.data);
  const selfPatch = await call(`/admin/staff/members/${staffId}`, {
    method: 'PATCH',
    token: token2,
    body: { roleKey: 'general_admin', reason: 'self promotion' },
  });
  ok(selfPatch.status === 403 && selfPatch.data.code === 'self_manage', 'a staff member cannot change its own position', selfPatch.data);
  const founderPatch = await call(`/admin/staff/members/${staffId}`, {
    method: 'PATCH',
    token: adminToken,
    body: { roleKey: 'founder' },
  });
  ok(founderPatch.status === 403, 'the Founder position stays protected from the panel', founderPatch.data);
  const cleared = await call('/auth/admin-mode', { method: 'DELETE', token: token2 });
  ok(cleared.status === 200, 'the in-app admin flag is cleared again', cleared.data);
  const afterClear = await call('/staff-center/me', { token: token2 });
  ok(
    afterClear.data.full === false &&
      !(afterClear.data.permissions ?? []).includes('staff.assign') &&
      !(afterClear.data.permissions ?? []).includes('staff.manage'),
    'the account is back to its position permissions only (no task review)',
    afterClear.data.permissions
  );

  section('Badge conditions');
  const before = await call('/badges?only=owned&pageSize=5', { token: member.token });
  ok(
    before.status === 200 &&
      (before.data.mine ?? []).every((row: any) => !row.badge_key.startsWith('badge-rooms-')),
    'the account owns no room badge before opening a room',
    before.data.ownedCount
  );

  const room = await call('/rooms', { method: 'POST', token: member.token, body: { name: `QA staff room ${stamp}` } });
  ok(room.status === 201 || room.status === 200, 'the member opens a real room', room.data);
  const roomId: string = room.data.room?.id ?? room.data.id ?? '';

  const sync = await call('/badges/sync', { method: 'POST', token: member.token, body: {} });
  ok(sync.status === 200, 'the badge sync answers', sync.status);
  ok(
    (sync.data.granted ?? []).some((key: string) => key.startsWith('badge-rooms-')),
    'the room badge is granted because the real condition is met',
    sync.data.granted
  );
  ok((sync.data.granted ?? []).length > 0, 'the member now owns badges', (sync.data.granted ?? []).length);

  const forged = await call('/badges/primary', { method: 'POST', token: member.token, body: { badgeKey: 'badge-staff-founder' } });
  ok(forged.status === 403 && forged.data.code === 'badge_not_owned', 'an unowned badge cannot be worn', forged.data);

  const ownKey: string = (sync.data.granted ?? [])[0];
  const wear = await call('/badges/primary', { method: 'POST', token: member.token, body: { badgeKey: ownKey } });
  ok(wear.status === 200 && wear.data.primary?.key === ownKey, 'an owned badge can be worn', wear.data);
  const publicProfile = await call(`/badges/users/${member.id}`, { token: token2 });
  ok(
    publicProfile.status === 200 && publicProfile.data.primary?.key === ownKey,
    'the worn badge shows on the public profile',
    publicProfile.data.primary
  );

  section('Badge administration');
  const created = await call('/admin/badges', {
    method: 'POST',
    token: adminToken,
    body: {
      key: `badge-qa-${stamp}`,
      nameAr: `وسام اختبار ${stamp}`,
      category: 'activity',
      rarity: 'imperial',
      design: { shape: 'crown', emblem: 'trophy', ornament: 'double', pattern: 'rays', gems: 3, animated: true },
      conditionKind: 'manual',
      conditionText: 'وسام اختبار',
    },
  });
  ok(created.status === 201 && created.data.badge?.key === `badge-qa-${stamp}`, 'an admin creates a badge', created.data);

  const patched = await call(`/admin/badges/badge-qa-${stamp}`, {
    method: 'PATCH',
    token: adminToken,
    body: { nameAr: `وسام اختبار معدّل ${stamp}`, rarity: 'secret' },
  });
  ok(patched.status === 200 && patched.data.badge?.rarity === 'secret', 'an admin edits its name and rarity', patched.data.badge?.rarity);

  const grantBadge = await call('/admin/badges/grant', {
    method: 'POST',
    token: adminToken,
    body: { userId: member.username, badgeKey: `badge-qa-${stamp}`, reason: 'QA grant' },
  });
  ok(grantBadge.status === 200 && grantBadge.data.granted === true, 'an admin grants it by numeric account ID', grantBadge.data);
  const duplicate = await call('/admin/badges/grant', {
    method: 'POST',
    token: adminToken,
    body: { userId: member.username, badgeKey: `badge-qa-${stamp}`, reason: 'QA grant again' },
  });
  ok(duplicate.status === 200 && duplicate.data.granted === false, 'a repeated grant does not duplicate the badge', duplicate.data);

  const holders = await call(`/admin/badges/badge-qa-${stamp}/holders`, { token: adminToken });
  ok(holders.status === 200 && (holders.data.holders ?? []).length === 1, 'the holders list is real', (holders.data.holders ?? []).length);

  const revokeNoReason = await call('/admin/badges/revoke', {
    method: 'POST',
    token: adminToken,
    body: { userId: member.username, badgeKey: `badge-qa-${stamp}` },
  });
  ok(revokeNoReason.status === 400, 'revoking requires a written reason', revokeNoReason.data);
  const revoked = await call('/admin/badges/revoke', {
    method: 'POST',
    token: adminToken,
    body: { userId: member.username, badgeKey: `badge-qa-${stamp}`, reason: 'QA revoke' },
  });
  ok(revoked.status === 200 && revoked.data.revoked === true, 'an admin revokes it with a reason', revoked.data);
  const holdersAfter = await call(`/admin/badges/badge-qa-${stamp}/holders`, { token: adminToken });
  ok((holdersAfter.data.holders ?? []).length === 0, 'the holders list is empty after the revocation', (holdersAfter.data.holders ?? []).length);

  section('Tasks');
  const task = await call('/admin/staff/tasks', {
    method: 'POST',
    token: adminToken,
    body: { title: `مهمة اختبار ${stamp}`, details: 'QA', department: 'rooms', priority: 'high', assignedTo: staffId },
  });
  ok(task.status === 201 && Boolean(task.data.taskId), 'an admin creates a task for the position', task.data);
  const taskId: string = task.data.taskId;
  const myTasks = await call('/staff-center/tasks', { token: token2 });
  ok(
    (myTasks.data.tasks ?? []).some((row: any) => row.id === taskId),
    'the assigned staff member sees the task',
    (myTasks.data.tasks ?? []).length
  );
  const start = await call(`/staff-center/tasks/${taskId}`, { method: 'PATCH', token: token2, body: { status: 'in_progress' } });
  ok(start.status === 200, 'the staff member starts the task', start.data);
  const selfComplete = await call(`/staff-center/tasks/${taskId}`, { method: 'PATCH', token: token2, body: { status: 'completed' } });
  ok(selfComplete.status === 403, 'completing a task needs the review permission', selfComplete.data);
  const review = await call(`/admin/staff/tasks/${taskId}`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'completed', note: 'QA review' },
  });
  ok(review.status === 200, 'the administration completes it', review.data);

  section('Audit log & append-only');
  const logs = await call('/admin/staff/logs', { token: adminToken });
  ok(logs.status === 200 && (logs.data.logs ?? []).length > 0, 'the audit log records the actions', (logs.data.logs ?? []).length);
  const actions: string[] = (logs.data.logs ?? []).map((row: any) => row.action);
  ok(actions.includes('staff.appoint'), 'the appointment is in the log', actions.slice(0, 6));
  ok(actions.includes('permission.grant') && actions.includes('permission.revoke'), 'permission grants and revokes are logged');
  ok(actions.includes('badge.grant') && actions.includes('badge.revoke'), 'badge grants and revokes are logged');
  const deleteLogs = await call('/admin/staff/logs', { method: 'DELETE', token: adminToken });
  ok(deleteLogs.status === 405, 'there is no route that deletes the log', deleteLogs.status);

  section('Suspension');
  const suspend = await call(`/admin/staff/members/${staffId}`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'suspended', reason: 'QA suspension' },
  });
  ok(suspend.status === 200 && suspend.data.member?.status === 'suspended', 'a staff member is suspended', suspend.data.member?.status);
  const suspendedCenter = await call('/staff-center/me', { token: token2 });
  ok(
    suspendedCenter.status === 401 || (suspendedCenter.data.staff === false && suspendedCenter.data.reason === 'suspended'),
    'a suspended account loses the dashboard and its session',
    suspendedCenter.data
  );
  const reactivate = await call(`/admin/staff/members/${staffId}`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'active', reason: 'QA reactivation' },
  });
  ok(reactivate.status === 200 && reactivate.data.member?.status === 'active', 'the staff member is reactivated', reactivate.data.member?.status);

  section('Cleanup');
  if (roomId) {
    const removed = await call(`/admin/rooms/${roomId}`, { method: 'DELETE', token: adminToken });
    ok(removed.status === 200 || removed.status === 204, 'the test room is removed', removed.status);
  }
  const badgeDelete = await call(`/admin/badges/badge-qa-${stamp}`, { method: 'DELETE', token: adminToken });
  ok(badgeDelete.status === 200 && badgeDelete.data.deleted === true, 'the test badge is removed', badgeDelete.data);
  const finalToken = await signIn(manager);
  // Sequential on purpose: two simultaneous account deletions deadlock on the
  // shared rows they both clean up.
  const deletions = [
    await call('/auth/me', { method: 'DELETE', token: finalToken, body: { password: manager.password } }),
    await call('/auth/me', { method: 'DELETE', token: member.token, body: { password: member.password } }),
  ];
  ok(deletions.every((result) => result.status === 200), 'test accounts deleted', deletions.map((row) => row.status));
  const staffAfter = await call('/admin/staff/overview', { token: adminToken });
  ok(
    !(staffAfter.data.staff ?? []).some((row: any) => row.userId === manager.id),
    'the staff row is gone with its account'
  );

  console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error('\nStaff/badges run crashed:', error);
  process.exit(1);
});
