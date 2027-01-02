import { Router } from 'express';
import { one, q, tx } from '../db';
import { reqUser, requireAuth } from '../auth';
import { broadcast, emitToUser, emitToUsers } from '../realtime';
import { roomPresenceUserIds } from '../wsHandlers';
import { ROOM_PEOPLE_FEATURED, assertRoomNotMuted, roomMuteLog, roomPeople } from '../roomPeople';
import {
  defaultMicOrder,
  getRoomDetail,
  listRooms,
  roomAccess,
  roomMessageById,
  roomMessages,
  saveMicLayout,
  serializeRoom,
  type RoomRow,
} from '../rooms';
import { hasPermission } from '../permissions';
import { notify } from '../notify';
import { markRoomInvitesJoined, shareRoomInvite, type InviteRoomRow } from '../roomInvites';
import { GiftRow, assertGiftLevel } from '../gifts';
import { bagQuantity, takeFromBag } from '../giftBag';
import { creditGiftRewardSafe } from '../femaleEarnings';
import { cupSnapshot, ensureCompetition, recordCupGift } from '../roomCup';
import { ROOM_FRAME_DURATION_SECONDS, listRoomFrames, type RoomFrameRow } from '../roomFrames';
import { awardRoomChatXp, micSlotsForLevel } from '../roomLevels';
import {
  joinRoomMember,
  leaveRoomMember,
  removeRoomMember,
  roomMembershipSnapshot,
  roomStaff,
  toggleRoomLike,
} from '../roomMembers';
import { purchaseRoomUpgrade, roomStoreSnapshot } from '../roomStore';
import { assertRoomEntry } from '../roomPro';
import { getSettings } from '../settings';
import { isPlayableMusicUrl, listRoomMusic, musicState, saveRoomTrack } from '../roomMusic';
import { pickLuckyPrize } from '../luckyGifts';
import { BIG_GIFT_MIN_DIAMONDS, botCrowdEnters } from '../bigGift';
import { moveCoins, moveGold } from '../wallet';
import { awardXpSafe, getXpSettings, xpForCoins } from '../progression';
import { activeRankFor, isOfficialAdmin } from '../ranks';
import { HttpError, asyncHandler, isUuid, uuidParam } from '../utils';
import { InvalidVideoError, getRoomWatch, setRoomWatch, setRoomWatchState } from '../roomWatch';
import {
  billiardsHistory,
  cancelBilliards,
  challengeBilliards,
  currentBilliardsMatch,
  rematchBilliards,
  respondBilliards,
  shotBilliards,
} from '../billiards';
import {
  assertCapability,
  detectSpamBurst,
  moderateTextForUser,
} from '../security/service';

const router = Router();

// A mistyped or shared room id reads as 404, never a uuid cast error.
router.param('id', uuidParam());

router.get(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const rooms = await listRooms(reqUser(req).id);
    // «عدد الأعضاء المتصلين»: live websocket presence, never a stored counter — plus the
    // seeded member accounts that really are inside the room (`room_presence`, they have
    // no socket of their own), so the card matches the eye list.
    const seated = await q<{ room_id: string; n: number }>(
      `SELECT p.room_id, count(*)::int AS n
         FROM room_presence p
         JOIN users u ON u.id = p.user_id
        WHERE p.left_at IS NULL AND u.email LIKE 'seed.%'
        GROUP BY p.room_id`
    );
    const seededBy = new Map(seated.map((row) => [row.room_id, Number(row.n)]));
    res.json({
      rooms: rooms.map((room) => ({
        ...room,
        present: roomPresenceUserIds(room.id).length + (seededBy.get(room.id) ?? 0),
      })),
    });
  })
);

/** Each user may own a single room; creating it opens 15 seats like the stage. */
router.post(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const name = String(req.body?.name ?? '').trim().slice(0, 60);
    const description = String(req.body?.description ?? '').trim().slice(0, 160);
    if (name.length < 2) throw new HttpError(400, 'Room name is required', 'missing_name');

    const nameCheck = await moderateTextForUser({
      userId: me,
      text: `${name} ${description}`,
      surface: 'room',
    });
    if (!nameCheck.allowed) {
      throw new HttpError(422, nameCheck.reason || 'اسم الغرفة أو وصفها مخالف لسياسة السلامة', 'content_blocked', {
        category: nameCheck.category,
        strike: nameCheck.strike,
        until: nameCheck.until,
      });
    }

    const existing = await one<{ id: string }>(
      'SELECT id FROM rooms WHERE created_by = $1 AND is_active = true LIMIT 1',
      [me]
    );
    if (existing) throw new HttpError(409, 'You already have a room', 'room_exists', { roomId: existing.id });

    const room = await tx(async (client) => {
      const inserted = await client.query<RoomRow>(
        'INSERT INTO rooms (name, description, owner_id, created_by, code) VALUES ($1, $2, $3, $3, (SELECT username FROM users WHERE id = $3)) RETURNING *',
        [name, description, me]
      );
      const created = inserted.rows[0];
      // A new room starts at level 1, which opens the first five mic seats.
      for (let position = 1; position <= micSlotsForLevel(1); position += 1) {
        await client.query(
          'INSERT INTO room_mics (room_id, position, default_position, label, kind) VALUES ($1, $2, $2, $3, $4)',
          [created.id, position,
          position === 1 ? 'المايك الرئيسي' : `مايك ${position}`,
          position === 1 ? 'host' : 'speaker',
        ]);
      }
      // The owner starts as the room's first member.
      await client.query('INSERT INTO room_members (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
        created.id,
        me,
      ]);
      return created;
    });

    broadcast('room', { roomId: room.id });
    res.status(201).json({ room: serializeRoom(room) });
  })
);

router.get(
  '/:id',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    // «الخصوصية»: a private / friends / invite-only room opens only for a member
    // who passed the gate (or holds the invitation / the password / a friendship).
    await assertRoomEntry(req.params.id, me);
    const room = await getRoomDetail(req.params.id, me);
    // Walking into the invited room is what marks the share «دخل الغرفة».
    await markRoomInvitesJoined(req.params.id, me);
    res.json({ room });
  })
);

/** Cup panel: split settings, the running competition, the ranking and past winners. */
router.get(
  '/:id/cup',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(await cupSnapshot(req.params.id, reqUser(req).id));
  })
);

/** Frame catalog for the room sheet — a separate system from the gift store. */
router.get(
  '/:id/frames',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const room = await one<{ id: string }>('SELECT id FROM rooms WHERE id = $1 AND is_active = true', [
      req.params.id,
    ]);
    if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
    const [frames, wallet] = await Promise.all([
      listRoomFrames(),
      one<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = $1', [me]),
    ]);
    res.json({ frames, balance: Number(wallet?.balance ?? 0) });
  })
);

/** Gifts a frame to a member on a mic. Price and duration are decided server-side. */
router.post(
  '/:id/frames/send',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    await assertRoomNotMuted(roomId, me);
    const frameId = String(req.body?.frameId ?? '').trim();
    const recipientId = String(req.body?.recipientId ?? '').trim();
    const requestId = String(req.body?.requestId ?? '').trim().slice(0, 80);
    if (!frameId || !recipientId) {
      throw new HttpError(400, 'Choose a frame and a recipient', 'invalid_frame_gift');
    }
    if (!requestId) throw new HttpError(400, 'Missing request id', 'invalid_request');

    const outcome = await tx(async (c) => {
      const room = await c.query<{ is_active: boolean }>('SELECT is_active FROM rooms WHERE id = $1', [roomId]);
      if (!room.rows[0]?.is_active) throw new HttpError(404, 'Room not found', 'room_not_found');

      // Only someone sitting on a mic has an avatar to wear the frame.
      const seated = await c.query('SELECT 1 FROM room_mics WHERE room_id = $1 AND user_id = $2 LIMIT 1', [
        roomId,
        recipientId,
      ]);
      if (!seated.rowCount) throw new HttpError(409, 'This member is not on a mic', 'recipient_not_seated');

      const found = await c.query<RoomFrameRow>(
        'SELECT * FROM room_frames WHERE id = $1 AND is_active = true',
        [frameId]
      );
      const frame = found.rows[0];
      if (!frame) throw new HttpError(404, 'Frame not found', 'frame_not_found');
      const price = Number(frame.price);

      const inserted = await c.query<{ id: string; expires_at: string }>(
        `INSERT INTO room_frame_sends
           (request_id, frame_id, frame_name, room_id, sender_id, recipient_id, price, duration_seconds, starts_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::int, now(), now() + ($8::int * interval '1 second'))
         ON CONFLICT (request_id) DO NOTHING
         RETURNING id, expires_at`,
        [requestId, frame.id, frame.name, roomId, me, recipientId, price, ROOM_FRAME_DURATION_SECONDS]
      );
      const send = inserted.rows[0];
      if (!send) throw new HttpError(409, 'This frame request was already used', 'duplicate_request');

      // Charge and grant live in one transaction: a failure rolls the row back and
      // the unique (user, type, ref) ledger row makes a repeated charge impossible.
      if (price > 0) {
        const moved = await moveCoins(c, {
          userId: me,
          amount: -price,
          type: 'room_frame_send',
          refType: 'room_frame_send',
          refId: send.id,
          meta: { frameId: frame.id, frameName: frame.name, recipientId, roomId },
        });
        if (!moved.applied) throw new HttpError(409, 'This frame was already sent', 'duplicate_request');
      }
      return { send, frame, price };
    });

    const frameInfo = {
      userId: recipientId,
      frameId: outcome.frame.id,
      name: outcome.frame.name,
      imageUrl: outcome.frame.image_url,
      expiresAt: outcome.send.expires_at,
      remainingMs: ROOM_FRAME_DURATION_SECONDS * 1000,
    };
    // Everyone in the room receives the same frame at the same moment.
    broadcast('room_frame', { roomId, frame: frameInfo });
    emitToUser(me, 'wallet:update', {});
    res.status(201).json({ frame: frameInfo });
  })
);

router.post(
  '/:id/mics/:micId/take',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const micId = req.params.micId;

    await assertCapability(me, 'mic');
    await assertRoomNotMuted(roomId, me);

    await tx(async (client) => {
      const room = await client.query<{ is_active: boolean; owner_id: string | null }>(
        'SELECT is_active, owner_id FROM rooms WHERE id = $1 FOR UPDATE',
        [roomId]
      );
      if (!room.rows[0]?.is_active) throw new HttpError(404, 'Room not found', 'room_not_found');

      const found = await client.query<{ id: string; user_id: string | null; is_locked: boolean; kind: string }>(
        'SELECT id, user_id, is_locked, kind FROM room_mics WHERE id = $1 AND room_id = $2 FOR UPDATE',
        [micId, roomId]
      );
      const seat = found.rows[0];
      if (!seat) throw new HttpError(404, 'Mic not found', 'mic_not_found');
      if (seat.user_id && seat.user_id !== me) throw new HttpError(409, 'This mic is taken', 'mic_taken');
      if (seat.is_locked) throw new HttpError(403, 'This mic is locked', 'mic_locked');

      // One seat per user: release any other seat this user holds in the room first.
      await client.query(
        'UPDATE room_mics SET user_id = NULL, joined_at = NULL, muted = false WHERE room_id = $1 AND user_id = $2 AND id <> $3',
        [roomId, me, micId]
      );
      await client.query(
        'UPDATE room_mics SET user_id = $2, joined_at = now(), muted = false WHERE id = $1',
        [micId, me]
      );
      // Whoever takes the main host mic of an unowned room becomes its owner.
      if (seat.kind === 'host' && !room.rows[0].owner_id) {
        await client.query('UPDATE rooms SET owner_id = $2 WHERE id = $1 AND owner_id IS NULL', [roomId, me]);
      }
    });

    broadcast('room', { roomId });
    res.json({ room: await getRoomDetail(roomId, me) });
  })
);

router.post(
  '/:id/mics/:micId/leave',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const released = await q(
      'UPDATE room_mics SET user_id = NULL, joined_at = NULL WHERE id = $1 AND room_id = $2 AND user_id = $3 RETURNING id',
      [req.params.micId, roomId, me]
    );
    if (!released.length) throw new HttpError(403, 'You are not on this mic', 'not_on_mic');

    broadcast('room', { roomId });
    res.json({ room: await getRoomDetail(roomId, me) });
  })
);

router.get(
  '/:id/messages',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json({ messages: await roomMessages(req.params.id) });
  })
);

router.post(
  '/:id/messages',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const body = String(req.body?.body || '').trim().slice(0, 500);
    if (!body) throw new HttpError(400, 'Message is required', 'empty_message');

    const room = await one<{ is_active: boolean }>('SELECT is_active FROM rooms WHERE id = $1', [roomId]);
    if (!room?.is_active) throw new HttpError(404, 'Room not found', 'room_not_found');

    await assertCapability(me, 'chat');
    await assertRoomNotMuted(roomId, me);
    const spam = await detectSpamBurst({ userId: me, roomId, body });
    if (!spam.allowed) {
      throw new HttpError(422, spam.reason || 'تم رفض الرسالة', 'content_blocked', {
        category: spam.category,
        strike: spam.strike,
        until: spam.until,
      });
    }
    const moderation = await moderateTextForUser({ userId: me, text: body, surface: 'room_chat' });
    if (!moderation.allowed) {
      throw new HttpError(422, moderation.reason || 'تم رفض الرسالة لمخالفتها سياسة السلامة', 'content_blocked', {
        category: moderation.category,
        strike: moderation.strike,
        until: moderation.until,
      });
    }

    // Administrative announcements are reserved for the royal admin positions.
    let announcement = false;
    if (req.body?.announcement === true) {
      const rank = await activeRankFor(me);
      if (!isOfficialAdmin(rank)) {
        throw new HttpError(403, 'Official administration only', 'announcement_forbidden');
      }
      announcement = true;
    }

    const inserted = await q<{ id: string }>(
      'INSERT INTO room_messages (room_id, user_id, body, is_announcement) VALUES ($1, $2, $3, $4) RETURNING id',
      [roomId, me, body, announcement]
    );
    const xpSettings = await getXpSettings();
    await awardXpSafe({
      userId: me,
      kind: 'chat',
      refId: inserted[0].id,
      xp: xpSettings.chat_message ?? 0,
    });
    // Room level: only a message that passed moderation counts, and only once.
    await awardRoomChatXp(roomId, me, inserted[0].id);
    const message = await roomMessageById(inserted[0].id);
    broadcast('room_message', { roomId, message });
    res.status(201).json({ message });
  })
);

/**
 * Sends a gift to someone sitting on a mic in this room. Money moves exactly like a
 * private-chat gift (sender charged, recipient's earnings credited with the
 * configured share) and the send is posted as a `gift` room message.
 */
router.post(
  '/:id/gifts',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const settings = await getSettings();
    if (!settings.gifts_enabled) throw new HttpError(403, 'Gifts are disabled', 'gifts_disabled');
    await assertCapability(me, 'gifts');
    await assertRoomNotMuted(roomId, me);

    const giftId = String(req.body?.giftId || '');
    const recipientId = String(req.body?.recipientId || '');
    const requestId = String(req.body?.requestId || '').trim().slice(0, 80);
    if (!giftId || !recipientId) {
      throw new HttpError(400, 'Gift and recipient are required', 'invalid_gift');
    }
    if (requestId.length < 8) throw new HttpError(400, 'Missing request id', 'invalid_request');
    // One send can carry several copies of the same gift (1 … 2000).
    const quantity = Math.min(2000, Math.max(1, Math.trunc(Number(req.body?.quantity) || 1)));
    if (recipientId === me) throw new HttpError(400, 'You cannot gift yourself', 'invalid_recipient');
    // «جنطة الهدايا»: sending an owned gift takes copies from the bag instead of
    // charging the sender, because the package recharge already paid for them.
    const fromBag = req.body?.fromBag === true;

    const outcome = await tx(async (c) => {
      const seat = await c.query('SELECT 1 FROM room_mics WHERE room_id = $1 AND user_id = $2 LIMIT 1', [
        roomId,
        recipientId,
      ]);
      if (!seat.rowCount) {
        throw new HttpError(404, 'Recipient is not on a mic', 'recipient_not_in_room');
      }

      const giftResult = await c.query<GiftRow>('SELECT * FROM gifts WHERE id = $1 AND is_active = true', [
        giftId,
      ]);
      const gift = giftResult.rows[0];
      if (!gift) throw new HttpError(404, 'Gift not found', 'gift_not_found');
      await assertGiftLevel(c, gift, me);
      // The admin prices each gift: diamonds unless he marked this one as gold.
      const currency = gift.currency === 'gold' ? 'gold' : 'diamond';
      if (currency === 'gold' && !settings.gold_gifts_enabled) {
        throw new HttpError(403, 'Gold gifts are disabled', 'gold_gifts_disabled');
      }

      const roomRow = await c.query<{ owner_id: string | null }>(
        'SELECT owner_id FROM rooms WHERE id = $1',
        [roomId]
      );
      const ownerId = roomRow.rows[0]?.owner_id ?? null;
      // The room owner earns a share of every room gift (0 when the owner is the
      // recipient or the room has no owner); the administration keeps the rest.
      const hostId = ownerId && ownerId !== recipientId ? ownerId : null;

      const percent =
        gift.recipient_percent === null
          ? settings.gift_recipient_percent
          : Number(gift.recipient_percent);
      const recipientPercent = Math.min(100, Math.max(0, Math.trunc(percent)));
      const requestedHost = Math.trunc(
        gift.host_percent === null ? settings.gift_host_percent : Number(gift.host_percent)
      );
      const hostPercent = hostId
        ? Math.min(100 - recipientPercent, Math.max(0, requestedHost))
        : 0;
      const adminPercent = 100 - recipientPercent - hostPercent;
      const price = Number(gift.price) * quantity;
      const recipientCoins = Math.floor((price * recipientPercent) / 100);
      const hostCoins = Math.floor((price * hostPercent) / 100);
      const adminCoins = price - recipientCoins - hostCoins;

      const created = await c.query(
        `INSERT INTO gift_sends
           (request_id, gift_id, sender_id, recipient_id, coins,
            recipient_coins, admin_coins, recipient_percent, admin_percent, gift_name, quantity, room_id,
            currency, host_id, host_coins, host_percent)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         ON CONFLICT (request_id) DO NOTHING
         RETURNING *`,
        [
          requestId,
          gift.id,
          me,
          recipientId,
          price,
          recipientCoins,
          adminCoins,
          recipientPercent,
          adminPercent,
          gift.name,
          quantity,
          roomId,
          currency,
          hostId,
          hostCoins,
          hostPercent,
        ]
      );
      if (!created.rowCount) {
        throw new HttpError(409, 'This gift request was already used', 'duplicate_request');
      }
      const send = created.rows[0];

      if (fromBag) {
        // One copy per gift leaves the bag in the same transaction as the send row.
        await takeFromBag(c, me, gift.id, quantity);
      } else {
        const moved =
          currency === 'gold'
            ? await moveGold(c, {
                userId: me,
                amount: -price,
                type: 'gift_send',
                refType: 'gift_send',
                refId: send.id,
                meta: { giftId: gift.id, giftName: gift.name, recipientId, roomId },
              })
            : await moveCoins(c, {
                userId: me,
                amount: -price,
                type: 'gift_send',
                refType: 'gift_send',
                refId: send.id,
                meta: { giftId: gift.id, giftName: gift.name, recipientId, roomId },
              });
        if (!moved.applied) throw new HttpError(409, 'This gift was already sent', 'duplicate_request');
      }

      // The gift pays in the currency it was sent in: a diamond gift lands in the
      // member's diamond balance, a gold gift credits the gold balance.
      if (recipientCoins > 0) {
        const meta = {
          giftId: gift.id,
          giftName: gift.name,
          senderId: me,
          percent: recipientPercent,
          roomId,
        };
        if (currency === 'gold') {
          await moveGold(c, {
            userId: recipientId,
            amount: recipientCoins,
            type: 'gift_earning',
            refType: 'gift_send',
            refId: send.id,
            meta,
          });
        } else {
          await moveCoins(c, {
            userId: recipientId,
            amount: recipientCoins,
            type: 'gift_earning',
            refType: 'gift_send',
            refId: send.id,
            meta,
          });
        }
      }

      if (hostId && hostCoins > 0) {
        const hostMeta = {
          giftId: gift.id,
          giftName: gift.name,
          senderId: me,
          recipientId,
          percent: hostPercent,
          roomId,
        };
        if (currency === 'gold') {
          await moveGold(c, {
            userId: hostId,
            amount: hostCoins,
            type: 'gift_host_earning',
            refType: 'gift_send',
            refId: send.id,
            meta: hostMeta,
          });
        } else {
          await moveCoins(c, {
            userId: hostId,
            amount: hostCoins,
            type: 'gift_host_earning',
            refType: 'gift_send',
            refId: send.id,
            meta: hostMeta,
          });
        }
      }

      // Room cup: one ledger row per send splits the spent gold between the room
      // owner and the administration, and the room gets a running competition.
      const cup = await recordCupGift(
        c,
        {
          giftSendId: send.id,
          roomId,
          senderId: me,
          recipientId,
          coins: price,
          hostId,
          hostCoins,
          hostPercent,
        },
        settings
      );
      if (settings.cup_enabled) await ensureCompetition(c, roomId, settings);

      const message = await c.query<{ id: string }>(
        `INSERT INTO room_messages (room_id, user_id, body, type, gift_send_id)
         VALUES ($1, $2, $3, 'gift', $4) RETURNING id`,
        [roomId, me, `🎁 ${gift.name}${quantity > 1 ? ` × ${quantity}` : ''}`, send.id]
      );
      return {
        messageId: message.rows[0].id,
        recipientCoins,
        hostCoins,
        hostId,
        coins: price,
        currency,
        sendId: send.id,
        giftId: gift.id,
        giftRarity: gift.rarity,
        cup,
      };
    });

    const xpSettings = await getXpSettings();
    await awardXpSafe({
      userId: me,
      kind: 'gift',
      refId: outcome.sendId,
      xp: xpForCoins('gift', Number(outcome.coins), xpSettings),
    });

    // أرباح الإناث: a paid diamond room gift pays the verified recipient's
    // earnings wallet (every 1,000 gift diamonds = 50).
    if (outcome.currency === 'diamond') {
      await creditGiftRewardSafe({
        recipientId,
        giftSendId: outcome.sendId,
        diamonds: Number(outcome.coins) || 0,
      });
    }

    const message = await roomMessageById(outcome.messageId);
    broadcast('room_message', { roomId, message });

    const recipient = await one<{
      display_name: string | null;
      username: string | null;
      avatar_url: string | null;
    }>('SELECT display_name, username, avatar_url FROM users WHERE id = $1', [recipientId]);
    const recipientName = recipient?.display_name || recipient?.username || '';
    const roomInfo = await one<{ name: string }>('SELECT name FROM rooms WHERE id = $1', [roomId]);

    // Gift ticker: every room gift sweeps across every open screen — inside any
    // room too — and tapping it opens the room the gift was sent in.
    broadcast('room_gift_ticker', {
      id: outcome.sendId,
      roomId,
      roomName: roomInfo?.name ?? '',
      senderName: message?.displayName ?? '',
      senderAvatar: message?.avatarUrl ?? null,
      recipientName,
      recipientAvatar: recipient?.avatar_url ?? null,
      giftName: message?.gift?.name ?? '',
      gift: message?.gift
        ? {
            name: message.gift.name,
            design: message.gift.design,
            videoUrl: message.gift.videoUrl,
            coverUrl: message.gift.coverUrl,
            rarity: message.gift.rarity,
          }
        : null,
      coins: Number(outcome.coins) || 0,
      quantity,
    });

    // «هدية المليون»: a diamond gift worth a million or more is an app-wide
    // event. Its strip sweeps every room and every screen, the bot share of the
    // crowd walks in, and the rest are real members who tap the strip to join.
    if (outcome.currency === 'diamond' && Number(outcome.coins) >= BIG_GIFT_MIN_DIAMONDS) {
      const entrants = await botCrowdEnters(roomId);
      broadcast('room_big_gift', {
        id: outcome.sendId,
        roomId,
        roomName: roomInfo?.name ?? '',
        senderName: message?.displayName ?? '',
        recipientName,
        giftName: message?.gift?.name ?? '',
        gift: message?.gift
          ? {
              name: message.gift.name,
              design: message.gift.design,
              videoUrl: message.gift.videoUrl,
              coverUrl: message.gift.coverUrl,
              rarity: message.gift.rarity,
            }
          : null,
        coins: Number(outcome.coins) || 0,
        quantity,
        entrants,
      });
      if (entrants.length) broadcast('room_members', { roomId });
    }

    // Gift announcement bar. Only a committed send reaches this point, so a
    // failed payment can never produce a phantom announcement. The admin picks
    // whether every gift or only a chosen subset is announced, and how it looks.
    const announced =
      settings.gift_announcements_enabled &&
      (settings.gift_announcement_scope === 'all' ||
        settings.gift_announcement_gift_ids.includes(outcome.giftId));
    if (announced && message?.gift) {
      broadcast('room_gift_announcement', {
        roomId,
        announcement: {
          id: outcome.sendId,
          roomId,
          sender: { id: me, name: message.displayName, avatarUrl: message.avatarUrl },
          recipient: {
            id: recipientId,
            name: recipient?.display_name || recipient?.username || '',
            avatarUrl: recipient?.avatar_url ?? null,
          },
          gift: message.gift,
          quantity,
          coins: outcome.coins,
          style: {
            duration: settings.gift_announcement_duration,
            effects: settings.gift_announcement_effects,
            color: settings.gift_announcement_color,
            glow: settings.gift_announcement_glow,
            effect: settings.gift_announcement_rarity_effects?.[outcome.giftRarity] ?? 'medium',
          },
        },
      });
    }

    emitToUser(me, 'wallet:update', {});
    emitToUser(recipientId, 'wallet:update', {});
    if (outcome.hostId && outcome.hostCoins > 0) {
      emitToUser(outcome.hostId, 'wallet:update', {});
    }
    if (outcome.cup?.ownerId) emitToUser(outcome.cup.ownerId, 'profit:update', {});
    if (settings.cup_enabled) broadcast('room_cup', { roomId });
    res.status(201).json({
      message,
      recipientCoins: outcome.recipientCoins,
      hostCoins: outcome.hostCoins,
      currency: outcome.currency,
      fromBag,
      bagLeft: fromBag ? await bagQuantity(me, outcome.giftId) : null,
    });
  })
);

/**
 * «سجل أرباحك» في قسم الحظ: the caller's own spins in this room, newest first.
 * Read-only — the ledger stays the only source of truth.
 */
router.get(
  '/:id/lucky-gifts',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const rows = await q<{ id: string; cost: string; prize: string; created_at: string }>(
      `SELECT id, cost, prize, created_at
         FROM lucky_gift_spins
        WHERE room_id = $1 AND user_id = $2
        ORDER BY created_at DESC
        LIMIT 20`,
      [roomId, me]
    );
    res.json({
      spins: rows.map((row) => ({
        id: row.id,
        cost: Number(row.cost),
        prize: Number(row.prize),
        createdAt: row.created_at,
      })),
    });
  })
);

/**
 * «هدايا الحظ»: one paid try per spin. The server charges the diamonds, draws the
 * prize with the admin's weights, credits it and announces the result to the room.
 * `requestId` keeps a retried request from charging (or paying) twice.
 */
router.post(
  '/:id/lucky-gifts',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const settings = await getSettings();
    if (!settings.gifts_enabled || !settings.lucky_gift_enabled) {
      throw new HttpError(403, 'Lucky gifts are disabled', 'lucky_gifts_disabled');
    }
    await assertCapability(me, 'gifts');

    const requestId = String(req.body?.requestId || '').trim().slice(0, 80);
    if (requestId.length < 8) throw new HttpError(400, 'Missing request id', 'invalid_request');

    const room = await one<{ is_active: boolean }>('SELECT is_active FROM rooms WHERE id = $1', [roomId]);
    if (!room?.is_active) throw new HttpError(404, 'Room not found', 'room_not_found');
    await assertRoomNotMuted(roomId, me);
    const price = Math.max(1, Math.trunc(Number(settings.lucky_gift_price) || 1000));

    const outcome = await tx(async (c) => {
      const existing = await c.query('SELECT * FROM lucky_gift_spins WHERE request_id = $1', [requestId]);
      if (existing.rowCount) {
        const row = existing.rows[0];
        if (row.user_id !== me) {
          throw new HttpError(409, 'This request was already used', 'duplicate_request');
        }
        return { spin: row, duplicate: true };
      }

      const draw = pickLuckyPrize(settings.lucky_gift_prizes);
      const inserted = await c.query(
        `INSERT INTO lucky_gift_spins (request_id, room_id, user_id, cost, prize, tier_index)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (request_id) DO NOTHING
         RETURNING *`,
        [requestId, roomId, me, price, draw.tier.amount, draw.index]
      );
      if (!inserted.rowCount) {
        throw new HttpError(409, 'This request was already used', 'duplicate_request');
      }
      const spin = inserted.rows[0];

      // Charge first: moveCoins throws 402 when the balance cannot cover the try.
      const charged = await moveCoins(c, {
        userId: me,
        amount: -price,
        type: 'lucky_gift',
        refType: 'lucky_gift_spin',
        refId: spin.id,
        meta: { roomId, prize: draw.tier.amount },
      });
      if (!charged.applied) {
        throw new HttpError(409, 'This request was already used', 'duplicate_request');
      }

      if (draw.tier.amount > 0) {
        await moveCoins(c, {
          userId: me,
          amount: draw.tier.amount,
          type: 'lucky_gift_prize',
          refType: 'lucky_gift_spin',
          refId: spin.id,
          meta: { roomId, cost: price },
        });
      }
      return { spin, duplicate: false };
    });

    const cost = Number(outcome.spin.cost);
    const prize = Number(outcome.spin.prize);
    if (!outcome.duplicate) {
      const winner = await one<{
        display_name: string | null;
        username: string | null;
        avatar_url: string | null;
      }>('SELECT display_name, username, avatar_url FROM users WHERE id = $1', [me]);
      broadcast('room_lucky_gift', {
        roomId,
        spin: {
          id: outcome.spin.id,
          userId: me,
          name: winner?.display_name || winner?.username || '',
          avatarUrl: winner?.avatar_url ?? null,
          cost,
          prize,
          createdAt: outcome.spin.created_at,
        },
      });
      emitToUser(me, 'wallet:update', {});
    }

    res.status(201).json({
      spin: { id: outcome.spin.id, cost, prize, createdAt: outcome.spin.created_at },
      duplicate: outcome.duplicate,
    });
  })
);

/** Loads the room + caller access, or throws when the caller may not moderate. */
async function moderateAccess(roomId: string, me: string) {
  const room = await one<{ owner_id: string | null; is_active: boolean }>(
    'SELECT owner_id, is_active FROM rooms WHERE id = $1',
    [roomId]
  );
  if (!room?.is_active) throw new HttpError(404, 'Room not found', 'room_not_found');
  const access = await roomAccess(roomId, me, room.owner_id);
  if (!access.canModerate) throw new HttpError(403, 'You cannot moderate this room', 'not_moderator');
  return { room, access };
}

/**
 * «تحرير ترتيب المايكات»: only the general admin — or a member the admin granted
 * the `manage_mic_layout` permission — may rearrange the stage. The room owner and
 * its staff cannot reorder seats without that grant.
 */
async function assertMicLayoutAccess(roomId: string, me: string): Promise<void> {
  const room = await one<{ id: string }>('SELECT id FROM rooms WHERE id = $1', [roomId]);
  if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
  if (!(await hasPermission(me, 'manage_mic_layout'))) {
    throw new HttpError(403, 'You cannot edit the mic order', 'mic_layout_forbidden');
  }
}

/** Saves the admin's seat order; the new order reaches every open stage. */
router.post(
  '/:id/mics/layout',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    await assertMicLayoutAccess(roomId, me);
    const order = Array.isArray(req.body?.order) ? (req.body.order as unknown[]).map(String) : [];
    if (!order.length) throw new HttpError(400, 'Send the mic order', 'missing_order');
    await saveMicLayout(roomId, order);
    broadcast('room', { roomId });
    res.json({ room: await getRoomDetail(roomId, me) });
  })
);

/** «إعادة الترتيب الافتراضي»: back to the seats' original creation order. */
router.post(
  '/:id/mics/layout/reset',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    await assertMicLayoutAccess(roomId, me);
    const order = await defaultMicOrder(roomId);
    if (!order.length) throw new HttpError(404, 'This room has no mic seats', 'no_mics');
    await saveMicLayout(roomId, order);
    broadcast('room', { roomId });
    res.json({ room: await getRoomDetail(roomId, me) });
  })
);

/** Mute/unmute a seat. The occupant may mute themselves; staff may mute anyone. */
router.post(
  '/:id/mics/:micId/mute',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const muted = Boolean(req.body?.muted);
    const seat = await one<{ user_id: string | null }>(
      'SELECT user_id FROM room_mics WHERE id = $1 AND room_id = $2',
      [req.params.micId, roomId]
    );
    if (!seat) throw new HttpError(404, 'Mic not found', 'mic_not_found');
    if (seat.user_id !== me) {
      await moderateAccess(roomId, me);
    }
    await q('UPDATE room_mics SET muted = $2 WHERE id = $1 AND room_id = $3', [
      req.params.micId,
      muted,
      roomId,
    ]);
    if (seat.user_id && seat.user_id !== me) {
      emitToUser(seat.user_id, 'room:force_mute', { roomId, micId: req.params.micId, muted });
    }
    broadcast('room', { roomId });
    res.json({ room: await getRoomDetail(roomId, me) });
  })
);

/** Lock a seat so nobody can take it (staff only). */
router.post(
  '/:id/mics/:micId/lock',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    await moderateAccess(roomId, me);
    const locked = Boolean(req.body?.locked);
    const updated = await q(
      'UPDATE room_mics SET is_locked = $2 WHERE id = $1 AND room_id = $3 RETURNING id',
      [req.params.micId, locked, roomId]
    );
    if (!updated.length) throw new HttpError(404, 'Mic not found', 'mic_not_found');
    broadcast('room', { roomId });
    res.json({ room: await getRoomDetail(roomId, me) });
  })
);

/** Remove the occupant from a seat (staff only). */
router.post(
  '/:id/mics/:micId/kick',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    await moderateAccess(roomId, me);
    const seat = await one<{ user_id: string | null }>(
      'SELECT user_id FROM room_mics WHERE id = $1 AND room_id = $2',
      [req.params.micId, roomId]
    );
    if (!seat) throw new HttpError(404, 'Mic not found', 'mic_not_found');
    if (seat.user_id) {
      await q('UPDATE room_mics SET user_id = NULL, joined_at = NULL, muted = false WHERE id = $1', [
        req.params.micId,
      ]);
      emitToUser(seat.user_id, 'room:kicked', { roomId, micId: req.params.micId });
    }
    broadcast('room', { roomId });
    res.json({ room: await getRoomDetail(roomId, me) });
  })
);

/** Temporarily ban someone: supervisors up to 2 hours, owner/vice-owner up to a year. */
router.post(
  '/:id/bans',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const { room, access } = await moderateAccess(roomId, me);
    const userId = String(req.body?.userId || '');
    const hours = Math.floor(Number(req.body?.hours));
    if (!userId || !Number.isFinite(hours) || hours <= 0) {
      throw new HttpError(400, 'Invalid ban', 'invalid_ban');
    }
    const maxHours = access.canManage ? 24 * 365 : 2;
    if (hours > maxHours) {
      throw new HttpError(403, `المشرف يستطيع الحظر ${maxHours} ساعة كحد أقصى`, 'ban_too_long');
    }
    if (userId === room.owner_id) throw new HttpError(403, 'لا يمكن حظر صاحب الغرفة', 'cannot_ban_owner');
    const target = await one('SELECT 1 FROM users WHERE id = $1', [userId]);
    if (!target) throw new HttpError(404, 'User not found', 'user_not_found');
    const staffRow = await one<{ role: string }>(
      'SELECT role FROM room_roles WHERE room_id = $1 AND user_id = $2',
      [roomId, userId]
    );
    if (staffRow && !access.canManage) {
      throw new HttpError(403, 'لا يمكن للمشرف حظر إدارة الغرفة', 'cannot_ban_staff');
    }
    await q(
      `INSERT INTO room_bans (room_id, user_id, until, banned_by)
       VALUES ($1, $2, now() + ($3 || ' hours')::interval, $4)
       ON CONFLICT (room_id, user_id)
       DO UPDATE SET until = EXCLUDED.until, banned_by = EXCLUDED.banned_by`,
      [roomId, userId, hours, me]
    );
    await q(
      'UPDATE room_mics SET user_id = NULL, joined_at = NULL, muted = false WHERE room_id = $1 AND user_id = $2',
      [roomId, userId]
    );
    await removeRoomMember(roomId, userId);
    emitToUser(userId, 'room:banned', { roomId, hours });
    broadcast('room', { roomId });
    broadcast('room_members', { roomId });
    res.json({ room: await getRoomDetail(roomId, me) });
  })
);

/** Grant or revoke a delegated room role (owner only). */
router.post(
  '/:id/roles',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const room = await one<{ owner_id: string | null }>('SELECT owner_id FROM rooms WHERE id = $1', [roomId]);
    if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
    const access = await roomAccess(roomId, me, room.owner_id);
    // The room owner and official platform administration manage the staff.
    if (access.role !== 'owner' && access.role !== 'admin') {
      throw new HttpError(403, 'Only the room owner can do this', 'not_owner');
    }
    const userId = String(req.body?.userId || '');
    const role = String(req.body?.role || '');
    if (!userId) throw new HttpError(400, 'A member is required', 'missing_member');
    if (userId === room.owner_id) throw new HttpError(400, 'The owner already runs the room', 'owner');
    if (!role) {
      await q('DELETE FROM room_roles WHERE room_id = $1 AND user_id = $2', [roomId, userId]);
    } else if (role === 'admin' || role === 'supervisor') {
      // Staff seats are limited by the room's level, so the panel cannot over-appoint.
      const staff = await roomStaff(roomId);
      const current = await one<{ role: string }>(
        'SELECT role FROM room_roles WHERE room_id = $1 AND user_id = $2',
        [roomId, userId]
      );
      if (current?.role !== role) {
        const limit = role === 'admin' ? staff.viceLimit : staff.supervisorLimit;
        const used = role === 'admin' ? staff.viceCount : staff.supervisorCount;
        if (used >= limit) {
          throw new HttpError(
            409,
            role === 'admin'
              ? `الحد الأقصى لنواب المالك ${limit} — يُفتح عند وصول مستوى الغرفة إلى 40000`
              : `الحد الأقصى للمشرفين ${limit} — رقّي الغرفة لزيادة عدد المشرفين`,
            'staff_limit',
            { role, limit, used, level: staff.level }
          );
        }
      }
      await q(
        `INSERT INTO room_roles (room_id, user_id, role, granted_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (room_id, user_id) DO UPDATE SET role = EXCLUDED.role, granted_by = EXCLUDED.granted_by`,
        [roomId, userId, role, me]
      );
      await notify(
        userId,
        'room_role',
        role === 'admin' ? 'تم تعيينك مديراً للغرفة' : 'تم تعيينك مشرفاً في الغرفة',
        '',
        { roomId, role }
      );
    } else {
      throw new HttpError(400, 'Unknown role', 'invalid_role');
    }
    broadcast('room', { roomId });
    // The member panel shows each role, so it refreshes with the staff change.
    broadcast('room_members', { roomId });
    res.json({ room: await getRoomDetail(roomId, me) });
  })
);

/**
 * Member list, capacity and the heart — everything the room image opens.
 * Presence (visitors) is pushed separately over the websocket.
 */
router.get(
  '/:id/members',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(await roomMembershipSnapshot(req.params.id, reqUser(req).id));
  })
);

/**
 * Room notes (ملاحظات الغرفة): the upgrades the room owns and the gifts sent
 * inside it. Members only — a visitor in the room gets 403.
 */
router.get(
  '/:id/notes',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    // Members and the room's own staff (owner, vice-owner, supervisor) only.
    const access = await one<{ ok: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2)
           OR EXISTS (SELECT 1 FROM rooms WHERE id = $1 AND (owner_id = $2 OR created_by = $2))
           OR EXISTS (SELECT 1 FROM room_roles WHERE room_id = $1 AND user_id = $2) AS ok`,
      [roomId, me]
    );
    if (!access?.ok) throw new HttpError(403, 'Notes are for room members only', 'not_member');

    const upgrades = await q<{ name: string; price_paid: number; created_at: string }>(
      `SELECT t.name, u.price_paid, u.created_at
       FROM room_upgrades u
       JOIN room_upgrade_tiers t ON t.id = u.tier_id
       WHERE u.room_id = $1
       ORDER BY u.created_at DESC
       LIMIT 30`,
      [roomId]
    );
    const gifts = await q<{
      id: string;
      gift_name: string;
      quantity: number;
      coins: number;
      currency: string;
      created_at: string;
      sender_name: string | null;
      recipient_name: string | null;
    }>(
      `SELECT g.id, g.gift_name, g.quantity, g.coins, g.currency, g.created_at,
              s.display_name AS sender_name, r.display_name AS recipient_name
       FROM gift_sends g
       JOIN users s ON s.id = g.sender_id
       JOIN users r ON r.id = g.recipient_id
       WHERE g.room_id = $1
       ORDER BY g.created_at DESC
       LIMIT 40`,
      [roomId]
    );

    res.json({
      upgrades: upgrades.map((row) => ({
        name: row.name,
        price: Number(row.price_paid),
        at: row.created_at,
      })),
      gifts: gifts.map((row) => ({
        id: row.id,
        name: row.gift_name,
        quantity: Number(row.quantity),
        coins: Number(row.coins),
        currency: row.currency,
        sender: row.sender_name || '',
        recipient: row.recipient_name || '',
        at: row.created_at,
      })),
    });
  })
);

/** Join the room as a member. The capacity check runs server-side. */
router.post(
  '/:id/members/join',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    await assertRoomEntry(roomId, me, req.body?.password === undefined ? undefined : String(req.body.password));
    await joinRoomMember(roomId, me);
    broadcast('room_members', { roomId });
    broadcast('room', { roomId });
    res.status(201).json(await roomMembershipSnapshot(roomId, me));
  })
);

/** Leave the membership (the user stays a visitor while the room is open). */
router.post(
  '/:id/members/leave',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    await leaveRoomMember(roomId, me);
    broadcast('room_members', { roomId });
    res.json(await roomMembershipSnapshot(roomId, me));
  })
);

/** «حفظ الغرفة» — pins the room to the app's floating bubble. Toggles on each call. */
router.post(
  '/:id/save',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const removed = await q(
      'DELETE FROM saved_rooms WHERE user_id = $1 AND room_id = $2 RETURNING room_id',
      [me, roomId]
    );
    if (removed.length) {
      res.json({ saved: false });
      return;
    }
    const room = await one('SELECT 1 FROM rooms WHERE id = $1 AND is_active = true', [roomId]);
    if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
    await q('INSERT INTO saved_rooms (user_id, room_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [me, roomId]);
    res.json({ saved: true });
  })
);

/** The heart in the member list. */
router.post(
  '/:id/like',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const roomId = req.params.id;
    const state = await toggleRoomLike(roomId, reqUser(req).id);
    broadcast('room_members', { roomId });
    res.json(state);
  })
);

/** Remove a member from the room (owner / vice-owner). Frees their mic too. */
router.post(
  '/:id/members/:userId/remove',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const room = await one<{ owner_id: string | null }>('SELECT owner_id FROM rooms WHERE id = $1', [roomId]);
    if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
    const access = await roomAccess(roomId, me, room.owner_id);
    if (!access.canManage) throw new HttpError(403, 'Room management only', 'not_manager');

    const userId = req.params.userId;
    await removeRoomMember(roomId, userId);
    emitToUser(userId, 'room:removed', { roomId });
    broadcast('room_members', { roomId });
    broadcast('room', { roomId });
    res.json(await roomMembershipSnapshot(roomId, me));
  })
);

/** The room's own store: the admin-defined upgrades and what the room owns. */
router.get(
  '/:id/store',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json(await roomStoreSnapshot(req.params.id, reqUser(req).id));
  })
);

/** Buy an upgrade with diamonds (room owner only). */
router.post(
  '/:id/store/:tierId/purchase',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const tier = await purchaseRoomUpgrade(roomId, req.params.tierId, me);
    broadcast('room', { roomId });
    broadcast('room_members', { roomId });
    emitToUser(me, 'wallet:update', {});
    res.status(201).json({ ...(await roomStoreSnapshot(roomId, me)), purchased: { id: tier.id, name: tier.name } });
  })
);

/** Room stage settings: background, shared music, country/language (staff only). */
router.post(
  '/:id/settings',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const room = await one<{ owner_id: string | null }>('SELECT owner_id FROM rooms WHERE id = $1', [roomId]);
    if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
    const access = await roomAccess(roomId, me, room.owner_id);
    if (!access.canManage) throw new HttpError(403, 'Only room management can do this', 'not_manager');

    const name = req.body?.name === undefined ? null : String(req.body.name).trim().slice(0, 60);
    if (name !== null && name.length < 2) throw new HttpError(400, 'اسم الغرفة قصير جداً', 'missing_name');
    if (name) {
      const nameCheck = await moderateTextForUser({ userId: me, text: name, surface: 'room' });
      if (!nameCheck.allowed) {
        throw new HttpError(422, nameCheck.reason || 'اسم الغرفة مخالف لسياسة السلامة', 'content_blocked', {
          category: nameCheck.category,
          strike: nameCheck.strike,
          until: nameCheck.until,
        });
      }
    }

    const background = req.body?.background === undefined ? null : String(req.body.background).slice(0, 500);
    const coverUrl = req.body?.coverUrl === undefined ? null : String(req.body.coverUrl).trim().slice(0, 500);
    const avatarUrl = req.body?.avatarUrl === undefined ? null : String(req.body.avatarUrl).trim().slice(0, 500);
    const musicUrl =
      req.body?.musicUrl === undefined ? null : String(req.body.musicUrl).trim().slice(0, 500) || '';
    const country = req.body?.country === undefined ? null : String(req.body.country).trim().slice(0, 60);
    const language = req.body?.language === undefined ? null : String(req.body.language).trim().slice(0, 60);
    // «إشعار الغرفة»: the rules list management writes, one rule per line.
    const rules = req.body?.rules === undefined ? null : String(req.body.rules).slice(0, 2000);

    await q(
      `UPDATE rooms SET
         name = COALESCE(NULLIF($7, ''), name),
         background = COALESCE($2, background),
         cover_url = CASE WHEN $3::text IS NULL THEN cover_url ELSE NULLIF($3, '') END,
         avatar_url = CASE WHEN $8::text IS NULL THEN avatar_url ELSE NULLIF($8, '') END,
         music_url = CASE WHEN $4::text IS NULL THEN music_url ELSE NULLIF($4, '') END,
         country = COALESCE(NULLIF($5, ''), country),
         language = COALESCE(NULLIF($6, ''), language),
         rules = COALESCE($9, rules)
       WHERE id = $1`,
      [roomId, background, coverUrl, musicUrl, country, language, name, avatarUrl, rules]
    );
    broadcast('room', { roomId });
    res.json({ room: await getRoomDetail(roomId, me) });
  })
);

router.param('trackId', uuidParam('trackId'));

/** «الموسيقى المحفوظة»: the room's saved library plus what plays right now. */
router.get(
  '/:id/music',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const room = await one<RoomRow>('SELECT * FROM rooms WHERE id = $1', [req.params.id]);
    if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
    res.json({ tracks: await listRoomMusic(room.id), state: musicState(room) });
  })
);

/** Plays a song for the whole room and keeps it in the saved library (one row per file). */
router.post(
  '/:id/music/play',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const room = await one<RoomRow>('SELECT * FROM rooms WHERE id = $1', [req.params.id]);
    if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
    const access = await roomAccess(room.id, me, room.owner_id);
    if (!access.canManage) throw new HttpError(403, 'Only room management can do this', 'not_manager');

    const url = String(req.body?.url ?? '').trim().slice(0, 500);
    if (!url) {
      await q(
        `UPDATE rooms SET music_url = NULL, music_track_id = NULL, music_position_seconds = 0,
                music_playing = false, music_updated_at = now() WHERE id = $1`,
        [room.id]
      );
      // The music state rides along, so every member's stage stops the song at once instead
      // of waiting for its own full room refresh.
      broadcast('room', {
        roomId: room.id,
        music: { url: null, trackId: null, position: 0, playing: false },
      });
      const cleared = await one<RoomRow>('SELECT * FROM rooms WHERE id = $1', [room.id]);
      res.json({
        room: await getRoomDetail(room.id, me),
        tracks: await listRoomMusic(room.id),
        state: musicState(cleared!),
      });
      return;
    }
    if (!isPlayableMusicUrl(url)) throw new HttpError(400, 'رابط الملف غير صالح', 'invalid_music_url');

    const track = await saveRoomTrack(
      room.id,
      {
        url,
        title: req.body?.title ? String(req.body.title) : '',
        coverUrl: req.body?.coverUrl ? String(req.body.coverUrl) : null,
        durationSeconds: Number(req.body?.durationSeconds) || 0,
      },
      me
    );
    const position = Math.max(0, Math.min(24 * 3600, Math.round(Number(req.body?.position) || 0)));
    await q(
      `UPDATE rooms SET music_url = $2, music_track_id = $3, music_position_seconds = $4,
              music_playing = true, music_updated_at = now() WHERE id = $1`,
      [room.id, track.url, track.id, position]
    );
    // Carrying the song itself in the event lets every member start it immediately.
    broadcast('room', {
      roomId: room.id,
      music: { url: track.url, trackId: track.id, position, playing: true },
    });
    const fresh = await one<RoomRow>('SELECT * FROM rooms WHERE id = $1', [room.id]);
    res.json({
      room: await getRoomDetail(room.id, me),
      tracks: await listRoomMusic(room.id),
      state: musicState(fresh!),
      track,
    });
  })
);

/**
 * Saves songs in the room library without touching what plays now.
 * Used by «إضافة موسيقى من الجهاز»: the member imports several files at once and the
 * current song keeps playing until they press تشغيل.
 */
router.post(
  '/:id/music/tracks',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const room = await one<RoomRow>('SELECT * FROM rooms WHERE id = $1', [req.params.id]);
    if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
    const access = await roomAccess(room.id, me, room.owner_id);
    if (!access.canManage) throw new HttpError(403, 'Only room management can do this', 'not_manager');

    const url = String(req.body?.url ?? '').trim().slice(0, 500);
    if (!isPlayableMusicUrl(url)) throw new HttpError(400, 'رابط الملف غير صالح', 'invalid_music_url');

    const track = await saveRoomTrack(
      room.id,
      {
        url,
        title: req.body?.title ? String(req.body.title) : '',
        coverUrl: req.body?.coverUrl ? String(req.body.coverUrl) : null,
        durationSeconds: Number(req.body?.durationSeconds) || 0,
      },
      me
    );
    res.status(201).json({ track, tracks: await listRoomMusic(room.id) });
  })
);

/** Where the current song stopped and whether it plays — the room resumes from here. */
router.post(
  '/:id/music/state',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const room = await one<RoomRow>('SELECT * FROM rooms WHERE id = $1', [req.params.id]);
    if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
    const access = await roomAccess(room.id, me, room.owner_id);
    if (!access.canManage) throw new HttpError(403, 'Only room management can do this', 'not_manager');

    const position = Math.max(0, Math.min(24 * 3600, Math.round(Number(req.body?.position) || 0)));
    const playing = Boolean(req.body?.playing);
    await q(
      `UPDATE rooms SET music_position_seconds = $2, music_playing = $3, music_updated_at = now()
       WHERE id = $1 AND music_url IS NOT NULL`,
      [room.id, position, playing]
    );
    // The player reports the real duration once the file is loaded, so the saved song
    // keeps its length for the list.
    const duration = Math.round(Number(req.body?.durationSeconds) || 0);
    if (duration > 0) {
      await q(
        `UPDATE room_music_tracks t SET duration_seconds = $2
         FROM rooms r WHERE r.id = $1 AND t.id = r.music_track_id AND t.duration_seconds = 0`,
        [room.id, Math.min(24 * 3600, duration)]
      );
    }
    res.json({ ok: true });
  })
);

/** Removes one song from the saved list. The audio file itself is never deleted. */
router.delete(
  '/:id/music/tracks/:trackId',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const room = await one<RoomRow>('SELECT * FROM rooms WHERE id = $1', [req.params.id]);
    if (!room) throw new HttpError(404, 'Room not found', 'room_not_found');
    const access = await roomAccess(room.id, me, room.owner_id);
    if (!access.canManage) throw new HttpError(403, 'Only room management can do this', 'not_manager');

    const track = await one<{ id: string }>(
      'SELECT id FROM room_music_tracks WHERE id = $1 AND room_id = $2',
      [req.params.trackId, room.id]
    );
    if (!track) throw new HttpError(404, 'Track not found', 'track_not_found');
    await q('DELETE FROM room_music_tracks WHERE id = $1', [track.id]);
    // Only the library entry goes away: the uploaded file keeps its URL and its data.
    await q(
      `UPDATE rooms SET music_url = NULL, music_track_id = NULL, music_position_seconds = 0,
              music_playing = false, music_updated_at = now()
       WHERE id = $1 AND music_track_id = $2`,
      [room.id, track.id]
    );
    const fresh = await one<RoomRow>('SELECT * FROM rooms WHERE id = $1', [room.id]);
    broadcast('room', { roomId: room.id, music: musicState(fresh!) });
    res.json({ room: await getRoomDetail(room.id, me), tracks: await listRoomMusic(room.id), state: musicState(fresh!) });
  })
);

/** Invite a user to the room through an in-app notification. */
/**
 * مشاركة الغرفة عبر الخاص: stores a real invitation card in the member's private
 * chat (one or many recipients) and notifies them; the card opens this same room.
 */
router.post(
  '/:id/invite',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const raw = Array.isArray(req.body?.userIds) ? (req.body.userIds as unknown[]) : [req.body?.userId];
    const userIds = [
      ...new Set(raw.map((value) => String(value || '')).filter((value) => value && value !== me)),
    ].slice(0, 30);
    if (!userIds.length) throw new HttpError(400, 'Pick a user to invite', 'invalid_recipient');

    const room = await one<InviteRoomRow>('SELECT * FROM rooms WHERE id = $1', [roomId]);
    if (!room || !room.is_active) throw new HttpError(404, 'Room not found', 'room_not_found');
    await assertRoomNotMuted(roomId, me);
    await assertCapability(me, 'chat');

    const sender = await one<{
      display_name: string | null;
      username: string | null;
      avatar_url: string | null;
    }>('SELECT display_name, username, avatar_url FROM users WHERE id = $1', [me]);
    const senderName = sender?.display_name || sender?.username || '';

    const sent: string[] = [];
    const skipped: { userId: string; reason: string }[] = [];
    for (const userId of userIds) {
      let shared;
      try {
        shared = await shareRoomInvite({ room, senderId: me, recipientId: userId });
      } catch (error) {
        if (error instanceof HttpError) {
          skipped.push({ userId, reason: error.code || error.message });
          continue;
        }
        throw error;
      }
      const payload = {
        ...shared.message,
        senderName,
        senderAvatar: sender?.avatar_url ?? null,
        invite: shared.card,
        mine: false,
      };
      emitToUser(userId, 'message:new', payload);
      emitToUser(me, 'message:new', {
        ...payload,
        mine: true,
        invite: { ...shared.card, mine: true },
      });
      await notify(
        userId,
        'room_invite',
        `دعوة إلى غرفة «${room.name}»`,
        `${senderName} دعاك للدخول إلى الغرفة`,
        {
          roomId,
          roomName: room.name,
          inviteId: shared.inviteId,
          messageId: shared.message.id,
          conversationId: shared.message.conversationId,
          from: me,
          senderName,
          link: `/rooms/${roomId}`,
        }
      );
      sent.push(userId);
    }

    res.status(201).json({ ok: sent.length > 0, sent, skipped });
  })
);

/** Clear the whole room chat — owner or vice-owner only. */
router.post(
  '/:id/messages/clear',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const { access } = await moderateAccess(roomId, me);
    if (!access.canManage) {
      throw new HttpError(403, 'Only the owner or a vice-owner can clear the chat', 'not_room_manager');
    }
    await q('DELETE FROM room_messages WHERE room_id = $1', [roomId]);
    broadcast('room_messages_cleared', { roomId });
    res.json({ ok: true });
  })
);

/** Delete one room message (staff only). */
router.post(
  '/:id/messages/:messageId/delete',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    await moderateAccess(roomId, me);
    const deleted = await q(
      'DELETE FROM room_messages WHERE id = $1 AND room_id = $2 RETURNING id',
      [req.params.messageId, roomId]
    );
    if (!deleted.length) throw new HttpError(404, 'Message not found', 'message_not_found');
    broadcast('room_message_deleted', { roomId, messageId: req.params.messageId });
    res.json({ ok: true });
  })
);

/* ---------------------------------------------------------------- «غرفة المشاهدة» */

/** The room's shared YouTube video and the moment it is at. */
router.get(
  '/:id/watch',
  requireAuth(),
  asyncHandler(async (req, res) => {
    res.json({ watch: await getRoomWatch(req.params.id) });
  })
);

/** Management picks (or clears, with an empty link) the room's video. */
router.post(
  '/:id/watch',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const { access } = await moderateAccess(roomId, me);
    if (!access.canManage) {
      throw new HttpError(403, 'Only room management can set the video', 'not_room_manager');
    }
    let watch;
    try {
      watch = await setRoomWatch(roomId, me, { url: req.body?.url, title: req.body?.title });
    } catch (error) {
      if (error instanceof InvalidVideoError) {
        throw new HttpError(400, 'رابط يوتيوب غير صالح', 'invalid_video');
      }
      throw error;
    }
    broadcast('room_watch', { roomId, watch });
    res.json({ watch });
  })
);

/** Play / pause / seek for everybody watching together. */
router.post(
  '/:id/watch/state',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const { access } = await moderateAccess(roomId, me);
    if (!access.canManage) {
      throw new HttpError(403, 'Only room management can control the video', 'not_room_manager');
    }
    const watch = await setRoomWatchState(roomId, {
      position: req.body?.position,
      playing: req.body?.playing,
    });
    broadcast('room_watch', { roomId, watch });
    res.json({ watch });
  })
);

/* ---------------------------------------------------------------- «غرفة البليارد» */

router.get(
  '/:id/billiards',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const [match, history] = await Promise.all([
      currentBilliardsMatch(req.params.id),
      billiardsHistory(req.params.id),
    ]);
    res.json({ match, history });
  })
);

router.post(
  '/:id/billiards/challenge',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const opponentId = String(req.body?.opponentId ?? '');
    if (!isUuid(opponentId)) throw new HttpError(400, 'اختر لاعباً من الغرفة', 'invalid_opponent');
    await assertRoomNotMuted(roomId, me);
    try {
      const match = await challengeBilliards(roomId, me, opponentId);
      broadcast('room_billiards', { roomId, match });
      res.status(201).json({ match });
    } catch (error) {
      const code = (error as Error).message;
      if (code === 'opponent_not_in_room') {
        throw new HttpError(400, 'اللاعب غير موجود في الغرفة', code);
      }
      if (code === 'match_in_progress') {
        throw new HttpError(409, 'هناك مباراة جارية في الغرفة', code);
      }
      throw new HttpError(400, 'تعذّر إرسال التحدي', 'challenge_failed');
    }
  })
);

router.post(
  '/:id/billiards/:matchId/respond',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const roomId = req.params.id;
    await assertRoomNotMuted(roomId, reqUser(req).id);
    try {
      const match = await respondBilliards(req.params.matchId, reqUser(req).id, req.body?.accept !== false);
      broadcast('room_billiards', { roomId, match });
      res.json({ match });
    } catch (error) {
      throw new HttpError(409, 'لا يمكن الرد على هذا التحدي', (error as Error).message);
    }
  })
);

router.post(
  '/:id/billiards/:matchId/shot',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const roomId = req.params.id;
    await assertRoomNotMuted(roomId, reqUser(req).id);
    try {
      const match = await shotBilliards(req.params.matchId, reqUser(req).id, {
        state: req.body?.state,
        turnUserId: req.body?.turnUserId,
        winnerId: req.body?.winnerId ?? null,
      });
      broadcast('room_billiards', { roomId, match, shot: req.body?.shot ?? null });
      res.json({ match });
    } catch (error) {
      throw new HttpError(409, 'لم يتم تنفيذ الضربة', (error as Error).message);
    }
  })
);

router.post(
  '/:id/billiards/:matchId/rematch',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const roomId = req.params.id;
    await assertRoomNotMuted(roomId, reqUser(req).id);
    try {
      const match = await rematchBilliards(req.params.matchId, reqUser(req).id);
      broadcast('room_billiards', { roomId, match });
      res.json({ match });
    } catch (error) {
      throw new HttpError(409, 'تعذّرت إعادة المباراة', (error as Error).message);
    }
  })
);

router.post(
  '/:id/billiards/:matchId/cancel',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const roomId = req.params.id;
    await assertRoomNotMuted(roomId, reqUser(req).id);
    try {
      const match = await cancelBilliards(req.params.matchId, reqUser(req).id);
      broadcast('room_billiards', { roomId, match });
      res.json({ match });
    } catch (error) {
      throw new HttpError(409, 'تعذّر إلغاء المباراة', (error as Error).message);
    }
  })
);

/**
 * «الأعضاء الخمسة + قائمة العين»: the people inside the room right now, in real
 * entry order. The first five are the strip, everyone else is the eye list.
 */
router.get(
  '/:id/people',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const roomId = req.params.id;
    if (!isUuid(roomId)) throw new HttpError(404, 'Room not found', 'room_not_found');
    const data = await roomPeople(roomId, roomPresenceUserIds(roomId));
    res.json({ ...data, featuredLimit: ROOM_PEOPLE_FEATURED });
  })
);

/** Tells everyone inside the room to reload the five-member strip. */
function pushPeople(roomId: string) {
  emitToUsers(roomPresenceUserIds(roomId), 'room_people', { roomId });
}

/** «كتم»: restrict a member inside the room (chat, mic, gifts, invites, games). */
router.post(
  '/:id/mutes',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const userId = String(req.body?.userId || '');
    const reason = String(req.body?.reason || '').trim().slice(0, 300) || null;
    const rawMinutes = Number(req.body?.durationMinutes);
    const minutes = Number.isFinite(rawMinutes) && rawMinutes > 0 ? Math.trunc(rawMinutes) : null;
    if (!isUuid(userId)) throw new HttpError(400, 'اختر عضواً', 'invalid_user');
    if (userId === me) throw new HttpError(400, 'لا يمكنك كتم نفسك', 'cannot_mute_self');

    const { room, access } = await moderateAccess(roomId, me);
    if (userId === room.owner_id) throw new HttpError(403, 'لا يمكن كتم صاحب الغرفة', 'cannot_mute_owner');
    const target = await one<{ id: string }>('SELECT id FROM users WHERE id = $1', [userId]);
    if (!target) throw new HttpError(404, 'User not found', 'user_not_found');
    const targetAccess = await roomAccess(roomId, userId, room.owner_id);
    if (targetAccess.role !== 'member' && !access.canManage) {
      throw new HttpError(403, 'لا يمكن للمشرف كتم إدارة الغرفة', 'cannot_mute_staff');
    }
    // A supervisor restricts for up to a day; the owner/vice-owner may make it permanent.
    if (!access.canManage && minutes != null && minutes > 24 * 60) {
      throw new HttpError(403, 'المشرف يستطيع الكتم 24 ساعة كحد أقصى', 'mute_too_long');
    }
    if (!access.canManage && minutes == null) {
      throw new HttpError(403, 'المشرف يحدد مدة الكتم (حتى 24 ساعة)', 'mute_duration_required');
    }

    const mute = await tx(async (c) => {
      await c.query(
        `UPDATE room_mutes SET revoked_at = now(), revoked_by = $3
          WHERE room_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [roomId, userId, me]
      );
      const inserted = await c.query<{ id: string; created_at: string; expires_at: string | null }>(
        `INSERT INTO room_mutes (room_id, user_id, muted_by, reason, expires_at)
         VALUES ($1, $2, $3, $4, CASE WHEN $5::int IS NULL THEN NULL ELSE now() + ($5::int || ' minutes')::interval END)
         RETURNING id, created_at, expires_at`,
        [roomId, userId, me, reason, minutes]
      );
      // A restricted member loses the mic at once.
      await c.query(
        'UPDATE room_mics SET user_id = NULL, joined_at = NULL, muted = false WHERE room_id = $1 AND user_id = $2',
        [roomId, userId]
      );
      return inserted.rows[0];
    });

    const info = {
      id: mute.id,
      reason,
      createdAt: mute.created_at,
      expiresAt: mute.expires_at,
      permanent: !mute.expires_at,
      byId: me,
      byName: null,
      byCode: null,
    };
    emitToUsers(roomPresenceUserIds(roomId), 'room_mute', { roomId, userId, muted: true, mute: info });
    emitToUser(userId, 'room_muted_you', { roomId, mute: info });
    broadcast('room', { roomId });
    pushPeople(roomId);
    res.status(201).json({ mute: info });
  })
);

/** «إلغاء الكتم»: owner, vice-owner or supervisor may lift it. */
router.delete(
  '/:id/mutes/:userId',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const roomId = req.params.id;
    const userId = req.params.userId;
    if (!isUuid(userId)) throw new HttpError(400, 'اختر عضواً', 'invalid_user');
    await moderateAccess(roomId, me);
    const revoked = await q(
      `UPDATE room_mutes SET revoked_at = now(), revoked_by = $3
        WHERE room_id = $1 AND user_id = $2 AND revoked_at IS NULL
        RETURNING id`,
      [roomId, userId, me]
    );
    if (!revoked.length) throw new HttpError(404, 'العضو غير مكتوم', 'not_muted');
    emitToUsers(roomPresenceUserIds(roomId), 'room_mute', { roomId, userId, muted: false, mute: null });
    emitToUser(userId, 'room_unmuted_you', { roomId });
    pushPeople(roomId);
    res.json({ ok: true });
  })
);

/** The room's mute log (management). */
router.get(
  '/:id/mutes',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const roomId = req.params.id;
    await moderateAccess(roomId, reqUser(req).id);
    res.json({ mutes: await roomMuteLog(roomId) });
  })
);

export default router;
