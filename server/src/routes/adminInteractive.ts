import { Router } from 'express';
import { one, q } from '../db';
import { requireAdmin } from '../auth';
import {
  ROOM_TEMPLATES,
  TASK_DEFS,
  ensureGames,
  ensureInteractiveSeed,
  getInteractiveSettings,
  grantCard,
  updateInteractiveSettings,
  walletSummary,
} from '../interactive';
import { HttpError, asyncHandler, intParam } from '../utils';

/**
 * INTERACTIVE MANAGEMENT — the admin section of the interactive system.
 * Everything here is behind the admin token (or an is_admin member token).
 */
const router = Router();
router.use(requireAdmin());

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const settings = await getInteractiveSettings(true);
    const accounts = await one<{ total: string; active: string; banned: string }>(
      `SELECT count(*)::text AS total,
              count(*) FILTER (WHERE is_active AND NOT is_banned)::text AS active,
              count(*) FILTER (WHERE is_banned)::text AS banned
         FROM interactive_accounts`
    );
    const rooms = await q<{ id: string; name: string; members_count: number; is_active: boolean; category: string }>(
      'SELECT id, name, members_count, is_active, category FROM interactive_rooms ORDER BY sort_order, name'
    );
    const messages = await one<{ total: string; today: string; from_users: string }>(
      `SELECT count(*)::text AS total,
              count(*) FILTER (WHERE created_at >= (now() AT TIME ZONE 'Asia/Baghdad')::date AT TIME ZONE 'Asia/Baghdad')::text AS today,
              count(*) FILTER (WHERE sender = 'user')::text AS from_users
         FROM interactive_messages`
    );
    const cards = await one<{ total: string; used: string; super: string }>(
      `SELECT count(*)::text AS total,
              coalesce(sum(messages_used), 0)::text AS used,
              count(*) FILTER (WHERE kind = 'super')::text AS super
         FROM messaging_cards`
    );
    const tasks = await one<{ done: string; total: string }>(
      `SELECT count(*) FILTER (WHERE status = 'done')::text AS done, count(*)::text AS total FROM user_tasks`
    );
    const dbSize = await one<{ size: string }>('SELECT pg_size_pretty(pg_database_size(current_database())) AS size');
    const memory = process.memoryUsage();
    const games = await q<{ id: string; key: string; name: string; is_enabled: boolean; kind: string }>(
      'SELECT id, key, name, is_enabled, kind FROM interactive_games ORDER BY sort_order'
    );
    res.json({
      settings,
      counts: {
        accounts: Number(accounts?.total ?? 0),
        activeAccounts: Number(accounts?.active ?? 0),
        bannedAccounts: Number(accounts?.banned ?? 0),
        rooms: rooms.length,
        activeRooms: rooms.filter((room) => room.is_active).length,
        messages: Number(messages?.total ?? 0),
        messagesToday: Number(messages?.today ?? 0),
        messagesFromMembers: Number(messages?.from_users ?? 0),
        cards: Number(cards?.total ?? 0),
        cardsMessagesUsed: Number(cards?.used ?? 0),
        superCards: Number(cards?.super ?? 0),
        tasksDone: Number(tasks?.done ?? 0),
        tasksTotal: Number(tasks?.total ?? 0),
      },
      rooms,
      games,
      server: {
        uptimeSeconds: Math.round(process.uptime()),
        rssMb: Math.round(memory.rss / 1_048_576),
        heapMb: Math.round(memory.heapUsed / 1_048_576),
        dbSize: dbSize?.size || '—',
        node: process.version,
      },
    });
  })
);

router.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    const settings = await updateInteractiveSettings(req.body || {});
    res.json({ settings });
  })
);

router.post(
  '/seed',
  asyncHandler(async (_req, res) => {
    await ensureInteractiveSeed();
    const total = await one<{ count: string }>('SELECT count(*)::text AS count FROM interactive_accounts');
    res.json({ accounts: Number(total?.count ?? 0) });
  })
);

router.get(
  '/accounts',
  asyncHandler(async (req, res) => {
    const search = String(req.query.q || '').trim();
    const limit = intParam(req.query.limit, 25, 1, 100);
    const offset = intParam(req.query.offset, 0, 0, 20_000);
    const params: unknown[] = [];
    let where = 'WHERE 1 = 1';
    if (search) {
      params.push(`%${search}%`);
      where += ` AND (a.name ILIKE $${params.length} OR a.code ILIKE $${params.length})`;
    }
    params.push(limit, offset);
    const rows = await q(
      `SELECT a.id, a.code, a.name, a.gender, a.age, a.city, a.style, a.bio, a.is_active, a.is_banned,
              a.messages_sent, a.room_id, r.name AS room_name
         FROM interactive_accounts a LEFT JOIN interactive_rooms r ON r.id = a.room_id
         ${where} ORDER BY a.code ASC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    const total = await one<{ count: string }>(
      `SELECT count(*)::text AS count FROM interactive_accounts a ${where}`,
      params.slice(0, params.length - 2)
    );
    res.json({ accounts: rows, total: Number(total?.count ?? 0), limit, offset });
  })
);

router.patch(
  '/accounts/:id',
  asyncHandler(async (req, res) => {
    const sets: string[] = [];
    const params: unknown[] = [];
    const push = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (typeof req.body?.name === 'string' && req.body.name.trim()) push('name', req.body.name.trim().slice(0, 60));
    if (typeof req.body?.bio === 'string') push('bio', req.body.bio.slice(0, 300));
    if (typeof req.body?.isActive === 'boolean') push('is_active', req.body.isActive);
    if (typeof req.body?.isBanned === 'boolean') push('is_banned', req.body.isBanned);
    if (typeof req.body?.roomId === 'string' && /^[0-9a-f-]{36}$/i.test(req.body.roomId)) push('room_id', req.body.roomId);
    if (!sets.length) throw new HttpError(400, 'لا يوجد تغيير', 'no_change');
    params.push(req.params.id);
    const row = await one(
      `UPDATE interactive_accounts SET ${sets.join(', ')} WHERE id = $${params.length}
       RETURNING id, code, name, bio, is_active, is_banned, room_id`,
      params
    );
    if (!row) throw new HttpError(404, 'حساب غير موجود', 'account_not_found');
    res.json({ account: row });
  })
);

router.get(
  '/rooms',
  asyncHandler(async (_req, res) => {
    const rooms = await q(
      `SELECT id, slug, name, description, category, members_count, is_active, sort_order
         FROM interactive_rooms ORDER BY sort_order, name`
    );
    res.json({ rooms, templates: ROOM_TEMPLATES.map((room) => room.name) });
  })
);

router.post(
  '/rooms',
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 60);
    if (!name) throw new HttpError(400, 'اسم الغرفة مطلوب', 'name_required');
    const description = String(req.body?.description || '').slice(0, 300);
    const slug = name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || `room-${Date.now()}`;
    const exists = await one<{ id: string }>('SELECT id FROM interactive_rooms WHERE name = $1 OR slug = $2', [name, slug]);
    if (exists) throw new HttpError(409, 'غرفة بنفس الاسم موجودة', 'room_exists');
    const room = await one(
      `INSERT INTO interactive_rooms (slug, name, description, cover_url, sort_order)
       VALUES ($1, $2, $3, $4, (SELECT coalesce(max(sort_order), 0) + 1 FROM interactive_rooms))
       RETURNING id, slug, name, description, is_active`,
      [slug, name, description, `/api/interactive/room-cover/${slug}.svg?t=${encodeURIComponent(name)}`]
    );
    res.status(201).json({ room });
  })
);

router.patch(
  '/rooms/:id',
  asyncHandler(async (req, res) => {
    const sets: string[] = [];
    const params: unknown[] = [];
    const push = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (typeof req.body?.name === 'string' && req.body.name.trim()) push('name', req.body.name.trim().slice(0, 60));
    if (typeof req.body?.description === 'string') push('description', req.body.description.slice(0, 300));
    if (typeof req.body?.isActive === 'boolean') push('is_active', req.body.isActive);
    if (!sets.length) throw new HttpError(400, 'لا يوجد تغيير', 'no_change');
    params.push(req.params.id);
    const row = await one(
      `UPDATE interactive_rooms SET ${sets.join(', ')} WHERE id = $${params.length}
       RETURNING id, name, description, is_active, members_count`,
      params
    );
    if (!row) throw new HttpError(404, 'غرفة غير موجودة', 'room_not_found');
    res.json({ room: row });
  })
);

router.get(
  '/messages',
  asyncHandler(async (req, res) => {
    const limit = intParam(req.query.limit, 40, 1, 100);
    const rows = await q(
      `SELECT m.id, m.sender, m.body, m.intent, m.created_at,
              a.name AS account_name, u.display_name AS user_name, u.username AS user_code
         FROM interactive_messages m
         JOIN interactive_accounts a ON a.id = m.account_id
         JOIN users u ON u.id = m.user_id
        ORDER BY m.created_at DESC LIMIT $1`,
      [limit]
    );
    res.json({ messages: rows });
  })
);

router.post(
  '/cards/grant',
  asyncHandler(async (req, res) => {
    const userId = String(req.body?.userId || '');
    if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new HttpError(400, 'معرّف مستخدم غير صالح', 'invalid_user');
    const kind = ['normal', 'task', 'super'].includes(String(req.body?.kind)) ? String(req.body.kind) : 'normal';
    const messages = req.body?.messages ? intParam(req.body.messages, 10, 1, 5000) : undefined;
    const days = req.body?.days ? intParam(req.body.days, 7, 1, 365) : undefined;
    const card = await grantCard(userId, kind as 'normal' | 'task' | 'super', 'admin', messages, days);
    res.status(201).json({ card, wallet: await walletSummary(userId) });
  })
);

router.get(
  '/tasks',
  asyncHandler(async (_req, res) => {
    const rows = await q<{ task_key: string; done: string; total: string }>(
      `SELECT task_key, count(*) FILTER (WHERE status = 'done')::text AS done, count(*)::text AS total
         FROM user_tasks GROUP BY task_key`
    );
    const byKey = new Map(rows.map((row) => [row.task_key, row]));
    res.json({
      tasks: TASK_DEFS.map((task) => {
        const stat = byKey.get(task.key);
        return {
          key: task.key,
          title: task.title,
          reward: task.messages,
          done: Number(stat?.done ?? 0),
          assigned: Number(stat?.total ?? 0),
        };
      }),
    });
  })
);

router.patch(
  '/games/:id',
  asyncHandler(async (req, res) => {
    const enabled = req.body?.isEnabled !== false;
    await ensureGames();
    const row = await one('UPDATE interactive_games SET is_enabled = $2 WHERE id = $1 RETURNING id, key, is_enabled', [
      req.params.id,
      enabled,
    ]);
    if (!row) throw new HttpError(404, 'لعبة غير موجودة', 'game_not_found');
    res.json({ game: row });
  })
);

export default router;
