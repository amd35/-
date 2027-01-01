import { one, q } from './db';
import { endCall, acceptCall, cancelCall, inviteCall, rejectCall, type CallKind } from './calls';
import { broadcast, onSocketEvent, onSocketClose, emitToUser, emitToUsers } from './realtime';
import { assertCapability } from './security/service';
import { royalEntryFor } from './royalRewards';
import { activeRoomMute, enterRoomVisit, leaveRoomVisit } from './roomPeople';
import { clearRoomMessages, postRoomJoinMessage } from './rooms';
import { FRAME_FIELDS, frameFromRow, frameJoins } from './serializers';
import { isUuid } from './utils';

/**
 * Live room presence, keyed room → user → number of open sockets. Module scope so
 * the rooms leaderboard can read how many people are inside each room right now.
 */
const roomPresence = new Map<string, Map<string, number>>();

/** How many people currently have this room open. */
export function roomPresenceCount(roomId: string): number {
  return roomPresence.get(roomId)?.size ?? 0;
}

export function roomPresenceCounts(): Map<string, number> {
  return new Map([...roomPresence].map(([roomId, users]) => [roomId, users.size]));
}

/** The accounts inside a room right now (drives the five-member strip). */
export function roomPresenceUserIds(roomId: string): string[] {
  return [...(roomPresence.get(roomId)?.keys() ?? [])];
}

/**
 * Ludo spectators, keyed match → user → number of open sockets. Anyone with the
 * table open (player or spectator) counts once, so the header can show how many
 * people are watching the match right now.
 */
const ludoViewers = new Map<string, Map<string, number>>();

/** How many people currently have this Ludo table open. */
export function ludoViewerCount(matchId: string): number {
  return ludoViewers.get(matchId)?.size ?? 0;
}

/** Bridges realtime events (call control + WebRTC signaling + typing) to the call service. */
export function registerSocketHandlers(): void {
  onSocketEvent('call:invite', async ({ userId, data }) => {
    const calleeId = String(data.calleeId || '');
    const kind = String(data.kind || 'voice') as CallKind;
    await assertCapability(userId, 'calls');
    const result = await inviteCall(userId, calleeId, kind);
    emitToUser(userId, 'call:created', {
      callId: result.call.id,
      kind,
      ratePerMinute: result.ratePerMinute,
      freeAvailable: result.freeAvailable,
    });
  });

  onSocketEvent('call:accept', async ({ userId, data }) => {
    await acceptCall(String(data.callId || ''), userId);
  });

  onSocketEvent('call:reject', async ({ userId, data }) => {
    await rejectCall(String(data.callId || ''), userId);
  });

  onSocketEvent('call:cancel', async ({ userId, data }) => {
    await cancelCall(String(data.callId || ''), userId);
  });

  onSocketEvent('call:end', async ({ userId, data }) => {
    await endCall(String(data.callId || ''), userId, 'ended');
  });

  onSocketEvent('webrtc:signal', async ({ userId, data }) => {
    const callId = String(data.callId || '');
    const call = await one<{ caller_id: string; callee_id: string; status: string }>(
      'SELECT caller_id, callee_id, status FROM calls WHERE id = $1',
      [callId]
    );
    if (!call) return;
    if (call.caller_id !== userId && call.callee_id !== userId) return;
    if (call.status !== 'accepted' && call.status !== 'ringing') return;
    const target = call.caller_id === userId ? call.callee_id : call.caller_id;
    emitToUser(target, 'webrtc:signal', {
      callId,
      from: userId,
      payload: data.payload ?? null,
    });
  });

  // Ludo table voice: the players of a match relay WebRTC offers/answers/candidates
  // and their mute state through the same socket. Nobody outside the table can join.
  onSocketEvent('ludo:voice', async ({ userId, data }) => {
    const matchId = String(data.matchId || '');
    if (!isUuid(matchId)) return;
    const rows = await q<{ user_id: string }>('SELECT user_id FROM ludo_players WHERE match_id = $1', [
      matchId,
    ]);
    const players = rows.map((row) => row.user_id);
    if (!players.includes(userId)) return;
    const to = String(data.to || '');
    if (to) {
      if (!players.includes(to)) return;
      emitToUser(to, 'ludo:voice', { matchId, from: userId, kind: data.kind, payload: data.payload ?? null });
      return;
    }
    emitToUsers(
      players.filter((id) => id !== userId),
      'ludo:voice',
      { matchId, from: userId, kind: data.kind, payload: data.payload ?? null }
    );
  });

  // Ludo table reactions: an emoji thrown at the table reaches every other player
  // of that match (never anyone outside it), so it flies across their screen too.
  onSocketEvent('ludo:reaction', async ({ userId, data }) => {
    const matchId = String(data.matchId || '');
    if (!isUuid(matchId)) return;
    const emoji = String(data.emoji || '').slice(0, 8);
    if (!emoji) return;
    const rows = await q<{ user_id: string; display_name: string | null }>(
      `SELECT p.user_id, u.display_name FROM ludo_players p
         JOIN users u ON u.id = p.user_id
        WHERE p.match_id = $1`,
      [matchId]
    );
    const players = rows.map((row) => row.user_id);
    if (!players.includes(userId)) return;
    const me = rows.find((row) => row.user_id === userId);
    emitToUsers(
      players.filter((id) => id !== userId),
      'ludo:reaction',
      { matchId, from: userId, name: me?.display_name ?? 'لاعب', emoji }
    );
  });

  onSocketEvent('chat:typing', async ({ userId, data }) => {
    const conversationId = String(data.conversationId || '');
    if (!isUuid(conversationId)) return;
    const member = await one(
      'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
      [conversationId, userId]
    );
    if (!member) return;
    const peer = await one<{ user_id: string }>(
      'SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND user_id <> $2 LIMIT 1',
      [conversationId, userId]
    );
    if (peer) emitToUser(peer.user_id, 'chat:typing', { conversationId, userId });
  });

  // ------------------------------------------------------------ voice rooms
  // Presence is tracked per socket so a user with two open tabs counts once.
  const clientRooms = new Map<number, Set<string>>();

  const roomUserIds = (roomId: string) => [...(roomPresence.get(roomId)?.keys() ?? [])];

  const presencePayload = async (roomId: string) => {
    const ids = roomUserIds(roomId);
    if (!ids.length) return { roomId, count: 0, users: [] };
    const users = await q<{
      id: string;
      display_name: string | null;
      username: string | null;
      avatar_url: string | null;
      level: number | null;
      frame_id?: string | null;
      frame_design?: string | null;
      frame_kind?: string | null;
      frame_image_url?: string | null;
      frame_rarity?: string | null;
    }>(
      `SELECT u.id, u.display_name, u.username, u.avatar_url, u.level, ${FRAME_FIELDS}
         FROM users u ${frameJoins('u')} WHERE u.id = ANY($1::uuid[])`,
      [ids]
    );
    const room = await one<{ owner_id: string | null }>('SELECT owner_id FROM rooms WHERE id = $1', [roomId]);
    const roles = await q<{ user_id: string; role: string }>(
      'SELECT user_id, role FROM room_roles WHERE room_id = $1',
      [roomId]
    );
    const roleByUser = new Map(roles.map((row) => [row.user_id, row.role]));
    // Stored membership is what separates an «عضو» from a visitor (زائر).
    const members = await q<{ user_id: string }>('SELECT user_id FROM room_members WHERE room_id = $1', [roomId]);
    const memberSet = new Set(members.map((row) => row.user_id));
    return {
      roomId,
      count: users.length,
      users: users.map((user) => ({
        id: user.id,
        displayName: user.display_name || user.username || '',
        avatarUrl: user.avatar_url,
        level: Number(user.level ?? 1) || 1,
        frame: frameFromRow(user),
        role:
          room?.owner_id === user.id ? 'owner' : roleByUser.get(user.id) ?? 'member',
        member: room?.owner_id === user.id || memberSet.has(user.id),
      })),
    };
  };

  const pushPresence = async (roomId: string) => {
    const payload = await presencePayload(roomId);
    emitToUsers(roomUserIds(roomId), 'room:presence', payload);
    return payload;
  };

  /** Removes one socket from a room; returns true when it really was in it. */
  const leaveRoom = (clientId: number, roomId: string, userId: string) => {
    const joined = clientRooms.get(clientId);
    if (!joined?.has(roomId)) return false;
    joined.delete(roomId);
    if (joined.size === 0) clientRooms.delete(clientId);
    const members = roomPresence.get(roomId);
    const count = (members?.get(userId) ?? 1) - 1;
    if (members) {
      if (count <= 0) members.delete(userId);
      else members.set(userId, count);
    }
    return true;
  };

  /** «الدردشة تُمسح تلقائياً»: every real entry or exit starts the room chat fresh. */
  const wipeRoomChat = async (roomId: string) => {
    await clearRoomMessages(roomId).catch(() => undefined);
    broadcast('room_messages_cleared', { roomId });
  };

  /** Closes the stored visit once the account has no socket left in the room. */
  const closeVisit = async (roomId: string, userId: string) => {
    if (roomPresence.get(roomId)?.has(userId)) return;
    await leaveRoomVisit(roomId, userId);
    await wipeRoomChat(roomId);
  };

  /**
   * «إعادة الاتصال لا تفقد حالة الغرفة»: a socket that drops (a tunnel, a sleeping
   * phone, a wifi switch) is not an exit. The seat, the stored visit and the chat
   * are released only after GRACE_MS without any socket, so a quick reconnect keeps
   * the member exactly where they were — same mic, same conversation, no new entry.
   */
  const RECONNECT_GRACE_MS = 25_000;
  const pendingCleanup = new Map<string, ReturnType<typeof setTimeout>>();
  const cleanupKey = (roomId: string, userId: string) => `${roomId}:${userId}`;

  /** Drops a scheduled cleanup; true when the member was reconnecting. */
  const cancelCleanup = (roomId: string, userId: string): boolean => {
    const key = cleanupKey(roomId, userId);
    const timer = pendingCleanup.get(key);
    if (!timer) return false;
    clearTimeout(timer);
    pendingCleanup.delete(key);
    return true;
  };

  const scheduleCleanup = (roomId: string, userId: string) => {
    if (roomPresence.get(roomId)?.has(userId)) return;
    cancelCleanup(roomId, userId);
    const key = cleanupKey(roomId, userId);
    const timer = setTimeout(() => {
      pendingCleanup.delete(key);
      if (roomPresence.get(roomId)?.has(userId)) return;
      void releaseSeats(roomId, userId);
      void closeVisit(roomId, userId);
    }, RECONNECT_GRACE_MS);
    timer.unref?.();
    pendingCleanup.set(key, timer);
  };

  /**
   * The seat goes with the account: once the user has no socket left in the
   * room, their mic is released so nobody stays seated after leaving.
   */
  const releaseSeats = async (roomId: string, userId: string) => {
    if (roomPresence.get(roomId)?.has(userId)) return;
    const released = await q(
      'UPDATE room_mics SET user_id = NULL, joined_at = NULL, muted = false WHERE room_id = $1 AND user_id = $2 RETURNING id',
      [roomId, userId]
    );
    if (released.length) broadcast('room', { roomId });
  };

  onSocketEvent('room:join', async ({ userId, data, client }) => {
    const roomId = String(data.roomId || '');
    if (!roomId) return;
    // A guest account may browse the app but never walks into a room stage.
    const room = await one<{ is_guest: boolean }>(
      'SELECT u.is_guest FROM rooms r, users u WHERE r.id = $1 AND r.is_active = true AND u.id = $2',
      [roomId, userId]
    );
    if (!room || room.is_guest) return;
    if (!roomPresence.has(roomId)) roomPresence.set(roomId, new Map());
    const members = roomPresence.get(roomId)!;
    // A socket that switches rooms leaves the previous one first.
    for (const previous of [...(clientRooms.get(client.id) ?? [])]) {
      if (previous === roomId) continue;
      if (leaveRoom(client.id, previous, userId)) {
        void pushPresence(previous);
        void releaseSeats(previous, userId);
        void closeVisit(previous, userId);
      }
    }
    const joined = clientRooms.get(client.id) ?? new Set<string>();
    const first = !joined.has(roomId);
    const wasPresent = (members.get(userId) ?? 0) > 0;
    // A reconnect inside the grace window resumes the same visit.
    const resumed = cancelCleanup(roomId, userId);
    joined.add(roomId);
    clientRooms.set(client.id, joined);
    if (first) members.set(userId, (members.get(userId) ?? 0) + 1);
    // The stored visit carries the real join order of the five-member strip;
    // a reconnect of the same session keeps the row it already owns.
    if (first && !wasPresent) await enterRoomVisit(roomId, userId);
    await pushPresence(roomId);
    // «الدخولية الملكية»: the equipped entry animation plays once, when the member
    // actually becomes present in the room — a reconnect of the same session does
    // not replay it, and the mic/chat are never touched.
    if (first && !wasPresent && !resumed) {
      const entry = await royalEntryFor(userId).catch(() => null);
      if (entry) broadcast('room_entry', { roomId, ...entry });
      // The room chat starts empty for every new arrival, then shows «دخل الغرفة».
      await wipeRoomChat(roomId);
      const joinMessage = await postRoomJoinMessage(roomId, userId).catch(() => null);
      if (joinMessage) broadcast('room_message', { roomId, message: joinMessage });
    }
  });

  onSocketEvent('room:leave', async ({ userId, data, client }) => {
    const roomId = String(data.roomId || '');
    if (!roomId) return;
    if (!leaveRoom(client.id, roomId, userId)) return;
    // An explicit leave is a real exit: no grace window.
    cancelCleanup(roomId, userId);
    await pushPresence(roomId);
    await releaseSeats(roomId, userId);
    await closeVisit(roomId, userId);
  });

  // WebRTC audio signaling between room members (server only relays).
  onSocketEvent('room:signal', async ({ userId, data }) => {
    const roomId = String(data.roomId || '');
    const to = String(data.to || '');
    if (!roomId || !to || to === userId) return;
    const members = roomPresence.get(roomId);
    if (!members?.has(userId) || !members.has(to)) return;
    // «كتم»: a restricted member cannot speak on the voice channel either.
    if (await activeRoomMute(roomId, userId)) return;
    emitToUser(to, 'room:signal', { roomId, from: userId, payload: data.payload ?? null });
  });

  // ------------------------------------------------------- ludo spectators
  // The table header shows a live counter of everyone who has the match open.
  const clientMatches = new Map<number, Set<string>>();

  const viewerIds = (matchId: string) => [...(ludoViewers.get(matchId)?.keys() ?? [])];

  const pushViewers = (matchId: string) => {
    emitToUsers(viewerIds(matchId), 'ludo:watchers', { matchId, count: ludoViewerCount(matchId) });
  };

  /** Removes one socket from a table; returns true when it really was in it. */
  const leaveMatch = (clientId: number, matchId: string, userId: string) => {
    const joined = clientMatches.get(clientId);
    if (!joined?.has(matchId)) return false;
    joined.delete(matchId);
    if (joined.size === 0) clientMatches.delete(clientId);
    const viewers = ludoViewers.get(matchId);
    const count = (viewers?.get(userId) ?? 1) - 1;
    if (viewers) {
      if (count <= 0) viewers.delete(userId);
      else viewers.set(userId, count);
    }
    return true;
  };

  onSocketEvent('ludo:watch', async ({ userId, data, client }) => {
    const matchId = String(data.matchId || '');
    if (!isUuid(matchId)) return;
    // Only the people seated at the table can watch it.
    const seated = await one('SELECT 1 FROM ludo_players WHERE match_id = $1 AND user_id = $2', [
      matchId,
      userId,
    ]);
    if (!seated) return;
    const joined = clientMatches.get(client.id) ?? new Set<string>();
    // One socket watches one table at a time.
    for (const previous of [...joined]) {
      if (previous === matchId) continue;
      if (leaveMatch(client.id, previous, userId)) pushViewers(previous);
    }
    const first = !joined.has(matchId);
    joined.add(matchId);
    clientMatches.set(client.id, joined);
    if (first) {
      if (!ludoViewers.has(matchId)) ludoViewers.set(matchId, new Map());
      const viewers = ludoViewers.get(matchId)!;
      viewers.set(userId, (viewers.get(userId) ?? 0) + 1);
    }
    pushViewers(matchId);
  });

  onSocketEvent('ludo:unwatch', ({ userId, data, client }) => {
    const matchId = String(data.matchId || '');
    if (!matchId) return;
    if (leaveMatch(client.id, matchId, userId)) pushViewers(matchId);
  });

  onSocketClose((userId, clientId) => {
    for (const matchId of [...(clientMatches.get(clientId) ?? [])]) {
      if (leaveMatch(clientId, matchId, userId)) pushViewers(matchId);
    }
    const rooms = [...(clientRooms.get(clientId) ?? [])];
    for (const roomId of rooms) {
      if (!leaveRoom(clientId, roomId, userId)) continue;
      void pushPresence(roomId);
      // A dropped socket is not an exit: the seat and the visit are released after
      // the grace window, so a reconnect keeps the member on their mic.
      scheduleCleanup(roomId, userId);
    }
  });

  // Answers the client heartbeat: a phone returning from a long sleep uses it to
  // tell a live socket from one the network dropped silently.
  onSocketEvent('ping', ({ userId }) => {
    emitToUser(userId, 'pong', { at: Date.now() });
  });
}
