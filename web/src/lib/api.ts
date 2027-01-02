const TOKEN_KEY = 'connect_token';
const ADMIN_TOKEN_KEY = 'connect_admin_token';

/**
 * Base URL of the API. Empty in the browser (same-origin, proxied by Vite/nginx);
 * the Android build sets VITE_API_URL to the public server origin, because the
 * native WebView is served from https://localhost and has no proxy.
 */
export const API_BASE = String(import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

/** Turns a server-relative path (/uploads/...) into an absolute URL for the native shell. */
export function assetUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  if (/^(https?:|data:|blob:|capacitor:)/.test(url)) return url;
  // Media shipped inside the app bundle (web/public) is served from the same
  // origin in the browser and from https://localhost in the Android shell.
  if (url.startsWith('/entries/')) return url;
  return `${API_BASE}${url.startsWith('/') ? '' : '/'}${url}`;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;
  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getAdminToken(): string | null {
  return localStorage.getItem(ADMIN_TOKEN_KEY);
}

export function setAdminToken(token: string | null): void {
  if (token) localStorage.setItem(ADMIN_TOKEN_KEY, token);
  else localStorage.removeItem(ADMIN_TOKEN_KEY);
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  admin?: boolean;
  form?: FormData;
  /** Skip the short-lived GET cache (use for data that must always be fresh). */
  fresh?: boolean;
}

/**
 * Every request has a deadline. Without one, a half-open connection (a phone
 * that slept for a day, a restarted server, a database whose pooled socket went
 * stale) left `fetch` pending forever — the screen then stayed on a spinner and
 * never recovered. Uploads get a longer budget.
 */
const REQUEST_TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 90_000;

/**
 * Two screens mounting at once (or a burst of realtime events) used to fire the
 * same GET twice. Identical in-flight GETs now share one promise, and a GET
 * answered milliseconds ago is served from a very short cache — so a tab switch
 * or a re-render never hits the network again for data it already has.
 */
const inflight = new Map<string, Promise<unknown>>();
const recent = new Map<string, { at: number; data: unknown }>();
const CACHE_MS = 1500;

/** Drops cached GET responses (call after a write that changes what lists show). */
export function clearApiCache(): void {
  recent.clear();
}

export async function api<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const isGet = !options.form && options.body === undefined && (options.method || 'GET') === 'GET';
  const key = `${options.admin ? 'a' : 'u'}:${path}`;
  if (isGet && !options.fresh) {
    const cached = recent.get(key);
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.data as T;
    const pending = inflight.get(key);
    if (pending) return pending as Promise<T>;
  }
  const run = request<T>(path, options);
  if (!isGet) {
    // A write changes what lists show: drop the short cache so the next read is real.
    run.then(() => clearApiCache(), () => undefined);
  }
  if (isGet) {
    inflight.set(key, run);
    run.then(
      (data) => {
        recent.set(key, { at: Date.now(), data });
        if (recent.size > 120) {
          const oldest = [...recent.entries()].sort((a, b) => a[1].at - b[1].at)[0];
          if (oldest) recent.delete(oldest[0]);
        }
      },
      () => undefined
    ).finally(() => inflight.delete(key));
  }
  return run;
}

async function request<T>(path: string, options: RequestOptions): Promise<T> {
  const headers: Record<string, string> = {};
  // An app account flagged as admin (users.is_admin) manages everything with its own
  // session — the server accepts that token on /api/admin/* too, so the panel opens
  // from inside the app without a second login.
  const token = options.admin ? getAdminToken() || getToken() : getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (options.form) {
    body = options.form;
  } else if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const method = options.method || (body ? 'POST' : 'GET');
  // A GET is safe to repeat: on a weak connection a dropped or timed-out request
  // is retried once before the screen shows an error. Writes are never repeated.
  const attempts = method === 'GET' ? 2 : 1;
  const timeout = options.form ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
  let response: Response | null = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), timeout);
    try {
      response = await fetch(`${API_BASE}/api${path}`, {
        method,
        headers,
        body,
        signal: controller.signal,
      });
      break;
    } catch (error) {
      if (attempt + 1 >= attempts) {
        const timedOut = (error as { name?: string }).name === 'AbortError';
        throw timedOut
          ? new ApiError(0, 'Request timed out', 'timeout')
          : new ApiError(0, 'Network error — check your connection', 'network_error');
      }
      await new Promise((resolve) => setTimeout(resolve, 450));
    } finally {
      clearTimeout(deadline);
    }
  }
  if (!response) throw new ApiError(0, 'Network error — check your connection', 'network_error');

  const text = await response.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // A proxy/HTML error page is not JSON: report it as a transient server
      // failure instead of letting a raw SyntaxError escape the request layer.
      throw new ApiError(response.status, 'Unexpected server response', 'bad_response');
    }
  }
  if (!response.ok) {
    if (options.admin && response.status === 401) {
      // The admin token expired or was rejected: drop it so the panel shows its login form
      // instead of a signed-in shell with empty lists.
      setAdminToken(null);
      window.dispatchEvent(new Event('connect:admin-session-ended'));
    }
    const code = data.code ? String(data.code) : undefined;
    // «حساب واحد · جلسة نشطة واحدة»: a session replaced by a newer sign-in (or ended by
    // the member/admin) must never leave the app looking signed in — the security
    // notice takes over and signs this device out.
    if (response.status === 401 && (code === 'session_replaced' || code === 'session_revoked')) {
      window.dispatchEvent(
        new CustomEvent('connect:session-ended', {
          detail: { code, message: String(data.error || '') },
        })
      );
    }
    throw new ApiError(response.status, String(data.error || 'Request failed'), code, data.details);
  }
  return data as T;
}

export function wsAdminUrl(): string {
  return wsUrlWith(getAdminToken() || '');
}

export function wsUrl(): string {
  return wsUrlWith(getToken() || '');
}

function wsUrlWith(token: string): string {
  const base = API_BASE ? new URL(API_BASE) : null;
  const protocol = (base ? base.protocol : window.location.protocol) === 'https:' ? 'wss' : 'ws';
  const host = base ? base.host : window.location.host;
  return `${protocol}://${host}/ws?token=${encodeURIComponent(token)}`;
}
