/**
 * «الاتصال العشوائي» — random voice/video matching.
 *
 * Two members who are both searching for the same call type are paired by the
 * server. The pair then runs through the ordinary call pipeline (`inviteCall`),
 * so consent, billing, free attempts, ringing timeouts, WebRTC signaling and the
 * call history all behave exactly like a normal call — nothing is duplicated.
 *
 * Matching rules (server side, never trusted from the client):
 *  - the *account* gender is what counts, never the search filter alone;
 *  - both sides must accept the other's gender preference;
 *  - offline, busy, banned, blocked or opted-out members are never matched;
 *  - the account must be allowed to use random calls (level + privacy switch);
 *  - a member is not paired with the same partner again immediately, and the
 *    number of searches per window is capped so nobody can spam strangers.
 */
import { one, q } from './db';
import { getSettings } from './settings';
import { inviteCall, type CallKind } from './calls';
import { getPublicUser } from './serializers';
import { emitToUser, isOnline } from './realtime';
import { assertCapability } from './security/service';
import { HttpError } from './utils';

export type GenderPref = 'male' | 'female' | 'any';

interface Waiting {
  userId: string;
  kind: CallKind;
  gender: GenderPref;
  since: number;
}

interface AccountRow {
  id: string;
  gender: string | null;
  level: number;
  is_banned: boolean;
  random_calls_allowed: boolean;
}

interface CandidateRow extends AccountRow {
  blocked: boolean;
  busy: boolean;
}

const waiting = new Map<string, Waiting>();
const searchLog = new Map<string, number[]>();
/** Who each member was just paired with, so a new search skips that partner. */
const recentPartners = new Map<string, { partnerId: string; at: number }>();

const SEARCH_TTL_MS = 3 * 60_000;
const SEARCH_WINDOW_MS = 5 * 60_000;
const SEARCH_LIMIT = 30;
const REPEAT_PARTNER_MS = 60_000;

let sweeper: ReturnType<typeof setInterval> | null = null;

function normalizeKind(value: unknown): CallKind {
  return value === 'video' ? 'video' : 'voice';
}

function normalizeGender(value: unknown): GenderPref {
  return value === 'male' || value === 'female' ? value : 'any';
}

/** Does a member's account gender satisfy a chosen preference? */
function satisfies(pref: GenderPref, gender: string | null): boolean {
  if (pref === 'any') return true;
  return gender === pref;
}

export function queuePosition(userId: string): number {
  const ordered = [...waiting.values()].sort((a, b) => a.since - b.since);
  const index = ordered.findIndex((entry) => entry.userId === userId);
  return index < 0 ? 0 : index + 1;
}

export function waitingCount(): number {
  return waiting.size;
}

function assertSearchWindow(userId: string): void {
  const now = Date.now();
  const recent = (searchLog.get(userId) ?? []).filter((time) => now - time < SEARCH_WINDOW_MS);
  if (recent.length >= SEARCH_LIMIT) {
    throw new HttpError(429, 'محاولات بحث كثيرة — انتظر قليلاً ثم حاول مرة أخرى', 'search_throttled');
  }
  recent.push(now);
  searchLog.set(userId, recent);
}

function assertAllowed(me: AccountRow, kind: CallKind, settings: Awaited<ReturnType<typeof getSettings>>) {
  if (!settings.random_call_enabled) {
    throw new HttpError(403, 'الاتصال العشوائي متوقف حالياً', 'random_disabled');
  }
  if (kind === 'voice' && !settings.random_call_voice_enabled) {
    throw new HttpError(403, 'الاتصال الصوتي العشوائي متوقف حالياً', 'random_voice_disabled');
  }
  if (kind === 'video' && !settings.random_call_video_enabled) {
    throw new HttpError(403, 'اتصال الفيديو العشوائي متوقف حالياً', 'random_video_disabled');
  }
  if (!me.random_calls_allowed) {
    throw new HttpError(403, 'المكالمات العشوائية متوقفة من إعدادات الخصوصية', 'random_calls_off');
  }
  if (me.level < settings.random_call_min_level) {
    throw new HttpError(
      403,
      `الاتصال العشوائي متاح من المستوى ${settings.random_call_min_level}`,
      'random_level'
    );
  }
}

async function loadAccount(userId: string): Promise<AccountRow> {
  const row = await one<AccountRow>(
    'SELECT id, gender, level, is_banned, random_calls_allowed FROM users WHERE id = $1',
    [userId]
  );
  if (!row) throw new HttpError(404, 'Account not found', 'account_missing');
  if (row.is_banned) throw new HttpError(403, 'هذا الحساب موقوف', 'user_banned');
  return row;
}

/** Every waiting member of the same call type, oldest search first. */
async function candidateRows(me: AccountRow, entry: Waiting): Promise<CandidateRow[]> {
  const ids = [...waiting.entries()]
    .filter(([id, other]) => id !== me.id && other.kind === entry.kind && isOnline(id))
    .sort((a, b) => a[1].since - b[1].since)
    .map(([id]) => id);
  if (!ids.length) return [];
  return q<CandidateRow>(
    `SELECT u.id, u.gender, u.level, u.is_banned, u.random_calls_allowed,
            EXISTS (SELECT 1 FROM blocked_users b
                    WHERE (b.user_id = $1 AND b.blocked_id = u.id)
                       OR (b.user_id = u.id AND b.blocked_id = $1)) AS blocked,
            EXISTS (SELECT 1 FROM calls c
                    WHERE (c.caller_id = u.id OR c.callee_id = u.id)
                      AND c.status IN ('ringing', 'accepted')) AS busy
       FROM users u
      WHERE u.id = ANY($2::uuid[])`,
    [me.id, ids]
  );
}

function eligible(
  me: AccountRow,
  entry: Waiting,
  row: CandidateRow,
  minLevel: number
): boolean {
  const other = waiting.get(row.id);
  if (!other) return false;
  if (row.busy || row.blocked || row.is_banned || !row.random_calls_allowed) return false;
  if (row.level < minLevel) return false;
  // Never pair the same two people back to back — that is what makes a random
  // call feel like a stalker.
  const recent = recentPartners.get(me.id);
  if (recent && recent.partnerId === row.id && Date.now() - recent.at < REPEAT_PARTNER_MS) return false;
  if (!satisfies(entry.gender, row.gender)) return false;
  if (!satisfies(other.gender, me.gender)) return false;
  return true;
}

export type SearchOutcome =
  | { status: 'searching'; position: number; waitSeconds: number }
  | {
      status: 'matched';
      callId: string;
      kind: CallKind;
      ratePerMinute: number;
      freeAvailable: boolean;
      peer: Awaited<ReturnType<typeof getPublicUser>>;
    };

/** Joins the queue and pairs the member with the first suitable partner. */
export async function searchRandomCall(
  userId: string,
  rawKind: unknown,
  rawGender: unknown
): Promise<SearchOutcome> {
  const settings = await getSettings();
  const me = await loadAccount(userId);
  const kind = normalizeKind(rawKind);
  const gender = settings.random_call_gender_filter_enabled ? normalizeGender(rawGender) : 'any';

  assertAllowed(me, kind, settings);
  await assertCapability(userId, 'calls');

  const busy = await one<{ id: string }>(
    `SELECT id FROM calls WHERE (caller_id = $1 OR callee_id = $1)
       AND status IN ('ringing', 'accepted') LIMIT 1`,
    [userId]
  );
  if (busy) throw new HttpError(409, 'أنت في مكالمة حالياً', 'caller_busy');

  assertSearchWindow(userId);

  const entry: Waiting = { userId, kind, gender, since: Date.now() };
  waiting.set(userId, entry);

  const rows = await candidateRows(me, entry);
  const candidates = rows.filter((row) => eligible(me, entry, row, settings.random_call_min_level));

  for (const candidate of candidates) {
    try {
      const result = await inviteCall(userId, candidate.id, kind);
      waiting.delete(userId);
      waiting.delete(candidate.id);
      const at = Date.now();
      recentPartners.set(userId, { partnerId: candidate.id, at });
      recentPartners.set(candidate.id, { partnerId: userId, at });
      const peer = await getPublicUser(candidate.id);
      // The callee sees the ordinary incoming-call screen; this event only tells
      // an open search screen that a partner was found.
      emitToUser(candidate.id, 'random:matched', {
        callId: result.call.id,
        kind,
        from: await getPublicUser(userId),
      });
      return {
        status: 'matched',
        callId: result.call.id,
        kind,
        ratePerMinute: result.ratePerMinute,
        freeAvailable: result.freeAvailable,
        peer,
      };
    } catch (error) {
      const code = (error as HttpError).code;
      // A stale queue entry (went busy or blocked meanwhile) is not an error for
      // the searcher: drop that member and keep looking.
      if (code === 'callee_busy' || code === 'blocked' || code === 'user_banned' || code === 'user_not_found') {
        waiting.delete(candidate.id);
        continue;
      }
      waiting.delete(userId);
      throw error;
    }
  }

  return { status: 'searching', position: queuePosition(userId), waitSeconds: 0 };
}

export function cancelSearch(userId: string): { searching: false } {
  waiting.delete(userId);
  return { searching: false };
}

export function searchStatus(userId: string): {
  searching: boolean;
  position: number;
  waitSeconds: number;
  kind: CallKind | null;
  gender: GenderPref | null;
} {
  const entry = waiting.get(userId);
  if (!entry) return { searching: false, position: 0, waitSeconds: 0, kind: null, gender: null };
  return {
    searching: true,
    position: queuePosition(userId),
    waitSeconds: Math.round((Date.now() - entry.since) / 1000),
    kind: entry.kind,
    gender: entry.gender,
  };
}

/** Drops searches that waited too long, and tells the member why. */
export function startRandomCallSweeper(): void {
  if (sweeper) return;
  sweeper = setInterval(() => {
    const now = Date.now();
    for (const [userId, entry] of waiting) {
      if (now - entry.since < SEARCH_TTL_MS) continue;
      waiting.delete(userId);
      emitToUser(userId, 'random:expired', {});
    }
    for (const [userId, times] of searchLog) {
      const recent = times.filter((time) => now - time < SEARCH_WINDOW_MS);
      if (recent.length) searchLog.set(userId, recent);
      else searchLog.delete(userId);
    }
  }, 5_000);
  sweeper.unref?.();
}
