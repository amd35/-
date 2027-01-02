import { one, q, tx } from './db';
import { HttpError } from './utils';

/**
 * INTERACTIVE SYSTEM (النظام التفاعلي)
 *
 * 10,000 virtual personas that live in their own tables (`interactive_accounts`),
 * never in `users`: no login, no password, no wallet. They chat with real members,
 * sit in the interactive rooms, play the interactive games and are paid for with
 * messaging cards (`messaging_cards`). Everything is generated deterministically
 * from a fixed seed, so a restart re-creates exactly the same library.
 *
 * Performance rule: 10,000 personas are rows, never processes. Replies are
 * generated on demand by the request that needs them (no per-account timers), so
 * the server keeps one queue of work: the HTTP request itself.
 */

export const INTERACTIVE_SEED = 0x5f3a91;

export interface InteractiveSettings {
  isEnabled: boolean;
  accountTarget: number;
  roomTarget: number;
  messagesPerCard: number;
  superCardDays: number;
  superCardMessages: number;
  dailyReplyCap: number;
  minSecondsBetweenMessages: number;
  autoMessages: boolean;
  roomJoinMessages: boolean;
  gamesEnabled: boolean;
}

const DEFAULT_SETTINGS: InteractiveSettings = {
  isEnabled: true,
  accountTarget: 10000,
  roomTarget: 12,
  messagesPerCard: 10,
  superCardDays: 7,
  superCardMessages: 50,
  dailyReplyCap: 80,
  minSecondsBetweenMessages: 15,
  autoMessages: true,
  roomJoinMessages: true,
  gamesEnabled: true,
};

let settingsCache: { at: number; value: InteractiveSettings } | null = null;

export async function getInteractiveSettings(force = false): Promise<InteractiveSettings> {
  if (!force && settingsCache && Date.now() - settingsCache.at < 15_000) return settingsCache.value;
  const row = await one<Record<string, unknown>>('SELECT * FROM interactive_settings WHERE id = 1');
  const value: InteractiveSettings = row
    ? {
        isEnabled: row.is_enabled !== false,
        accountTarget: Number(row.account_target ?? 10000),
        roomTarget: Number(row.room_target ?? 12),
        messagesPerCard: Number(row.messages_per_card ?? 10),
        superCardDays: Number(row.super_card_days ?? 7),
        superCardMessages: Number(row.super_card_messages ?? 50),
        dailyReplyCap: Number(row.daily_reply_cap ?? 80),
        minSecondsBetweenMessages: Number(row.min_seconds_between_messages ?? 15),
        autoMessages: row.auto_messages !== false,
        roomJoinMessages: row.room_join_messages !== false,
        gamesEnabled: row.games_enabled !== false,
      }
    : DEFAULT_SETTINGS;
  settingsCache = { at: Date.now(), value };
  return value;
}

export async function updateInteractiveSettings(patch: Record<string, unknown>): Promise<InteractiveSettings> {
  const map: Record<string, string> = {
    isEnabled: 'is_enabled',
    accountTarget: 'account_target',
    roomTarget: 'room_target',
    messagesPerCard: 'messages_per_card',
    superCardDays: 'super_card_days',
    superCardMessages: 'super_card_messages',
    dailyReplyCap: 'daily_reply_cap',
    minSecondsBetweenMessages: 'min_seconds_between_messages',
    autoMessages: 'auto_messages',
    roomJoinMessages: 'room_join_messages',
    gamesEnabled: 'games_enabled',
  };
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const [key, column] of Object.entries(map)) {
    if (!(key in patch)) continue;
    const raw = patch[key];
    params.push(typeof raw === 'boolean' ? raw : Number(raw));
    sets.push(`${column} = $${params.length}`);
  }
  if (sets.length) {
    await q(`UPDATE interactive_settings SET ${sets.join(', ')}, updated_at = now() WHERE id = 1`, params);
  }
  settingsCache = null;
  return getInteractiveSettings(true);
}

// ---------------------------------------------------------------------------
// Deterministic generation
// ---------------------------------------------------------------------------

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MALE_NAMES = [
  'علي','حسين','مصطفى','كرار','أحمد','محمد','يوسف','عمر','حيدر','مهدي','سيف','زيد','مرتضى','عباس','باقر',
  'منتظر','أمير','سلام','رعد','نبيل','جاسم','قاسم','سعد','فارس','ثائر','مؤمل','أيمن','براء','تميم','جواد',
  'حارث','خالد','رسلان','سجاد','شهاب','صفاء','طه','عادل','غيث','فادي','قتيبة','كاظم','لؤي','مازن','نزار',
  'هيثم','وليد','ياسر','يعقوب','أنور','بشار','توفيق','جميل','حاتم','رشيد','زياد','سامي','شاكر','عصام','فؤاد',
  'كريم','محمود','نادر','همام','وصفي','أيوب','بلال','حذيفة','داوود','رامي','زيدان','سلمان','طلال','عبدالله','غانم',
];
const FEMALE_NAMES = [
  'زينب','فاطمة','مريم','نور','رنا','سارة','هدى','آية','تبارك','حوراء','دعاء','رقية','سجى','شهد','صفاء',
  'علياء','غدير','فرح','كوثر','لينا','ميس','نجلاء','هبة','وسام','يقين','أمل','بشرى','تسنيم','جنى','حنين',
  'خولة','دلال','رغد','زهراء','سلمى','شيماء','ضحى','عذراء','فاتن','قمر','ليلى','منى','نسرين','هند','وفاء',
  'ياسمين','أنوار','بتول','تحرير','ثريا','جواهر','حلا','خديجة','رهف','زهرة','سحر','شروق','عطاء','فرحانة','لجين',
  'ميادة','نجود','هيام','وئام','أروى','بسمة','تهاني','جمانة','حياة','ديمة','رهام','زينة','سلوى','شذى','غادة',
];
const FAMILY_NAMES = [
  'الجبوري','العبيدي','التميمي','الزبيدي','الدليمي','الخفاجي','السعدي','الموسوي','الحسني','الربيعي','العزاوي',
  'الشمري','البياتي','الكناني','الطائي','الأنباري','الكعبي','المنتظري','الحلي','البصري','الكاظمي','الناصري',
  'العمري','السبعاوي','الجنابي','الشويلي','الغزي','المياحي','اللامي','الفرطوسي','الشموسي','الخفاج','الهرمزي',
  'السلطاني','الجباوي','الركابي','الزيدي','الحسيني','الهاشمي','القرشي','الأعظمي','البيضاني','الطيب','الحداد',
  'النجار','الصائغ','الخياط','الحديدي','الذهبي','الجواهري','السراج','العطار','الوكيل','الخطيب','الشيخلي','الأمين',
];
const CITIES = ['بغداد','البصرة','الموصل','النجف','كربلاء','أربيل','السليمانية','كركوك','الحلة','الناصرية','الديوانية','السماوة','العمارة','الكوت','الرمادي','بعقوبة','دهوك','زاخو'];
const STYLES = ['friendly', 'funny', 'calm', 'energetic', 'poet', 'gamer'] as const;
const STYLE_LABELS: Record<string, string> = {
  friendly: 'ودود',
  funny: 'مرح',
  calm: 'هادئ',
  energetic: 'حيوي',
  poet: 'شاعري',
  gamer: 'لاعب',
};
const INTERESTS = [
  'الموسيقى','الألعاب','الشعر','السفر','الطبخ','الرياضة','القراءة','التصوير','السينما','التكنولوجيا',
  'القهوة','الأنمي','كرة القدم','الرسم','التصميم','الطبيعة','الحياة اليومية','الطيور','السيارات','الدراما',
];

export interface GeneratedAccount {
  code: string;
  name: string;
  gender: 'male' | 'female';
  age: number;
  city: string;
  style: string;
  personality: string;
  interests: string[];
  bio: string;
  seed: number;
  roomIndex: number;
}

export function generateAccount(index: number): GeneratedAccount {
  const rand = mulberry32(INTERACTIVE_SEED + index * 7919);
  const female = rand() > 0.5;
  const pool = female ? FEMALE_NAMES : MALE_NAMES;
  const first = pool[Math.floor(rand() * pool.length)];
  const family = FAMILY_NAMES[Math.floor(rand() * FAMILY_NAMES.length)];
  const style = STYLES[Math.floor(rand() * STYLES.length)];
  const city = CITIES[Math.floor(rand() * CITIES.length)];
  const interests: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    const pick = INTERESTS[Math.floor(rand() * INTERESTS.length)];
    if (!interests.includes(pick)) interests.push(pick);
  }
  const age = 19 + Math.floor(rand() * 22);
  const personality = STYLE_LABELS[style];
  const bio =
    style === 'poet'
      ? `أحب الكلام الجميل والهدوء. ${interests.join(' · ')}`
      : style === 'gamer'
        ? `دائماً في غرفة الألعاب. ${interests.join(' · ')}`
        : style === 'funny'
          ? `أضحك قبل ما أتكلم 😄 ${interests.join(' · ')}`
          : style === 'calm'
            ? `أسمع أكثر مما أتكلم. ${interests.join(' · ')}`
            : `من ${city}، أحب ${interests.join(' و')} وأحب التعرف على ناس جدد.`;
  return {
    code: `i${String(index + 1).padStart(5, '0')}`,
    name: `${first} ${family}`,
    gender: female ? 'female' : 'male',
    age,
    city,
    style,
    personality,
    interests,
    bio,
    seed: index,
    roomIndex: index,
  };
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

export const ROOM_TEMPLATES = [
  { slug: 'taaruf', name: 'تعارف وسوالف', description: 'غرفة التعارف الأولى: كلام خفيف وتعارف بين الأعضاء.', category: 'chat' },
  { slug: 'friends-world', name: 'عالم الأصدقاء', description: 'أصدقاء جدد ومواضيع يومية بعيدة عن السياسة.', category: 'chat' },
  { slug: 'iraq-chat', name: 'دردشة العراق', description: 'من بغداد للبصرة للموصل — لهجة عراقية وضحك.', category: 'chat' },
  { slug: 'gulf-chat', name: 'دردشة الخليج', description: 'أهل الخليج والعربية: قهوة وسوالف.', category: 'chat' },
  { slug: 'arabic-nights', name: 'سهرات عربية', description: 'سهرة كل ليلة: قصص، ضحك، ومسابقات.', category: 'night' },
  { slug: 'games-world', name: 'عالم الألعاب', description: 'لودو، أسئلة، وتحديات بين الأعضاء.', category: 'games' },
  { slug: 'music-room', name: 'غرفة الموسيقى', description: 'أغاني وموسيقى وطلبات، كل الأوقات.', category: 'music' },
  { slug: 'friends-session', name: 'جلسة الأصدقاء', description: 'جلسة هادئة لتبادل الأحاديث الطويلة.', category: 'chat' },
  { slug: 'students', name: 'غرفة الطلبة', description: 'دراسة، جامعات، ونصائح للطلبة.', category: 'chat' },
  { slug: 'sports', name: 'ملعب الأصدقاء', description: 'كرة قدم ورياضة ونتائج المباريات.', category: 'sports' },
  { slug: 'poets', name: 'مجلس الشعر', description: 'شعر شعبي وفصيح، وبيت من كل عضو.', category: 'culture' },
  { slug: 'family-talk', name: 'سوالف العائلة', description: 'أهل وأسرة وتربية ونصائح بيت.', category: 'chat' },
];

async function ensureRooms(target: number): Promise<void> {
  const wanted = Math.max(1, Math.min(ROOM_TEMPLATES.length, target));
  for (let i = 0; i < wanted; i += 1) {
    const room = ROOM_TEMPLATES[i];
    await q(
      `INSERT INTO interactive_rooms (slug, name, description, category, sort_order, cover_url)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (slug) DO NOTHING`,
      [room.slug, room.name, room.description, room.category, i, `/api/interactive/room-cover/${room.slug}.svg`]
    );
  }
}

export async function ensureInteractiveSeed(): Promise<void> {
  const settings = await getInteractiveSettings(true);
  await ensureRooms(settings.roomTarget);

  const [{ count }] = await q<{ count: string }>('SELECT count(*)::text AS count FROM interactive_accounts');
  const existing = Number(count);
  const target = Math.max(0, Math.min(20000, settings.accountTarget));
  if (existing >= target) {
    await refreshRoomCounts();
    return;
  }

  const rooms = await q<{ id: string }>('SELECT id FROM interactive_rooms ORDER BY sort_order, slug');
  if (!rooms.length) return;
  const CHUNK = 200;
  for (let start = existing; start < target; start += CHUNK) {
    const batch: GeneratedAccount[] = [];
    for (let i = start; i < Math.min(target, start + CHUNK); i += 1) batch.push(generateAccount(i));
    const values: string[] = [];
    const params: unknown[] = [];
    batch.forEach((acc, rowIndex) => {
      const base = rowIndex * 12;
      values.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12})`
      );
      params.push(
        acc.code,
        acc.name,
        acc.gender,
        acc.age,
        acc.city,
        acc.style,
        acc.personality,
        acc.interests,
        acc.bio,
        acc.seed,
        rooms[acc.roomIndex % rooms.length].id,
        acc.bio
      );
    });
    await q(
      `INSERT INTO interactive_accounts
         (code, name, gender, age, city, style, personality, interests, bio, avatar_seed, room_id, country)
       VALUES ${values.join(', ')}
       ON CONFLICT (code) DO NOTHING`,
      params
    );
    await q(
      `INSERT INTO interactive_profiles (account_id, bio, interests, traits, reply_style, greeting)
       SELECT a.id, a.bio, a.interests, ARRAY[a.personality], a.style,
              'أهلاً بيك، أنا ' || split_part(a.name, ' ', 1) || ' 👋'
         FROM interactive_accounts a
        WHERE a.code = ANY($1::text[])
       ON CONFLICT (account_id) DO NOTHING`,
      [batch.map((acc) => acc.code)]
    );
  }
  await refreshRoomCounts();
}

async function refreshRoomCounts(): Promise<void> {
  await q(
    `UPDATE interactive_rooms r
        SET members_count = (SELECT count(*) FROM interactive_accounts a WHERE a.room_id = r.id AND a.is_active)`
  );
}

// ---------------------------------------------------------------------------
// Cards & wallet
// ---------------------------------------------------------------------------

export async function ensureWallet(userId: string): Promise<void> {
  await q('INSERT INTO user_wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [userId]);
}

export interface CardRow {
  id: string;
  kind: 'normal' | 'task' | 'super';
  source: string;
  messages_total: number;
  messages_used: number;
  activated_at: string;
  expires_at: string | null;
  is_active: boolean;
  recharge_id: string | null;
}

function cardUsable(card: CardRow): boolean {
  if (!card.is_active) return false;
  if (card.messages_used >= card.messages_total) return false;
  if (card.expires_at && new Date(card.expires_at).getTime() < Date.now()) return false;
  return true;
}

export async function usableCards(userId: string): Promise<CardRow[]> {
  const rows = await q<CardRow>(
    `SELECT id, kind, source, messages_total, messages_used, activated_at, expires_at, is_active, recharge_id
       FROM messaging_cards
      WHERE user_id = $1 AND is_active = true
      ORDER BY CASE kind WHEN 'super' THEN 0 WHEN 'task' THEN 1 ELSE 2 END, activated_at ASC`,
    [userId]
  );
  return rows.filter(cardUsable);
}

export async function messagesBalance(userId: string): Promise<number> {
  const cards = await usableCards(userId);
  return cards.reduce((sum, card) => sum + (card.messages_total - card.messages_used), 0);
}

export async function grantCard(
  userId: string,
  kind: 'normal' | 'task' | 'super',
  source: string,
  messages?: number,
  days?: number
): Promise<CardRow> {
  const settings = await getInteractiveSettings();
  const total = Math.max(1, messages ?? (kind === 'super' ? settings.superCardMessages : settings.messagesPerCard));
  const expires = kind === 'super' ? new Date(Date.now() + (days ?? settings.superCardDays) * 86_400_000) : null;
  const row = await one<CardRow>(
    `INSERT INTO messaging_cards (user_id, kind, source, messages_total, expires_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, kind, source, messages_total, messages_used, activated_at, expires_at, is_active, recharge_id`,
    [userId, kind, source, total, expires]
  );
  if (!row) throw new HttpError(500, 'تعذّر إنشاء البطاقة', 'card_failed');
  await q(
    `INSERT INTO card_transactions (user_id, card_id, kind, messages, note)
     VALUES ($1, $2, 'grant', $3, $4)`,
    [userId, row.id, total, kind === 'super' ? 'بطاقة الشحن الفائقة' : 'بطاقة مراسلة']
  );
  await syncWalletCounters(userId);
  return row;
}

async function syncWalletCounters(userId: string): Promise<void> {
  const balance = await messagesBalance(userId);
  const counts = await one<{ normal: string; task: string; super: string; sent: string }>(
    `SELECT
       count(*) FILTER (WHERE kind = 'normal' AND is_active AND messages_used < messages_total)::text AS normal,
       count(*) FILTER (WHERE kind = 'task' AND is_active AND messages_used < messages_total)::text AS task,
       count(*) FILTER (WHERE kind = 'super' AND is_active AND messages_used < messages_total)::text AS super,
       (SELECT total_messages_sent FROM user_wallets WHERE user_id = $1)::text AS sent
     FROM messaging_cards WHERE user_id = $1`,
    [userId]
  );
  await q(
    `INSERT INTO user_wallets (user_id, messages_balance, cards_normal, cards_task, cards_super, updated_at)
     VALUES ($1, $2, $3, $4, $5, now())
     ON CONFLICT (user_id) DO UPDATE
       SET messages_balance = EXCLUDED.messages_balance,
           cards_normal = EXCLUDED.cards_normal,
           cards_task = EXCLUDED.cards_task,
           cards_super = EXCLUDED.cards_super,
           updated_at = now()`,
    [userId, balance, Number(counts?.normal ?? 0), Number(counts?.task ?? 0), Number(counts?.super ?? 0)]
  );
}

/** Activates the 7-day super card for every paid recharge that has none yet (idempotent). */
export async function ensureSuperCards(userId: string): Promise<number> {
  const settings = await getInteractiveSettings();
  const orders = await q<{ id: string; coins: number; amount: number; name: string | null; paid_at: string | null }>(
    `SELECT o.id, o.coins, o.amount, p.name, o.paid_at
       FROM payment_orders o
       LEFT JOIN recharge_packages p ON p.id = o.package_id
      WHERE o.user_id = $1 AND o.status = 'paid'
        AND NOT EXISTS (SELECT 1 FROM messaging_cards c WHERE c.recharge_id = o.id)
      ORDER BY o.created_at ASC`,
    [userId]
  );
  for (const order of orders) {
    const expires = new Date(Date.now() + settings.superCardDays * 86_400_000);
    const card = await one<{ id: string }>(
      `INSERT INTO messaging_cards (user_id, kind, source, messages_total, recharge_id, expires_at)
       VALUES ($1, 'super', 'recharge', $2, $3, $4)
       ON CONFLICT (recharge_id) WHERE recharge_id IS NOT NULL DO NOTHING
       RETURNING id`,
      [userId, settings.superCardMessages, order.id, expires]
    );
    if (!card) continue;
    await q(
      `INSERT INTO card_transactions (user_id, card_id, kind, messages, note)
       VALUES ($1, $2, 'grant', $3, 'تفعيل بطاقة الشحن الفائقة')`,
      [userId, card.id, settings.superCardMessages]
    );
    await q(
      `INSERT INTO recharge_history (user_id, order_id, package_name, coins, amount, super_card_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, now()))
       ON CONFLICT (user_id, order_id) DO UPDATE SET super_card_id = EXCLUDED.super_card_id`,
      [userId, order.id, order.name || 'شحن', order.coins, order.amount, card.id, order.paid_at]
    );
  }
  if (orders.length) await syncWalletCounters(userId);
  return orders.length;
}

/** Takes one message from the oldest usable card. Returns the card id. */
export async function spendCardMessage(userId: string): Promise<string> {
  const cards = await usableCards(userId);
  const card = cards[0];
  if (!card) throw new HttpError(402, 'لا يوجد رصيد رسائل — استخدم بطاقة أو أكمل مهمة', 'no_messages');
  const updated = await one<{ id: string }>(
    `UPDATE messaging_cards SET messages_used = messages_used + 1
      WHERE id = $1 AND messages_used < messages_total
      RETURNING id`,
    [card.id]
  );
  if (!updated) throw new HttpError(409, 'البطاقة انتهت، جرّب بطاقة أخرى', 'card_exhausted');
  await q(`INSERT INTO card_transactions (user_id, card_id, kind, messages, note) VALUES ($1, $2, 'use', 1, 'رسالة')`, [
    userId,
    card.id,
  ]);
  await q('UPDATE user_wallets SET total_messages_sent = total_messages_sent + 1, updated_at = now() WHERE user_id = $1', [
    userId,
  ]);
  await syncWalletCounters(userId);
  return card.id;
}

/** One welcome line from a virtual member, once per account (never charged). */
export async function ensureWelcomeMessage(userId: string): Promise<void> {
  const settings = await getInteractiveSettings();
  if (!settings.isEnabled || !settings.autoMessages) return;
  const existing = await one('SELECT 1 AS ok FROM interactive_messages WHERE user_id = $1 LIMIT 1', [userId]);
  if (existing) return;
  const account = await one<{ id: string; name: string }>(
    'SELECT id, name FROM interactive_accounts WHERE is_active AND NOT is_banned ORDER BY random() LIMIT 1'
  );
  if (!account) return;
  await q(
    `INSERT INTO interactive_messages (user_id, account_id, sender, body, intent)
     VALUES ($1, $2, 'account', $3, 'welcome')`,
    [
      userId,
      account.id,
      `أهلاً بيك في عالم يلا فون التفاعلي 🌟 أنا ${account.name.split(' ')[0]}، مرّ على غرفة «تعارف وسوالف» وابدأ مهمتك الأولى.`,
    ]
  );
}

export async function walletSummary(userId: string) {
  await ensureWallet(userId);
  await ensureSuperCards(userId);
  await syncWalletCounters(userId);
  const wallet = await one<{
    messages_balance: number;
    cards_normal: number;
    cards_task: number;
    cards_super: number;
    total_messages_sent: string;
  }>('SELECT messages_balance, cards_normal, cards_task, cards_super, total_messages_sent FROM user_wallets WHERE user_id = $1', [
    userId,
  ]);
  const cards = await q<CardRow>(
    `SELECT id, kind, source, messages_total, messages_used, activated_at, expires_at, is_active, recharge_id
       FROM messaging_cards WHERE user_id = $1 ORDER BY activated_at DESC LIMIT 60`,
    [userId]
  );
  const transactions = await q<{ id: string; kind: string; messages: number; note: string; created_at: string }>(
    'SELECT id, kind, messages, note, created_at FROM card_transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50',
    [userId]
  );
  const recharges = await q<{
    id: string;
    package_name: string;
    coins: number;
    amount: string;
    status: string;
    created_at: string;
    super_card_id: string | null;
  }>(
    `SELECT id, package_name, coins, amount, status, created_at, super_card_id
       FROM recharge_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
    [userId]
  );
  const superCard = cards.find((card) => card.kind === 'super' && cardUsable(card)) || null;
  return {
    balance: Number(wallet?.messages_balance ?? 0),
    cards: {
      normal: Number(wallet?.cards_normal ?? 0),
      task: Number(wallet?.cards_task ?? 0),
      super: Number(wallet?.cards_super ?? 0),
    },
    sent: Number(wallet?.total_messages_sent ?? 0),
    cardsList: cards.map((card) => ({
      id: card.id,
      kind: card.kind,
      source: card.source,
      total: card.messages_total,
      used: card.messages_used,
      remaining: Math.max(0, card.messages_total - card.messages_used),
      activatedAt: card.activated_at,
      expiresAt: card.expires_at,
      usable: cardUsable(card),
    })),
    superCard: superCard
      ? { activatedAt: superCard.activated_at, expiresAt: superCard.expires_at, remaining: superCard.messages_total - superCard.messages_used }
      : null,
    transactions,
    recharges,
  };
}

// ---------------------------------------------------------------------------
// Tasks (مهام المستخدم الجديد)
// ---------------------------------------------------------------------------

export const TASK_DEFS = [
  { key: 'create_account', title: 'إنشاء حساب', messages: 10 },
  { key: 'complete_profile', title: 'إكمال الملف الشخصي', messages: 10 },
  { key: 'add_avatar', title: 'إضافة صورة شخصية', messages: 10 },
  { key: 'first_room', title: 'دخول أول غرفة', messages: 10 },
  { key: 'first_message', title: 'المشاركة في محادثة', messages: 10 },
  { key: 'try_game', title: 'تجربة لعبة', messages: 10 },
  { key: 'add_friend', title: 'إضافة صديق', messages: 10 },
  { key: 'first_activity', title: 'إكمال أول نشاط', messages: 10 },
];

export async function ensureUserTasks(userId: string): Promise<void> {
  for (const task of TASK_DEFS) {
    await q(
      `INSERT INTO user_tasks (user_id, task_key, title, reward_messages)
       VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, task_key) DO NOTHING`,
      [userId, task.key, task.title, task.messages]
    );
  }
}

async function taskSatisfied(userId: string, key: string): Promise<boolean> {
  switch (key) {
    case 'create_account':
      return true;
    case 'complete_profile': {
      const row = await one<{ ok: boolean }>(
        `SELECT (coalesce(bio, '') <> '' AND coalesce(display_name, '') <> '' AND gender IS NOT NULL) AS ok
           FROM users WHERE id = $1`,
        [userId]
      );
      return Boolean(row?.ok);
    }
    case 'add_avatar': {
      const row = await one<{ ok: boolean }>(
        "SELECT coalesce(avatar_url, '') <> '' AS ok FROM users WHERE id = $1",
        [userId]
      );
      return Boolean(row?.ok);
    }
    case 'first_room': {
      const row = await one<{ ok: boolean }>('SELECT EXISTS (SELECT 1 FROM room_members WHERE user_id = $1) AS ok', [
        userId,
      ]);
      return Boolean(row?.ok);
    }
    case 'first_message': {
      const row = await one<{ ok: boolean }>(
        'SELECT EXISTS (SELECT 1 FROM messages WHERE sender_id = $1) AS ok',
        [userId]
      );
      return Boolean(row?.ok);
    }
    case 'try_game': {
      const row = await one<{ ok: boolean }>(
        `SELECT (EXISTS (SELECT 1 FROM ludo_players WHERE user_id = $1)
             OR EXISTS (SELECT 1 FROM bet_rounds WHERE user_id = $1)
             OR EXISTS (SELECT 1 FROM interactive_game_sessions WHERE user_id = $1 AND status = 'answered')) AS ok`,
        [userId]
      );
      return Boolean(row?.ok);
    }
    case 'add_friend': {
      const row = await one<{ ok: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM friendships
            WHERE status = 'accepted' AND (requester_id = $1 OR addressee_id = $1)) AS ok`,
        [userId]
      );
      return Boolean(row?.ok);
    }
    case 'first_activity': {
      const row = await one<{ ok: boolean }>(
        'SELECT EXISTS (SELECT 1 FROM interactive_messages WHERE user_id = $1 AND sender = $2) AS ok',
        [userId, 'user']
      );
      return Boolean(row?.ok);
    }
    default:
      return false;
  }
}

export async function listTasks(userId: string) {
  await ensureUserTasks(userId);
  const rows = await q<{ task_key: string; title: string; reward_messages: number; status: string; completed_at: string | null }>(
    'SELECT task_key, title, reward_messages, status, completed_at FROM user_tasks WHERE user_id = $1 ORDER BY created_at ASC',
    [userId]
  );
  const ready = await Promise.all(rows.map((row) => (row.status === 'done' ? false : taskSatisfied(userId, row.task_key))));
  return rows.map((row, index) => ({
    key: row.task_key,
    title: row.title,
    reward: row.reward_messages,
    done: row.status === 'done',
    ready: ready[index],
    completedAt: row.completed_at,
  }));
}

export async function completeTask(userId: string, key: string) {
  await ensureUserTasks(userId);
  const task = await one<{ task_key: string; title: string; reward_messages: number; status: string }>(
    'SELECT task_key, title, reward_messages, status FROM user_tasks WHERE user_id = $1 AND task_key = $2',
    [userId, key]
  );
  if (!task) throw new HttpError(404, 'مهمة غير موجودة', 'task_not_found');
  if (task.status === 'done') throw new HttpError(409, 'المهمة مكتملة مسبقاً', 'task_done');
  if (!(await taskSatisfied(userId, key))) throw new HttpError(400, 'لم تُنجز المهمة بعد', 'task_not_ready');

  return tx(async (client) => {
    const updated = await client.query(
      `UPDATE user_tasks SET status = 'done', completed_at = now()
        WHERE user_id = $1 AND task_key = $2 AND status = 'pending' RETURNING task_key`,
      [userId, key]
    );
    if (!updated.rowCount) throw new HttpError(409, 'المهمة مكتملة مسبقاً', 'task_done');
    const card = await client.query(
      `INSERT INTO messaging_cards (user_id, kind, source, messages_total)
       VALUES ($1, 'task', $2, $3)
       RETURNING id`,
      [userId, `task:${key}`, task.reward_messages]
    );
    await client.query(
      `INSERT INTO card_transactions (user_id, card_id, kind, messages, note)
       VALUES ($1, $2, 'grant', $3, $4)`,
      [userId, card.rows[0].id, task.reward_messages, `مكافأة مهمة: ${task.title}`]
    );
    await client.query(
      `INSERT INTO user_task_rewards (user_id, task_key, card_id, messages)
       VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, task_key) DO NOTHING`,
      [userId, key, card.rows[0].id, task.reward_messages]
    );
    return { key, title: task.title, messages: task.reward_messages, cardId: card.rows[0].id as string };
  }).then(async (result) => {
    await syncWalletCounters(userId);
    return result;
  });
}

// ---------------------------------------------------------------------------
// Reply engine (context-aware, style-based, never repeated back-to-back)
// ---------------------------------------------------------------------------

interface Intent {
  key: string;
  test: RegExp;
  replies: string[];
}

const INTENTS: Intent[] = [
  {
    key: 'greeting',
    test: /(سلام|هلا|مرحبا|أهلا|اهلا|هلو|صباح|مساء)/,
    replies: ['هلا بيك 🌸 شلونك؟', 'أهلاً وسهلاً، نورت ✨', 'هلا وغلا، شخبارك اليوم؟', 'مرحبتين، شنو أخبارك؟'],
  },
  {
    key: 'how_are_you',
    test: /(شلونك|كيفك|كيف حالك|شخبارك|اخبارك|أخبارك)/,
    replies: ['بخير الحمد لله، وأنت؟', 'تمام وياك 🙂 شنو أخبار يومك؟', 'كلشي زين، شكراً لسؤالك 🌷', 'بخير، بس مشتاق أسمع أخبارك.'],
  },
  {
    key: 'name',
    test: /(اسمك|شنو اسمك|منو انت|من أنت|منوين)/,
    replies: ['أنا {first}، من {city} 🌿', 'اسمي {first}، تشرفنا 🙌', '{first} من {city}، وأنت منوين؟'],
  },
  {
    key: 'interests',
    test: /(تحب|شنو تحب|هواياتك|اهتماماتك|مواضيعك)/,
    replies: ['أحب {interest}، وأنت شنو تحب؟', 'من اهتماماتي {interest} و{interest2}.', '{interest} أقرب شي لقلبي، تشاركني؟'],
  },
  {
    key: 'music',
    test: /(موسيقى|اغنية|أغنية|طرب|غنية)/,
    replies: ['أسمع كل شي، بس الطرب الأصيل يريحني 🎵', 'عندي قائمة أغاني للهدوء، تبي أشاركها؟', 'الموسيقى تنظّم يومي، شنو تسمع هالأيام؟'],
  },
  {
    key: 'games',
    test: /(لعبة|ألعاب|لودو|تحدي|مسابقة)/,
    replies: ['أنا جاهز لأي تحدي 🎲 تعال غرفة الألعاب.', 'اللودو لعبتي المفضلة، تلعب؟', 'نلعب جولة أسئلة؟ أظن راح تفوز.'],
  },
  {
    key: 'joke',
    test: /(نكتة|ضحكني|شي يضحك|فرفش)/,
    replies: ['مرة واحد دخل غرفة يلا فون… طلع منها وهو يعرف عشرة أشخاص 😄', 'ما عندي نكتة، بس عندي ضحكة تكفي الجلسة 😂', 'الضحك بلا سبب أحلى شي، جربها اليوم.'],
  },
  {
    key: 'thanks',
    test: /(شكرا|شكراً|مشكور|تسلم|ممنون)/,
    replies: ['العفو، هذا واجبي 🌷', 'تسلم أنت، أي وقت.', 'لا شكر على واجب 🙏'],
  },
  {
    key: 'bye',
    test: /(مع السلامة|باي|الى اللقاء|إلى اللقاء|تصبح على خير)/,
    replies: ['مع السلامة، بانتظارك 🌙', 'تسعدني العودة، خلي بالك على نفسك.', 'باي، أشوفك قريب.'],
  },
  {
    key: 'age',
    test: /(عمرك|كم عمرك|شكد عمرك)/,
    replies: ['عمري {age}، وروحي أصغر 😌', '{age} سنة، بس أسئلة عمري ما تخلص 😄', '{age}، وأنت؟'],
  },
  {
    key: 'room',
    test: /(غرفة|غرف|دردشة جماعية)/,
    replies: ['تعال غرفة «{room}»، الجلسة حلوة هناك.', 'أنا في «{room}» أغلب الوقت، مرّ عليّ.', 'الغرف مفتوحة، اختر وحدة وابدأ.'],
  },
];

const STYLE_SUFFIX: Record<string, string[]> = {
  friendly: ['', ' 🌿', ' 🙂'],
  funny: [' 😄', ' 😂', ''],
  calm: ['', ' …', ' 🌙'],
  energetic: [' 🔥', ' ✨', '!'],
  poet: ['', ' 🌸', ' …'],
  gamer: [' 🎮', '', ' 💪'],
};

export interface ReplyContext {
  name: string;
  style: string;
  city: string;
  age: number;
  interests: string[];
  roomName: string;
  seed: number;
}

export function replyFor(context: ReplyContext, text: string): { body: string; intent: string } {
  const normalized = text.replace(/[\u064B-\u065F\u0670]/g, '').toLowerCase();
  const intent = INTENTS.find((item) => item.test.test(normalized)) || null;
  const first = context.name.split(' ')[0];
  const interest = context.interests[0] || 'الموسيقى';
  const interest2 = context.interests[1] || 'السفر';
  const pick = (list: string[], salt: number) => list[(context.seed + salt) % list.length];
  const salt = text.length + Math.floor(Date.now() / 60_000);
  const base = intent
    ? pick(intent.replies, salt)
    : pick(
        [
          'كلامك يفتح موضوع جديد، كمل 🙂',
          'أوافقك، وشنو رأيك بهالشي؟',
          'حلو اللي قلته، خبرني أكثر.',
          'أنا أسمعك، كمل منين وقفت.',
          'صدقت، هالموضوع يهمني.',
        ],
        salt
      );
  const body = base
    .replace(/\{first\}/g, first)
    .replace(/\{city\}/g, context.city)
    .replace(/\{age\}/g, String(context.age))
    .replace(/\{interest2\}/g, interest2)
    .replace(/\{interest\}/g, interest)
    .replace(/\{room\}/g, context.roomName);
  const suffix = pick(STYLE_SUFFIX[context.style] || [''], salt + 3);
  return { body: `${body}${suffix}`.trim(), intent: intent?.key || 'general' };
}

// ---------------------------------------------------------------------------
// Interactive games
// ---------------------------------------------------------------------------

const QUESTIONS = [
  { q: 'ما هي عاصمة العراق؟', options: ['بغداد', 'البصرة', 'أربيل', 'الموصل'], correct: 0 },
  { q: 'كم عدد أيام الأسبوع؟', options: ['5', '6', '7', '8'], correct: 2 },
  { q: 'أي نهر يمر ببغداد؟', options: ['النيل', 'دجلة', 'الفرات', 'الأردن'], correct: 1 },
  { q: 'ما هو أكبر كوكب في المجموعة الشمسية؟', options: ['زحل', 'المريخ', 'المشتري', 'عطارد'], correct: 2 },
  { q: 'كم عدد لاعبي فريق كرة القدم داخل الملعب؟', options: ['9', '10', '11', '12'], correct: 2 },
  { q: 'ما هو الشهر الأول في السنة الميلادية؟', options: ['كانون الثاني', 'آذار', 'أيار', 'تشرين الأول'], correct: 0 },
  { q: 'أي مدينة تُعرف بالمدينة الوردية؟', options: ['بغداد', 'البتراء', 'دمشق', 'القاهرة'], correct: 1 },
  { q: 'ما هي عملة العراق؟', options: ['الريال', 'الدينار', 'الدرهم', 'الليرة'], correct: 1 },
  { q: 'كم عدد ألوان قوس قزح؟', options: ['5', '6', '7', '9'], correct: 2 },
  { q: 'من كتب قصيدة «أنشودة المطر»؟', options: ['الجواهري', 'بدر شاكر السياب', 'نازك الملائكة', 'أحمد مطر'], correct: 1 },
];

export async function ensureGames(): Promise<void> {
  const defs = [
    { key: 'quiz', name: 'لعبة الأسئلة', kind: 'quiz', description: 'أسئلة سريعة مع أعضاء افتراضيين يتنافسون معك.', players: 5 },
    { key: 'challenge', name: 'لعبة التحديات', kind: 'challenge', description: 'تحدي سريع ضد أحد الأعضاء الافتراضيين.', players: 2 },
    { key: 'lucky', name: 'لعبة الحظ المجانية', kind: 'lucky', description: 'جولة حظ بلا رصيد، والنتيجة من السيرفر.', players: 4 },
    { key: 'trivia', name: 'مسابقات المعلومات', kind: 'trivia', description: 'معلومات عامة، أول إجابة صحيحة تفوز.', players: 6 },
    { key: 'group', name: 'ألعاب جماعية', kind: 'group', description: 'جلسة جماعية مع مجموعة من الأعضاء.', players: 8 },
    { key: 'room-challenge', name: 'تحديات الغرف', kind: 'room', description: 'تحدي بين أعضاء الغرفة التفاعلية.', players: 6 },
  ];
  for (let i = 0; i < defs.length; i += 1) {
    const game = defs[i];
    await q(
      `INSERT INTO interactive_games (key, name, description, kind, players, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (key) DO NOTHING`,
      [game.key, game.name, game.description, game.kind, game.players, i]
    );
  }
}

export async function startGameSession(userId: string, gameKey: string) {
  const settings = await getInteractiveSettings();
  if (!settings.isEnabled || !settings.gamesEnabled) throw new HttpError(403, 'الألعاب التفاعلية متوقفة حالياً', 'interactive_off');
  const game = await one<{ id: string; name: string; players: number; is_enabled: boolean }>(
    'SELECT id, name, players, is_enabled FROM interactive_games WHERE key = $1',
    [gameKey]
  );
  if (!game) throw new HttpError(404, 'لعبة غير موجودة', 'game_not_found');
  if (!game.is_enabled) throw new HttpError(403, 'هذه اللعبة متوقفة', 'game_off');

  const accounts = await q<{ id: string; name: string; code: string; style: string }>(
    `SELECT id, name, code, style FROM interactive_accounts
      WHERE is_active AND NOT is_banned ORDER BY random() LIMIT $1`,
    [Math.max(1, game.players - 1)]
  );
  const question = QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)];
  const order = question.options.map((option, index) => ({ option, index }));
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const options = order.map((item) => item.option);
  const correctIndex = order.findIndex((item) => item.index === question.correct);

  const session = await one<{ id: string }>(
    `INSERT INTO interactive_game_sessions (game_id, user_id, question, options, correct_index, participants)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb) RETURNING id`,
    [
      game.id,
      userId,
      question.q,
      JSON.stringify(options),
      correctIndex,
      JSON.stringify(accounts.map((account) => ({ id: account.id, name: account.name, style: account.style }))),
    ]
  );
  if (!session) throw new HttpError(500, 'تعذّر بدء الجولة', 'session_failed');
  return {
    sessionId: session.id,
    game: game.name,
    question: question.q,
    options,
    participants: accounts.map((account) => ({ id: account.id, name: account.name })),
  };
}

export async function answerGameSession(userId: string, sessionId: string, userIndex: number) {
  const session = await one<{
    id: string;
    question: string;
    options: string[];
    correct_index: number;
    participants: { id: string; name: string; style: string }[];
    status: string;
  }>(
    `SELECT id, question, options, correct_index, participants, status
       FROM interactive_game_sessions WHERE id = $1 AND user_id = $2`,
    [sessionId, userId]
  );
  if (!session) throw new HttpError(404, 'جلسة غير موجودة', 'session_not_found');
  if (session.status !== 'open') throw new HttpError(409, 'الجلسة انتهت', 'session_closed');

  const correct = session.correct_index;
  const userRight = userIndex === correct;
  // Each persona answers by its own deterministic bias; a gamer/funny persona is
  // not always right, so the round is a real competition, not a scripted win.
  const scores = (session.participants || []).map((participant, index) => {
    const bias = participant.style === 'gamer' ? 0.62 : participant.style === 'calm' ? 0.55 : 0.45;
    const right = ((participant.id.charCodeAt(0) + index * 7) % 100) / 100 < bias;
    const answer = right ? correct : (correct + 1 + (index % (session.options.length - 1))) % session.options.length;
    return { id: participant.id, name: participant.name, answer, right };
  });
  const correctCount = scores.filter((score) => score.right).length + (userRight ? 1 : 0);

  await q(
    `UPDATE interactive_game_sessions
        SET user_index = $3, scores = $4::jsonb, status = 'answered', answered_at = now()
      WHERE id = $1 AND user_id = $2`,
    [sessionId, userId, userIndex, JSON.stringify(scores)]
  );
  await q(
    `UPDATE interactive_accounts SET messages_sent = messages_sent + 1, last_active_at = now()
      WHERE id = ANY($1::uuid[])`,
    [scores.map((score) => score.id)]
  );
  return {
    correctIndex: correct,
    userRight,
    scores,
    correctCount,
    message: userRight ? 'إجابة صحيحة! 🎉' : 'إجابة خاطئة، جرّب الجولة القادمة.',
  };
}

// ---------------------------------------------------------------------------
// Avatars & covers (deterministic SVG, no external service)
// ---------------------------------------------------------------------------

const AVATAR_PALETTES = [
  ['#0ea5e9', '#1e3a8a'],
  ['#f59e0b', '#7c2d12'],
  ['#22d3ee', '#0f766e'],
  ['#a855f7', '#4c1d95'],
  ['#f43f5e', '#881337'],
  ['#10b981', '#064e3b'],
  ['#eab308', '#713f12'],
  ['#60a5fa', '#1e40af'],
];

export function avatarSvg(name: string, seed: number): string {
  const palette = AVATAR_PALETTES[Math.abs(seed) % AVATAR_PALETTES.length];
  const letter = (name || '؟').trim().charAt(0);
  const angle = (Math.abs(seed) * 37) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
  <defs>
    <linearGradient id="g" gradientTransform="rotate(${angle} .5 .5)">
      <stop offset="0%" stop-color="${palette[0]}"/><stop offset="100%" stop-color="${palette[1]}"/>
    </linearGradient>
  </defs>
  <rect width="240" height="240" rx="48" fill="url(#g)"/>
  <circle cx="120" cy="120" r="86" fill="rgba(255,255,255,0.10)"/>
  <text x="120" y="120" fill="#ffffff" font-family="system-ui,Segoe UI,sans-serif" font-size="104" font-weight="700"
        text-anchor="middle" dominant-baseline="central">${letter}</text>
</svg>`;
}

export function roomCoverSvg(title: string, seed: number): string {
  const palette = AVATAR_PALETTES[Math.abs(seed) % AVATAR_PALETTES.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <defs><linearGradient id="c" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="${palette[1]}"/><stop offset="100%" stop-color="${palette[0]}"/>
  </linearGradient></defs>
  <rect width="640" height="360" fill="url(#c)"/>
  <circle cx="520" cy="80" r="120" fill="rgba(255,255,255,0.08)"/>
  <circle cx="120" cy="300" r="150" fill="rgba(255,255,255,0.06)"/>
  <text x="320" y="190" fill="#fff" font-family="system-ui,Segoe UI,sans-serif" font-size="34" font-weight="700"
        text-anchor="middle">${title}</text>
</svg>`;
}
