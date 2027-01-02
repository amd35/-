import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { verifyToken } from './auth';
import { q } from './db';
import { sessionState } from './sessions';

interface Client {
  id: number;
  ws: WebSocket;
  userId: string;
  alive: boolean;
  /** The session that opened this socket (`null` for admin panel sockets). */
  sessionId: string | null;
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

/**
 * «حساب واحد · جلسة نشطة واحدة»: when a newer sign-in replaces the session, the
 * previous device's sockets are closed at once, so it cannot send a message, start
 * a call or trigger any money event even before its next HTTP request.
 */
/** Closes the sockets of exactly one session (the admin ended it). */
export function closeSessionSockets(sessionId: string): void {
  for (const clients of byUser.values()) {
    for (const client of clients) {
      if (client.sessionId !== sessionId) continue;
      try {
        client.ws.close(4001, 'session_revoked');
      } catch {
        /* already closed */
      }
    }
  }
}

export function closeUserSessions(userId: string, keepSessionId: string | null): void {
  const clients = byUser.get(userId);
  if (!clients) return;
  for (const client of clients) {
    if (keepSessionId && client.sessionId === keepSessionId) continue;
    try {
      client.ws.close(4001, 'session_replaced');
    } catch {
      /* already closed */
    }
  }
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
    let sessionId: string | null = null;
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const token = url.searchParams.get('token') || '';
      const payload = verifyToken(token);
      if (payload.kind === 'admin') {
        // Admin panels listen for support events; they are not chat participants.
        userId = `admin:${payload.sub}`;
        isAdmin = true;
      } else if (payload.kind === 'user') {
        userId = payload.sub;
        sessionId = payload.sid ?? null;
      } else {
        throw new Error('unknown token kind');
      }
    } catch {
      ws.close(4001, 'unauthorized');
      return;
    }

    sequence += 1;
    const client: Client = { id: sequence, ws, userId, alive: true, sessionId };

    // A replaced/ended session may not act: every message waits for this check.
    const sessionCheck = sessionId
      ? sessionState(sessionId, userId)
      : Promise.resolve<'active' | 'replaced' | 'ended' | 'missing'>('active');
    void sessionCheck.then((state) => {
      if (state !== 'active') {
        try {
          ws.close(4001, state === 'replaced' ? 'session_replaced' : 'unauthorized');
        } catch {
          /* already closed */
        }
      }
    });
    const firstConnection = !byUser.has(userId);
    if (!byUser.has(userId)) byUser.set(userId, new Set());
    byUser.get(userId)!.add(client);

    send(ws, 'ready', { userId, onlineUserIds: isAdmin ? [] : onlineUserIds() });
    if (!isAdmin && firstConnection) {
      void q('UPDATE users SET last_seen_at = now() WHERE id = $1', [userId]);
      broadcast('presence', { userId, online: true });
    }

    ws.on('pong', () => {
      client.alive = true;
    });

    ws.on('message', (raw) => {
      if (isAdmin) return;
      void sessionCheck.then((state) => {
        if (state !== 'active') return;
        let parsed: { event?: string; data?: Record<string, unknown> };
        try {
          parsed = JSON.parse(String(raw));
        } catch {
          return;
        }
        const event = parsed.event;
        if (!event) return;
        const handler = handlers.get(event);
        if (!handler) return;
        Promise.resolve(handler({ userId, data: parsed.data ?? {}, client }))
          .catch((error: Error) => {
            send(ws, 'error', { event, message: error.message || 'Request failed' });
          });
      });
    });

    ws.on('close', () => {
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
