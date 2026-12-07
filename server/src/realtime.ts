import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { verifyToken } from './auth';
import { one, q } from './db';

interface Client {
  id: number;
  ws: WebSocket;
  userId: string;
  /** The live device session this socket belongs to (`user_sessions.id`). */
  sessionId?: string;
  alive: boolean;
}

type SocketHandler = (ctx: {
  userId: string;
  data: Record<string, unknown>;
  client: Client;
}) => Promise<void> | void;

const byUser = new Map<string, Set<Client>>();
const handlers = new Map<string, SocketHandler>();
const closeHandlers = new Set<(userId: string, clientId: number) => void>();
let sequence = 0;
let wss: WebSocketServer | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;

export function onSocketEvent(event: string, handler: SocketHandler): void {
  handlers.set(event, handler);
}

/** Registers a cleanup callback fired when one socket of a user disconnects. */
export function onSocketClose(handler: (userId: string, clientId: number) => void): void {
  closeHandlers.add(handler);
}

function send(ws: WebSocket, event: string, data: unknown): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ event, data }));
}

export function isOnline(userId: string): boolean {
  return (byUser.get(userId)?.size ?? 0) > 0;
}

export function onlineUserIds(): string[] {
  // Admin panel sockets are keyed `admin:<id>`; they are not app users.
  return [...byUser.keys()].filter((id) => !id.startsWith('admin:'));
}

export function emitToUser(userId: string, event: string, data: unknown): void {
  const clients = byUser.get(userId);
  if (!clients) return;
  for (const client of clients) send(client.ws, event, data);
}

export function emitToUsers(userIds: string[], event: string, data: unknown): void {
  for (const userId of new Set(userIds)) emitToUser(userId, event, data);
}

/**
 * Session ids whose device was signed out on purpose. Kept in memory so a socket
 * cannot slip a message through between the revoke commit and its close.
 */
const revokedSessions = new Set<string>();

/** Tells the devices of these sessions why they are leaving, then disconnects them. */
export function closeSessions(sessionIds: string[], reason: string): void {
  const targets = new Set(sessionIds);
  for (const id of targets) revokedSessions.add(id);
  for (const clients of byUser.values()) {
    for (const client of clients) {
      if (!client.sessionId || !targets.has(client.sessionId)) continue;
      send(client.ws, 'session:ended', { reason });
      try {
        client.ws.close(4003, 'session_ended');
      } catch {
        /* already closed */
      }
    }
  }
}

/** Pushes an event to every connected admin panel socket. */
export function emitToAdmins(event: string, data: unknown): void {
  for (const [id, clients] of byUser) {
    if (!id.startsWith('admin:')) continue;
    for (const client of clients) send(client.ws, event, data);
  }
}

export function broadcast(event: string, data: unknown): void {
  for (const clients of byUser.values()) {
    for (const client of clients) send(client.ws, event, data);
  }
}

export function attachRealtime(server: Server): void {
  wss = new WebSocketServer({ server, path: '/ws', maxPayload: 512 * 1024 });

  wss.on('connection', (ws, req) => {
    let userId: string;
    let isAdmin = false;
    let sessionId: string | undefined;
    /** Resolves once the token — and for a user, its live session — is accepted. */
    let accepted: Promise<boolean>;
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const token = url.searchParams.get('token') || '';
      const payload = verifyToken(token);
      if (payload.kind === 'admin') {
        // Admin panels listen for support events; they are not chat participants.
        userId = `admin:${payload.sub}`;
        isAdmin = true;
        accepted = Promise.resolve(true);
      } else if (payload.kind === 'user') {
        // One account, one live session: a revoked device can never reconnect.
        if (!payload.sid) throw new Error('missing session');
        userId = payload.sub;
        sessionId = payload.sid;
        const sid = payload.sid;
        accepted = one(
          `SELECT 1 FROM user_sessions
           WHERE id::text = $1 AND user_id = $2 AND revoked_at IS NULL`,
          [sid, payload.sub]
        ).then((live) => Boolean(live) && !revokedSessions.has(sid));
      } else {
        throw new Error('unknown token kind');
      }
    } catch {
      ws.close(4001, 'unauthorized');
      return;
    }

    let client: Client | null = null;

    ws.on('pong', () => {
      if (client) client.alive = true;
    });

    // The listener is attached synchronously, so an event sent right after opening
    // waits for the session check instead of being lost while it runs.
    ws.on('message', async (raw) => {
      if (!(await accepted)) {
        try {
          ws.close(4001, 'unauthorized');
        } catch {
          /* already closed */
        }
        return;
      }
      if (isAdmin || !client) return;
      let parsed: { event?: string; data?: Record<string, unknown> };
      try {
        parsed = JSON.parse(String(raw));
      } catch {
        return;
      }
      const event = parsed.event;
      if (!event) return;
      // A device whose session was just ended cannot send anything else.
      if (client.sessionId && revokedSessions.has(client.sessionId)) {
        send(ws, 'session:ended', { reason: 'new_login' });
        try {
          ws.close(4003, 'session_ended');
        } catch {
          /* already closed */
        }
        return;
      }
      const handler = handlers.get(event);
      if (!handler) return;
      Promise.resolve(handler({ userId, data: parsed.data ?? {}, client }))
        .catch((error: Error) => {
          send(ws, 'error', { event, message: error.message || 'Request failed' });
        });
    });

    ws.on('close', () => {
      if (!client) return;
      for (const handler of closeHandlers) {
        try {
          handler(userId, client.id);
        } catch (error) {
          console.error('[ws] close handler failed', error);
        }
      }
      const set = byUser.get(userId);
      if (!set) return;
      set.delete(client);
      if (set.size === 0) {
        byUser.delete(userId);
        if (!isAdmin) {
          void q('UPDATE users SET last_seen_at = now() WHERE id = $1', [userId]);
          broadcast('presence', { userId, online: false, lastSeenAt: new Date().toISOString() });
        }
      }
    });

    ws.on('error', () => {
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    });

    void accepted
      .then((live) => {
        if (!live || ws.readyState !== WebSocket.OPEN) {
          try {
            ws.close(4001, 'unauthorized');
          } catch {
            /* already closed */
          }
          return;
        }
        sequence += 1;
        const self: Client = { id: sequence, ws, userId, sessionId, alive: true };
        client = self;
        const firstConnection = !byUser.has(userId);
        if (!byUser.has(userId)) byUser.set(userId, new Set());
        byUser.get(userId)!.add(self);

        send(ws, 'ready', { userId, onlineUserIds: isAdmin ? [] : onlineUserIds() });
        if (!isAdmin && firstConnection) {
          void q('UPDATE users SET last_seen_at = now() WHERE id = $1', [userId]);
          broadcast('presence', { userId, online: true });
        }
      })
      .catch(() => {
        try {
          ws.close(4001, 'unauthorized');
        } catch {
          /* already closed */
        }
      });
  });

  heartbeat = setInterval(() => {
    for (const clients of byUser.values()) {
      for (const client of clients) {
        if (!client.alive) {
          client.ws.terminate();
          continue;
        }
        client.alive = false;
        try {
          client.ws.ping();
        } catch {
          /* ignore */
        }
      }
    }
  }, 25_000);
  heartbeat.unref?.();
  console.log('[ws] realtime gateway ready on /ws');
}

/** Drops every socket and the upgrade server so shutdown can finish at once. */
export function closeRealtime(): void {
  if (heartbeat) clearInterval(heartbeat);
  heartbeat = null;
  for (const clients of byUser.values()) {
    for (const client of clients) {
      try {
        client.ws.terminate();
      } catch {
        /* already closed */
      }
    }
  }
  byUser.clear();
  wss?.close();
  wss = null;
}
