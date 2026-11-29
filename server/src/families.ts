import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { notify, notifyWith } from './notify';
import { emitToUsers } from './realtime';
import { moderateTextForUser } from './security/service';
import { HttpError, isUuid } from './utils';

/**
 * «العائلات» — groups of members with a leader, deputies and moderators.
 *
 * One active family per member is enforced by the unique index on
 * `family_members.user_id`. Roles rank leader → deputy → moderator → member, and
 * every management action re-checks the caller's role on the server (the client
 * never decides who may kick whom).
 *
 * Family points are the activity score used by the ranking: +50 when a member
 * joins, +1 for every family message, plus admin adjustments. The level is a pure
 * function of the points, so it can always be recomputed.
 */

export const FAMILY_ROLES = ['leader', 'deputy', 'moderator', 'member'] as const;
export type FamilyRole = (typeof FAMILY_ROLES)[number];

const ROLE_RANK: Record<FamilyRole, number> = {
  leader: 4,
  deputy: 3,
  moderator: 2,
  member: 1,
};

interface FamilyRow {
  id: string;
  name: string;
  description: string;
  avatar_url: string | null;
  leader_id: string;
  points: number;
  status: 'active' | 'suspended';
  created_at: string;
}

export function familyLevel(points: number): number {
  return Math.floor(Math.max(0, points) / 500) + 1;
}

async function myMembership(userId: string): Promise<{ family_id: string; role: FamilyRole } | null> {
  return one<{ family_id: string; role: FamilyRole }>(
    'SELECT family_id, role FROM family_members WHERE user_id = $1',
    [userId]
  );
}

function serializeFamily(row: FamilyRow & { members?: number; pending?: number }) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    avatarUrl: row.avatar_url,
    leaderId: row.leader_id,
    points: Number(row.points),
    level: familyLevel(Number(row.points)),
    members: Number(row.members ?? 0),
    pending: Number(row.pending ?? 0),
    status: row.status,
    createdAt: row.created_at,
  };
}

/** Text moderation shared by the family name, description and chat. */
async function assertClean(userId: string, text: string, surface: string): Promise<void> {
  const verdict = await moderateTextForUser({ userId, text, surface });
  if (!verdict.allowed) {
    throw new HttpError(422, verdict.reason || 'المحتوى مخالف', 'content_blocked');
  }
}

/** My family, the families board and my pending request count. */
export async function familyOverview(userId: string) {
  const mine = await myMembership(userId);
  const myFamily = mine
    ? await one<FamilyRow & { members: number; pending: number }>(
        `SELECT f.*,
                (SELECT count(*)::int FROM family_members m WHERE m.family_id = f.id) AS members,
                (SELECT count(*)::int FROM family_requests r WHERE r.family_id = f.id AND r.status = 'pending') AS pending
         FROM families f WHERE f.id = $1`,
        [mine.family_id]
      )
    : null;

  const families = await q<FamilyRow & { members: number }>(
    `SELECT f.*, (SELECT count(*)::int FROM family_members m WHERE m.family_id = f.id) AS members
     FROM families f WHERE f.status = 'active'
     ORDER BY f.points DESC, f.created_at ASC LIMIT 50`
  );

  return {
    myFamily: myFamily ? { ...serializeFamily(myFamily), myRole: mine!.role } : null,
    families: families.map(serializeFamily),
    pendingRequests:
      myFamily && ROLE_RANK[mine!.role] >= ROLE_RANK.moderator ? Number(myFamily.pending) : 0,
  };
}

/** One family page: members, my role, pending requests (staff) and the family chat. */
export async function familyDetail(familyId: string, userId: string) {
  if (!isUuid(familyId)) throw new HttpError(404, 'Family not found', 'family_not_found');
  const family = await one<FamilyRow & { members: number }>(
    `SELECT f.*, (SELECT count(*)::int FROM family_members m WHERE m.family_id = f.id) AS members
     FROM families f WHERE f.id = $1`,
    [familyId]
  );
  if (!family) throw new HttpError(404, 'Family not found', 'family_not_found');

  const members = await q<{
    user_id: string;
    role: FamilyRole;
    points: number;
    joined_at: string;
    display_name: string | null;
    username: string | null;
    avatar_url: string | null;
    level: number | null;
  }>(
    `SELECT m.user_id, m.role, m.points, m.joined_at,
            u.display_name, u.username, u.avatar_url, u.level
     FROM family_members m JOIN users u ON u.id = m.user_id
     WHERE m.family_id = $1
     ORDER BY CASE m.role
                WHEN 'leader' THEN 1 WHEN 'deputy' THEN 2
                WHEN 'moderator' THEN 3 ELSE 4 END,
              m.joined_at ASC`,
    [familyId]
  );
  const mine = members.find((member) => member.user_id === userId) ?? null;
  // A suspended family stays visible to its own members only.
  if (family.status !== 'active' && !mine) {
    throw new HttpError(404, 'Family not found', 'family_not_found');
  }
  const staff = mine ? ROLE_RANK[mine.role] >= ROLE_RANK.moderator : false;

  const requests = staff
    ? await q<{
        id: string;
        user_id: string;
        created_at: string;
        display_name: string | null;
        username: string | null;
        avatar_url: string | null;
        level: number | null;
      }>(
        `SELECT r.id, r.user_id, r.created_at, u.display_name, u.username, u.avatar_url, u.level
         FROM family_requests r JOIN users u ON u.id = r.user_id
         WHERE r.family_id = $1 AND r.status = 'pending'
         ORDER BY r.created_at ASC`,
        [familyId]
      )
    : [];

  const messages = mine
    ? await q<{
        id: string;
        user_id: string;
        body: string;
        created_at: string;
        display_name: string | null;
        username: string | null;
        avatar_url: string | null;
      }>(
        `SELECT m.id, m.user_id, m.body, m.created_at, u.display_name, u.username, u.avatar_url
         FROM family_messages m JOIN users u ON u.id = m.user_id
         WHERE m.family_id = $1
         ORDER BY m.created_at DESC LIMIT 60`,
        [familyId]
      )
    : [];

  return {
    family: {
      ...serializeFamily({ ...family, members: members.length }),
      myRole: mine?.role ?? null,
    },
    members: members.map((member) => ({
      id: member.user_id,
      displayName: member.display_name || member.username || '',
      avatarUrl: member.avatar_url,
      level: Number(member.level ?? 1) || 1,
      role: member.role,
      points: Number(member.points),
      joinedAt: member.joined_at,
      isMe: member.user_id === userId,
    })),
    requests: requests.map((request) => ({
      id: request.id,
      userId: request.user_id,
      displayName: request.display_name || request.username || '',
      avatarUrl: request.avatar_url,
      level: Number(request.level ?? 1) || 1,
      createdAt: request.created_at,
    })),
    messages: messages
      .map((message) => ({
        id: message.id,
        userId: message.user_id,
        displayName: message.display_name || message.username || '',
        avatarUrl: message.avatar_url,
        body: message.body,
        createdAt: message.created_at,
        isMe: message.user_id === userId,
      }))
      .reverse(),
  };
}

/** Creates a family with the caller as its leader. */
export async function createFamily(
  userId: string,
  input: { name: string; description?: string; avatarUrl?: string | null }
) {
  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 24);
  if (name.length < 3) throw new HttpError(400, 'اسم العائلة قصير جداً', 'invalid_name');
  const description = String(input.description ?? '').trim().slice(0, 200);

  const existing = await myMembership(userId);
  if (existing) throw new HttpError(409, 'أنت عضو في عائلة بالفعل', 'already_in_family');

  await assertClean(userId, `${name} ${description}`, 'family');

  return tx(async (client: PoolClient) => {
    const duplicate = await client.query('SELECT 1 FROM families WHERE lower(name) = lower($1)', [name]);
    if (duplicate.rowCount) throw new HttpError(409, 'اسم العائلة مستخدم', 'family_exists');
    const { rows } = await client.query<FamilyRow>(
      `INSERT INTO families (name, description, avatar_url, leader_id, points)
       VALUES ($1, $2, $3, $4, 50) RETURNING *`,
      [name, description, input.avatarUrl ?? null, userId]
    );
    await client.query(
      `INSERT INTO family_members (family_id, user_id, role, points) VALUES ($1, $2, 'leader', 10)`,
      [rows[0].id, userId]
    );
    return serializeFamily({ ...rows[0], members: 1 });
  });
}

/** Sends a join request to a family (one pending request per member). */
export async function requestJoin(userId: string, familyId: string) {
  if (!isUuid(familyId)) throw new HttpError(404, 'Family not found', 'family_not_found');
  const family = await one<FamilyRow>('SELECT * FROM families WHERE id = $1', [familyId]);
  if (!family || family.status !== 'active') {
    throw new HttpError(404, 'Family not found', 'family_not_found');
  }
  if (await myMembership(userId)) {
    throw new HttpError(409, 'أنت عضو في عائلة بالفعل', 'already_in_family');
  }
  const blocked = await one(
    `SELECT 1 FROM family_requests
     WHERE family_id = $1 AND user_id = $2 AND status = 'blocked'`,
    [familyId, userId]
  );
  if (blocked) throw new HttpError(403, 'طلبك محظور من هذه العائلة', 'request_blocked');

  await q(
    `INSERT INTO family_requests (family_id, user_id) VALUES ($1, $2)
     ON CONFLICT (family_id, user_id) WHERE status = 'pending' DO NOTHING`,
    [familyId, userId]
  );
  await notify(
    family.leader_id,
    'family_request',
    'طلب انضمام جديد',
    'هناك عضو جديد يطلب الانضمام إلى عائلتك',
    { familyId }
  );
  return { ok: true };
}

/** Leader/deputy/moderator accepts or rejects one pending request. */
export async function decideRequest(actorId: string, requestId: string, accept: boolean) {
  if (!isUuid(requestId)) throw new HttpError(404, 'Request not found', 'request_not_found');
  return tx(async (client: PoolClient) => {
    const { rows } = await client.query<{ id: string; family_id: string; user_id: string; status: string }>(
      'SELECT * FROM family_requests WHERE id = $1 FOR UPDATE',
      [requestId]
    );
    const request = rows[0];
    if (!request || request.status !== 'pending') {
      throw new HttpError(404, 'Request not found', 'request_not_found');
    }
    const actor = await client.query<{ role: FamilyRole }>(
      'SELECT role FROM family_members WHERE family_id = $1 AND user_id = $2',
      [request.family_id, actorId]
    );
    if (!actor.rows[0] || ROLE_RANK[actor.rows[0].role] < ROLE_RANK.moderator) {
      throw new HttpError(403, 'لا تملك صلاحية', 'forbidden');
    }
    if (!accept) {
      await client.query(
        `UPDATE family_requests SET status = 'rejected', decided_at = now() WHERE id = $1`,
        [requestId]
      );
      await notifyWith(client, request.user_id, 'family_request', 'تم رفض طلب الانضمام', 'لم يتم قبول طلبك في هذه العائلة');
      return { ok: true };
    }
    const other = await client.query('SELECT 1 FROM family_members WHERE user_id = $1', [request.user_id]);
    if (other.rowCount) {
      await client.query(
        `UPDATE family_requests SET status = 'rejected', decided_at = now() WHERE id = $1`,
        [requestId]
      );
      throw new HttpError(409, 'العضو في عائلة أخرى', 'already_in_family');
    }
    await client.query(
      `INSERT INTO family_members (family_id, user_id, role) VALUES ($1, $2, 'member')`,
      [request.family_id, request.user_id]
    );
    await client.query(
      `UPDATE family_requests SET status = 'accepted', decided_at = now() WHERE id = $1`,
      [requestId]
    );
    await client.query('UPDATE families SET points = points + 50, updated_at = now() WHERE id = $1', [
      request.family_id,
    ]);
    const family = await client.query<{ name: string }>('SELECT name FROM families WHERE id = $1', [
      request.family_id,
    ]);
    await notifyWith(
      client,
      request.user_id,
      'family_joined',
      'تم قبولك في العائلة',
      `أصبحت عضواً في عائلة «${family.rows[0]?.name ?? ''}»`,
      { familyId: request.family_id }
    );
    return { ok: true };
  });
}

/** Leader (any role) or deputy (moderator/member only) changes one member's role. */
export async function setMemberRole(
  actorId: string,
  familyId: string,
  targetId: string,
  role: FamilyRole
) {
  if (!FAMILY_ROLES.includes(role)) throw new HttpError(400, 'Invalid role', 'invalid_role');
  const actor = await one<{ role: FamilyRole }>(
    'SELECT role FROM family_members WHERE family_id = $1 AND user_id = $2',
    [familyId, actorId]
  );
  if (!actor) throw new HttpError(403, 'لا تملك صلاحية', 'forbidden');
  if (targetId === actorId) throw new HttpError(400, 'لا يمكنك تغيير رتبتك', 'invalid_target');
  if (actor.role === 'leader') {
    if (role === 'leader') throw new HttpError(400, 'استخدم نقل القيادة', 'use_transfer');
  } else if (actor.role === 'deputy') {
    if (ROLE_RANK[role] > ROLE_RANK.moderator) {
      throw new HttpError(403, 'لا تملك صلاحية', 'forbidden');
    }
  } else {
    throw new HttpError(403, 'لا تملك صلاحية', 'forbidden');
  }
  const rows = await q<{ user_id: string }>(
    `UPDATE family_members SET role = $3 WHERE family_id = $1 AND user_id = $2 RETURNING user_id`,
    [familyId, targetId, role]
  );
  if (!rows[0]) throw new HttpError(404, 'Member not found', 'member_not_found');
  await notify(targetId, 'family_role', 'تغيّرت رتبتك', `رتبتك الجديدة: ${role}`, { familyId });
  return { ok: true };
}

/** The leader hands the family over to another member. */
export async function transferLeadership(actorId: string, familyId: string, targetId: string) {
  if (actorId === targetId) throw new HttpError(400, 'اختر عضواً آخر', 'invalid_target');
  return tx(async (client: PoolClient) => {
    const actor = await client.query<{ role: FamilyRole }>(
      'SELECT role FROM family_members WHERE family_id = $1 AND user_id = $2',
      [familyId, actorId]
    );
    if (actor.rows[0]?.role !== 'leader') {
      throw new HttpError(403, 'القائد فقط ينقل القيادة', 'forbidden');
    }
    const target = await client.query('SELECT 1 FROM family_members WHERE family_id = $1 AND user_id = $2', [
      familyId,
      targetId,
    ]);
    if (!target.rowCount) throw new HttpError(404, 'Member not found', 'member_not_found');
    await client.query(
      `UPDATE family_members SET role = 'deputy' WHERE family_id = $1 AND user_id = $2`,
      [familyId, actorId]
    );
    await client.query(
      `UPDATE family_members SET role = 'leader' WHERE family_id = $1 AND user_id = $2`,
      [familyId, targetId]
    );
    await client.query('UPDATE families SET leader_id = $2, updated_at = now() WHERE id = $1', [
      familyId,
      targetId,
    ]);
    await notifyWith(
      client,
      targetId,
      'family_leader',
      'أصبحت قائد العائلة',
      'تم نقل قيادة العائلة إليك',
      { familyId }
    );
    return { ok: true };
  });
}

/** Removes a member; `block` also refuses every future join request from them. */
export async function kickMember(
  actorId: string,
  familyId: string,
  targetId: string,
  block: boolean
) {
  if (actorId === targetId) throw new HttpError(400, 'اختر عضواً آخر', 'invalid_target');
  return tx(async (client: PoolClient) => {
    const actor = await client.query<{ role: FamilyRole }>(
      'SELECT role FROM family_members WHERE family_id = $1 AND user_id = $2',
      [familyId, actorId]
    );
    const target = await client.query<{ role: FamilyRole }>(
      'SELECT role FROM family_members WHERE family_id = $1 AND user_id = $2',
      [familyId, targetId]
    );
    if (!actor.rows[0] || !target.rows[0]) {
      throw new HttpError(404, 'Member not found', 'member_not_found');
    }
    if (target.rows[0].role === 'leader') {
      throw new HttpError(403, 'لا يمكن طرد القائد', 'forbidden');
    }
    if (ROLE_RANK[actor.rows[0].role] <= ROLE_RANK[target.rows[0].role]) {
      throw new HttpError(403, 'لا تملك صلاحية', 'forbidden');
    }
    await client.query('DELETE FROM family_members WHERE family_id = $1 AND user_id = $2', [
      familyId,
      targetId,
    ]);
    if (block) {
      await client.query(
        `INSERT INTO family_requests (family_id, user_id, status, decided_at)
         SELECT $1, $2, 'blocked', now()
         WHERE NOT EXISTS (
           SELECT 1 FROM family_requests
           WHERE family_id = $1 AND user_id = $2 AND status = 'blocked'
         )`,
        [familyId, targetId]
      );
    }
    await notifyWith(
      client,
      targetId,
      'family_kicked',
      'تم إخراجك من العائلة',
      block ? 'تم إخراجك وحظر انضمامك مستقبلاً' : 'تم إخراجك من العائلة',
      { familyId }
    );
    return { ok: true };
  });
}

/** A member leaves; the leader must transfer the family first. */
export async function leaveFamily(userId: string) {
  const mine = await myMembership(userId);
  if (!mine) throw new HttpError(404, 'لست عضواً في عائلة', 'not_member');
  if (mine.role === 'leader') {
    throw new HttpError(409, 'انقل القيادة قبل المغادرة', 'transfer_first');
  }
  await q('DELETE FROM family_members WHERE user_id = $1', [userId]);
  return { ok: true };
}

/** Leader or deputy edits the family's name, description or picture. */
export async function updateFamily(
  actorId: string,
  familyId: string,
  patch: { name?: string; description?: string; avatarUrl?: string | null }
) {
  const actor = await one<{ role: FamilyRole }>(
    'SELECT role FROM family_members WHERE family_id = $1 AND user_id = $2',
    [familyId, actorId]
  );
  if (!actor || ROLE_RANK[actor.role] < ROLE_RANK.deputy) {
    throw new HttpError(403, 'لا تملك صلاحية', 'forbidden');
  }
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (sql: string, value: unknown) => {
    values.push(value);
    sets.push(`${sql} = $${values.length}`);
  };
  if (patch.name !== undefined) {
    const name = String(patch.name).trim().replace(/\s+/g, ' ').slice(0, 24);
    if (name.length < 3) throw new HttpError(400, 'اسم العائلة قصير جداً', 'invalid_name');
    await assertClean(actorId, name, 'family');
    const duplicate = await one('SELECT 1 FROM families WHERE lower(name) = lower($1) AND id <> $2', [
      name,
      familyId,
    ]);
    if (duplicate) throw new HttpError(409, 'اسم العائلة مستخدم', 'family_exists');
    add('name', name);
  }
  if (patch.description !== undefined) {
    const description = String(patch.description).trim().slice(0, 200);
    await assertClean(actorId, description, 'family');
    add('description', description);
  }
  if (patch.avatarUrl !== undefined) add('avatar_url', patch.avatarUrl);
  if (!sets.length) throw new HttpError(400, 'Nothing to update', 'empty_patch');
  values.push(familyId);
  await q(`UPDATE families SET ${sets.join(', ')}, updated_at = now() WHERE id = $${values.length}`, values);
  return { ok: true };
}

/** One family chat message, pushed live to every member. */
export async function sendFamilyMessage(userId: string, familyId: string, body: string) {
  const mine = await myMembership(userId);
  if (!mine || mine.family_id !== familyId) {
    throw new HttpError(403, 'الأعضاء فقط يكتبون في دردشة العائلة', 'not_member');
  }
  const text = String(body ?? '').trim().slice(0, 500);
  if (!text) throw new HttpError(400, 'الرسالة فارغة', 'empty_message');
  await assertClean(userId, text, 'family_chat');
  const row = await one<{ id: string; created_at: string }>(
    `INSERT INTO family_messages (family_id, user_id, body) VALUES ($1, $2, $3)
     RETURNING id, created_at`,
    [familyId, userId, text]
  );
  const user = await one<{ display_name: string | null; username: string | null; avatar_url: string | null }>(
    'SELECT display_name, username, avatar_url FROM users WHERE id = $1',
    [userId]
  );
  await q('UPDATE family_members SET points = points + 1 WHERE family_id = $1 AND user_id = $2', [
    familyId,
    userId,
  ]);
  await q('UPDATE families SET points = points + 1, updated_at = now() WHERE id = $1', [familyId]);
  const members = await q<{ user_id: string }>('SELECT user_id FROM family_members WHERE family_id = $1', [
    familyId,
  ]);
  emitToUsers(
    members.map((member) => member.user_id),
    'family_message',
    {
      familyId,
      message: {
        id: row?.id,
        userId,
        displayName: user?.display_name || user?.username || '',
        avatarUrl: user?.avatar_url ?? null,
        body: text,
        createdAt: row?.created_at,
      },
    }
  );
  return { ok: true };
}

/** The families board, ordered by points (activity) or by size. */
export async function familyRanking(sort: 'points' | 'members') {
  const order = sort === 'members' ? 'members DESC, f.points DESC' : 'f.points DESC, members DESC';
  const rows = await q<FamilyRow & { members: number }>(
    `SELECT f.*, (SELECT count(*)::int FROM family_members m WHERE m.family_id = f.id) AS members
     FROM families f WHERE f.status = 'active'
     ORDER BY ${order} LIMIT 50`
  );
  return rows.map((row, index) => ({ rank: index + 1, ...serializeFamily(row) }));
}

/** Admin: every family with its leader and pending request count. */
export async function adminFamilies(search: string) {
  const term = search.trim();
  const rows = await q<
    FamilyRow & { members: number; pending: number; leader_name: string | null; leader_username: string | null }
  >(
    `SELECT f.*,
            (SELECT count(*)::int FROM family_members m WHERE m.family_id = f.id) AS members,
            (SELECT count(*)::int FROM family_requests r WHERE r.family_id = f.id AND r.status = 'pending') AS pending,
            u.display_name AS leader_name, u.username AS leader_username
     FROM families f LEFT JOIN users u ON u.id = f.leader_id
     WHERE ($1 = '' OR f.name ILIKE $2 OR u.display_name ILIKE $2 OR u.username ILIKE $2)
     ORDER BY f.created_at DESC LIMIT 100`,
    [term, `%${term}%`]
  );
  return rows.map((row) => ({
    ...serializeFamily(row),
    leaderName: row.leader_name || row.leader_username || '',
  }));
}

/** Admin: one family with its members and pending requests. */
export async function adminFamilyDetail(familyId: string) {
  if (!isUuid(familyId)) throw new HttpError(404, 'Family not found', 'family_not_found');
  const family = await one<FamilyRow>('SELECT * FROM families WHERE id = $1', [familyId]);
  if (!family) throw new HttpError(404, 'Family not found', 'family_not_found');
  const members = await q<{
    user_id: string;
    role: FamilyRole;
    points: number;
    display_name: string | null;
    username: string | null;
  }>(
    `SELECT m.user_id, m.role, m.points, u.display_name, u.username
     FROM family_members m JOIN users u ON u.id = m.user_id
     WHERE m.family_id = $1 ORDER BY m.role, m.joined_at`,
    [familyId]
  );
  const requests = await q<{ id: string; user_id: string; status: string; created_at: string; display_name: string | null; username: string | null }>(
    `SELECT r.id, r.user_id, r.status, r.created_at, u.display_name, u.username
     FROM family_requests r JOIN users u ON u.id = r.user_id
     WHERE r.family_id = $1 ORDER BY r.created_at DESC LIMIT 100`,
    [familyId]
  );
  return {
    family: serializeFamily({ ...family, members: members.length }),
    members: members.map((member) => ({
      id: member.user_id,
      displayName: member.display_name || member.username || '',
      role: member.role,
      points: Number(member.points),
    })),
    requests: requests.map((request) => ({
      id: request.id,
      userId: request.user_id,
      displayName: request.display_name || request.username || '',
      status: request.status,
      createdAt: request.created_at,
    })),
  };
}

/** Admin: rename, re-point, suspend or delete a family. */
export async function adminUpdateFamily(
  familyId: string,
  patch: { name?: string; description?: string; avatarUrl?: string | null; status?: 'active' | 'suspended'; points?: number }
) {
  if (!isUuid(familyId)) throw new HttpError(404, 'Family not found', 'family_not_found');
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (sql: string, value: unknown) => {
    values.push(value);
    sets.push(`${sql} = $${values.length}`);
  };
  if (patch.name !== undefined) {
    const name = String(patch.name).trim().slice(0, 24);
    if (name.length < 3) throw new HttpError(400, 'اسم العائلة قصير جداً', 'invalid_name');
    const duplicate = await one('SELECT 1 FROM families WHERE lower(name) = lower($1) AND id <> $2', [
      name,
      familyId,
    ]);
    if (duplicate) throw new HttpError(409, 'اسم العائلة مستخدم', 'family_exists');
    add('name', name);
  }
  if (patch.description !== undefined) add('description', String(patch.description).trim().slice(0, 200));
  if (patch.avatarUrl !== undefined) add('avatar_url', patch.avatarUrl);
  if (patch.status !== undefined) {
    if (patch.status !== 'active' && patch.status !== 'suspended') {
      throw new HttpError(400, 'Invalid status', 'invalid_status');
    }
    add('status', patch.status);
  }
  if (patch.points !== undefined) {
    const points = Math.trunc(Number(patch.points));
    if (!Number.isFinite(points) || points < 0) {
      throw new HttpError(400, 'Invalid points', 'invalid_points');
    }
    add('points', points);
  }
  if (!sets.length) throw new HttpError(400, 'Nothing to update', 'empty_patch');
  values.push(familyId);
  await q(`UPDATE families SET ${sets.join(', ')}, updated_at = now() WHERE id = $${values.length}`, values);
  return { ok: true };
}

/** Admin: deletes a family and everything that belongs to it. */
export async function adminDeleteFamily(familyId: string) {
  if (!isUuid(familyId)) throw new HttpError(404, 'Family not found', 'family_not_found');
  const deleted = await q('DELETE FROM families WHERE id = $1 RETURNING id', [familyId]);
  if (!deleted.length) throw new HttpError(404, 'Family not found', 'family_not_found');
  return { ok: true };
}
