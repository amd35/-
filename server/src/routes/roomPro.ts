import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { requireAuth, reqUser } from '../auth';
import { one, q } from '../db';
import { broadcast, emitToUser } from '../realtime';
import {
  MAX_SEAT_CAP,
  MIC_TEMPLATES,
  ROOM_MODES,
  ROOM_PERMISSION_LABELS,
  ROOM_PERMISSIONS,
  ROOM_PRIVACY,
  ROOM_STATUS,
  ROOM_TYPES,
  approveSeatRequest,
  assertRoomEntry,
  assertRoomPermission,
  lockAllSeats,
  logRoomAction,
  moveSeat,
  pendingSeatRequests,
  rejectSeatRequest,
  releaseSeatReservation,
  requestSeat,
  cancelSeatRequest,
  reserveSeat,
  roomActivityLog,
  roomAnalytics,
  roomPermissionState,
  roomSeats,
  setModeratorPermission,
  toRoomPermission,
  touchRoom,
  unseatMember,
} from '../roomPro';
import { asyncHandler, HttpError } from '../utils';

/**
 * «نظام الغرف الصوتية الاحترافي» — the premium room routes.
 *
 * Mounted on `/api/rooms` **before** the main room router, so the paths here
 * (`/discovery`, `/:id/seats`, …) are matched before the generic `/:id`.
 * Every route re-checks the caller's real room permission on the server.
 */
const router = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function roomId(value: string): string {
  if (!UUID.test(value)) throw new HttpError(404, 'Room not found', 'room_not_found');
  return value;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.round(parsed), min), max);
}

function pick<T extends readonly string[]>(list: T, value: unknown, fallback: T[number]): T[number] {
  const text = String(value ?? '').trim();
  return (list as readonly string[]).includes(text) ? (text as T[number]) : fallback;
}

/** Keeps the current value when the client sends something the catalog does not know. */
function keepValid(list: readonly string[], value: unknown, current: string): string {
  const text = String(value ?? '').trim();
  return list.includes(text) ? text : current;
}

async function ownerOf(id: string): Promise<string | null> {
  const row = await one<{ owner_id: string | null }>('SELECT owner_id FROM rooms WHERE id = $1', [id]);
  if (!row) throw new HttpError(404, 'Room not found', 'room_not_found');
  return row.owner_id;
}

// ---------------------------------------------------------------------------
// Discovery — the real rooms, sorted by real activity.
// ---------------------------------------------------------------------------
router.get(
  '/discovery',
  asyncHandler(async (req, res) => {
    const type = String(req.query.type ?? '').trim();
    const privacy = String(req.query.privacy ?? '').trim();
    const language = String(req.query.language ?? '').trim();
    const search = String(req.query.q ?? '').trim();
    const sort = pick(['active', 'new', 'popular', 'following'] as const, req.query.sort, 'active');
    const minPeople = clampInt(req.query.minPeople, 0, 100000, 0);
    const limit = clampInt(req.query.limit, 1, 60, 30);

    const rows = await q<{
      id: string;
      name: string;
      description: string;
      avatar_url: string | null;
      cover_url: string | null;
      code: string | null;
      room_type: string;
      privacy: string;
      language: string;
      status: string;
      mode: string;
      level_xp: number;
      created_at: string;
      last_active_at: string;
      owner_name: string | null;
      present: number;
      members: number;
      messages: number;
      gifts: number;
      followers: number;
    }>(
      `SELECT r.id, r.name, r.description, r.avatar_url, r.cover_url, r.code, r.room_type, r.privacy,
              r.language, r.status, r.mode, r.level_xp, r.created_at, r.last_active_at,
              u.display_name AS owner_name,
              (SELECT count(*)::int FROM room_presence p WHERE p.room_id = r.id AND p.left_at IS NULL) AS present,
              (SELECT count(*)::int FROM room_members m WHERE m.room_id = r.id) AS members,
              (SELECT count(*)::int FROM room_messages msg
                WHERE msg.room_id = r.id AND msg.created_at > now() - interval '7 days') AS messages,
              (SELECT count(*)::int FROM gift_sends g
                WHERE g.room_id = r.id AND g.created_at > now() - interval '7 days') AS gifts,
              (SELECT count(*)::int FROM room_follows f WHERE f.room_id = r.id) AS followers
         FROM rooms r
         LEFT JOIN users u ON u.id = r.owner_id
        WHERE r.is_active = true
          AND ($1 = '' OR r.room_type = $1)
          AND ($2 = '' OR r.privacy = $2)
          AND ($3 = '' OR r.language = $3)
          AND ($4 = '' OR r.name ILIKE '%' || $4 || '%' OR COALESCE(r.code, '') = $4)
          AND ($5 = 0 OR (SELECT count(*) FROM room_presence p2 WHERE p2.room_id = r.id AND p2.left_at IS NULL) >= $5)
        ORDER BY
          CASE WHEN $6 = 'new' THEN 0 WHEN $6 = 'popular' THEN 1 WHEN $6 = 'following' THEN 2 ELSE 3 END,
          CASE WHEN $6 = 'new' THEN extract(epoch FROM r.created_at) END DESC NULLS LAST,
          CASE WHEN $6 IN ('active', 'following') THEN
            (SELECT count(*) FROM room_presence p3 WHERE p3.room_id = r.id AND p3.left_at IS NULL) END DESC NULLS LAST,
          CASE WHEN $6 = 'popular' THEN
            (SELECT count(*) FROM room_messages m3
              WHERE m3.room_id = r.id AND m3.created_at > now() - interval '7 days') END DESC NULLS LAST,
          r.last_active_at DESC
        LIMIT $7`,
      [type, privacy, language, search, minPeople, sort, limit]
    );

    res.json({
      sort,
      rooms: rows.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        code: row.code,
        avatarUrl: row.avatar_url,
        coverUrl: row.cover_url,
        roomType: row.room_type,
        privacy: row.privacy,
        language: row.language,
        status: row.status,
        mode: row.mode,
        ownerName: row.owner_name ?? '',
        levelXp: Number(row.level_xp),
        present: Number(row.present),
        members: Number(row.members),
        messages: Number(row.messages),
        gifts: Number(row.gifts),
        followers: Number(row.followers),
        createdAt: row.created_at,
        lastActiveAt: row.last_active_at,
      })),
    });
  })
);

// ---------------------------------------------------------------------------
// Room permissions (the 12 keys) — own state, staff list, grants.
// ---------------------------------------------------------------------------
router.get(
  '/:id/permissions',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    const state = await roomPermissionState(id, me);
    const staff = state.all
      ? await q<{ user_id: string; role: string; display_name: string | null; username: string | null; avatar_url: string | null }>(
          `SELECT r.user_id, r.role, u.display_name, u.username, u.avatar_url
             FROM room_roles r JOIN users u ON u.id = r.user_id
            WHERE r.room_id = $1 ORDER BY r.role, u.display_name`,
          [id]
        )
      : [];

    const staffRows = [];
    for (const row of staff) {
      const entry = await roomPermissionState(id, row.user_id);
      staffRows.push({
        userId: row.user_id,
        role: row.role,
        displayName: row.display_name ?? '',
        accountId: row.username ?? '',
        avatarUrl: row.avatar_url ?? null,
        permissions: entry.permissions,
        all: entry.all,
      });
    }

    res.json({
      me: { role: state.role, permissions: state.permissions, all: state.all },
      catalog: ROOM_PERMISSIONS.map((key) => ({ key, label: ROOM_PERMISSION_LABELS[key] })),
      staff: staffRows,
    });
  })
);

router.post(
  '/:id/moderators/:userId/permissions',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    const owner = await ownerOf(id);
    const mine = await roomPermissionState(id, me);
    if (!mine.all) throw new HttpError(403, 'إدارة صلاحيات المشرفين للمالك فقط', 'not_manager');
    if (req.params.userId === me) throw new HttpError(400, 'لا يمكنك تعديل صلاحياتك بنفسك', 'self_permission');
    if (req.params.userId === owner) throw new HttpError(400, 'صلاحيات المالك غير قابلة للتعديل', 'owner_permission');

    const permission = toRoomPermission(req.body?.permission);
    if (!permission) throw new HttpError(400, 'صلاحية غير معروفة', 'unknown_permission');
    const granted = req.body?.granted !== false;
    const state = await setModeratorPermission(id, req.params.userId, permission, granted, me);
    await logRoomAction(id, me, granted ? 'permission_grant' : 'permission_revoke', {
      targetId: req.params.userId,
      meta: { permission },
    });
    emitToUser(req.params.userId, 'room:permissions', { roomId: id, permissions: state.permissions });
    broadcast('room', { roomId: id });
    res.json({ permissions: state.permissions, all: state.all });
  })
);

// ---------------------------------------------------------------------------
// Seats, requests and reservations — MICROPHONE MANAGEMENT PRO.
// ---------------------------------------------------------------------------
router.get(
  '/:id/seats',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    const [seats, requests, state] = await Promise.all([
      roomSeats(id),
      pendingSeatRequests(id),
      roomPermissionState(id, me),
    ]);
    res.json({
      seats,
      requests,
      can: {
        manageMics: state.all || state.permissions.includes('manage_mics'),
        acceptRequests: state.all || state.permissions.includes('accept_mic_requests'),
        rejectRequests: state.all || state.permissions.includes('reject_mic_requests'),
      },
    });
  })
);

router.post(
  '/:id/mic-requests',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomEntry(id, me);
    const result = await requestSeat(id, me, String(req.body?.note ?? ''));
    if (!result.duplicate) {
      broadcast('room_mic_requests', { roomId: id });
      const staff = await q<{ user_id: string }>('SELECT user_id FROM room_roles WHERE room_id = $1', [id]);
      for (const row of staff) emitToUser(row.user_id, 'room_mic_requests', { roomId: id });
    }
    res.status(201).json({ id: result.id, duplicate: result.duplicate });
  })
);

router.delete(
  '/:id/mic-requests',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    const cancelled = await cancelSeatRequest(id, me);
    if (cancelled) broadcast('room_mic_requests', { roomId: id });
    res.json({ cancelled });
  })
);

router.post(
  '/:id/mic-requests/:requestId/approve',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomPermission(id, me, 'accept_mic_requests');
    const seatId = req.body?.seatId ? String(req.body.seatId) : undefined;
    const result = await approveSeatRequest(id, req.params.requestId, me, seatId);
    await logRoomAction(id, me, 'mic_request_approve', { targetId: result.userId, meta: { position: result.position } });
    emitToUser(result.userId, 'room:mic_approved', { roomId: id, position: result.position });
    broadcast('room', { roomId: id });
    broadcast('room_mic_requests', { roomId: id });
    await touchRoom(id);
    res.json({ userId: result.userId, position: result.position });
  })
);

router.post(
  '/:id/mic-requests/:requestId/reject',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomPermission(id, me, 'reject_mic_requests');
    const result = await rejectSeatRequest(id, req.params.requestId, me, String(req.body?.reason ?? ''));
    await logRoomAction(id, me, 'mic_request_reject', { targetId: result.userId });
    emitToUser(result.userId, 'room:mic_rejected', { roomId: id, reason: String(req.body?.reason ?? '') });
    broadcast('room_mic_requests', { roomId: id });
    res.json({ userId: result.userId });
  })
);

router.post(
  '/:id/seats/lock-all',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomPermission(id, me, 'manage_mics');
    const locked = req.body?.locked !== false;
    await lockAllSeats(id, locked);
    await logRoomAction(id, me, locked ? 'seats_lock_all' : 'seats_unlock_all');
    broadcast('room', { roomId: id });
    res.json({ locked, seats: await roomSeats(id) });
  })
);

router.post(
  '/:id/seats/:seatId/move',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    const targetUserId = req.body?.userId ? String(req.body.userId) : me;
    // Moving somebody else is a moderator action; moving yourself is your own.
    if (targetUserId !== me) await assertRoomPermission(id, me, 'manage_mics');
    await moveSeat(id, targetUserId, String(req.params.seatId));
    await logRoomAction(id, me, 'seat_move', { targetId: targetUserId });
    broadcast('room', { roomId: id });
    await touchRoom(id);
    res.json({ seats: await roomSeats(id) });
  })
);

router.post(
  '/:id/seats/reserve',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomPermission(id, me, 'manage_mics');
    const position = clampInt(req.body?.position, 1, 100, 0);
    if (!position) throw new HttpError(400, 'رقم المقعد مطلوب', 'missing_position');
    const forUserId = String(req.body?.userId ?? me);
    const minutes = clampInt(req.body?.minutes, 0, 24 * 60, 30);
    await reserveSeat(id, position, forUserId, me, minutes);
    await logRoomAction(id, me, 'seat_reserve', { targetId: forUserId, meta: { position, minutes } });
    broadcast('room', { roomId: id });
    res.json({ seats: await roomSeats(id) });
  })
);

router.delete(
  '/:id/seats/:position/reserve',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomPermission(id, me, 'manage_mics');
    await releaseSeatReservation(id, clampInt(req.params.position, 1, 100, 1));
    broadcast('room', { roomId: id });
    res.json({ seats: await roomSeats(id) });
  })
);

/** Removes a member from their seat (mute/manage permission). */
router.post(
  '/:id/seats/:userId/unseat',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    const target = String(req.params.userId);
    if (target !== me) await assertRoomPermission(id, me, 'manage_mics');
    await unseatMember(id, target);
    await logRoomAction(id, me, 'seat_unseat', { targetId: target });
    emitToUser(target, 'room:unseated', { roomId: id });
    broadcast('room', { roomId: id });
    res.json({ seats: await roomSeats(id) });
  })
);

// ---------------------------------------------------------------------------
// Entry gate + premium settings.
// ---------------------------------------------------------------------------
router.post(
  '/:id/entry',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomEntry(id, me, req.body?.password === undefined ? undefined : String(req.body.password));
    res.json({ allowed: true });
  })
);

router.patch(
  '/:id/premium-settings',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomPermission(id, me, 'edit_settings');
    const body = req.body ?? {};

    const current = await one<{
      room_type: string;
      privacy: string;
      max_seats: number;
      mode: string;
      status: string;
      mic_template: string;
    }>('SELECT room_type, privacy, max_seats, mode, status, mic_template FROM rooms WHERE id = $1', [id]);
    if (!current) throw new HttpError(404, 'Room not found', 'room_not_found');

    // An unknown value never overwrites what the room already has.
    const roomType = keepValid(ROOM_TYPES, body.roomType, current.room_type);
    const privacy = keepValid(ROOM_PRIVACY, body.privacy, current.privacy);
    const mode = keepValid(ROOM_MODES, body.mode, current.mode);
    const status = keepValid(ROOM_STATUS, body.status, current.status);
    const maxSeats = body.maxSeats === undefined ? Number(current.max_seats) : clampInt(body.maxSeats, 2, MAX_SEAT_CAP, 20);
    const micTemplate =
      body.micTemplate === undefined ? null : keepValid(MIC_TEMPLATES, body.micTemplate, current.mic_template);

    let passwordHash: string | null | undefined;
    if (body.password !== undefined) {
      const plain = String(body.password ?? '').slice(0, 64);
      passwordHash = plain ? await bcrypt.hash(plain, 10) : null;
    }

    const flags: Record<string, boolean | undefined> = {};
    for (const key of ['allowInvites', 'allowComments', 'allowGifts', 'showMembers', 'entrySound'] as const) {
      if (body[key] !== undefined) flags[key] = Boolean(body[key]);
    }

    await q(
      `UPDATE rooms SET
         room_type = $2,
         privacy = $3,
         mode = $4,
         status = $5,
         max_seats = $6,
         password_hash = CASE WHEN $7::boolean THEN $8 ELSE password_hash END,
         allow_invites = COALESCE($9, allow_invites),
         allow_comments = COALESCE($10, allow_comments),
         allow_gifts = COALESCE($11, allow_gifts),
         show_members = COALESCE($12, show_members),
         entry_sound = COALESCE($13, entry_sound),
         mic_template = COALESCE($14, mic_template)
       WHERE id = $1`,
      [
        id,
        roomType,
        privacy,
        mode,
        status,
        maxSeats,
        passwordHash !== undefined,
        passwordHash ?? null,
        flags.allowInvites ?? null,
        flags.allowComments ?? null,
        flags.allowGifts ?? null,
        flags.showMembers ?? null,
        flags.entrySound ?? null,
        micTemplate,
      ]
    );
    await logRoomAction(id, me, 'settings_update', {
      meta: { roomType, privacy, mode, status, maxSeats, micTemplate, passwordChanged: passwordHash !== undefined },
    });
    broadcast('room', { roomId: id });
    res.json({
      roomType,
      privacy,
      mode,
      status,
      maxSeats,
      micTemplate,
      hasPassword: passwordHash === undefined ? undefined : Boolean(passwordHash),
    });
  })
);

// ---------------------------------------------------------------------------
// Follow / unfollow.
// ---------------------------------------------------------------------------
router.post(
  '/:id/follow',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    const removed = await q('DELETE FROM room_follows WHERE room_id = $1 AND user_id = $2 RETURNING room_id', [id, me]);
    if (removed.length) {
      res.json({ following: false });
      return;
    }
    await q('INSERT INTO room_follows (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, me]);
    res.json({ following: true });
  })
);

router.get(
  '/:id/follow',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    const row = await one('SELECT notify FROM room_follows WHERE room_id = $1 AND user_id = $2', [id, me]);
    res.json({ following: Boolean(row), notify: row ? Boolean((row as { notify: boolean }).notify) : false });
  })
);

// ---------------------------------------------------------------------------
// Activity log + analytics (owner / staff only).
// ---------------------------------------------------------------------------
router.get(
  '/:id/activity',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomPermission(id, me, 'view_logs');
    res.json({ appendOnly: true, logs: await roomActivityLog(id, clampInt(req.query.limit, 1, 200, 60)) });
  })
);

router.get(
  '/:id/analytics',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomPermission(id, me, 'view_logs');
    const range = pick(['day', 'week', 'month'] as const, req.query.range, 'day');
    res.json(await roomAnalytics(id, range));
  })
);

// ---------------------------------------------------------------------------
// «التصويت» — live polls.
// ---------------------------------------------------------------------------
async function pollPayload(id: string, me: string) {
  const rows = await q<{
    id: string;
    question: string;
    options: string[];
    closes_at: string | null;
    closed_at: string | null;
    created_at: string;
    created_by: string | null;
    author: string | null;
  }>(
    `SELECT p.id, p.question, p.options, p.closes_at, p.closed_at, p.created_at, p.created_by,
            u.display_name AS author
       FROM room_polls p LEFT JOIN users u ON u.id = p.created_by
      WHERE p.room_id = $1
      ORDER BY p.created_at DESC
      LIMIT 20`,
    [id]
  );
  const votes = await q<{ poll_id: string; option_index: number; total: number }>(
    `SELECT v.poll_id, v.option_index, count(*)::int AS total
       FROM room_poll_votes v JOIN room_polls p ON p.id = v.poll_id
      WHERE p.room_id = $1 GROUP BY v.poll_id, v.option_index`,
    [id]
  );
  const mine = await q<{ poll_id: string; option_index: number }>(
    `SELECT v.poll_id, v.option_index FROM room_poll_votes v
       JOIN room_polls p ON p.id = v.poll_id WHERE p.room_id = $1 AND v.user_id = $2`,
    [id, me]
  );
  return rows.map((row) => {
    const options = Array.isArray(row.options) ? row.options : [];
    const counts = options.map((_, index) =>
      Number(votes.find((vote) => vote.poll_id === row.id && Number(vote.option_index) === index)?.total ?? 0)
    );
    return {
      id: row.id,
      question: row.question,
      options: options.map((label, index) => ({ label, votes: counts[index] })),
      totalVotes: counts.reduce((sum, value) => sum + value, 0),
      myVote: mine.find((vote) => vote.poll_id === row.id)?.option_index ?? null,
      authorName: row.author ?? '',
      closesAt: row.closes_at,
      closedAt: row.closed_at,
      closed: Boolean(row.closed_at) || (row.closes_at ? new Date(row.closes_at).getTime() < Date.now() : false),
      createdAt: row.created_at,
    };
  });
}

router.get(
  '/:id/polls',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    res.json({ polls: await pollPayload(id, me) });
  })
);

router.post(
  '/:id/polls',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomPermission(id, me, 'manage_events');
    const question = String(req.body?.question ?? '').trim().slice(0, 200);
    const options = (Array.isArray(req.body?.options) ? req.body.options : [])
      .map((value: unknown) => String(value ?? '').trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 6);
    if (question.length < 3) throw new HttpError(400, 'سؤال التصويت قصير جداً', 'missing_question');
    if (options.length < 2) throw new HttpError(400, 'التصويت يحتاج خيارين على الأقل', 'missing_options');
    const minutes = clampInt(req.body?.minutes, 0, 24 * 60, 0);
    const closesAt = minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : null;
    const row = await one<{ id: string }>(
      'INSERT INTO room_polls (room_id, created_by, question, options, closes_at) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [id, me, question, JSON.stringify(options), closesAt]
    );
    await logRoomAction(id, me, 'poll_create', { targetId: row!.id, targetLabel: question });
    broadcast('room_poll', { roomId: id });
    res.status(201).json({ polls: await pollPayload(id, me) });
  })
);

router.post(
  '/:id/polls/:pollId/vote',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    const poll = await one<{ options: string[]; closes_at: string | null; closed_at: string | null }>(
      'SELECT options, closes_at, closed_at FROM room_polls WHERE id = $1 AND room_id = $2',
      [req.params.pollId, id]
    );
    if (!poll) throw new HttpError(404, 'التصويت غير موجود', 'poll_not_found');
    if (poll.closed_at || (poll.closes_at && new Date(poll.closes_at).getTime() < Date.now())) {
      throw new HttpError(409, 'انتهى هذا التصويت', 'poll_closed');
    }
    const options = Array.isArray(poll.options) ? poll.options : [];
    const index = clampInt(req.body?.option, 0, Math.max(options.length - 1, 0), -1);
    if (index < 0 || index >= options.length) throw new HttpError(400, 'خيار غير صحيح', 'invalid_option');
    const inserted = await q(
      `INSERT INTO room_poll_votes (poll_id, user_id, option_index) VALUES ($1, $2, $3)
       ON CONFLICT (poll_id, user_id) DO NOTHING RETURNING poll_id`,
      [req.params.pollId, me, index]
    );
    if (!inserted.length) throw new HttpError(409, 'صوّتت مسبقاً في هذا التصويت', 'already_voted');
    broadcast('room_poll', { roomId: id });
    res.json({ polls: await pollPayload(id, me) });
  })
);

router.post(
  '/:id/polls/:pollId/close',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomPermission(id, me, 'manage_events');
    await q('UPDATE room_polls SET closed_at = now() WHERE id = $1 AND room_id = $2 AND closed_at IS NULL', [
      req.params.pollId,
      id,
    ]);
    await logRoomAction(id, me, 'poll_close', { targetId: req.params.pollId });
    broadcast('room_poll', { roomId: id });
    res.json({ polls: await pollPayload(id, me) });
  })
);

// ---------------------------------------------------------------------------
// «الفعاليات» — room events.
// ---------------------------------------------------------------------------
async function eventPayload(id: string) {
  const rows = await q<{
    id: string;
    title: string;
    description: string;
    kind: string;
    starts_at: string;
    ends_at: string | null;
    status: string;
    created_at: string;
    author: string | null;
  }>(
    `SELECT e.id, e.title, e.description, e.kind, e.starts_at, e.ends_at, e.status, e.created_at,
            u.display_name AS author
       FROM room_events e LEFT JOIN users u ON u.id = e.created_by
      WHERE e.room_id = $1
      ORDER BY e.starts_at DESC LIMIT 40`,
    [id]
  );
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    kind: row.kind,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    status: row.status,
    authorName: row.author ?? '',
    createdAt: row.created_at,
  }));
}

router.get(
  '/:id/events',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const id = roomId(req.params.id);
    res.json({ events: await eventPayload(id) });
  })
);

router.post(
  '/:id/events',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomPermission(id, me, 'manage_events');
    const title = String(req.body?.title ?? '').trim().slice(0, 120);
    if (title.length < 3) throw new HttpError(400, 'عنوان الفعالية قصير جداً', 'missing_title');
    const startsAt = req.body?.startsAt ? new Date(String(req.body.startsAt)) : new Date();
    if (Number.isNaN(startsAt.getTime())) throw new HttpError(400, 'موعد غير صحيح', 'invalid_date');
    const endsAt = req.body?.endsAt ? new Date(String(req.body.endsAt)) : null;
    const kind = pick(['podcast', 'discussion', 'quiz', 'game', 'community'] as const, req.body?.kind, 'community');
    const row = await one<{ id: string }>(
      `INSERT INTO room_events (room_id, created_by, title, description, kind, starts_at, ends_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [id, me, title, String(req.body?.description ?? '').slice(0, 600), kind, startsAt.toISOString(), endsAt?.toISOString() ?? null]
    );
    await logRoomAction(id, me, 'event_create', { targetId: row!.id, targetLabel: title });
    broadcast('room_event', { roomId: id });
    res.status(201).json({ events: await eventPayload(id) });
  })
);

router.post(
  '/:id/events/:eventId/status',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    await assertRoomPermission(id, me, 'manage_events');
    const status = pick(['scheduled', 'live', 'done', 'cancelled'] as const, req.body?.status, 'done');
    await q('UPDATE room_events SET status = $3 WHERE id = $1 AND room_id = $2', [req.params.eventId, id, status]);
    await logRoomAction(id, me, 'event_status', { targetId: req.params.eventId, meta: { status } });
    broadcast('room_event', { roomId: id });
    res.json({ events: await eventPayload(id) });
  })
);

// ---------------------------------------------------------------------------
// «البلاغات» — reports about a room, a member or a message.
// ---------------------------------------------------------------------------
router.post(
  '/:id/reports',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = roomId(req.params.id);
    const targetType = pick(['user', 'message', 'room'] as const, req.body?.targetType, 'room');
    const targetId = req.body?.targetId ? String(req.body.targetId) : null;
    if (targetType !== 'room' && (!targetId || !UUID.test(targetId))) {
      throw new HttpError(400, 'هدف البلاغ غير صحيح', 'invalid_target');
    }
    const reason = String(req.body?.reason ?? '').trim().slice(0, 120);
    if (reason.length < 2) throw new HttpError(400, 'سبب البلاغ مطلوب', 'missing_reason');
    const row = await one<{ id: string }>(
      `INSERT INTO room_reports (room_id, reporter_id, target_type, target_id, reason, details)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [id, me, targetType, targetId, reason, String(req.body?.details ?? '').slice(0, 800)]
    );
    await logRoomAction(id, me, 'report_create', { targetId: targetId ?? undefined, targetLabel: reason });
    res.status(201).json({ id: row!.id, status: 'open' });
  })
);

export default router;
