import { one, q } from './db';

/**
 * AI companions ("AI Girls"): 1000 generated virtual personas that live in their
 * own table. They are NOT users — no login, no wallet, no messages table — so the
 * account system stays untouched.
 *
 * Everything is generated deterministically from the persona index, so a restart
 * re-creates exactly the same library and the seeded rows never drift.
 */

export const AI_PERSONA_COUNT = 1000;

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
  voicePitch: number;
  voiceRate: number;
  voiceHint: string | null;
  look: Record<string, unknown>;
  avatarUrl: string | null;
  isActive: boolean;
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
  voice_pitch: string;
  voice_rate: string;
  voice_hint: string | null;
  look: Record<string, unknown> | null;
  avatar_url: string | null;
  is_active: boolean;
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
    voicePitch: Number(row.voice_pitch),
    voiceRate: Number(row.voice_rate),
    voiceHint: row.voice_hint,
    look: row.look ?? {},
    avatarUrl: row.avatar_url,
    isActive: row.is_active,
  };
}

export const PERSONA_COLUMNS = `id, code, name, gender, age, country, dialect, personality, style,
  greeting, voice_pitch, voice_rate, voice_hint, look, avatar_url, is_active`;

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

const STYLES = [
  'تتكلم بهدوء وبجُمل قصيرة',
  'تضحك كثيراً وتستخدم الإيموجي',
  'تسأل أسئلة كثيرة وتسمع باهتمام',
  'تحكي بلهجة أهلها بطلاقة',
  'تستخدم كلمات لطيفة وتغازل بخفة',
  'تحب المدح وتخجل بسرعة',
];

const INTERESTS = [
  'الموسيقى', 'القهوة', 'السفر', 'السينما', 'القراءة', 'الطبخ',
  'الرياضة', 'التصوير', 'الرسم', 'الشعر', 'الألعاب', 'القطط',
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
  voicePitch: number;
  voiceRate: number;
  voiceHint: string;
  look: Record<string, unknown>;
}

/** Builds persona #index (0-based) — pure, so the same index always gives the same girl. */
export function generatePersona(index: number): GeneratedPersona {
  const random = rng(index * 7919 + 13);
  const dialect = DIALECTS[Math.floor(random() * DIALECTS.length)];
  const trait = TRAITS[Math.floor(random() * TRAITS.length)];
  const interest = pick(INTERESTS, random);
  const name = `${pick(FIRST_NAMES, random)} ${pick(FAMILY_NAMES, random)}`;
  const age = 18 + Math.floor(random() * 17);
  const hello = pick(dialect.greet, random);
  const bg = pick(BACKGROUNDS, random);

  return {
    code: `ai-${String(index + 1).padStart(4, '0')}`,
    name,
    gender: 'female',
    age,
    country: dialect.country,
    dialect: dialect.label,
    personality: `${trait.label} — تحب ${interest}`,
    style: pick(STYLES, random),
    greeting: `${hello} ${name.split(' ')[0]} هُنا 🤍 ${trait.emoji} خبرني شنو تحب نحچي عنه؟`,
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

/** Seeds any missing personas (idempotent) — 1000 by default. */
export async function ensureAiPersonas(): Promise<void> {
  const existing = await one<{ count: string }>('SELECT count(*)::text AS count FROM ai_personas');
  const have = Number(existing?.count ?? 0);
  if (have >= AI_PERSONA_COUNT) return;

  const batch: GeneratedPersona[] = [];
  const flush = async () => {
    if (!batch.length) return;
    const values: unknown[] = [];
    const rows = batch.map((persona, row) => {
      const base = row * 12;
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
        persona.voicePitch,
        persona.voiceRate,
        JSON.stringify(persona.look)
      );
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6},` +
        ` $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}::jsonb)`;
    });
    await q(
      `INSERT INTO ai_personas
         (code, name, gender, age, country, dialect, personality, style, greeting, voice_pitch, voice_rate, look)
       VALUES ${rows.join(', ')}
       ON CONFLICT (code) DO NOTHING`,
      values
    );
    batch.length = 0;
  };

  for (let index = 0; index < AI_PERSONA_COUNT; index += 1) {
    batch.push(generatePersona(index));
    if (batch.length >= 100) await flush();
  }
  await flush();
  console.log(`[ai] personas ready (${AI_PERSONA_COUNT})`);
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
