import { Router } from 'express';
import { one, q } from '../db';
import { reqUser, requireAuth } from '../auth';
import {
  answerGameSession,
  avatarSvg,
  completeTask,
  ensureGames,
  ensureSuperCards,
  ensureUserTasks,
  ensureWallet,
  ensureWelcomeMessage,
  getInteractiveSettings,
  listTasks,
  messagesBalance,
  replyFor,
  roomCoverSvg,
  spendCardMessage,
  startGameSession,
  walletSummary,
} from '../interactive';
import { HttpError, asyncHandler, intParam } from '../utils';

/**
 * Member API for the interactive system.
 * Avatar and cover artwork are public SVG so a plain <img> can load them.
 */
const router = Router();

router.get('/avatar/:code.svg', (req, res) => {
  const code = String(req.params.code || '').replace(/\.svg$/, '');
  const seed = Number(code.replace(/\D/g, '')) || code.length;
  const name = String(req.query.n || '').slice(0, 40) || '؟';
  res.type('image/svg+xml').set('Cache-Control', 'public, max-age=604800').send(avatarSvg(name, seed));
});

router.get('/room-cover/:slug.svg', (req, res) => {
  const slug = String(req.params.slug || '').replace(/\.svg$/, '');
  const seed = slug.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const title = String(req.query.t || slug).slice(0, 60);
  res.type('image/svg+xml').set('Cache-Control', 'public, max-age=604800').send(roomCoverSvg(title, seed));
});

router.use(requireAuth());

const ACCOUNT_COLUMNS = `a.id, a.code, a.name, a.gender, a.age, a.city, a.style, a.personality,
  a.interests, a.bio, a.avatar_seed, a.room_id, a.is_active, a.is_banned, a.last_active_at,
  r.name AS room_name, r.slug AS room_slug`;

router.get(
  '/me',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const settings = await getInteractiveSettings();
    await ensureWallet(me);
    await ensureUserTasks(me);
    await ensureWelcomeMessage(me);
    const wallet = await walletSummary(me);
    const tasks = await listTasks(me);
    const prefs = await one<{ auto_messages: boolean }>('SELECT auto_messages FROM user_wallets WHERE user_id = $1', [me]);
    res.json({
      enabled: settings.isEnabled,
      autoMessages: prefs?.auto_messages !== false,
      settings: {
        messagesPerCard: settings.messagesPerCard,
        superCardDays: settings.superCardDays,
        superCardMessages: settings.superCardMessages,
        dailyReplyCap: settings.dailyReplyCap,
        minSecondsBetweenMessages: settings.minSecondsBetweenMessages,
        gamesEnabled: settings.gamesEnabled,
      },
      wallet,
      tasks,
      stats: {
        doneTasks: tasks.filter((task) => task.done).length,
        totalTasks: tasks.length,
      },
    });
  })
);

router.post(
  '/prefs',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const auto = req.body?.autoMessages !== false;
    await ensureWallet(me);
    await q('UPDATE user_wallets SET auto_messages = $2, updated_at = now() WHERE user_id = $1', [me, auto]);
    res.json({ autoMessages: auto });
  })
);

router.get(
  '/accounts',
  asyncHandler(async (req, res) => {
    const search = String(req.query.q || '').trim();
    const roomId = String(req.query.room || '').trim();
    const gender = String(req.query.gender || 'all');
    const limit = intParam(req.query.limit, 24, 1, 60);
    const offset = intParam(req.query.offset, 0, 0, 20_000);
    const params: unknown[] = [];
    const where = ['a.is_active = true', 'a.is_banned = false'];
    if (search) {
      params.push(`%${search}%`);
      where.push(`(a.name ILIKE $${params.length} OR a.bio ILIKE $${params.length} OR a.city ILIKE $${params.length})`);
    }
    if (roomId && /^[0-9a-f-]{36}$/i.test(roomId)) {
      params.push(roomId);
      where.push(`a.room_id = $${params.length}`);
    }
    if (gender === 'male' || gender === 'female') {
      params.push(gender);
      where.push(`a.gender = $${params.length}`);
    }
    params.push(limit, offset);
    const rows = await q(
      `SELECT ${ACCOUNT_COLUMNS}
         FROM interactive_accounts a
         LEFT JOIN interactive_rooms r ON r.id = a.room_id
        WHERE ${where.join(' AND ')}
        ORDER BY a.is_active DESC, a.code ASC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    const total = await one<{ count: string }>(
      `SELECT count(*)::text AS count FROM interactive_accounts a WHERE ${where.join(' AND ')}`,
      params.slice(0, params.length - 2)
    );
    res.json({
      accounts: rows.map((row: Record<string, unknown>) => serializeAccount(row)),
      total: Number(total?.count ?? 0),
      limit,
      offset,
    });
  })
);

function serializeAccount(row: Record<string, unknown>) {
  const code = String(row.code);
  const name = String(row.name);
  return {
    id: row.id,
    code,
    name,
    gender: row.gender,
    age: row.age,
    city: row.city,
    style: row.style,
    personality: row.personality,
    interests: row.interests || [],
    bio: row.bio,
    avatarUrl: `/api/interactive/avatar/${code}.svg?n=${encodeURIComponent(name)}`,
    roomId: row.room_id,
    roomName: row.room_name,
    roomSlug: row.room_slug,
    isActive: row.is_active,
    lastActiveAt: row.last_active_at,
    virtual: true,
  };
}

router.get(
  '/accounts/:id',
  asyncHandler(async (req, res) => {
    const row = await one(
      `SELECT ${ACCOUNT_COLUMNS} FROM interactive_accounts a
         LEFT JOIN interactive_rooms r ON r.id = a.room_id WHERE a.id = $1`,
      [req.params.id]
    );
    if (!row) throw new HttpError(404, 'حساب غير موجود', 'account_not_found');
    const profile = await one<{ traits: string[]; greeting: string }>(
      'SELECT traits, greeting FROM interactive_profiles WHERE account_id = $1',
      [req.params.id]
    );
    res.json({ account: { ...serializeAccount(row), traits: profile?.traits || [], greeting: profile?.greeting || '' } });
  })
);

router.get(
  '/accounts/:id/messages',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const rows = await q<{ id: string; sender: string; body: string; created_at: string }>(
      `SELECT id, sender, body, created_at FROM interactive_messages
        WHERE user_id = $1 AND account_id = $2 ORDER BY created_at ASC LIMIT 120`,
      [me, req.params.id]
    );
    res.json({ messages: rows, balance: await messagesBalance(me) });
  })
);

router.post(
  '/accounts/:id/messages',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const settings = await getInteractiveSettings();
    if (!settings.isEnabled) throw new HttpError(403, 'النظام التفاعلي متوقف حالياً', 'interactive_off');

    const text = String(req.body?.text || '').trim();
    const clientRef = String(req.body?.clientRef || '').trim() || null;
    if (!text) throw new HttpError(400, 'اكتب رسالة أولاً', 'empty_message');
    if (text.length > 600) throw new HttpError(400, 'الرسالة طويلة جداً', 'message_too_long');

    const account = await one<{
      id: string;
      name: string;
      style: string;
      city: string | null;
      age: number;
      interests: string[] | null;
      avatar_seed: number;
      room_name: string | null;
      is_active: boolean;
      is_banned: boolean;
    }>(
      `SELECT a.id, a.name, a.style, a.city, a.age, a.interests, a.avatar_seed, a.is_active, a.is_banned, r.name AS room_name
         FROM interactive_accounts a LEFT JOIN interactive_rooms r ON r.id = a.room_id
        WHERE a.id = $1`,
      [req.params.id]
    );
    if (!account) throw new HttpError(404, 'حساب غير موجود', 'account_not_found');
    if (!account.is_active || account.is_banned) throw new HttpError(403, 'هذا الحساب متوقف', 'account_off');

    if (clientRef) {
      const existing = await one<{ id: string }>(
        'SELECT id FROM interactive_messages WHERE user_id = $1 AND client_ref = $2',
        [me, clientRef]
      );
      if (existing) {
        const thread = await q(
          `SELECT id, sender, body, created_at FROM interactive_messages
            WHERE user_id = $1 AND account_id = $2 ORDER BY created_at ASC LIMIT 120`,
          [me, account.id]
        );
        return res.json({ messages: thread, balance: await messagesBalance(me), duplicate: true });
      }
    }

    const last = await one<{ created_at: string }>(
      `SELECT created_at FROM interactive_messages WHERE user_id = $1 AND sender = 'user'
        ORDER BY created_at DESC LIMIT 1`,
      [me]
    );
    if (last && Date.now() - new Date(last.created_at).getTime() < settings.minSecondsBetweenMessages * 1000) {
      throw new HttpError(429, 'انتظر قليلاً قبل إرسال رسالة أخرى', 'too_fast');
    }
    const today = await one<{ count: string }>(
      `SELECT count(*)::text AS count FROM interactive_messages
        WHERE user_id = $1 AND sender = 'user'
          AND created_at >= (now() AT TIME ZONE 'Asia/Baghdad')::date AT TIME ZONE 'Asia/Baghdad'`,
      [me]
    );
    if (Number(today?.count ?? 0) >= settings.dailyReplyCap) {
      throw new HttpError(429, 'وصلت للحد اليومي من الرسائل', 'daily_cap');
    }

    const cardId = await spendCardMessage(me);
    const message = await one<{ id: string; created_at: string }>(
      `INSERT INTO interactive_messages (user_id, account_id, sender, body, card_id, client_ref)
       VALUES ($1, $2, 'user', $3, $4, $5)
       RETURNING id, created_at`,
      [me, account.id, text, cardId, clientRef]
    );

    const reply = replyFor(
      {
        name: account.name,
        style: account.style,
        city: account.city || 'بغداد',
        age: account.age,
        interests: account.interests || [],
        roomName: account.room_name || 'عالم الأصدقاء',
        seed: account.avatar_seed,
      },
      text
    );
    const replyRow = await one<{ id: string; sender: string; body: string; created_at: string }>(
      `INSERT INTO interactive_messages (user_id, account_id, sender, body, intent, reply_to)
       VALUES ($1, $2, 'account', $3, $4, $5)
       ON CONFLICT (account_id, user_id, reply_to) DO NOTHING
       RETURNING id, sender, body, created_at`,
      [me, account.id, reply.body, reply.intent, message?.id]
    );
    await q('UPDATE interactive_accounts SET messages_sent = messages_sent + 1, last_active_at = now() WHERE id = $1', [
      account.id,
    ]);
    await completeTask(me, 'first_activity').catch(() => null);

    res.json({
      message: { id: message?.id, sender: 'user', body: text, created_at: message?.created_at },
      reply: replyRow,
      balance: await messagesBalance(me),
    });
  })
);

router.get(
  '/rooms',
  asyncHandler(async (_req, res) => {
    const rooms = await q<{
      id: string;
      slug: string;
      name: string;
      description: string;
      category: string;
      members_count: number;
      moderators: { name?: string }[];
    }>(
      `SELECT id, slug, name, description, category, members_count, moderators
         FROM interactive_rooms WHERE is_active ORDER BY sort_order, name`
    );
    res.json({
      rooms: rooms.map((room, index) => ({
        id: room.id,
        slug: room.slug,
        name: room.name,
        description: room.description,
        category: room.category,
        members: room.members_count,
        moderators: room.moderators || [],
        coverUrl: `/api/interactive/room-cover/${room.slug}.svg?t=${encodeURIComponent(room.name)}`,
        accent: index % 6,
      })),
    });
  })
);

router.post(
  '/rooms/:id/join',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const settings = await getInteractiveSettings();
    if (!settings.isEnabled) throw new HttpError(403, 'النظام التفاعلي متوقف حالياً', 'interactive_off');
    const room = await one<{ id: string; name: string }>(
      'SELECT id, name FROM interactive_rooms WHERE id = $1 AND is_active',
      [req.params.id]
    );
    if (!room) throw new HttpError(404, 'غرفة غير موجودة', 'room_not_found');

    const members = await q(
      `SELECT ${ACCOUNT_COLUMNS} FROM interactive_accounts a
         LEFT JOIN interactive_rooms r ON r.id = a.room_id
        WHERE a.room_id = $1 AND a.is_active AND NOT a.is_banned
        ORDER BY random() LIMIT 12`,
      [room.id]
    );
    let welcome: { id: string; body: string; sender: string } | null = null;
    if (settings.roomJoinMessages && members.length) {
      const host = members[0] as Record<string, unknown>;
      const text = `أهلاً بيك في «${room.name}» 🌟 خليك ويانا وشاركنا السوالف.`;
      const row = await one<{ id: string; body: string }>(
        `INSERT INTO interactive_messages (user_id, account_id, sender, body, intent)
         VALUES ($1, $2, 'account', $3, 'room_join') RETURNING id, body`,
        [me, host.id, text]
      );
      welcome = row ? { ...row, sender: String(host.name) } : null;
    }
    res.json({
      room: { id: room.id, name: room.name },
      members: members.map((row) => serializeAccount(row as Record<string, unknown>)),
      welcome,
    });
  })
);

router.get(
  '/games',
  asyncHandler(async (_req, res) => {
    await ensureGames();
    const settings = await getInteractiveSettings();
    const games = await q<{ key: string; name: string; description: string; kind: string; players: number; is_enabled: boolean }>(
      'SELECT key, name, description, kind, players, is_enabled FROM interactive_games ORDER BY sort_order'
    );
    res.json({ enabled: settings.isEnabled && settings.gamesEnabled, games });
  })
);

router.post(
  '/games/:key/start',
  asyncHandler(async (req, res) => {
    const session = await startGameSession(reqUser(req).id, String(req.params.key));
    res.status(201).json(session);
  })
);

router.post(
  '/games/sessions/:id/answer',
  asyncHandler(async (req, res) => {
    const index = intParam(req.body?.index, 0, 0, 10);
    const result = await answerGameSession(reqUser(req).id, String(req.params.id), index);
    res.json(result);
  })
);

router.get(
  '/tasks',
  asyncHandler(async (req, res) => {
    res.json({ tasks: await listTasks(reqUser(req).id) });
  })
);

router.post(
  '/tasks/:key/complete',
  asyncHandler(async (req, res) => {
    const result = await completeTask(reqUser(req).id, String(req.params.key));
    res.json({ ...result, wallet: await walletSummary(reqUser(req).id) });
  })
);

router.get(
  '/wallet',
  asyncHandler(async (req, res) => {
    res.json(await walletSummary(reqUser(req).id));
  })
);

router.post(
  '/wallet/super-card/sync',
  asyncHandler(async (req, res) => {
    const granted = await ensureSuperCards(reqUser(req).id);
    res.json({ granted, wallet: await walletSummary(reqUser(req).id) });
  })
);

router.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const accounts = await one<{ count: string }>('SELECT count(*)::text AS count FROM interactive_accounts WHERE is_active');
    const rooms = await one<{ count: string }>('SELECT count(*)::text AS count FROM interactive_rooms WHERE is_active');
    const messages = await one<{ count: string }>('SELECT count(*)::text AS count FROM interactive_messages');
    res.json({
      accounts: Number(accounts?.count ?? 0),
      rooms: Number(rooms?.count ?? 0),
      messages: Number(messages?.count ?? 0),
    });
  })
);

export default router;
