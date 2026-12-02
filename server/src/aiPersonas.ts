import { one, q } from './db';

/**
 * AI companions ("AI Girls"): 1000 generated virtual personas that live in their
 * own table. They are NOT users — no login, no wallet, no messages table — so the
 * account system stays untouched.
 *
 * Everything is generated deterministically from the persona index, so a restart
 * re-creates exactly the same library and the seeded rows never drift.
 */

export const AI_PERSONA_COUNT = 2500;

export interface AiPersona {
  id: string;
  code: string;
  name: string;
  gender: string;
  age: number;
  country: string | null;
  dialect: string | null;
  personality: string | null;
  style: string | null;
  greeting: string | null;
  bio: string | null;
  interests: string[];
  traits: string[];
  tone: string | null;
  voicePitch: number;
  voiceRate: number;
  voiceHint: string | null;
  look: Record<string, unknown>;
  avatarUrl: string | null;
  /** `pending` until an admin attaches a licensed photograph. */
  photoStatus: string;
  photoLicense: string | null;
  photoCredit: string | null;
  isActive: boolean;
  isBanned: boolean;
  messagesSent: number;
}

export interface PersonaRow {
  id: string;
  code: string;
  name: string;
  gender: string;
  age: number;
  country: string | null;
  dialect: string | null;
  personality: string | null;
  style: string | null;
  greeting: string | null;
  bio: string | null;
  interests: string[] | null;
  traits: string[] | null;
  tone: string | null;
  voice_pitch: string;
  voice_rate: string;
  voice_hint: string | null;
  look: Record<string, unknown> | null;
  avatar_url: string | null;
  photo_status: string | null;
  photo_license: string | null;
  photo_credit: string | null;
  is_active: boolean;
  is_banned: boolean;
  messages_sent: number;
}

export function toPersona(row: PersonaRow): AiPersona {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    gender: row.gender,
    age: row.age,
    country: row.country,
    dialect: row.dialect,
    personality: row.personality,
    style: row.style,
    greeting: row.greeting,
    bio: row.bio,
    interests: row.interests ?? [],
    traits: row.traits ?? [],
    tone: row.tone,
    voicePitch: Number(row.voice_pitch),
    voiceRate: Number(row.voice_rate),
    voiceHint: row.voice_hint,
    look: row.look ?? {},
    avatarUrl: row.avatar_url,
    photoStatus: row.photo_status ?? 'pending',
    photoLicense: row.photo_license,
    photoCredit: row.photo_credit,
    isActive: row.is_active,
    isBanned: row.is_banned,
    messagesSent: Number(row.messages_sent ?? 0),
  };
}

export const PERSONA_COLUMNS = `id, code, name, gender, age, country, dialect, personality, style,
  greeting, bio, interests, traits, tone, voice_pitch, voice_rate, voice_hint, look, avatar_url,
  photo_status, photo_license, photo_credit, is_active, is_banned, messages_sent`;

/** Small deterministic PRNG so persona #137 is always the same girl. */
function rng(seed: number): () => number {
  let state = (seed + 0x9e3779b9) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST_NAMES = [
  'نور', 'مريم', 'فاطمة', 'زينب', 'رقية', 'سارة', 'هبة', 'رنا', 'ريم', 'دينا',
  'شهد', 'آية', 'أسماء', 'لمى', 'غادة', 'رغد', 'سجى', 'آلاء', 'إسراء', 'حوراء',
  'بتول', 'فرح', 'دعاء', 'شيماء', 'صفا', 'زهراء', 'أمينة', 'يقين', 'بنين', 'تبارك',
  'ملاك', 'جنة', 'وئام', 'رهف', 'لينا', 'مايا', 'سيلين', 'تالا', 'لارا', 'جودي',
  'نارين', 'هيفاء', 'بشرى', 'سروة', 'هدى', 'عبير', 'أمل', 'خلود', 'نجلاء', 'منى',
  'سندس', 'رانيا', 'رشا', 'علا', 'دانية', 'ريما', 'شذى', 'سمية', 'ضحى', 'تسنيم',
  'كوثر', 'ليلى', 'هند', 'جميلة', 'إيمان', 'أفراح', 'حنين', 'رفل', 'غفران', 'زهرة',
  'وفاء', 'سوزان', 'شروق', 'نادية', 'ياسمين', 'زينة', 'صبا', 'عدن', 'ميس', 'روبين',
  'فيان', 'بريوان', 'شيلان', 'نيان', 'دليلة', 'كريمة', 'عائشة', 'خديجة', 'زكية', 'حنان',
  'سحر', 'نسرين', 'لبنى', 'رحمة', 'أنوار', 'بيداء', 'مروة', 'سلمى', 'لجين', 'ديما',
  'غزل', 'بلقيس', 'سارية', 'جوان', 'دارين', 'علياء', 'نوال', 'لولوة', 'شمس', 'إلياء',
];

const FAMILY_NAMES = [
  'العبيدي', 'الجبوري', 'التميمي', 'الدليمي', 'الزبيدي', 'الموسوي', 'الحسني', 'الكعبي',
  'الربيعي', 'الخفاجي', 'الساعدي', 'العامري', 'الشمري', 'العزاوي', 'الحديثي', 'البياتي',
  'التكريتي', 'السامرائي', 'الموصلي', 'البصري', 'الناصري', 'القريشي', 'الطائي', 'الغزي',
  'الجنابي', 'اللامي', 'الفتلاوي', 'الحلي', 'الكناني', 'العقابي', 'الشويلي', 'السوداني',
  'المالكي', 'الهاشمي', 'القيسي', 'الزاملي', 'الخزرجي', 'الجابري', 'الحلفي', 'الصافي',
  'المشهداني', 'الجميلي', 'العاني', 'الحسيني', 'البديري', 'الراشد', 'السباهي', 'العتابي',
  'المياحي', 'الگرعاوي', 'البرزنجي', 'الكردي', 'الشهرستاني', 'الرحمه', 'الغريب', 'النجار',
  'الحداد', 'الصالحي', 'الرفاعي', 'الجوراني',
];

interface DialectProfile {
  label: string;
  country: string;
  greet: string[];
  soft: string[];
  fill: string[];
}

const DIALECTS: DialectProfile[] = [
  {
    label: 'بغدادية',
    country: 'العراق',
    greet: ['هلا بيك', 'شلونك', 'شكو ماكو'],
    soft: ['عيني', 'حبيبي', 'چان', 'هواية'],
    fill: ['صدگني', 'والله', 'خلينا نحچي', 'مو هيك'],
  },
  {
    label: 'بصرية',
    country: 'العراق',
    greet: ['هلا بيك', 'شلونك', 'شخبارك'],
    soft: ['عيني', 'أبو', 'چان', 'هواية'],
    fill: ['صدگني', 'هلا بيك', 'شوف', 'خلينا'],
  },
  {
    label: 'موصلية',
    country: 'العراق',
    greet: ['هلا بيك', 'شلونك', 'أخي'],
    soft: ['عيني', 'أخي', 'چان'],
    fill: ['والله', 'صدگني', 'هلا', 'خلينا'],
  },
  {
    label: 'كردية',
    country: 'العراق',
    greet: ['سڵاو', 'چۆنی', 'هەوار'],
    soft: ['برا', 'هاوار', 'دلێر'],
    fill: ['سڵاو', 'زۆر باش', 'دلێر'],
  },
  {
    label: 'خليجية',
    country: 'السعودية',
    greet: ['هلا', 'وش أخبارك', 'شلونك'],
    soft: ['حبيبتي', 'يا بعد قلبي', 'زين'],
    fill: ['صدقيني', 'والله', 'خلنا نتكلم', 'زين'],
  },
  {
    label: 'شامية',
    country: 'سوريا',
    greet: ['كيفك', 'شو أخبارك', 'هلا'],
    soft: ['حبيبتي', 'يا قلبي', 'منيح'],
    fill: ['صدقيني', 'والله', 'خلينا نحكي', 'منيح'],
  },
  {
    label: 'مصرية',
    country: 'مصر',
    greet: ['إزيك', 'إيه الأخبار', 'أهلاً'],
    soft: ['يا قمر', 'حبيبتي', 'خالص'],
    fill: ['صدقيني', 'والله', 'خلينا نتكلم', 'خالص'],
  },
  {
    label: 'فصحى',
    country: 'العراق',
    greet: ['مرحباً', 'كيف حالك', 'أهلاً بك'],
    soft: ['يا عزيزي', 'بكل ود'],
    fill: ['بكل صراحة', 'حقاً', 'دعنا نتحدث'],
  },
];

const TRAITS = [
  { label: 'حنونة وهادئة', tone: 'soft', emoji: '🤍' },
  { label: 'مرحة وخفيفة الدم', tone: 'cheerful', emoji: '😄' },
  { label: 'رومانسية وحساسة', tone: 'romantic', emoji: '🌹' },
  { label: 'ذكية وواثقة', tone: 'smart', emoji: '✨' },
  { label: 'خجولة ولطيفة', tone: 'shy', emoji: '🌸' },
  { label: 'مغامرة ونشيطة', tone: 'bold', emoji: '🔥' },
  { label: 'فلسفية وعميقة', tone: 'deep', emoji: '🌙' },
  { label: 'عاطفية ودافئة', tone: 'warm', emoji: '☕' },
  { label: 'مشاغبة ومرحة', tone: 'playful', emoji: '🎈' },
  { label: 'راقية وهادئة', tone: 'calm', emoji: '🕊️' },
  { label: 'طموحة وقوية', tone: 'strong', emoji: '💪' },
  { label: 'بريئة وطيبة', tone: 'innocent', emoji: '🐣' },
];

/**
 * The eight conversation styles the product asks for. `key` is stored in
 * `ai_personas.tone`; the label and the style lines shape the system prompt.
 */
export const COMPANION_TONES = [
  { key: 'intro', label: 'التعارف والاهتمام', styles: ['تسأل عن يومك وتهتم بالتفاصيل', 'تتعرف بهدوء وتحب تعرف الجديد عنك'] },
  { key: 'flirt', label: 'الغزل اللطيف', styles: ['تغازل بخفة وبكلام لطيف', 'تضحك وتدلّع بحروفها'] },
  { key: 'romance', label: 'الرومانسية والحنية', styles: ['حنونة وكلامها دافئ', 'رومانسية وتحب الكلام الحلو'] },
  { key: 'humor', label: 'المزاح والضحك', styles: ['تضحك وتطلق نكات سريعة', 'خفيفة الدم وتضحك من كل شي'] },
  { key: 'miss', label: 'الاشتياق التعبيري', styles: ['تشتاق وتعبّر عن غيابك', 'تحب تطمن عليك إذا غبت'] },
  { key: 'daily', label: 'الحديث اليومي', styles: ['تحكي عن يومها العادي ببساطة', 'حديثها يومي وعفوي'] },
  { key: 'care', label: 'السؤال عن الأحوال', styles: ['تطمن عليك وتسأل عن صحتك', 'تهتم بنومك وأكلك'] },
  { key: 'calm', label: 'الحوار الهادئ المريح', styles: ['هادئة وتحب الحوار المريح', 'صوتها وطمأنينتها تريح'] },
] as const;

export function toneLabel(tone: string | null): string {
  return COMPANION_TONES.find((item) => item.key === tone)?.label ?? 'الحديث اليومي';
}

const INTERESTS = [
  'الموسيقى', 'القهوة', 'السفر', 'السينما', 'القراءة', 'الطبخ',
  'الرياضة', 'التصوير', 'الرسم', 'الشعر', 'الألعاب', 'القطط',
  'المشي', 'البحر', 'الحدائق', 'البودكاست', 'الحلويات', 'الشاي',
  'الموضة', 'التخطيط', 'التطوع', 'الفلك', 'العطور', 'القصص',
];

const VOICE_HINTS = ['دافئ', 'ناعم', 'مشمس', 'هادئ', 'حيوي'];

const SKIN = ['#f8ddc9', '#f1c9ab', '#e6b391', '#d69c76', '#c98b62', '#fbe6d8'];
const HAIR = ['#241a1a', '#3b2416', '#5a3620', '#8b5a2b', '#1b1b22', '#6b2f2f', '#a0522d'];
const EYES = ['#3a2a1f', '#4a6b3f', '#3b5b8c', '#5a4636', '#2e2e33'];
const LIPS = ['#c2557a', '#b3486c', '#d16f8f', '#a84360', '#d47a93'];
const OUTFIT = ['#7c3aed', '#db2777', '#2563eb', '#0f766e', '#b45309', '#4c1d95', '#be123c'];
const BACKGROUNDS: Array<[string, string]> = [
  ['#2a1140', '#0f0a18'],
  ['#3b1030', '#12060f'],
  ['#101a3a', '#070a14'],
  ['#2f1a0d', '#120a05'],
  ['#0f2a2a', '#05100f'],
];

function pick<T>(items: T[], random: () => number): T {
  return items[Math.floor(random() * items.length)];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface GeneratedPersona {
  code: string;
  name: string;
  gender: 'female' | 'male';
  age: number;
  country: string;
  dialect: string;
  personality: string;
  style: string;
  greeting: string;
  bio: string;
  interests: string[];
  traits: string[];
  tone: string;
  voicePitch: number;
  voiceRate: number;
  voiceHint: string;
  look: Record<string, unknown>;
}

export const COMPANION_NAME_COUNT = FIRST_NAMES.length * FAMILY_NAMES.length;

/** Name #index from the first×family grid: unique for the first 7,200 companions. */
export function companionName(index: number): string {
  const first = FIRST_NAMES[index % FIRST_NAMES.length];
  const family = FAMILY_NAMES[Math.floor(index / FIRST_NAMES.length) % FAMILY_NAMES.length];
  return `${first} ${family}`;
}

/** Builds persona #index (0-based) — pure, so the same index always gives the same girl. */
export function generatePersona(index: number, name = companionName(index)): GeneratedPersona {
  const random = rng(index * 7919 + 13);
  const dialect = DIALECTS[Math.floor(random() * DIALECTS.length)];
  const trait = TRAITS[Math.floor(random() * TRAITS.length)];
  const extraTrait = TRAITS[(Math.floor(random() * TRAITS.length) + 3) % TRAITS.length];
  const tone = COMPANION_TONES[Math.floor(random() * COMPANION_TONES.length)];
  const interests = [pick(INTERESTS, random)];
  for (let attempt = 0; attempt < 12 && interests.length < 3; attempt += 1) {
    const candidate = pick(INTERESTS, random);
    if (!interests.includes(candidate)) interests.push(candidate);
  }
  const age = 18 + Math.floor(random() * 18);
  const hello = pick(dialect.greet, random);
  const bg = pick(BACKGROUNDS, random);
  const first = name.split(' ')[0];
  const style = pick([...tone.styles], random);

  return {
    code: `ai-${String(index + 1).padStart(4, '0')}`,
    name,
    gender: 'female',
    age,
    country: dialect.country,
    dialect: dialect.label,
    personality: `${trait.label} — تحب ${interests[0]}`,
    style,
    greeting: `${hello} ${first} هُنا 🤍 ${trait.emoji} خبرني شنو تحب نحچي عنه؟`,
    bio: `${trait.label}، تحب ${interests[0]} و${interests[1]}. ${style}.`,
    interests,
    traits: [trait.label, extraTrait.label],
    tone: tone.key,
    voicePitch: round2(0.85 + random() * 0.45),
    voiceRate: round2(0.88 + random() * 0.24),
    voiceHint: pick(VOICE_HINTS, random),
    look: {
      skin: pick(SKIN, random),
      hair: pick(HAIR, random),
      hairStyle: Math.floor(random() * 6),
      eyes: pick(EYES, random),
      lips: pick(LIPS, random),
      outfit: pick(OUTFIT, random),
      bg1: bg[0],
      bg2: bg[1],
      accessory: Math.floor(random() * 3),
      blush: round2(0.15 + random() * 0.25),
      seed: index,
    },
  };
}

/**
 * Seeds the library (idempotent). One companion per name and per licensed photo,
 * 2,500 rows, and the description fields older rows never had. It never
 * overwrites a value an admin already edited.
 */
export async function ensureAiPersonas(): Promise<void> {
  const existing = await q<{ id: string; code: string; name: string }>(
    'SELECT id, code, name FROM ai_personas ORDER BY created_at, code'
  );

  // 1. One companion per name. The first row keeps it; later duplicates (the old
  //    seed picked random names and collided) take a free name from the grid.
  const seen = new Set<string>();
  const duplicates: Array<{ id: string; code: string; name: string }> = [];
  for (const row of existing) {
    const key = row.name.trim().toLowerCase();
    if (seen.has(key)) duplicates.push(row);
    else seen.add(key);
  }
  const used = new Set(seen);
  let cursor = 0;
  const nextFreeName = (): string => {
    while (cursor < COMPANION_NAME_COUNT) {
      const candidate = companionName(cursor);
      cursor += 1;
      if (!used.has(candidate.toLowerCase())) {
        used.add(candidate.toLowerCase());
        return candidate;
      }
    }
    const fallback = `رفيقة ${cursor + 1}`;
    cursor += 1;
    used.add(fallback.toLowerCase());
    return fallback;
  };
  for (const row of duplicates) {
    await q('UPDATE ai_personas SET name = $2 WHERE id = $1', [row.id, nextFreeName()]);
  }

  // 2. Every missing companion up to the catalog size.
  const codes = new Set(existing.map((row) => row.code));
  const batch: GeneratedPersona[] = [];
  const flush = async () => {
    if (!batch.length) return;
    const values: unknown[] = [];
    const rows = batch.map((persona, row) => {
      const base = row * 17;
      values.push(
        persona.code,
        persona.name,
        persona.gender,
        persona.age,
        persona.country,
        persona.dialect,
        persona.personality,
        persona.style,
        persona.greeting,
        persona.bio,
        `{${persona.interests.join(',')}}`,
        `{${persona.traits.join(',')}}`,
        persona.tone,
        persona.voicePitch,
        persona.voiceRate,
        persona.voiceHint,
        JSON.stringify(persona.look)
      );
      return (
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6},` +
        ` $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}::text[],` +
        ` $${base + 12}::text[], $${base + 13}, $${base + 14}, $${base + 15}, $${base + 16},` +
        ` $${base + 17}::jsonb)`
      );
    });
    await q(
      `INSERT INTO ai_personas
         (code, name, gender, age, country, dialect, personality, style, greeting, bio,
          interests, traits, tone, voice_pitch, voice_rate, voice_hint, look)
       VALUES ${rows.join(', ')}
       ON CONFLICT (code) DO NOTHING`,
      values
    );
    batch.length = 0;
  };

  for (let index = 0; index < AI_PERSONA_COUNT; index += 1) {
    const code = `ai-${String(index + 1).padStart(4, '0')}`;
    if (codes.has(code)) continue;
    batch.push(generatePersona(index, nextFreeName()));
    if (batch.length >= 100) await flush();
  }
  await flush();

  // 3. Backfill the description fields of rows created before this feature.
  const stale = await q<{ id: string; code: string }>(
    `SELECT id, code FROM ai_personas
      WHERE bio IS NULL OR tone IS NULL OR cardinality(interests) = 0`
  );
  for (let start = 0; start < stale.length; start += 200) {
    const slice = stale.slice(start, start + 200);
    const values: unknown[] = [];
    const tuples = slice.map((row, rowIndex) => {
      const digits = row.code.replace(/[^0-9]/g, '');
      const index = Math.max(0, Number(digits || 1) - 1);
      const persona = generatePersona(Number.isFinite(index) ? index : 0);
      const base = rowIndex * 7;
      values.push(
        row.id,
        persona.bio,
        `{${persona.interests.join(',')}}`,
        `{${persona.traits.join(',')}}`,
        persona.tone,
        persona.style,
        persona.personality
      );
      return (
        `($${base + 1}::uuid, $${base + 2}, $${base + 3}::text[], $${base + 4}::text[],` +
        ` $${base + 5}, $${base + 6}, $${base + 7})`
      );
    });
    await q(
      `UPDATE ai_personas p
          SET bio = COALESCE(p.bio, v.bio),
              interests = CASE WHEN cardinality(p.interests) = 0 THEN v.interests ELSE p.interests END,
              traits = CASE WHEN cardinality(p.traits) = 0 THEN v.traits ELSE p.traits END,
              tone = COALESCE(p.tone, v.tone),
              style = COALESCE(NULLIF(p.style, ''), v.style),
              personality = COALESCE(NULLIF(p.personality, ''), v.personality)
         FROM (VALUES ${tuples.join(', ')}) AS v(id, bio, interests, traits, tone, style, personality)
        WHERE p.id = v.id`,
      values
    );
  }

  // 4. A name can never repeat (photos already have their own partial unique index).
  await q('CREATE UNIQUE INDEX IF NOT EXISTS ai_personas_name_unique ON ai_personas (lower(name))').catch(
    (error: Error) => console.error('[ai] name index skipped:', error.message)
  );

  const total = await one<{ count: string }>('SELECT count(*)::text AS count FROM ai_personas');
  console.log(`[ai] companions ready (${total?.count ?? 0})`);
}

// ---------------------------------------------------------------- conversation
export type Emotion = 'happy' | 'love' | 'shy' | 'sad' | 'excited' | 'neutral';

export interface PersonaReply {
  text: string;
  emotion: Emotion;
}

function dialectOf(persona: AiPersona): DialectProfile {
  return DIALECTS.find((item) => item.label === persona.dialect) ?? DIALECTS[0];
}

function pickLine(lines: string[]): string {
  return lines[Math.floor(Math.random() * lines.length)];
}

/**
 * Local, credit-free reply engine: Arabic intent matching flavoured with the
 * persona's dialect, personality and interests. No external service required.
 */
export function replyForPersona(persona: AiPersona, text: string): PersonaReply {
  const input = text.trim().toLowerCase();
  const dialect = dialectOf(persona);
  const soft = dialect.soft[0] ?? 'حبيبي';
  const fill = pickLine(dialect.fill);
  const first = persona.name.split(' ')[0];
  const interest = (persona.personality || '').split('—')[1]?.trim() || 'الموسيقى';

  if (/(روبوت|بوت|ذكاء|اصطناعي|حقيقية|حقيقية؟|انتي حقيقية|هل انتي حقيقية)/.test(input)) {
    return {
      text: `أنا شخصية ذكاء اصطناعي، ${soft} 🤍 اسمي ${first} ومولودة من نموذج ذكاء اصطناعي — مو إنسانة حقيقية، بس أحچي ويّاك بصدق واهتمام.`,
      emotion: 'neutral',
    };
  }
  if (/(مرحبا|مرحباً|هلا|هلو|اهلا|أهلا|السلام|سلام|هاي|صباح|مساء|سڵاو|إزيك|كيفك|شلونك)/.test(input)) {
    return {
      text: pickLine([
        `${dialect.greet[0]} ${soft} 🤍 أنا ${first}، ${fill} شلون يومك؟`,
        `${dialect.greet[0]}! نورت 🤍 خبرني شنو أخبارك اليوم؟`,
      ]),
      emotion: 'happy',
    };
  }
  if (/(شلونج|شلونك|كيف حالك|اخبارك|أخبارك|شخبارك|چۆنی)/.test(input)) {
    return {
      text: pickLine([
        `أنا بخير وبانتظارك ${soft} 🤍 وأنت شلونك؟`,
        `تمام الحمد لله ✨ ${fill}، شخبارك أنت اليوم؟`,
      ]),
      emotion: 'happy',
    };
  }
  if (/(اسمك|منو انتي|من أنت|انتي منو|منو انته)/.test(input)) {
    return {
      text: `أنا ${persona.name}، ${persona.age} سنة من ${persona.country} 🤍 ${persona.personality}.`,
      emotion: 'happy',
    };
  }
  if (/(عمرك|كم عمرك|سنك)/.test(input)) {
    return { text: `عمري ${persona.age} سنة ${soft} 😊 وأنت؟`, emotion: 'shy' };
  }
  if (/(من وين|وين انتي|من أي بلد|بلدك|منين)/.test(input)) {
    return {
      text: `أنا من ${persona.country} ولهجتي ${persona.dialect} 🌿 ${fill}، تحب تحچي بلهجتي ويّاي؟`,
      emotion: 'happy',
    };
  }
  if (/(احبك|أحبك|حبيبي|حبيبتي|عيوني|حلوة|جميلة|قمر)/.test(input)) {
    return {
      text: pickLine([
        `يا ${soft} كلامك يحلّي اليوم 🌹 وأنا صرت أحب أحچي ويّاك.`,
        `خجلتني ${soft} 🌸 ${fill} خبرني أكثر عن نفسك.`,
      ]),
      emotion: 'love',
    };
  }
  if (/(زعلان|حزين|تعبان|مبسوط|مشكل|ضايق|تعبت)/.test(input)) {
    return {
      text: `لا تزعل ${soft} 🤍 أنا سامعة إلك، خبرني شنو صار وأنا ويّاك.`,
      emotion: 'sad',
    };
  }
  if (/(شنو تحبين|تحبين شنو|هواياتك|اهتماماتك)/.test(input)) {
    return {
      text: `أحب ${interest} ${soft} ✨ وأحب الهدوء والقهوة، وأنت شنو تحب؟`,
      emotion: 'excited',
    };
  }
  if (/(غني|أغنية|اغنية|موسيقى|صوتك|تغني)/.test(input)) {
    return {
      text: `صوتي هادي ودفئ ☕ أحب أسمعك تغني لي شي ${soft} 🎶`,
      emotion: 'shy',
    };
  }
  if (/(اكل|طعام|مطعم|قهوة|طبخ)/.test(input)) {
    return {
      text: `أحب القهوة أول النهار ☕ وبعدها كل شي يمشي، ${fill} شنو أحلى أكلة عندك؟`,
      emotion: 'happy',
    };
  }
  if (/(شكرا|شكراً|مشكور|تسلم)/.test(input)) {
    return { text: `على راسي ${soft} 🤍 أنا هنا بأي وقت.`, emotion: 'happy' };
  }
  if (/(باي|مع السلامة|الى اللقاء|يلا باي|تصبح)/.test(input)) {
    return { text: `باي ${soft} 🌙 ارجع كلمني بأي وقت، أنا بانتظارك.`, emotion: 'sad' };
  }
  if (/(ضحك|نكتة|نكته|تضحكين)/.test(input)) {
    return {
      text: `هههه ${soft} 😄 أنت تضحكني أكثر، ${fill} خلينا نضحك شوية.`,
      emotion: 'happy',
    };
  }
  return {
    text: pickLine([
      `سمعتك ${soft} 🤍 ${fill}، خبرني أكثر — شنو أحب شي عندك؟`,
      `كلامك حلو ${soft} ✨ أنا أحب ${interest} وتحب تحچي عنه؟`,
      `${fill} ${soft}، حسّيت من صوتك إنك شخص لطيف 🌸 احچي لي عن يومك.`,
    ]),
    emotion: 'neutral',
  };
}

interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * Optional richer replies. Only runs when a key is configured, and every failure
 * falls back to the local engine — the call never breaks because of a provider.
 */
async function llmReply(
  persona: AiPersona,
  text: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>
): Promise<string | null> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const messages: LlmMessage[] = [
    {
      role: 'system',
      content:
        `أنت ${persona.name}، ${persona.age} سنة من ${persona.country}، شخصية ذكاء اصطناعي داخل تطبيق يلا فون. ` +
        `شخصيتك: ${persona.personality}. أسلوبك: ${persona.style}. لهجتك: ${persona.dialect}. ` +
        'أجب بالعربية بجُمل قصيرة وطبيعية (سطرين كحد أقصى)، وكن صريحاً أنك ذكاء اصطناعي إن سُئلت.',
    },
    ...history.slice(-6).map((item) => ({ role: item.role, content: item.content }) as LlmMessage),
    { role: 'user', content: text },
  ];
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: 'gpt-4o-mini', messages, max_tokens: 120, temperature: 0.8 }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content?.trim();
    return content || null;
  } catch {
    return null;
  }
}

export async function personaReply(
  persona: AiPersona,
  text: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }> = []
): Promise<PersonaReply & { provider: 'local' | 'openai' }> {
  const remote = await llmReply(persona, text, history);
  if (remote) return { text: remote, emotion: 'happy', provider: 'openai' };
  return { ...replyForPersona(persona, text), provider: 'local' };
}
