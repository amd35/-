import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import { one, q, tx } from '../db';
import { reqUser, requireAuth } from '../auth';
import { notify } from '../notify';
import { emitToUser, isOnline } from '../realtime';
import { moveGold, moveCoins } from '../wallet';
import { moveProfit } from '../gifts';
import { activeRankFor, isOfficialAdmin, type RankRow } from '../ranks';
import { PROFILE_PERMISSION_CATALOG, directPermissions, expandPermissions } from '../permissions';
import { logSupportEvent, sendSupportReply, supportUserId } from '../support';
import { HttpError, asyncHandler } from '../utils';
import { roomPresenceCounts } from '../wsHandlers';

const router = Router();
router.use(requireAuth());

/**
 * «لوحة الطاقم» — the in-app panel for the official support team and the
 * supervisors. It is the rank-based counterpart of the admin panel: an app
 * account holding a rank whose `permissions` include `support_tickets`,
 * `view_users`, `manage_rooms`… opens it with its own session and only ever
 * sees the sections its rank allows. Every route re-checks the permission on
 * the server, so hiding a tab is a convenience, never the security boundary.
 */

export interface StaffActor {
  id: string;
  username: string;
  displayName: string;
  rank: RankRow | null;
  permissions: string[];
  /** The official administration (`users.is_admin` or an admin_* / super rank). */
  full: boolean;
}

async function resolveStaff(userId: string): Promise<StaffActor | null> {
  const user = await one<{
    id: string;
    username: string;
    display_name: string;
    is_admin: boolean;
    is_support: boolean;
    is_bot: boolean;
  }>(
    'SELECT id, username, display_name, is_admin, is_support, is_bot FROM users WHERE id = $1',
    [userId]
  );
  if (!user || user.is_bot || user.is_support) return null;
  const rank = await activeRankFor(user.id);
  // A direct grant from the admin panel counts exactly like a rank permission,
  // so the profile tile and this panel stay in sync when it is granted/revoked.
  const granted = await directPermissions(user.id);
  const permissions = expandPermissions([...(Array.isArray(rank?.permissions) ? rank.permissions : []), ...granted]);
  const full = Boolean(user.is_admin) || isOfficialAdmin(rank) || permissions.includes('*');
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    rank,
    permissions,
    full,
  };
}

function requireStaff(permission?: string | string[]) {
  // A route may accept any one of several permissions (e.g. the user search is
  // needed by support, moderation, rank management and balance adjustment).
  const list = permission === undefined ? [] : Array.isArray(permission) ? permission : [permission];
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const actor = await resolveStaff(reqUser(req).id);
      if (!actor) throw new HttpError(403, 'Staff access required', 'forbidden_staff');
      if (list.length && !actor.full && !list.some((item) => actor.permissions.includes(item))) {
        throw new HttpError(403, 'Your rank does not include this section', 'forbidden_permission', {
          permission: list.join(','),
        });
      }
      (req as Request & { staff: StaffActor }).staff = actor;
      next();
    } catch (error) {
      next(error);
    }
  };
}

function staffActor(req: Request): StaffActor {
  return (req as Request & { staff: StaffActor }).staff;
}

/** Every staff action is recorded so the administration can review it later. */
async function staffAudit(
  actor: StaffActor,
  action: string,
  targetUserId: string | null = null,
  details: Record<string, unknown> = {}
): Promise<void> {
  await q(
    `INSERT INTO rank_audit (actor_kind, actor_id, actor_name, action, target_user_id, details)
     VALUES ('staff', $1, $2, $3, $4, $5::jsonb)`,
    [actor.id, actor.displayName || actor.username, action, targetUserId, JSON.stringify(details)]
  );
}

function cleanText(value: unknown, max = 2000): string {
  return String(value ?? '').trim().slice(0, max);
}

/** The panel itself: rank, granted sections and the counters of those sections. */
router.get(
  '/me',
  asyncHandler(async (req, res) => {
    const actor = await resolveStaff(reqUser(req).id);
    if (!actor) {
      res.json({ staff: false, rank: null, permissions: [], stats: null });
      return;
    }
    const allowed = (permission: string) => actor.full || actor.permissions.includes(permission);
    // «الوظائف شائعة الاستخدام»: every administrative permission this account
    // really holds, with its Arabic label, shown as its own section of the panel.
    const administrative = PROFILE_PERMISSION_CATALOG.filter((item) => allowed(item.key)).map((item) => ({
      key: item.key,
      label: item.label,
    }));
    // One panel per permission the rank carries: each key is a real section with
    // its own tools, titled with the permission it comes from.
    const sections = {
      tickets: allowed('support_tickets'),
      users: allowed('view_users') || allowed('manage_users'),
      moderate: allowed('manage_users'),
      rooms: allowed('manage_rooms'),
      orders: allowed('view_recharge_orders'),
      ranks: allowed('manage_ranks'),
      boxes: allowed('manage_boxes'),
      balances: allowed('manage_balances'),
      agent: allowed('agent_panel'),
      admin: administrative.length > 0,
    };
    // A rank without any support/supervision permission (e.g. المستخدم الجديد)
    // is not staff: it never sees the panel.
    if (!Object.values(sections).some(Boolean)) {
      res.json({ staff: false, rank: null, permissions: [], sections: null, stats: null });
      return;
    }
    const stats = await one<Record<string, number>>(
      `SELECT
        (SELECT count(*)::int FROM support_tickets WHERE status = 'open') AS open_tickets,
        (SELECT COALESCE(sum(unread_admin), 0)::int FROM support_tickets) AS unread_tickets,
        (SELECT count(*)::int FROM support_tickets WHERE created_at >= date_trunc('day', now())) AS today_tickets,
        (SELECT count(*)::int FROM users WHERE is_bot = false AND is_support = false) AS total_users,
        (SELECT count(*)::int FROM users WHERE is_banned) AS banned_users,
        (SELECT count(*)::int FROM rooms WHERE is_active = true) AS active_rooms,
        (SELECT count(*)::int FROM payment_orders WHERE status = 'pending') AS pending_orders`
    );
    res.json({
      staff: true,
      rank: actor.rank
        ? {
            key: actor.rank.key,
            nameAr: actor.rank.name_ar,
            nameEn: actor.rank.name_en,
            kind: actor.rank.kind,
            tier: Number(actor.rank.tier),
            color: actor.rank.color,
            badgeImageUrl: actor.rank.badge_image_url,
            jobTitle: actor.rank.kind === 'position' ? actor.rank.name_ar : null,
            power: Number(actor.rank.power),
          }
        : null,
      permissions: actor.full ? ['*'] : actor.permissions,
      administrative,
      sections,
      stats: {
        openTickets: Number(stats?.open_tickets ?? 0),
        unreadTickets: Number(stats?.unread_tickets ?? 0),
        todayTickets: Number(stats?.today_tickets ?? 0),
        totalUsers: Number(stats?.total_users ?? 0),
        bannedUsers: Number(stats?.banned_users ?? 0),
        activeRooms: Number(stats?.active_rooms ?? 0),
        pendingOrders: Number(stats?.pending_orders ?? 0),
      },
    });
  })
);

/* ------------------------------------------------------------- support inbox */

router.get(
  '/tickets',
  requireStaff('support_tickets'),
  asyncHandler(async (req, res) => {
    const status = String(req.query.status || 'all');
    const search = cleanText(req.query.q, 80);
    const params: unknown[] = [];
    let where = 'WHERE 1=1';
    if (status === 'open' || status === 'closed') {
      params.push(status);
      where += ` AND t.status = $${params.length}`;
    }
    if (search) {
      params.push(`%${search}%`);
      where += ` AND (u.display_name ILIKE $${params.length} OR u.username ILIKE $${params.length})`;
    }
    const supportId = await supportUserId();
    const rows = await q(
      `SELECT t.id, t.status, t.unread_admin, t.last_message_at, t.created_at,
              u.id AS user_id, u.username, u.display_name, u.avatar_url, u.is_banned,
              lm.body AS last_body, lm.type AS last_type, lm.sender_id AS last_sender,
              lm.created_at AS last_at
         FROM support_tickets t
         JOIN users u ON u.id = t.user_id
         LEFT JOIN LATERAL (
           SELECT body, type, sender_id, created_at FROM messages m
            WHERE m.conversation_id = t.conversation_id
            ORDER BY m.created_at DESC LIMIT 1
         ) lm ON true
         ${where}
         ORDER BY (t.unread_admin > 0) DESC, t.last_message_at DESC
         LIMIT 100`,
      params
    );
    res.json({
      tickets: rows.map((row) => ({
        id: row.id,
        status: row.status,
        unread: Number(row.unread_admin || 0),
        lastMessageAt: row.last_message_at,
        createdAt: row.created_at,
        user: {
          id: row.user_id,
          username: row.username,
          displayName: row.display_name,
          avatarUrl: row.avatar_url,
          banned: row.is_banned,
        },
        lastMessage: row.last_at
          ? {
              body: row.last_body,
              type: row.last_type,
              mine: row.last_sender === supportId,
              createdAt: row.last_at,
            }
          : null,
      })),
    });
  })
);

router.get(
  '/tickets/:id',
  requireStaff('support_tickets'),
  asyncHandler(async (req, res) => {
    const ticket = await one<{
      id: string;
      conversation_id: string;
      status: string;
      created_at: string;
      closed_at: string | null;
      user_id: string;
      username: string;
      display_name: string;
      avatar_url: string | null;
      is_banned: boolean;
    }>(
      `SELECT t.id, t.conversation_id, t.status, t.created_at, t.closed_at,
              u.id AS user_id, u.username, u.display_name, u.avatar_url, u.is_banned
         FROM support_tickets t JOIN users u ON u.id = t.user_id
        WHERE t.id = $1`,
      [req.params.id]
    );
    if (!ticket) throw new HttpError(404, 'Ticket not found', 'ticket_not_found');

    const supportId = await supportUserId();
    await q('UPDATE support_tickets SET unread_admin = 0 WHERE id = $1', [ticket.id]);
    await q(
      `UPDATE messages SET delivered_at = now()
        WHERE conversation_id = $1 AND sender_id <> $2 AND delivered_at IS NULL`,
      [ticket.conversation_id, supportId]
    );

    const messages = await q(
      `SELECT id, sender_id, body, type, attachment_url, attachment_name, created_at
         FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC LIMIT 300`,
      [ticket.conversation_id]
    );
    res.json({
      ticket: {
        id: ticket.id,
        status: ticket.status,
        createdAt: ticket.created_at,
        closedAt: ticket.closed_at,
        user: {
          id: ticket.user_id,
          username: ticket.username,
          displayName: ticket.display_name,
          avatarUrl: ticket.avatar_url,
          banned: ticket.is_banned,
        },
      },
      messages: messages.map((row) => ({
        id: row.id,
        body: row.body,
        type: row.type,
        attachmentUrl: row.attachment_url,
        attachmentName: row.attachment_name,
        createdAt: row.created_at,
        mine: row.sender_id === supportId,
      })),
    });
  })
);

router.post(
  '/tickets/:id/reply',
  requireStaff('support_tickets'),
  asyncHandler(async (req, res) => {
    const actor = staffActor(req);
    const ticket = await one<{ id: string; conversation_id: string; user_id: string }>(
      'SELECT id, conversation_id, user_id FROM support_tickets WHERE id = $1',
      [req.params.id]
    );
    if (!ticket) throw new HttpError(404, 'Ticket not found', 'ticket_not_found');
    const body = cleanText(req.body?.body, 2000);
    if (!body) throw new HttpError(400, 'Write a reply first', 'empty_message');

    const message = await sendSupportReply({
      conversationId: ticket.conversation_id,
      ticketId: ticket.id,
      userId: ticket.user_id,
      body,
      type: 'text',
      actor: actor.username,
    });
    await logSupportEvent(actor.username, 'staff_reply', { ticketId: ticket.id, userId: ticket.user_id });
    res.status(201).json({ message });
  })
);

router.post(
  '/tickets/:id/status',
  requireStaff('support_tickets'),
  asyncHandler(async (req, res) => {
    const actor = staffActor(req);
    const status = String(req.body?.status || '');
    if (status !== 'open' && status !== 'closed') {
      throw new HttpError(400, 'Invalid status', 'invalid_status');
    }
    const ticket = await one<{ id: string; conversation_id: string; user_id: string }>(
      'SELECT id, conversation_id, user_id FROM support_tickets WHERE id = $1',
      [req.params.id]
    );
    if (!ticket) throw new HttpError(404, 'Ticket not found', 'ticket_not_found');
    await q(
      `UPDATE support_tickets
          SET status = $2, closed_at = CASE WHEN $2 = 'closed' THEN now() ELSE NULL END
        WHERE id = $1`,
      [ticket.id, status]
    );
    await notify(
      ticket.user_id,
      'support_status',
      status === 'closed' ? 'تم إغلاق بلاغك' : 'تم إعادة فتح بلاغك',
      status === 'closed'
        ? 'إذا احتجت مساعدة أخرى أرسل رسالة جديدة في نفس المحادثة.'
        : 'فريق الدعم أعاد فتح محادثتك، تفضل بكتابة ما تحتاجه.',
      { conversationId: ticket.conversation_id, ticketId: ticket.id, status }
    );
    await logSupportEvent(actor.username, status === 'closed' ? 'staff_close' : 'staff_open', {
      ticketId: ticket.id,
      userId: ticket.user_id,
    });
    res.json({ status });
  })
);

/* ------------------------------------------------------------------- users */

router.get(
  '/users',
  requireStaff(['view_users', 'manage_users', 'manage_ranks', 'manage_balances']),
  asyncHandler(async (req, res) => {
    const search = cleanText(req.query.q, 80);
    if (!search) {
      res.json({ users: [] });
      return;
    }
    const rows = await q(
      `SELECT u.id, u.username, u.display_name, u.avatar_url, u.is_banned, u.ban_reason,
              u.created_at, u.is_admin, COALESCE(w.balance, 0) AS balance,
              r.key AS rank_key, r.name_ar AS rank_name, r.color AS rank_color
         FROM users u
         LEFT JOIN wallets w ON w.user_id = u.id
         LEFT JOIN user_ranks ur ON ur.user_id = u.id AND ur.is_active
         LEFT JOIN ranks r ON r.key = ur.rank_key
        WHERE u.is_bot = false AND u.is_support = false
          AND (u.display_name ILIKE $1 OR u.username ILIKE $1 OR u.id::text = $2)
        ORDER BY u.created_at DESC
        LIMIT 30`,
      [`%${search}%`, search]
    );
    res.json({
      users: rows.map((row) => ({
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_url,
        banned: row.is_banned,
        banReason: row.ban_reason,
        createdAt: row.created_at,
        isAdmin: row.is_admin,
        balance: Number(row.balance || 0),
        online: isOnline(row.id as string),
        rank: row.rank_key
          ? { key: row.rank_key, nameAr: row.rank_name, color: row.rank_color }
          : null,
      })),
    });
  })
);

/** Rejects moderating the official administration or an equal/higher rank. */
async function assertModeratable(actor: StaffActor, userId: string) {
  const target = await one<{
    id: string;
    is_admin: boolean;
    is_support: boolean;
    is_bot: boolean;
  }>('SELECT id, is_admin, is_support, is_bot FROM users WHERE id = $1', [userId]);
  if (!target) throw new HttpError(404, 'User not found', 'user_not_found');
  if (target.id === actor.id) throw new HttpError(400, 'You cannot moderate your own account', 'self_target');
  if (target.is_admin || target.is_support || target.is_bot) {
    throw new HttpError(403, 'This account cannot be moderated from the staff panel', 'protected_account');
  }
  if (!actor.full) {
    const targetRank = await activeRankFor(target.id);
    if (targetRank && Number(targetRank.power) >= Number(actor.rank?.power ?? 0)) {
      throw new HttpError(403, 'This member holds an equal or higher rank', 'rank_too_high');
    }
  }
  return target;
}

router.post(
  '/users/:id/ban',
  requireStaff('manage_users'),
  asyncHandler(async (req, res) => {
    const actor = staffActor(req);
    await assertModeratable(actor, req.params.id);
    const reason = cleanText(req.body?.reason, 200) || 'Policy violation';
    await q('UPDATE users SET is_banned = true, ban_reason = $2 WHERE id = $1', [
      req.params.id,
      reason,
    ]);
    await notify(req.params.id, 'account_banned', 'تم إيقاف حسابك', reason, { reason });
    await staffAudit(actor, 'staff_ban', req.params.id, { reason });
    res.json({ banned: true });
  })
);

router.post(
  '/users/:id/unban',
  requireStaff('manage_users'),
  asyncHandler(async (req, res) => {
    const actor = staffActor(req);
    await assertModeratable(actor, req.params.id);
    await q('UPDATE users SET is_banned = false, ban_reason = NULL WHERE id = $1', [req.params.id]);
    await notify(req.params.id, 'account_unbanned', 'تم إعادة تفعيل حسابك', '', {});
    await staffAudit(actor, 'staff_unban', req.params.id);
    res.json({ banned: false });
  })
);

/** A written notice from the staff to one member (warning, follow-up, apology). */
router.post(
  '/users/:id/notify',
  requireStaff('support_tickets'),
  asyncHandler(async (req, res) => {
    const actor = staffActor(req);
    const title = cleanText(req.body?.title, 120);
    const body = cleanText(req.body?.body, 500);
    if (!title) throw new HttpError(400, 'Write a title first', 'missing_title');
    const target = await one<{ id: string }>(
      'SELECT id FROM users WHERE id = $1 AND is_bot = false AND is_support = false',
      [req.params.id]
    );
    if (!target) throw new HttpError(404, 'User not found', 'user_not_found');
    await notify(target.id, 'staff_message', title, body, { from: actor.username });
    await staffAudit(actor, 'staff_notify', target.id, { title });
    res.json({ sent: true });
  })
);

/**
 * «إدارة الأرصدة»: credits or debits one member's wallet from the staff panel.
 * Diamonds move through the coin ledger, gold through its own column and beans
 * through the earnings wallet, so every movement stays auditable exactly like an
 * administration adjustment (same `admin_adjust` ledger type, actor in `meta`).
 */
router.post(
  '/users/:id/balance',
  requireStaff('manage_balances'),
  asyncHandler(async (req, res) => {
    const actor = staffActor(req);
    await assertModeratable(actor, req.params.id);
    const currency = String(req.body?.currency ?? 'diamonds');
    if (!['diamonds', 'gold', 'beans'].includes(currency)) {
      throw new HttpError(400, 'Unknown currency', 'invalid_currency');
    }
    const amount = Math.trunc(Number(req.body?.amount ?? 0));
    if (!Number.isFinite(amount) || amount === 0) {
      throw new HttpError(400, 'Enter a non-zero amount', 'invalid_amount');
    }
    const note = cleanText(req.body?.note, 200) || 'تعديل رصيد من لوحة الطاقم';
    const refId = crypto.randomUUID();

    const result = await tx(async (c) => {
      if (currency === 'gold') {
        const moved = await moveGold(c, {
          userId: req.params.id,
          amount,
          type: 'admin_adjust',
          refType: 'staff',
          refId,
          meta: { note, staffId: actor.id },
        });
        return { balance: moved.balanceAfter };
      }
      if (currency === 'beans') {
        const moved = await moveProfit(c, {
          userId: req.params.id,
          type: 'admin_adjust',
          amount,
          earned: amount > 0 ? amount : 0,
          refType: 'staff',
          refId,
          meta: { note, staffId: actor.id },
        });
        return { balance: moved.available };
      }
      const moved = await moveCoins(c, {
        userId: req.params.id,
        amount,
        type: 'admin_adjust',
        refType: 'staff',
        refId,
        meta: { note, staffId: actor.id },
      });
      return { balance: moved.balanceAfter };
    });

    if (currency === 'beans') emitToUser(req.params.id, 'profit:update', {});
    else emitToUser(req.params.id, 'wallet:update', currency === 'gold' ? {} : { balance: result.balance });

    await notify(
      req.params.id,
      'balance_adjust',
      amount > 0 ? 'أضيف رصيد إلى حسابك' : 'تم خصم رصيد من حسابك',
      `${Math.abs(amount)} ${currency === 'gold' ? 'ذهب' : currency === 'beans' ? 'فاصوليا' : 'ماس'} — ${note}`,
      { amount, currency }
    );
    await staffAudit(actor, 'staff_balance', req.params.id, { currency, amount, note });
    res.json({ currency, amount, balance: result.balance });
  })
);

/* ------------------------------------------------------------------- rooms */

router.get(
  '/rooms',
  requireStaff('manage_rooms'),
  asyncHandler(async (req, res) => {
    const search = cleanText(req.query.q, 80);
    const rows = await q(
      `SELECT r.id, r.name, r.avatar_url, r.cover_url, r.is_active, r.created_at,
              o.id AS owner_id, o.display_name AS owner_name, o.username AS owner_username,
              (SELECT count(*)::int FROM room_members m WHERE m.room_id = r.id) AS members
         FROM rooms r
         LEFT JOIN users o ON o.id = COALESCE(r.owner_id, r.created_by)
        WHERE ($1 = '' OR r.name ILIKE $2)
        ORDER BY r.is_active DESC, r.created_at DESC
        LIMIT 60`,
      [search, `%${search}%`]
    );
    const presence = roomPresenceCounts();
    res.json({
      rooms: rows.map((row) => ({
        id: row.id,
        name: row.name,
        avatarUrl: row.avatar_url,
        coverUrl: row.cover_url,
        active: row.is_active,
        createdAt: row.created_at,
        members: Number(row.members || 0),
        online: presence.get(row.id as string) ?? 0,
        owner: row.owner_id
          ? { id: row.owner_id, displayName: row.owner_name, username: row.owner_username }
          : null,
      })),
    });
  })
);

router.post(
  '/rooms/:id/active',
  requireStaff('manage_rooms'),
  asyncHandler(async (req, res) => {
    const actor = staffActor(req);
    const active = Boolean(req.body?.active);
    const room = await one<{ id: string; name: string }>(
      'UPDATE rooms SET is_active = $2 WHERE id = $1 RETURNING id, name',
      [req.params.id, active]
    );
    if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
    await staffAudit(actor, active ? 'staff_room_open' : 'staff_room_close', null, {
      roomId: room.id,
      name: room.name,
    });
    res.json({ active });
  })
);

/* --------------------------------------------------------- recharge orders */

router.get(
  '/orders',
  requireStaff('view_recharge_orders'),
  asyncHandler(async (req, res) => {
    const status = String(req.query.status || 'all');
    const rows = await q(
      `SELECT o.id, o.coins, o.amount, o.currency, o.status, o.provider, o.created_at, o.paid_at,
              u.id AS user_id, u.username, u.display_name, u.avatar_url
         FROM payment_orders o JOIN users u ON u.id = o.user_id
        WHERE ($1 = 'all' OR o.status = $1)
        ORDER BY o.created_at DESC
        LIMIT 100`,
      [status]
    );
    res.json({
      orders: rows.map((row) => ({
        id: row.id,
        coins: Number(row.coins),
        amount: Number(row.amount),
        currency: row.currency,
        status: row.status,
        provider: row.provider,
        createdAt: row.created_at,
        paidAt: row.paid_at,
        user: {
          id: row.user_id,
          username: row.username,
          displayName: row.display_name,
          avatarUrl: row.avatar_url,
        },
      })),
    });
  })
);

export default router;
