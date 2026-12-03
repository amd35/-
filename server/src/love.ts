import { randomUUID } from 'node:crypto';
import { one, q, tx } from './db';
import { emitToUser } from './realtime';
import { notifyWith } from './notify';
import { moveCoins } from './wallet';
import { HttpError, iraqDateStr } from './utils';

/**
 * YALLA PHONE — ROYAL LOVE.
 *
 * Hearts belong to a PAIR, never to a single member, and only the server can
 * move them: every heart comes from a stored event (a real reply, a gift, a
 * claimed daily challenge), the unique (pair, kind, ref) key makes a replayed
 * request or a double claim impossible, and the admin's daily ceiling is applied
 * inside the same transaction. The relationship price is escrowed when the
 * proposal is sent and settled (or refunded) atomically on the response.
 */

export interface LoveSettings {
  enabled: boolean;
  challengesEnabled: boolean;
  targetHearts: number;
  dailyCap: number;
  heartsMessage: number;
  heartsGift: number;
  heartsChallenge: number;
  heartsDaily: number;
  relationshipPrice: number;
}

export interface LoveLevel {
  key: string;
  nameAr: string;
  color: string;
  from: number;
  to: number;
}

export const LOVE_LEVELS: LoveLevel[] = [
  { key: 'intro', nameAr: 'بداية التعارف', color: '#8a7bff', from: 0, to: 19 },
  { key: 'like', nameAr: 'الإعجاب', color: '#b06bff', from: 20, to: 39 },
  { key: 'closer', nameAr: 'التقارب', color: '#ff4fa3', from: 40, to: 59 },
  { key: 'harmony', nameAr: 'الانسجام', color: '#ff3d6e', from: 60, to: 79 },
  { key: 'royal', nameAr: 'الحب الملكي', color: '#ff5d8f', from: 80, to: 99 },
  { key: 'double', nameAr: 'الحب المزدوج المكتمل', color: '#ffd75e', from: 100, to: 100 },
];

export function loveLevel(hearts: number): LoveLevel {
  const value = Math.max(0, Math.min(100, Math.round(hearts)));
  return LOVE_LEVELS.find((level) => value >= level.from && value <= level.to) ?? LOVE_LEVELS[0];
}

const SETTINGS_SQL = `SELECT enabled, challenges_enabled, target_hearts, daily_cap, hearts_message,
                             hearts_gift, hearts_challenge, hearts_daily, relationship_price
                      FROM love_settings WHERE id = 1`;

function settingsFromRow(row: Record<string, unknown> | null): LoveSettings {
  return {
    enabled: row ? Boolean(row.enabled) : true,
    challengesEnabled: row ? Boolean(row.challenges_enabled) : true,
    targetHearts: Number(row?.target_hearts ?? 100) || 100,
    dailyCap: Math.max(0, Number(row?.daily_cap ?? 20) || 0),
    heartsMessage: Math.max(0, Number(row?.hearts_message ?? 2) || 0),
    heartsGift: Math.max(0, Number(row?.hearts_gift ?? 3) || 0),
    heartsChallenge: Math.max(0, Number(row?.hearts_challenge ?? 5) || 0),
    heartsDaily: Math.max(0, Number(row?.hearts_daily ?? 2) || 0),
    relationshipPrice: Math.max(0, Number(row?.relationship_price ?? 10_000_000) || 0),
  };
}

export async function getLoveSettings(): Promise<LoveSettings> {
  return settingsFromRow(await one(SETTINGS_SQL));
}

export async function setLoveSettings(patch: Partial<LoveSettings>): Promise<LoveSettings> {
  const current = await getLoveSettings();
  const next = { ...current, ...patch };
  await q(
    `UPDATE love_settings SET enabled = $1, challenges_enabled = $2, target_hearts = $3,
       daily_cap = $4, hearts_message = $5, hearts_gift = $6, hearts_challenge = $7,
       hearts_daily = $8, relationship_price = $9, updated_at = now()
     WHERE id = 1`,
    [
      next.enabled,
      next.challengesEnabled,
      Math.max(1, Math.round(next.targetHearts)),
      Math.max(0, Math.round(next.dailyCap)),
      Math.max(0, Math.round(next.heartsMessage)),
      Math.max(0, Math.round(next.heartsGift)),
      Math.max(0, Math.round(next.heartsChallenge)),
      Math.max(0, Math.round(next.heartsDaily)),
      Math.max(0, Math.round(next.relationshipPrice)),
    ]
  );
  return getLoveSettings();
}

/** Canonical (user_a, user_b) order so one couple owns exactly one pair row. */
export function pairOrder(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

export interface LovePairRow {
  id: string;
  user_a: string;
  user_b: string;
  hearts: number;
}

export async function ensurePair(userA: string, userB: string): Promise<LovePairRow> {
  if (!userA || userA === userB) {
    throw new HttpError(400, 'You cannot open love with yourself', 'invalid_target');
  }
  const [a, b] = pairOrder(userA, userB);
  const existing = await one<LovePairRow>(
    'SELECT id, user_a, user_b, hearts FROM love_pairs WHERE user_a = $1 AND user_b = $2',
    [a, b]
  );
  if (existing) return existing;
  const inserted = await one<LovePairRow>(
    `INSERT INTO love_pairs (user_a, user_b) VALUES ($1, $2)
     ON CONFLICT (user_a, user_b) DO NOTHING
     RETURNING id, user_a, user_b, hearts`,
    [a, b]
  );
  if (inserted) return inserted;
  const again = await one<LovePairRow>(
    'SELECT id, user_a, user_b, hearts FROM love_pairs WHERE user_a = $1 AND user_b = $2',
    [a, b]
  );
  if (!again) throw new HttpError(500, 'Could not open the love pair', 'love_pair_failed');
  return again;
}

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * The only way hearts move. Inserting the event is the idempotency lock, the
 * daily ceiling is applied before the pair balance grows, and both partners get
 * the new state pushed over their sockets in the same call.
 */
export async function grantLoveHearts(input: {
  pairId: string;
  kind: string;
  refId: string;
  hearts: number;
  actorId: string | null;
  day?: string;
}): Promise<{ granted: number; hearts: number }> {
  const day = input.day ?? iraqDateStr();
  const settings = await getLoveSettings();
  if (!settings.enabled) return { granted: 0, hearts: 0 };
  const result = await tx(async (c) => {
    const event = await c.query<{ id: string }>(
      `INSERT INTO love_events (pair_id, kind, ref_id, hearts, actor_id, day)
       VALUES ($1, $2, $3, 0, $4, $5)
       ON CONFLICT (pair_id, kind, ref_id) DO NOTHING
       RETURNING id`,
      [input.pairId, input.kind, input.refId, input.actorId, day]
    );
    if (!event.rowCount) return null;
    const pair = await c.query<{ user_a: string; user_b: string; hearts: number }>(
      'SELECT user_a, user_b, hearts FROM love_pairs WHERE id = $1 FOR UPDATE',
      [input.pairId]
    );
    if (!pair.rowCount) return null;
    const daily = await c.query<{ hearts: number }>(
      `INSERT INTO love_daily (pair_id, day, hearts) VALUES ($1, $2, 0)
       ON CONFLICT (pair_id, day) DO UPDATE SET hearts = love_daily.hearts
       RETURNING hearts`,
      [input.pairId, day]
    );
    const already = Number(daily.rows[0]?.hearts ?? 0);
    const room = Math.max(0, settings.dailyCap - already);
    const granted = Math.max(0, Math.min(Math.round(input.hearts), room));
    if (granted > 0) {
      await c.query('UPDATE love_daily SET hearts = hearts + $3 WHERE pair_id = $1 AND day = $2', [
        input.pairId,
        day,
        granted,
      ]);
      await c.query(
        'UPDATE love_pairs SET hearts = LEAST(100, hearts + $2), updated_at = now() WHERE id = $1',
        [input.pairId, granted]
      );
      await c.query('UPDATE love_events SET hearts = $2 WHERE id = $1', [event.rows[0].id, granted]);
    }
    const fresh = await c.query<{ hearts: number }>('SELECT hearts FROM love_pairs WHERE id = $1', [
      input.pairId,
    ]);
    const hearts = Number(fresh.rows[0]?.hearts ?? 0);
    const users = [pair.rows[0].user_a, pair.rows[0].user_b];
    // Crossing 100 is the couple's own moment: both partners get the notification.
    if (hearts >= 100 && Number(pair.rows[0].hearts) < 100) {
      for (const userId of users) {
        await notifyWith(
          c,
          userId,
          'love_complete',
          'اكتمل الحب المزدوج ❤️',
          'وصلتم إلى 100 قلب — صار بإمكانكم إرسال طلب الارتباط الملكي.',
          { pairId: input.pairId }
        );
      }
    }
    return { granted, hearts, users };
  });
  if (!result) return { granted: 0, hearts: 0 };
  for (const userId of result.users) {
    emitToUser(userId, 'love:update', {
      pairId: input.pairId,
      hearts: result.hearts,
      granted: result.granted,
      level: loveLevel(result.hearts),
    });
  }
  return { granted: result.granted, hearts: result.hearts };
}

/** The other member of a direct conversation, with the flags the hooks need. */
async function chatPeer(conversationId: string, senderId: string) {
  return one<{ user_id: string; is_bot: boolean; is_support: boolean }>(
    `SELECT cm.user_id, u.is_bot, u.is_support
     FROM conversation_members cm
     JOIN users u ON u.id = cm.user_id
     WHERE cm.conversation_id = $1 AND cm.user_id <> $2
     LIMIT 1`,
    [conversationId, senderId]
  );
}

interface PairActivity {
  a: number;
  b: number;
  giftsA: number;
  giftsB: number;
}

/** Today's real activity inside the couple's direct conversation. */
async function conversationActivity(
  userA: string,
  userB: string,
  day: string
): Promise<PairActivity> {
  const row = await one<{
    a: number;
    b: number;
    gifts_a: number;
    gifts_b: number;
  }>(
    `WITH conv AS (
       SELECT c.id
       FROM conversations c
       JOIN conversation_members ma ON ma.conversation_id = c.id AND ma.user_id = $1
       JOIN conversation_members mb ON mb.conversation_id = c.id AND mb.user_id = $2
       WHERE c.type = 'direct'
     )
     SELECT
       count(*) FILTER (WHERE m.sender_id = $1)::int AS a,
       count(*) FILTER (WHERE m.sender_id = $2)::int AS b,
       count(*) FILTER (WHERE m.sender_id = $1 AND m.type = 'gift')::int AS gifts_a,
       count(*) FILTER (WHERE m.sender_id = $2 AND m.type = 'gift')::int AS gifts_b
     FROM messages m
     WHERE m.conversation_id IN (SELECT id FROM conv)
       AND m.created_at >= ($3::date::timestamp AT TIME ZONE 'Asia/Baghdad')`,
    [userA, userB, day]
  );
  return {
    a: Number(row?.a ?? 0),
    b: Number(row?.b ?? 0),
    giftsA: Number(row?.gifts_a ?? 0),
    giftsB: Number(row?.gifts_b ?? 0),
  };
}

/**
 * Called after a real chat message is stored. A reply to the partner's message
 * earns the "mutual message" hearts; when both sides have spoken that day the
 * once-a-day pair bonus follows. Opening a conversation, empty or repeated
 * messages and the companion/support accounts never earn anything.
 */
export async function onChatMessage(input: {
  conversationId: string;
  senderId: string;
  messageId: string;
  body: string;
  type: string;
}): Promise<void> {
  const settings = await getLoveSettings();
  if (!settings.enabled) return;
  const peer = await chatPeer(input.conversationId, input.senderId);
  if (!peer || peer.is_bot || peer.is_support) return;

  const hasContent =
    (input.type === 'text' && normalizeText(input.body).length >= 2) ||
    ['image', 'video', 'audio', 'file', 'gift'].includes(input.type);
  if (!hasContent) return;

  // A repeated identical message never counts (a spam loop cannot farm hearts).
  if (input.type === 'text') {
    const recent = await q<{ body: string }>(
      `SELECT body FROM messages
       WHERE conversation_id = $1 AND sender_id = $2 AND id <> $3 AND type = 'text'
       ORDER BY created_at DESC LIMIT 4`,
      [input.conversationId, input.senderId, input.messageId]
    );
    const normalized = normalizeText(input.body);
    if (recent.filter((row) => normalizeText(row.body) === normalized).length >= 1) return;
  }

  const pair = await ensurePair(input.senderId, peer.user_id);
  if (pair.hearts >= 100) return;

  // The partner's message this one replies to is the exchange anchor.
  const anchor = await one<{ id: string }>(
    `SELECT id FROM messages
     WHERE conversation_id = $1 AND sender_id = $2 AND id <> $3
       AND created_at > now() - interval '24 hours'
     ORDER BY created_at DESC LIMIT 1`,
    [input.conversationId, peer.user_id, input.messageId]
  );
  if (anchor) {
    await grantLoveHearts({
      pairId: pair.id,
      kind: 'message_exchange',
      refId: anchor.id,
      hearts: settings.heartsMessage,
      actorId: input.senderId,
    });
  }

  const day = iraqDateStr();
  const activity = await conversationActivity(pair.user_a, pair.user_b, day);
  if (activity.a > 0 && activity.b > 0) {
    await grantLoveHearts({
      pairId: pair.id,
      kind: 'daily',
      refId: day,
      hearts: settings.heartsDaily,
      actorId: input.senderId,
      day,
    });
  }
}

/** A gift inside the chat counts once per gift send, never twice. */
export async function onChatGift(input: {
  conversationId: string;
  senderId: string;
  giftSendId: string;
}): Promise<void> {
  const settings = await getLoveSettings();
  if (!settings.enabled) return;
  const peer = await chatPeer(input.conversationId, input.senderId);
  if (!peer || peer.is_bot || peer.is_support) return;
  const pair = await ensurePair(input.senderId, peer.user_id);
  if (pair.hearts >= 100) return;
  await grantLoveHearts({
    pairId: pair.id,
    kind: 'gift',
    refId: input.giftSendId,
    hearts: settings.heartsGift,
    actorId: input.senderId,
  });
}

export interface LoveChallenge {
  key: string;
  title: string;
  description: string;
  kind: string;
  target: number;
  hearts: number;
}

export const LOVE_QUESTIONS = [
  'شنو أول شي لاحظته بيه/بيها؟',
  'شنو أكثر شي يعجبك بشخصيته/شخصيتها؟',
  'وين تحب تسافرون سوا أول مرة؟',
  'شنو الذكرى اللي تريد تصنعها ويانه؟',
  'شنو الكلمة اللي تحب تسمعها منه/منها كل يوم؟',
  'شنو أحلى وقت مر عليكم سوا؟',
  'شنو الحلم اللي تريدون تحققونه مع بعض؟',
];

/** Deterministic per pair + Baghdad day: every couple gets a real, different task. */
export async function dailyChallenge(pairId: string, day: string): Promise<LoveChallenge | null> {
  const rows = await q<{
    key: string;
    title: string;
    description: string;
    kind: string;
    target: number;
    hearts: number;
  }>(
    `SELECT key, title, description, kind, target, hearts FROM love_challenges
     WHERE active = true ORDER BY sort_order, key`
  );
  if (!rows.length) return null;
  const dayNumber = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  const pairSeed = [...pairId].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const row = rows[Math.abs(dayNumber + pairSeed) % rows.length];
  return {
    key: row.key,
    title: row.title,
    description: row.description,
    kind: row.kind,
    target: Number(row.target),
    hearts: Number(row.hearts),
  };
}

export function dailyQuestion(day: string): string {
  const dayNumber = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  return LOVE_QUESTIONS[Math.abs(dayNumber) % LOVE_QUESTIONS.length];
}

export interface ChallengeState {
  day: string;
  challenge: LoveChallenge;
  question: string;
  progress: number;
  completed: boolean;
  claimed: boolean;
  myAnswer: string | null;
  partnerAnswer: string | null;
  heartsGranted: number;
}

async function challengeProgress(
  pair: LovePairRow,
  challenge: LoveChallenge,
  day: string
): Promise<number> {
  if (challenge.kind === 'question') {
    const row = await one<{ total: string }>(
      'SELECT count(*)::text AS total FROM love_answers WHERE pair_id = $1 AND day = $2',
      [pair.id, day]
    );
    return Math.min(challenge.target, Number(row?.total ?? 0));
  }
  const activity = await conversationActivity(pair.user_a, pair.user_b, day);
  if (challenge.kind === 'activity') {
    const calls = await one<{ total: number }>(
      `SELECT count(DISTINCT uid)::int AS total FROM (
         SELECT caller_id AS uid FROM calls
          WHERE caller_id = $1 AND callee_id = $2
            AND created_at >= ($3::date::timestamp AT TIME ZONE 'Asia/Baghdad')
         UNION
         SELECT callee_id FROM calls
          WHERE caller_id = $1 AND callee_id = $2
            AND created_at >= ($3::date::timestamp AT TIME ZONE 'Asia/Baghdad')
       ) t`,
      [pair.user_a, pair.user_b, day]
    );
    const active = (activity.a > 0 ? 1 : 0) + (activity.b > 0 ? 1 : 0) + Number(calls?.total ?? 0);
    return Math.min(challenge.target, active);
  }
  if (challenge.kind === 'gift') {
    return Math.min(challenge.target, Math.min(activity.giftsA, activity.giftsB));
  }
  return Math.min(challenge.target, Math.min(activity.a, activity.b));
}

export async function challengeState(
  pair: LovePairRow,
  day = iraqDateStr()
): Promise<ChallengeState | null> {
  const settings = await getLoveSettings();
  if (!settings.challengesEnabled) return null;
  const challenge = await dailyChallenge(pair.id, day);
  if (!challenge) return null;
  const [progress, answers, claim] = await Promise.all([
    challengeProgress(pair, challenge, day),
    q<{ user_id: string; answer: string }>(
      'SELECT user_id, answer FROM love_answers WHERE pair_id = $1 AND day = $2',
      [pair.id, day]
    ),
    one<{ hearts: number }>(
      `SELECT hearts FROM love_events WHERE pair_id = $1 AND kind = 'challenge' AND ref_id = $2`,
      [pair.id, `${day}:${challenge.key}`]
    ),
  ]);
  return {
    day,
    challenge,
    question: dailyQuestion(day),
    progress,
    completed: progress >= challenge.target,
    claimed: Boolean(claim),
    myAnswer: answers.find((row) => row.user_id === pair.user_a)?.answer ?? null,
    partnerAnswer: answers.find((row) => row.user_id === pair.user_b)?.answer ?? null,
    heartsGranted: Number(claim?.hearts ?? 0),
  };
}

export interface LovePartner {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  gender: string | null;
}

async function partnerInfo(userId: string): Promise<LovePartner | null> {
  const row = await one<{
    id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
    gender: string | null;
  }>('SELECT id, username, display_name, avatar_url, gender FROM users WHERE id = $1', [userId]);
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    gender: row.gender,
  };
}

export interface LoveFrameRow {
  id: string;
  name: string;
  kind: string;
  design: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  minHearts: number;
}

function frameFromRow(row: Record<string, unknown>): LoveFrameRow {
  return {
    id: String(row.id),
    name: String(row.name),
    kind: String(row.kind),
    design: row.design ? String(row.design) : null,
    imageUrl: row.image_url ? String(row.image_url) : null,
    videoUrl: row.video_url ? String(row.video_url) : null,
    minHearts: Number(row.min_hearts ?? 100),
  };
}

export async function listLoveFrames(): Promise<LoveFrameRow[]> {
  const rows = await q(
    'SELECT id, name, kind, design, image_url, video_url, min_hearts FROM love_frames WHERE active = true ORDER BY sort_order, name'
  );
  return rows.map(frameFromRow);
}

export interface RelationshipState {
  id: string;
  pairId: string;
  partner: LovePartner;
  hearts: number;
  level: LoveLevel;
  frame: LoveFrameRow | null;
  startedAt: string;
  days: number;
  status: 'active';
}

async function activeRelationshipOf(userId: string): Promise<RelationshipState | null> {
  const row = await one<{
    id: string;
    pair_id: string;
    user_a: string;
    user_b: string;
    started_at: string;
    hearts: number;
    frame_id: string | null;
    frame_name: string | null;
    frame_kind: string | null;
    frame_design: string | null;
    frame_image_url: string | null;
    frame_video_url: string | null;
    frame_min_hearts: number | null;
  }>(
    `SELECT r.id, r.pair_id, r.user_a, r.user_b, r.started_at, p.hearts, r.frame_id,
            f.name AS frame_name, f.kind AS frame_kind, f.design AS frame_design,
            f.image_url AS frame_image_url, f.video_url AS frame_video_url,
            f.min_hearts AS frame_min_hearts
     FROM love_relationships r
     JOIN love_pairs p ON p.id = r.pair_id
     LEFT JOIN love_frames f ON f.id = r.frame_id
     WHERE r.status = 'active' AND (r.user_a = $1 OR r.user_b = $1)
     LIMIT 1`,
    [userId]
  );
  if (!row) return null;
  const partnerId = row.user_a === userId ? row.user_b : row.user_a;
  const partner = await partnerInfo(partnerId);
  if (!partner) return null;
  const days = Math.max(
    0,
    Math.floor((Date.now() - new Date(row.started_at).getTime()) / 86_400_000)
  );
  return {
    id: row.id,
    pairId: row.pair_id,
    partner,
    hearts: Number(row.hearts ?? 0),
    level: loveLevel(Number(row.hearts ?? 0)),
    frame: row.frame_id
      ? {
          id: row.frame_id,
          name: String(row.frame_name ?? 'الإطار الملكي'),
          kind: String(row.frame_kind ?? 'design'),
          design: row.frame_design ?? null,
          imageUrl: row.frame_image_url ?? null,
          videoUrl: row.frame_video_url ?? null,
          minHearts: Number(row.frame_min_hearts ?? 100),
        }
      : null,
    startedAt: row.started_at,
    days,
    status: 'active',
  };
}

export async function loveRelationshipOf(userId: string): Promise<RelationshipState | null> {
  return activeRelationshipOf(userId);
}

/** The public card on a profile: the relationship, only if both members agreed. */
export async function loveProfileSummary(targetId: string, viewerId: string) {
  const relationship = await activeRelationshipOf(targetId);
  if (!relationship) return null;
  // The shared memory log is the real hearts ledger of this couple.
  const memories = await q<{ kind: string; hearts: number; day: string; created_at: string }>(
    `SELECT kind, hearts, day, created_at FROM love_events
     WHERE pair_id = $1 AND hearts > 0 ORDER BY created_at DESC LIMIT 8`,
    [relationship.pairId]
  );
  return {
    partner: relationship.partner,
    hearts: relationship.hearts,
    level: relationship.level,
    frame: relationship.frame,
    startedAt: relationship.startedAt,
    days: relationship.days,
    isMine: relationship.partner.id === viewerId,
    memories: memories.map((row) => ({
      kind: row.kind,
      hearts: Number(row.hearts),
      day: row.day,
      createdAt: row.created_at,
    })),
  };
}

export interface PairState {
  pairId: string;
  hearts: number;
  targetHearts: number;
  level: LoveLevel;
  daily: { day: string; hearts: number; cap: number };
  challenge: ChallengeState | null;
  relationship: RelationshipState | null;
  incoming: { id: string; price: number; createdAt: string; requester: LovePartner } | null;
  outgoing: { id: string; price: number; createdAt: string; target: LovePartner } | null;
  canPropose: { ok: boolean; reason: string | null };
  price: number;
  myBalance: number;
  partner: LovePartner;
  peerBusy: boolean;
  rewards: { message: number; gift: number; challenge: number; daily: number };
}

export async function pairState(meId: string, otherId: string): Promise<PairState> {
  if (meId === otherId) throw new HttpError(400, 'You cannot open love with yourself', 'invalid_target');
  const partner = await partnerInfo(otherId);
  if (!partner) throw new HttpError(404, 'User not found', 'user_not_found');
  const settings = await getLoveSettings();
  const pair = await ensurePair(meId, otherId);
  const day = iraqDateStr();
  const [daily, challenge, mine, theirs, balance, outgoing, incoming] = await Promise.all([
    one<{ hearts: number }>('SELECT hearts FROM love_daily WHERE pair_id = $1 AND day = $2', [
      pair.id,
      day,
    ]),
    challengeState(pair, day),
    activeRelationshipOf(meId),
    activeRelationshipOf(otherId),
    one<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = $1', [meId]),
    one<{ id: string; price: number; created_at: string; target_id: string }>(
      `SELECT id, price, created_at, target_id FROM love_requests
       WHERE pair_id = $1 AND requester_id = $2 AND status = 'pending' LIMIT 1`,
      [pair.id, meId]
    ),
    one<{ id: string; price: number; created_at: string; requester_id: string }>(
      `SELECT id, price, created_at, requester_id FROM love_requests
       WHERE pair_id = $1 AND target_id = $2 AND status = 'pending' LIMIT 1`,
      [pair.id, meId]
    ),
  ]);
  const hearts = Number(pair.hearts ?? 0);
  const busy = Boolean(mine || theirs);
  const pending = Boolean(outgoing || incoming);
  const canPropose = {
    ok:
      settings.enabled &&
      hearts >= settings.targetHearts &&
      !busy &&
      !pending &&
      Number(balance?.balance ?? 0) >= settings.relationshipPrice,
    reason: !settings.enabled
      ? 'النظام متوقف حالياً'
      : hearts < settings.targetHearts
        ? `يجب إكمال ${settings.targetHearts} قلب أولاً`
        : busy
          ? 'أحد الطرفين مرتبط حالياً'
          : pending
            ? 'يوجد طلب ارتباط معلّق بينكما'
            : Number(balance?.balance ?? 0) < settings.relationshipPrice
              ? 'رصيدك لا يكفي تكلفة الارتباط'
              : null,
  };
  return {
    pairId: pair.id,
    hearts,
    targetHearts: settings.targetHearts,
    level: loveLevel(hearts),
    daily: { day, hearts: Number(daily?.hearts ?? 0), cap: settings.dailyCap },
    challenge,
    relationship: mine,
    incoming: incoming
      ? {
          id: incoming.id,
          price: Number(incoming.price),
          createdAt: incoming.created_at,
          requester: (await partnerInfo(incoming.requester_id)) ?? partner,
        }
      : null,
    outgoing: outgoing
      ? {
          id: outgoing.id,
          price: Number(outgoing.price),
          createdAt: outgoing.created_at,
          target: (await partnerInfo(outgoing.target_id)) ?? partner,
        }
      : null,
    canPropose,
    price: settings.relationshipPrice,
    myBalance: Number(balance?.balance ?? 0),
    partner,
    peerBusy: Boolean(theirs),
    rewards: {
      message: settings.heartsMessage,
      gift: settings.heartsGift,
      challenge: settings.heartsChallenge,
      daily: settings.heartsDaily,
    },
  };
}

export async function answerChallenge(
  meId: string,
  otherId: string,
  answer: string
): Promise<ChallengeState | null> {
  const settings = await getLoveSettings();
  if (!settings.enabled || !settings.challengesEnabled) {
    throw new HttpError(403, 'Love challenges are disabled', 'love_disabled');
  }
  const text = String(answer ?? '').trim().slice(0, 300);
  if (text.length < 2) throw new HttpError(400, 'اكتب إجابتك أولاً', 'empty_answer');
  const pair = await ensurePair(meId, otherId);
  const day = iraqDateStr();
  const state = await challengeState(pair, day);
  if (!state) throw new HttpError(404, 'No challenge today', 'no_challenge');
  if (state.challenge.kind !== 'question') {
    throw new HttpError(400, 'تحدي اليوم لا يحتاج إجابة', 'not_question_challenge');
  }
  if (state.claimed) throw new HttpError(409, 'تم استلام مكافأة اليوم', 'already_claimed');
  await q(
    `INSERT INTO love_answers (pair_id, day, user_id, answer) VALUES ($1, $2, $3, $4)
     ON CONFLICT (pair_id, day, user_id) DO UPDATE SET answer = EXCLUDED.answer, created_at = now()`,
    [pair.id, day, meId, text]
  );
  emitToUser(otherId, 'love:update', { pairId: pair.id, kind: 'answer', day });
  return challengeState(pair, day);
}

export async function claimChallenge(
  meId: string,
  otherId: string
): Promise<{ granted: number; hearts: number; state: ChallengeState | null }> {
  const settings = await getLoveSettings();
  if (!settings.enabled || !settings.challengesEnabled) {
    throw new HttpError(403, 'Love challenges are disabled', 'love_disabled');
  }
  const pair = await ensurePair(meId, otherId);
  const day = iraqDateStr();
  const state = await challengeState(pair, day);
  if (!state) throw new HttpError(404, 'No challenge today', 'no_challenge');
  if (state.claimed) throw new HttpError(409, 'تم استلام مكافأة اليوم', 'already_claimed');
  if (state.progress < state.challenge.target) {
    throw new HttpError(409, 'لم يكتمل التحدي بعد', 'challenge_incomplete', {
      progress: state.progress,
      target: state.challenge.target,
    });
  }
  const result = await grantLoveHearts({
    pairId: pair.id,
    kind: 'challenge',
    refId: `${day}:${state.challenge.key}`,
    hearts: state.challenge.hearts || settings.heartsChallenge,
    actorId: meId,
    day,
  });
  emitToUser(otherId, 'love:update', { pairId: pair.id, kind: 'challenge_claimed', day });
  return { ...result, state: await challengeState(pair, day) };
}

/** A member's own relationship inbox: active, pending, history, frames, stats. */
export async function loveInbox(meId: string) {
  const settings = await getLoveSettings();
  const [current, incoming, outgoing, history, frames, stats] = await Promise.all([
    activeRelationshipOf(meId),
    q<{ id: string; price: number; created_at: string; requester_id: string }>(
      `SELECT id, price, created_at, requester_id FROM love_requests
       WHERE target_id = $1 AND status = 'pending' ORDER BY created_at DESC`,
      [meId]
    ),
    q<{ id: string; price: number; created_at: string; target_id: string; status: string }>(
      `SELECT id, price, created_at, target_id, status FROM love_requests
       WHERE requester_id = $1 AND status IN ('pending', 'accepted')
       ORDER BY created_at DESC LIMIT 20`,
      [meId]
    ),
    q<{
      id: string;
      started_at: string;
      ended_at: string | null;
      end_reason: string | null;
      hearts: number;
      partner_id: string;
      partner_name: string;
      partner_avatar: string | null;
      partner_username: string;
      partner_gender: string | null;
    }>(
      `SELECT r.id, r.started_at, r.ended_at, r.end_reason, p.hearts,
              u.id AS partner_id, u.display_name AS partner_name, u.avatar_url AS partner_avatar,
              u.username AS partner_username, u.gender AS partner_gender
       FROM love_relationships r
       JOIN love_pairs p ON p.id = r.pair_id
       JOIN users u ON u.id = CASE WHEN r.user_a = $1 THEN r.user_b ELSE r.user_a END
       WHERE (r.user_a = $1 OR r.user_b = $1) AND r.status = 'ended'
       ORDER BY r.ended_at DESC NULLS LAST LIMIT 20`,
      [meId]
    ),
    listLoveFrames(),
    one<{ total: string; active: string }>(
      `SELECT count(*)::text AS total,
              count(*) FILTER (WHERE status = 'active')::text AS active
       FROM love_relationships WHERE user_a = $1 OR user_b = $1`,
      [meId]
    ),
  ]);

  const incomingList = await Promise.all(
    incoming.map(async (row) => ({
      id: row.id,
      price: Number(row.price),
      createdAt: row.created_at,
      user: await partnerInfo(row.requester_id),
    }))
  );
  const outgoingList = await Promise.all(
    outgoing.map(async (row) => ({
      id: row.id,
      price: Number(row.price),
      createdAt: row.created_at,
      status: row.status,
      user: await partnerInfo(row.target_id),
    }))
  );

  return {
    settings: {
      enabled: settings.enabled,
      targetHearts: settings.targetHearts,
      price: settings.relationshipPrice,
      dailyCap: settings.dailyCap,
    },
    current,
    incoming: incomingList,
    outgoing: outgoingList,
    history: history.map((row) => ({
      id: row.id,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      reason: row.end_reason,
      hearts: Number(row.hearts ?? 0),
      partner: {
        id: row.partner_id,
        displayName: row.partner_name,
        avatarUrl: row.partner_avatar,
        username: row.partner_username,
        gender: row.partner_gender,
      },
    })),
    frames: current ? frames.filter((frame) => frame.minHearts <= current.hearts) : [],
    stats: { total: Number(stats?.total ?? 0), active: Number(stats?.active ?? 0) },
  };
}

/** Sends the royal proposal: 100 hearts, enough coins, and the price is held. */
export async function createLoveRequest(meId: string, otherId: string) {
  if (!otherId || meId === otherId) {
    throw new HttpError(400, 'لا يمكنك الارتباط بنفسك', 'invalid_target');
  }
  const settings = await getLoveSettings();
  if (!settings.enabled) throw new HttpError(403, 'Love system is disabled', 'love_disabled');
  const target = await partnerInfo(otherId);
  if (!target) throw new HttpError(404, 'User not found', 'user_not_found');
  const blocked = await one(
    `SELECT 1 FROM blocked_users
     WHERE (user_id = $1 AND blocked_id = $2) OR (user_id = $2 AND blocked_id = $1)`,
    [meId, otherId]
  );
  if (blocked) throw new HttpError(403, 'You cannot propose to this user', 'blocked');

  const pair = await ensurePair(meId, otherId);
  if (pair.hearts < settings.targetHearts) {
    throw new HttpError(409, `يجب إكمال ${settings.targetHearts} قلب أولاً`, 'hearts_required', {
      hearts: pair.hearts,
      required: settings.targetHearts,
    });
  }
  const [mine, theirs] = await Promise.all([
    activeRelationshipOf(meId),
    activeRelationshipOf(otherId),
  ]);
  if (mine || theirs) throw new HttpError(409, 'أحد الطرفين مرتبط حالياً', 'already_related');
  const pending = await one(
    `SELECT 1 FROM love_requests WHERE pair_id = $1 AND status = 'pending' LIMIT 1`,
    [pair.id]
  );
  if (pending) throw new HttpError(409, 'يوجد طلب ارتباط معلّق بينكما', 'request_pending');

  const requestId = randomUUID();
  const price = settings.relationshipPrice;
  await tx(async (c) => {
    await c.query(
      `INSERT INTO love_requests (id, pair_id, requester_id, target_id, price)
       VALUES ($1, $2, $3, $4, $5)`,
      [requestId, pair.id, meId, otherId, price]
    );
    if (price > 0) {
      await moveCoins(c, {
        userId: meId,
        amount: -price,
        type: 'love_relationship_hold',
        refType: 'love_request',
        refId: requestId,
        meta: { targetId: otherId, pairId: pair.id, label: 'حجز مبلغ طلب الارتباط الملكي' },
      });
    }
    await notifyWith(
      c,
      otherId,
      'love_request',
      'طلب ارتباط ملكي ❤️',
      'وصلك طلب ارتباط ملكي، افتح قسم الارتباط للموافقة أو الرفض.',
      { requestId, from: meId }
    );
  });
  emitToUser(otherId, 'love:update', { pairId: pair.id, kind: 'request', requestId });
  emitToUser(meId, 'love:update', { pairId: pair.id, kind: 'request_sent', requestId });
  return { id: requestId, price, status: 'pending' as const };
}

/** Accepting settles the hold into the final fee, once, in one transaction. */
export async function acceptLoveRequest(meId: string, requestId: string) {
  const result = await tx(async (c) => {
    const { rows } = await c.query<{
      id: string;
      pair_id: string;
      requester_id: string;
      target_id: string;
      price: number;
      status: string;
    }>(
      `SELECT id, pair_id, requester_id, target_id, price, status
       FROM love_requests WHERE id = $1 FOR UPDATE`,
      [requestId]
    );
    const request = rows[0];
    if (!request) throw new HttpError(404, 'Request not found', 'request_not_found');
    if (request.target_id !== meId) throw new HttpError(403, 'Not your request', 'forbidden');
    if (request.status !== 'pending') {
      throw new HttpError(409, 'تم الرد على هذا الطلب مسبقاً', 'request_closed');
    }
    const settings = await getLoveSettings();
    const pair = await c.query<{ hearts: number; user_a: string; user_b: string }>(
      'SELECT hearts, user_a, user_b FROM love_pairs WHERE id = $1 FOR UPDATE',
      [request.pair_id]
    );
    if (!pair.rowCount) throw new HttpError(404, 'Pair not found', 'pair_not_found');
    if (Number(pair.rows[0].hearts) < settings.targetHearts) {
      throw new HttpError(409, 'لم يكتمل الحب المزدوج بعد', 'hearts_required');
    }
    const busy = await c.query(
      `SELECT 1 FROM love_relationships
       WHERE status = 'active' AND (user_a = $1 OR user_b = $1 OR user_a = $2 OR user_b = $2)
       LIMIT 1`,
      [request.requester_id, request.target_id]
    );
    if (busy.rowCount) throw new HttpError(409, 'أحد الطرفين مرتبط حالياً', 'already_related');

    // Hold → final fee: the coins already left the wallet at request time, so the
    // settlement records both legs and nets to zero. Each leg is unique per request.
    if (Number(request.price) > 0) {
      await moveCoins(c, {
        userId: request.requester_id,
        amount: Number(request.price),
        type: 'love_relationship_refund',
        refType: 'love_request',
        refId: request.id,
        meta: { note: 'إعادة حجز الارتباط قبل تثبيت الرسوم' },
      });
      await moveCoins(c, {
        userId: request.requester_id,
        amount: -Number(request.price),
        type: 'love_relationship_fee',
        refType: 'love_request',
        refId: request.id,
        meta: { targetId: request.target_id, pairId: request.pair_id, label: 'رسوم الارتباط الملكي' },
      });
    }

    const frame = await c.query<{ id: string }>(
      `SELECT id FROM love_frames WHERE active = true AND min_hearts <= $1
       ORDER BY min_hearts DESC, sort_order LIMIT 1`,
      [Number(pair.rows[0].hearts)]
    );
    const relationship = await c.query<{ id: string }>(
      `INSERT INTO love_relationships (pair_id, user_a, user_b, frame_id, request_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [
        request.pair_id,
        request.requester_id,
        request.target_id,
        frame.rows[0]?.id ?? null,
        request.id,
      ]
    );
    await c.query(
      `UPDATE love_requests SET status = 'accepted', responded_at = now() WHERE id = $1`,
      [request.id]
    );
    await notifyWith(
      c,
      request.requester_id,
      'love_accepted',
      'تم قبول الارتباط الملكي ❤️',
      'وافق الطرف الآخر على الارتباط، صار بإمكانكم عرض إطار الارتباط.',
      { relationshipId: relationship.rows[0].id, partnerId: meId }
    );
    return {
      relationshipId: relationship.rows[0].id,
      partnerId: request.requester_id,
      pairId: request.pair_id,
    };
  });
  emitToUser(result.partnerId, 'love:update', { pairId: result.pairId, kind: 'accepted' });
  emitToUser(meId, 'love:update', { pairId: result.pairId, kind: 'accepted' });
  return { status: 'accepted' as const, relationshipId: result.relationshipId };
}

/** Reject (target) or cancel (requester): the held amount goes straight back. */
export async function closeLoveRequest(
  meId: string,
  requestId: string,
  action: 'reject' | 'cancel'
) {
  const result = await tx(async (c) => {
    const { rows } = await c.query<{
      id: string;
      pair_id: string;
      requester_id: string;
      target_id: string;
      price: number;
      status: string;
    }>(
      `SELECT id, pair_id, requester_id, target_id, price, status
       FROM love_requests WHERE id = $1 FOR UPDATE`,
      [requestId]
    );
    const request = rows[0];
    if (!request) throw new HttpError(404, 'Request not found', 'request_not_found');
    if (request.status !== 'pending') {
      throw new HttpError(409, 'تم الرد على هذا الطلب مسبقاً', 'request_closed');
    }
    if (action === 'reject' && request.target_id !== meId) {
      throw new HttpError(403, 'Not your request', 'forbidden');
    }
    if (action === 'cancel' && request.requester_id !== meId) {
      throw new HttpError(403, 'Not your request', 'forbidden');
    }
    await c.query(`UPDATE love_requests SET status = $2, responded_at = now() WHERE id = $1`, [
      request.id,
      action === 'reject' ? 'rejected' : 'cancelled',
    ]);
    if (Number(request.price) > 0) {
      await moveCoins(c, {
        userId: request.requester_id,
        amount: Number(request.price),
        type: 'love_relationship_refund',
        refType: 'love_request',
        refId: request.id,
        meta: { note: action === 'reject' ? 'إعادة مبلغ الطلب المرفوض' : 'إعادة مبلغ الطلب الملغى' },
      });
    }
    const otherId = action === 'reject' ? request.requester_id : request.target_id;
    await notifyWith(
      c,
      otherId,
      action === 'reject' ? 'love_rejected' : 'love_cancelled',
      action === 'reject' ? 'تم رفض طلب الارتباط' : 'تم إلغاء طلب الارتباط',
      action === 'reject'
        ? 'أُعيد المبلغ المحجوز إلى رصيدك.'
        : 'أُعيد المبلغ المحجوز إلى رصيد صاحب الطلب.',
      { requestId: request.id }
    );
    return { pairId: request.pair_id, otherId };
  });
  emitToUser(result.otherId, 'love:update', { pairId: result.pairId, kind: action });
  emitToUser(meId, 'love:update', { pairId: result.pairId, kind: action });
  return { status: action === 'reject' ? ('rejected' as const) : ('cancelled' as const) };
}

/** Ends the relationship: the royal frame and badge come off both accounts. */
export async function endLoveRelationship(meId: string, reason?: string | null) {
  const result = await tx(async (c) => {
    const { rows } = await c.query<{
      id: string;
      pair_id: string;
      user_a: string;
      user_b: string;
    }>(
      `SELECT id, pair_id, user_a, user_b FROM love_relationships
       WHERE status = 'active' AND (user_a = $1 OR user_b = $1) FOR UPDATE`,
      [meId]
    );
    const relationship = rows[0];
    if (!relationship) throw new HttpError(404, 'No active relationship', 'no_relationship');
    await c.query(
      `UPDATE love_relationships
       SET status = 'ended', ended_at = now(), ended_by = $2, end_reason = $3
       WHERE id = $1`,
      [relationship.id, meId, reason ? String(reason).slice(0, 200) : null]
    );
    const partnerId = relationship.user_a === meId ? relationship.user_b : relationship.user_a;
    await notifyWith(
      c,
      partnerId,
      'love_ended',
      'انتهى الارتباط الملكي',
      'تم إنهاء الارتباط، أُزيل الإطار والشارة من حسابك.',
      { relationshipId: relationship.id }
    );
    return { partnerId, pairId: relationship.pair_id };
  });
  emitToUser(result.partnerId, 'love:update', { pairId: result.pairId, kind: 'ended' });
  emitToUser(meId, 'love:update', { pairId: result.pairId, kind: 'ended' });
  return { status: 'ended' as const };
}

/** Partners wear one shared royal frame; it must be one they have unlocked. */
export async function equipLoveFrame(meId: string, frameId: string) {
  const row = await one<{ id: string; min_hearts: number; active: boolean }>(
    'SELECT id, min_hearts, active FROM love_frames WHERE id = $1',
    [frameId]
  );
  if (!row || !row.active) throw new HttpError(404, 'Frame not found', 'frame_not_found');
  const relationship = await one<{ id: string; pair_id: string; user_a: string; user_b: string }>(
    `SELECT id, pair_id, user_a, user_b FROM love_relationships
     WHERE status = 'active' AND (user_a = $1 OR user_b = $1) LIMIT 1`,
    [meId]
  );
  if (!relationship) throw new HttpError(404, 'No active relationship', 'no_relationship');
  const pair = await one<{ hearts: number }>('SELECT hearts FROM love_pairs WHERE id = $1', [
    relationship.pair_id,
  ]);
  if (Number(pair?.hearts ?? 0) < Number(row.min_hearts)) {
    throw new HttpError(403, 'لم تصل إلى مستوى هذا الإطار بعد', 'frame_locked', {
      required: Number(row.min_hearts),
      hearts: Number(pair?.hearts ?? 0),
    });
  }
  await q('UPDATE love_relationships SET frame_id = $2 WHERE id = $1', [relationship.id, frameId]);
  const partnerId = relationship.user_a === meId ? relationship.user_b : relationship.user_a;
  emitToUser(partnerId, 'love:update', { pairId: relationship.pair_id, kind: 'frame' });
  return { frameId };
}

/** Admin overview: counters, live settings, catalogues, audit trail, farming signal. */
export async function loveAdminOverview() {
  const settings = await getLoveSettings();
  const [counters, requests, relationships, events, challenges, frames, logs, suspicious] =
    await Promise.all([
      one<{ active: string; ended: string; pairs: string; hearts: string; pending: string }>(
        `SELECT
          (SELECT count(*)::text FROM love_relationships WHERE status = 'active') AS active,
          (SELECT count(*)::text FROM love_relationships WHERE status = 'ended') AS ended,
          (SELECT count(*)::text FROM love_pairs) AS pairs,
          (SELECT COALESCE(SUM(hearts), 0)::text FROM love_pairs) AS hearts,
          (SELECT count(*)::text FROM love_requests WHERE status = 'pending') AS pending`
      ),
      q(
        `SELECT r.id, r.status, r.price, r.created_at, r.responded_at,
                a.id AS requester_id, a.display_name AS requester_name, a.username AS requester_username,
                b.id AS target_id, b.display_name AS target_name, b.username AS target_username
         FROM love_requests r
         JOIN users a ON a.id = r.requester_id
         JOIN users b ON b.id = r.target_id
         ORDER BY r.created_at DESC LIMIT 50`
      ),
      q(
        `SELECT r.id, r.status, r.started_at, r.ended_at, r.end_reason, p.hearts,
                a.display_name AS a_name, a.username AS a_username,
                b.display_name AS b_name, b.username AS b_username
         FROM love_relationships r
         JOIN love_pairs p ON p.id = r.pair_id
         JOIN users a ON a.id = r.user_a
         JOIN users b ON b.id = r.user_b
         ORDER BY r.started_at DESC LIMIT 50`
      ),
      q(
        `SELECT e.id, e.kind, e.hearts, e.day, e.created_at,
                a.display_name AS actor_name, a.username AS actor_username,
                ua.display_name AS a_name, ub.display_name AS b_name
         FROM love_events e
         JOIN love_pairs p ON p.id = e.pair_id
         JOIN users ua ON ua.id = p.user_a
         JOIN users ub ON ub.id = p.user_b
         LEFT JOIN users a ON a.id = e.actor_id
         ORDER BY e.created_at DESC LIMIT 100`
      ),
      q(
        'SELECT id, key, title, description, kind, target, hearts, active, sort_order FROM love_challenges ORDER BY sort_order, key'
      ),
      q(
        'SELECT id, name, kind, design, image_url, video_url, min_hearts, active, sort_order FROM love_frames ORDER BY sort_order, name'
      ),
      q(
        `SELECT id, admin_name, action, detail, created_at FROM love_admin_logs
         ORDER BY created_at DESC LIMIT 100`
      ),
      q(
        `SELECT p.id AS pair_id, e.day, count(*)::int AS events,
                COALESCE(SUM(e.hearts), 0)::int AS hearts,
                ua.id AS a_id, ua.display_name AS a_name, ub.id AS b_id, ub.display_name AS b_name
         FROM love_events e
         JOIN love_pairs p ON p.id = e.pair_id
         JOIN users ua ON ua.id = p.user_a
         JOIN users ub ON ub.id = p.user_b
         WHERE e.created_at > now() - interval '7 days'
         GROUP BY p.id, e.day, ua.id, ua.display_name, ub.id, ub.display_name
         HAVING count(*) >= 10
         ORDER BY count(*) DESC LIMIT 30`
      ),
    ]);
  return {
    settings,
    counters: {
      active: Number(counters?.active ?? 0),
      ended: Number(counters?.ended ?? 0),
      pairs: Number(counters?.pairs ?? 0),
      hearts: Number(counters?.hearts ?? 0),
      pending: Number(counters?.pending ?? 0),
    },
    requests,
    relationships,
    events,
    challenges,
    frames: frames.map(frameFromRow),
    logs,
    suspicious,
  };
}

export async function logLoveAdmin(
  admin: { id?: string | null; username?: string | null } | null,
  action: string,
  detail: Record<string, unknown>
): Promise<void> {
  await q(
    'INSERT INTO love_admin_logs (admin_id, admin_name, action, detail) VALUES ($1, $2, $3, $4::jsonb)',
    [admin?.id ?? null, admin?.username ?? null, action, JSON.stringify(detail ?? {})]
  );
}
