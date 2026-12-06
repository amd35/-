import { one, q, tx } from './db';
import { emitToUser } from './realtime';
import { roomCapacity } from './roomMembers';
import { HttpError } from './utils';

/**
 * Direct room invitations (مشاركة الغرفة عبر الخاص).
 *
 * A real `room_invites` row backs every share, its card is a normal message in
 * the sender/recipient direct conversation (`type = 'room_invite'`), and the
 * status flips to `joined` the moment the recipient opens that same room.
 */

export interface InviteRoomRow {
  id: string;
  name: string;
  code: string | null;
  cover_url: string | null;
  avatar_url: string | null;
  is_active: boolean;
  owner_id: string | null;
  created_by: string | null;
}

export interface RoomInviteCard {
  id: string;
  roomId: string;
  roomName: string;
  roomCode: string;
  roomCoverUrl: string | null;
  roomAvatarUrl: string | null;
  roomActive: boolean;
  owner: { id: string | null; displayName: string; avatarUrl: string | null };
  status: 'sent' | 'joined';
  joinedAt: string | null;
  /** True when the viewer is the member who sent the invitation. */
  mine: boolean;
  /** The viewer cannot enter: the room reached its member limit / they are banned. */
  full: boolean;
  banned: boolean;
}

/** Selected next to `INVITE_MESSAGE_JOINS` on the messages query. */
export const INVITE_MESSAGE_FIELDS = `
  ri.id AS invite_id, ri.room_id AS invite_room_id, ri.status AS invite_status,
  ri.joined_at AS invite_joined_at, ri.sender_id AS invite_sender_id,
  ir.name AS invite_room_name, ir.code AS invite_room_code,
  ir.cover_url AS invite_room_cover, ir.avatar_url AS invite_room_avatar,
  ir.is_active AS invite_room_active,
  iown.id AS invite_owner_id, iown.display_name AS invite_owner_name,
  iown.username AS invite_owner_username, iown.avatar_url AS invite_owner_avatar`;

export const INVITE_MESSAGE_JOINS = `
  LEFT JOIN room_invites ri ON ri.message_id = m.id
  LEFT JOIN rooms ir ON ir.id = ri.room_id
  LEFT JOIN users iown ON iown.id = COALESCE(ir.owner_id, ir.created_by)`;

/** Same fallback the room serializer uses for an ownerless room. */
function codeOf(roomId: string, code: string | null): string {
  if (code) return code;
  const digits = roomId.replace(/[^0-9]/g, '');
  return (digits.slice(-5) || roomId.slice(0, 5)).padStart(5, '0');
}

function cardFromRow(
  row: Record<string, unknown>,
  viewerId: string,
  availability: { full: boolean; banned: boolean }
): RoomInviteCard | null {
  if (!row.invite_id) return null;
  const roomId = String(row.invite_room_id);
  return {
    id: String(row.invite_id),
    roomId,
    roomName: String(row.invite_room_name || ''),
    roomCode: codeOf(roomId, (row.invite_room_code as string | null) ?? null),
    roomCoverUrl: (row.invite_room_cover as string | null) ?? null,
    roomAvatarUrl: (row.invite_room_avatar as string | null) ?? null,
    roomActive: Boolean(row.invite_room_active),
    owner: {
      id: (row.invite_owner_id as string | null) ?? null,
      displayName: String(row.invite_owner_name || row.invite_owner_username || ''),
      avatarUrl: (row.invite_owner_avatar as string | null) ?? null,
    },
    status: row.invite_status === 'joined' ? 'joined' : 'sent',
    joinedAt: (row.invite_joined_at as string | null) ?? null,
    mine: row.invite_sender_id === viewerId,
    full: availability.full,
    banned: availability.banned,
  };
}

/** The live entry state of each invited room for one viewer. */
async function availabilityByRoom(roomIds: string[], viewerId: string) {
  const map = new Map<string, { full: boolean; banned: boolean }>();
  await Promise.all(
    roomIds.map(async (roomId) => {
      const [capacity, ban] = await Promise.all([
        roomCapacity(roomId),
        one('SELECT 1 FROM room_bans WHERE room_id = $1 AND user_id = $2 AND until > now()', [
          roomId,
          viewerId,
        ]),
      ]);
      map.set(roomId, { full: capacity.count >= capacity.limit, banned: Boolean(ban) });
    })
  );
  return map;
}

/** Invitation cards for a page of chat messages, keyed by message id. */
export async function inviteCardsForMessages(
  rows: Record<string, unknown>[],
  viewerId: string
): Promise<Map<string, RoomInviteCard>> {
  const roomIds = [
    ...new Set(rows.filter((row) => row.invite_id).map((row) => String(row.invite_room_id))),
  ];
  const cards = new Map<string, RoomInviteCard>();
  if (!roomIds.length) return cards;
  const availability = await availabilityByRoom(roomIds, viewerId);
  for (const row of rows) {
    const card = cardFromRow(row, viewerId, availability.get(String(row.invite_room_id)) ?? {
      full: false,
      banned: false,
    });
    if (card) cards.set(String(row.id), card);
  }
  return cards;
}

export interface SharedRoomInvite {
  inviteId: string;
  recipientId: string;
  message: {
    id: string;
    conversationId: string;
    senderId: string;
    body: string;
    type: 'room_invite';
    attachmentUrl: null;
    attachmentName: null;
    createdAt: string;
    deliveredAt: null;
    readAt: null;
  };
  card: RoomInviteCard;
}

/**
 * Stores one invitation and its card in the sender/recipient direct chat.
 * Privacy rules match private messaging: blocked members and members with no
 * follow link are refused, so a share can never bypass them.
 */
export async function shareRoomInvite(input: {
  room: InviteRoomRow;
  senderId: string;
  recipientId: string;
}): Promise<SharedRoomInvite> {
  const { room, senderId, recipientId } = input;
  if (!recipientId || recipientId === senderId) {
    throw new HttpError(400, 'Pick a user to invite', 'invalid_recipient');
  }

  const target = await one<{ id: string; is_banned: boolean; is_bot: boolean; is_support: boolean }>(
    'SELECT id, is_banned, is_bot, is_support FROM users WHERE id = $1',
    [recipientId]
  );
  if (!target || target.is_banned || target.is_bot || target.is_support) {
    throw new HttpError(404, 'User not found', 'user_not_found');
  }

  const blocked = await one(
    `SELECT 1 FROM blocked_users
     WHERE (user_id = $1 AND blocked_id = $2) OR (user_id = $2 AND blocked_id = $1)`,
    [senderId, recipientId]
  );
  if (blocked) throw new HttpError(403, 'You cannot invite this user', 'blocked');

  const linked = await one(
    `SELECT 1 FROM follows
     WHERE (follower_id = $1 AND following_id = $2)
        OR (follower_id = $2 AND following_id = $1)
     LIMIT 1`,
    [senderId, recipientId]
  );
  if (!linked) {
    const mine = await one<{ is_admin: boolean }>('SELECT is_admin FROM users WHERE id = $1', [senderId]);
    if (!mine?.is_admin) {
      throw new HttpError(403, 'يجب متابعة المستخدم أولاً لإرسال الدعوة', 'follow_required');
    }
  }

  const recent = await one(
    `SELECT 1 FROM room_invites
     WHERE room_id = $1 AND sender_id = $2 AND recipient_id = $3
       AND created_at > now() - interval '10 minutes'
     LIMIT 1`,
    [room.id, senderId, recipientId]
  );
  if (recent) throw new HttpError(409, 'أرسلت الدعوة لهذا العضو قبل قليل', 'already_invited');

  const body = `🎟️ دعوة إلى غرفة «${room.name}»`;
  const outcome = await tx(async (c) => {
    const found = await c.query<{ id: string }>(
      `SELECT c.id FROM conversations c
       JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = $1
       JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = $2
       WHERE c.type = 'direct' LIMIT 1`,
      [senderId, recipientId]
    );
    let conversationId: string;
    if (found.rowCount) {
      conversationId = found.rows[0].id;
    } else {
      const created = await c.query<{ id: string }>(
        "INSERT INTO conversations (type) VALUES ('direct') RETURNING id"
      );
      conversationId = created.rows[0].id;
      await c.query(
        'INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2), ($1, $3)',
        [conversationId, senderId, recipientId]
      );
    }

    const invite = await c.query<{ id: string; created_at: string }>(
      `INSERT INTO room_invites (room_id, sender_id, recipient_id, conversation_id)
       VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
      [room.id, senderId, recipientId, conversationId]
    );
    const message = await c.query<{ id: string; created_at: string }>(
      `INSERT INTO messages (conversation_id, sender_id, body, type)
       VALUES ($1, $2, $3, 'room_invite') RETURNING id, created_at`,
      [conversationId, senderId, body]
    );
    await c.query('UPDATE room_invites SET message_id = $2 WHERE id = $1', [
      invite.rows[0].id,
      message.rows[0].id,
    ]);
    await c.query('UPDATE conversations SET last_message_at = now() WHERE id = $1', [conversationId]);
    return { invite: invite.rows[0], message: message.rows[0], conversationId };
  });

  const owner = room.owner_id || room.created_by
    ? await one<{ id: string; display_name: string | null; username: string | null; avatar_url: string | null }>(
        'SELECT id, display_name, username, avatar_url FROM users WHERE id = $1',
        [room.owner_id || room.created_by]
      )
    : null;
  const availability = await availabilityByRoom([room.id], recipientId);
  const card: RoomInviteCard = {
    id: outcome.invite.id,
    roomId: room.id,
    roomName: room.name,
    roomCode: codeOf(room.id, room.code),
    roomCoverUrl: room.cover_url,
    roomAvatarUrl: room.avatar_url,
    roomActive: Boolean(room.is_active),
    owner: {
      id: owner?.id ?? null,
      displayName: owner?.display_name || owner?.username || '',
      avatarUrl: owner?.avatar_url ?? null,
    },
    status: 'sent',
    joinedAt: null,
    mine: false,
    full: availability.get(room.id)?.full ?? false,
    banned: availability.get(room.id)?.banned ?? false,
  };

  return {
    inviteId: outcome.invite.id,
    recipientId,
    message: {
      id: outcome.message.id,
      conversationId: outcome.conversationId,
      senderId,
      body,
      type: 'room_invite',
      attachmentUrl: null,
      attachmentName: null,
      createdAt: outcome.message.created_at,
      deliveredAt: null,
      readAt: null,
    },
    card,
  };
}

/**
 * The recipient walked into the invited room: every pending invitation of that
 * room flips to «دخل الغرفة» and both sides get the update live.
 */
export async function markRoomInvitesJoined(roomId: string, recipientId: string): Promise<number> {
  const rows = await q<{
    id: string;
    message_id: string | null;
    sender_id: string;
    conversation_id: string;
    joined_at: string;
  }>(
    `UPDATE room_invites
        SET status = 'joined', joined_at = COALESCE(joined_at, now())
      WHERE room_id = $1 AND recipient_id = $2 AND status <> 'joined'
      RETURNING id, message_id, sender_id, conversation_id, joined_at`,
    [roomId, recipientId]
  );
  for (const row of rows) {
    const payload = {
      inviteId: row.id,
      messageId: row.message_id,
      conversationId: row.conversation_id,
      roomId,
      status: 'joined',
      joinedAt: row.joined_at,
    };
    emitToUser(row.sender_id, 'room_invite:update', payload);
    emitToUser(recipientId, 'room_invite:update', payload);
  }
  return rows.length;
}
