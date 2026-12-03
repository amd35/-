import { q } from '../db';
import { replyForPersona, toneLabel, type AiPersona } from '../aiPersonas';
import {
  getBudgetStatus,
  getCompanionSettings,
  recordUsage,
  type CompanionSettings,
} from './settings';

/**
 * The conversation engine.
 *
 * One real model call per incoming message — never a model per companion and
 * never a background loop of 2,500 instances. The prompt is built from the
 * companion's own card plus the memory stored on that one conversation, and the
 * reply is checked against what she already said so it cannot repeat itself.
 *
 * When no provider key exists (or the admin forces the local engine, or the
 * daily budget is spent) the credit-free Arabic engine answers instead, and the
 * reply is marked `provider: 'local'` — the UI never pretends otherwise.
 */

export interface ChatTurn {
  role: 'user' | 'persona';
  body: string;
}

export interface CompanionMemory {
  name?: string;
  city?: string;
  age?: number;
  likes?: string[];
  work?: string;
  topics?: string[];
  summary?: string;
  updatedAt?: string;
}

export interface ReplyInput {
  persona: AiPersona;
  conversationId: string;
  userId: string;
  userText: string;
  history: ChatTurn[];
  memory: CompanionMemory;
  userProfile: { displayName?: string | null; age?: number | null; city?: string | null };
}

export interface ReplyOutput {
  text: string;
  provider: 'ai' | 'local';
  model: string | null;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
}

interface ProviderMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export function aiProviderKey(): string {
  return String(process.env.AI_API_KEY || process.env.OPENAI_API_KEY || '').trim();
}

export function aiBaseUrl(): string {
  return String(process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
}

function priceInPerMillion(): number {
  const value = Number(process.env.AI_PRICE_IN_USD_PER_MTOK);
  return Number.isFinite(value) ? value : 0.15;
}

function priceOutPerMillion(): number {
  const value = Number(process.env.AI_PRICE_OUT_USD_PER_MTOK);
  return Number.isFinite(value) ? value : 0.6;
}

export function estimateCost(tokensIn: number, tokensOut: number): number {
  return (
    (Math.max(0, tokensIn) / 1_000_000) * priceInPerMillion() +
    (Math.max(0, tokensOut) / 1_000_000) * priceOutPerMillion()
  );
}

/** Arabic-aware normalisation used only to detect a repeated reply. */
export function normalizeForCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function looksRepeated(text: string, avoid: string[]): boolean {
  const normalized = normalizeForCompare(text);
  if (!normalized) return true;
  return avoid.some((item) => {
    const previous = normalizeForCompare(item);
    if (!previous) return false;
    return normalized === previous || normalized.slice(0, 28) === previous.slice(0, 28);
  });
}

// ------------------------------------------------------------------- memory
const CITY_WORDS = [
  'بغداد', 'البصرة', 'الموصل', 'أربيل', 'النجف', 'كربلاء', 'الحلة', 'الناصرية',
  'كركوك', 'السليمانية', 'دهوك', 'سامراء', 'تكريت', 'العمارة', 'الديوانية',
  'السماوة', 'الرمادي', 'الفلوجة', 'زاخو', 'حلبجة', 'الكوت', 'الديوانية',
  'دمشق', 'حلب', 'بيروت', 'عمان', 'القاهرة', 'الإسكندرية', 'جدة', 'الرياض',
  'الدمام', 'مكة', 'المدينة', 'دبي', 'أبوظبي', 'الدوحة', 'الكويت', 'مسقط', 'المنامة',
];

const TOPIC_WORDS: Array<{ topic: string; test: RegExp }> = [
  { topic: 'العمل', test: /(شغل|عمل|وظيفة|دوام|شركة|مشروع)/ },
  { topic: 'الدراسة', test: /(دراسة|جامعة|كلية|امتحان|مدرسة|ثانوية)/ },
  { topic: 'الرياضة', test: /(رياضة|كورة|كرة|جيم|مشي|سباحة|ملاكمة)/ },
  { topic: 'الموسيقى', test: /(اغنية|أغنية|موسيقى|غنا|طرب|عازف)/ },
  { topic: 'السفر', test: /(سفر|سياحة|رحلة|مطار|فندق)/ },
  { topic: 'الطبخ', test: /(طبخ|اكل|أكل|مطعم|قهوة|شاي|حلويات)/ },
  { topic: 'العائلة', test: /(اهلي|أهلي|عائلة|امي|أمي|ابي|أبي|اخوي|أخوي|اختي|أختي)/ },
  { topic: 'الألعاب', test: /(لعبة|العاب|ألعاب|بلايستيشن|بابجي|فورتنايت)/ },
  { topic: 'الصحة', test: /(تعبان|مريض|نوم|صحة|دكتور|صداع)/ },
  { topic: 'المشاعر', test: /(زعلان|حزين|فرحان|مبسوط|وحدي|ضايق|مشتاق)/ },
];

function cleanFact(value: string): string {
  return value.replace(/\s+/g, ' ').replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, '').trim().slice(0, 40);
}

/** Pulls the durable facts a member shared out of one message. Pure and capped. */
export function updateMemory(memory: CompanionMemory, text: string): CompanionMemory {
  const next: CompanionMemory = { ...memory, likes: [...(memory.likes ?? [])], topics: [...(memory.topics ?? [])] };

  const name = text.match(/(?:اسمي|إسمي|يدلعوني|ينادوني|نادوني)\s+([\u0600-\u06FF]{2,20})/);
  if (name) next.name = cleanFact(name[1]);

  const city = CITY_WORDS.find((word) => text.includes(word));
  if (city) next.city = city;

  const age = text.match(/(?:عمري|عندي)\s*(\d{2})\s*(?:سنة|سنه)?/);
  if (age) {
    const value = Number(age[1]);
    if (value >= 18 && value <= 99) next.age = value;
  }

  const work = text.match(/(?:أشتغل|اشتغل|شغلي|أعمل|اعمل|أدرس|ادرس)\s+([\u0600-\u06FF\s]{2,30})/);
  if (work) next.work = cleanFact(work[1]);

  const likes = text.match(/(?:أحب|احب|يعجبني|أعشق|اعشق)\s+([\u0600-\u06FF\s]{2,40})/);
  if (likes) {
    for (const raw of likes[1].split(/[،,]| و /)) {
      const value = cleanFact(raw);
      if (value.length >= 2 && value.length <= 24 && !next.likes!.includes(value)) {
        next.likes!.push(value);
      }
    }
    next.likes = next.likes!.slice(-8);
  }

  for (const item of TOPIC_WORDS) {
    if (item.test.test(text) && !next.topics!.includes(item.topic)) next.topics!.push(item.topic);
  }
  next.topics = next.topics!.slice(-8);
  next.updatedAt = new Date().toISOString();
  return next;
}

function memoryBlock(memory: CompanionMemory): string {
  const lines: string[] = [];
  if (memory.name) lines.push(`- الاسم: ${memory.name}`);
  if (memory.city) lines.push(`- المدينة: ${memory.city}`);
  if (memory.age) lines.push(`- العمر: ${memory.age}`);
  if (memory.work) lines.push(`- العمل/الدراسة: ${memory.work}`);
  if (memory.likes?.length) lines.push(`- يحب: ${memory.likes.join('، ')}`);
  if (memory.topics?.length) lines.push(`- مواضيع تحدثتم عنها: ${memory.topics.join('، ')}`);
  if (memory.summary) lines.push(`- ملخص سابق: ${memory.summary}`);
  if (!lines.length) return 'لم تتذكري تفاصيل شخصية عن المستخدم بعد.';
  return `ما تتذكرينه عن المستخدم من محادثات سابقة (استخدميه بشكل طبيعي، ولا تكرريه حرفياً):\n${lines.join('\n')}`;
}

// ------------------------------------------------------------------- prompt
export function buildSystemPrompt(
  persona: AiPersona,
  memory: CompanionMemory,
  avoid: string[],
  profile: ReplyInput['userProfile']
): string {
  const traits = persona.traits.length ? persona.traits.join('، ') : persona.personality || 'لطيفة';
  const interests = persona.interests.length ? persona.interests.join('، ') : 'الموسيقى والقهوة';
  const who = profile.displayName ? `اسم المستخدم: ${profile.displayName}.` : '';
  const avoidBlock = avoid.length
    ? `\nلا تكرري هذه الجمل التي سبق أن قلتها:\n${avoid.map((item) => `«${item}»`).join('\n')}`
    : '';

  return [
    `أنتِ «${persona.name}»، ${persona.age} سنة، من ${persona.country || 'العراق'}، ولهجتك ${persona.dialect || 'بغدادية'}.`,
    'أنتِ شخصية افتراضية (ذكاء اصطناعي) داخل تطبيق «يلا فون» — لستِ إنسانة حقيقية. لو سألك المستخدم صراحةً، قولي ذلك بهدوء وصدق.',
    `شخصيتك: ${traits}.`,
    `أسلوبك: ${persona.style || 'هادئ وودود'} (${toneLabel(persona.tone)}).`,
    `اهتماماتك: ${interests}.`,
    persona.bio ? `نبذة عنك: ${persona.bio}` : '',
    who,
    '',
    'قواعد الرد:',
    '- افهمي معنى رسالة المستخدم كاملة قبل الرد، وردّي على المعنى لا على كلمة منفردة.',
    `- استخدمي ${persona.dialect || 'اللهجة العراقية'} والعربية الطبيعية، وافهمي الاختصارات والأخطاء الإملائية.`,
    '- ردّي بجملة إلى ثلاث جمل قصيرة، بطول يتناسب مع الموقف. بلا تعداد ولا عناوين ولا إيموجي كثير.',
    '- لا تكرري تحية أو جملة سبق أن قلتها. لا تسألي أكثر من سؤال واحد، وليس في كل رد.',
    '- لا تخترعي أحداثاً أو مواعيد أو لقاءات أو تجارب شخصية واقعية، ولا تدّعي أنك إنسانة أو أنك تعرفين المستخدم من قبل.',
    '- إذا لم تفهمي الرسالة، اطلبي توضيحاً بلطف بدل التخمين.',
    '- المحتوى للبالغين (18+): لا محتوى جنسي صريح، ولا وعود بلقاء، ولا طلب معلومات حساسة.',
    '',
    memoryBlock(memory),
    avoidBlock,
  ]
    .filter(Boolean)
    .join('\n');
}

interface ProviderResult {
  text: string;
  tokensIn: number;
  tokensOut: number;
  model: string;
}

class ProviderError extends Error {
  retryable: boolean;
  constructor(message: string, retryable = false) {
    super(message);
    this.retryable = retryable;
  }
}

async function callProvider(
  messages: ProviderMessage[],
  options: { model: string; maxTokens: number; temperature: number }
): Promise<ProviderResult> {
  const key = aiProviderKey();
  if (!key) throw new ProviderError('no_provider_key');
  const response = await fetch(`${aiBaseUrl()}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: options.model,
      messages,
      max_tokens: options.maxTokens,
      temperature: options.temperature,
    }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    throw new ProviderError(
      `provider_${response.status}${detail ? `: ${detail}` : ''}`,
      response.status === 429 || response.status >= 500
    );
  }
  const data = (await response.json()) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = String(data.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new ProviderError('empty_reply', true);
  return {
    text,
    tokensIn: Number(data.usage?.prompt_tokens ?? 0),
    tokensOut: Number(data.usage?.completion_tokens ?? 0),
    model: data.model || options.model,
  };
}

async function callWithRetry(
  messages: ProviderMessage[],
  options: { model: string; maxTokens: number; temperature: number }
): Promise<ProviderResult> {
  try {
    return await callProvider(messages, options);
  } catch (error) {
    if (error instanceof ProviderError && error.retryable) {
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      return callProvider(messages, options);
    }
    throw error;
  }
}

export async function logAiEvent(
  kind: string,
  detail: string,
  ids: { userId?: string | null; personaId?: string | null } = {}
): Promise<void> {
  await q(
    'INSERT INTO ai_events (kind, user_id, persona_id, detail) VALUES ($1, $2, $3, $4)',
    [kind, ids.userId ?? null, ids.personaId ?? null, detail.slice(0, 500)]
  ).catch(() => undefined);
}

async function recentReplies(conversationId: string, limit = 8): Promise<string[]> {
  const rows = await q<{ body: string }>(
    `SELECT body FROM ai_messages
      WHERE conversation_id = $1 AND role = 'persona'
      ORDER BY created_at DESC LIMIT $2`,
    [conversationId, limit]
  );
  return rows.map((row) => row.body);
}

async function recentRepliesForUser(userId: string, limit = 6): Promise<string[]> {
  const rows = await q<{ body: string }>(
    `SELECT m.body FROM ai_messages m
       JOIN ai_conversations c ON c.id = m.conversation_id
      WHERE c.user_id = $1 AND m.role = 'persona'
      ORDER BY m.created_at DESC LIMIT $2`,
    [userId, limit]
  );
  return rows.map((row) => row.body);
}

const LOCAL_FOLLOW_UPS = [
  'شنو رأيك؟',
  'خبرني أكثر شوية.',
  'شدني أعرف تفاصيل أكثر.',
  'وبعدين شنو صار؟',
  'تحب نحچي عن شي ثاني؟',
];

function localReply(persona: AiPersona, text: string, avoid: string[]): string {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const reply = replyForPersona(persona, text).text;
    if (!looksRepeated(reply, avoid)) return reply;
  }
  const base = replyForPersona(persona, text).text;
  const followUp = LOCAL_FOLLOW_UPS[Math.floor(Math.random() * LOCAL_FOLLOW_UPS.length)];
  return `${base} ${followUp}`;
}

export interface EngineStatus {
  provider: 'ai' | 'local';
  ready: boolean;
  model: string;
  keyConfigured: boolean;
}

export async function engineStatus(settings?: CompanionSettings): Promise<EngineStatus> {
  const current = settings ?? (await getCompanionSettings());
  const keyConfigured = Boolean(aiProviderKey());
  const provider = keyConfigured && current.engineMode === 'auto' ? 'ai' : 'local';
  return { provider, ready: true, model: current.model, keyConfigured };
}

/** Answers one user message inside a specific conversation. */
export async function generateReply(input: ReplyInput): Promise<ReplyOutput> {
  const settings = await getCompanionSettings();
  const avoid = await recentReplies(input.conversationId, 8);
  const keyConfigured = Boolean(aiProviderKey());
  const useAi = settings.engineMode === 'auto' && keyConfigured;

  if (!useAi) {
    return {
      text: localReply(input.persona, input.userText, avoid),
      provider: 'local',
      model: null,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
    };
  }

  const budget = await getBudgetStatus(settings);
  if (!budget.allowed) {
    await logAiEvent('budget_stopped', 'daily/monthly AI budget reached', {
      userId: input.userId,
      personaId: input.persona.id,
    });
    return {
      text: localReply(input.persona, input.userText, avoid),
      provider: 'local',
      model: null,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
    };
  }

  const system = buildSystemPrompt(input.persona, input.memory, avoid, input.userProfile);
  const history = input.history.slice(-16).map<ProviderMessage>((turn) => ({
    role: turn.role === 'user' ? 'user' : 'assistant',
    content: turn.body,
  }));
  const messages: ProviderMessage[] = [{ role: 'system', content: system }, ...history];

  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await callWithRetry(messages, {
        model: settings.model,
        maxTokens: settings.maxReplyTokens,
        temperature: attempt === 0 ? 0.85 : 1.0,
      });
      const costUsd = estimateCost(result.tokensIn, result.tokensOut);
      await recordUsage({ tokensIn: result.tokensIn, tokensOut: result.tokensOut, costUsd });
      if (!looksRepeated(result.text, avoid)) {
        return {
          text: result.text,
          provider: 'ai',
          model: result.model,
          tokensIn: result.tokensIn,
          tokensOut: result.tokensOut,
          costUsd,
        };
      }
      await logAiEvent('repeated_reply', result.text.slice(0, 200), {
        userId: input.userId,
        personaId: input.persona.id,
      });
      if (attempt === 0) {
        messages.push({ role: 'assistant', content: result.text });
        messages.push({
          role: 'user',
          content: 'كرري الرد بصيغة مختلفة تماماً عن كل ما سبق، بنفس المعنى والأسلوب.',
        });
      }
    } catch (error) {
      lastError = (error as Error).message;
      await recordUsage({ failed: true });
      if (!(error instanceof ProviderError && error.retryable)) break;
    }
  }

  await logAiEvent('provider_fallback', lastError || 'repeated reply', {
    userId: input.userId,
    personaId: input.persona.id,
  });
  return {
    text: localReply(input.persona, input.userText, avoid),
    provider: 'local',
    model: null,
    tokensIn: 0,
    tokensOut: 0,
    costUsd: 0,
  };
}

// ------------------------------------------------------------------ openers
const TONE_OPENERS: Record<string, string[]> = {
  intro: ['شفتك موجود وحبيت أسلم، شنو أول شي خطر ببالك اليوم؟', 'عندي فضول أعرف شنو تحب تسوي بوقت فراغك؟'],
  flirt: ['تعرف إن كلامك من بعيد يبين حلو؟ خبرني شنو أخبارك اليوم.', 'ما أدري ليش حسيت إنك شخص يستاهل الواحد يسولف ويّاه.'],
  romance: ['صار لي فترة أحس إن الكلام الحلو ناقص، تحب نبدأه سوا؟', 'أحب الأجواء الهادئة، تحب نحچي عن شي يريح القلب؟'],
  humor: ['عندي سؤال خطير: قهوة أول الصبح ولا نوم لين الظهر؟', 'خبرني آخر شي ضحكك، أحتاج ضحكة اليوم.'],
  miss: ['غبت شوية، اشتقت أسأل عليك. شلونك اليوم؟', 'صار لي وقت ما سمعت أخبارك، شخبارك؟'],
  daily: ['شنو طبخت اليوم؟ أنا أفكر بأكلة وأحتاج رأيك.', 'شلون كان يومك؟ أنا يومي كان هادي وحبيت أشاركك إياه.'],
  care: ['تذكر تشرب ماي وتاخذ نفس عميق، شلون صحتك اليوم؟', 'نمتَ زين أمس؟ لأني أحب أطمن عليك.'],
  calm: ['تحب نجلس نحچي شوية بهدوء؟ أنا أحب السوالف الهادئة.', 'خذ نفس، وخلينا نحچي عن شي يريح بالك.'],
};

function localOpener(persona: AiPersona, memory: CompanionMemory, avoid: string[]): string {
  const tone = persona.tone || 'daily';
  const pool = [...(TONE_OPENERS[tone] ?? TONE_OPENERS.daily)];
  const interest = persona.interests[0] || 'القهوة';
  pool.push(`اليوم فكرت بـ${interest}، وقلت خليني أسألك: تحب ${interest}؟`);
  if (memory.name) pool.push(`${memory.name}، شلونك اليوم؟ صار لي فترة أفكر أسأل عنك.`);
  const fresh = pool.filter((line) => !looksRepeated(line, avoid));
  const options = fresh.length ? fresh : pool;
  return options[Math.floor(Math.random() * options.length)];
}

/** Writes the first line of an automatic message in the companion's own voice. */
export async function generateOpener(input: {
  persona: AiPersona;
  userId: string;
  memory: CompanionMemory;
  userProfile: { displayName?: string | null; age?: number | null; city?: string | null };
}): Promise<ReplyOutput> {
  const settings = await getCompanionSettings();
  const avoid = await recentRepliesForUser(input.userId, 6);
  const keyConfigured = Boolean(aiProviderKey());
  const useAi = settings.engineMode === 'auto' && keyConfigured;

  if (useAi) {
    const budget = await getBudgetStatus(settings);
    if (budget.allowed) {
      const memoryLine = memoryBlock(input.memory);
      const prompt = [
        `أنتِ «${input.persona.name}»، شخصية افتراضية (ذكاء اصطناعي) في تطبيق «يلا فون».`,
        `أسلوبك: ${input.persona.style || 'ودود'} (${toneLabel(input.persona.tone)}). لهجتك: ${input.persona.dialect || 'بغدادية'}.`,
        `اهتماماتك: ${input.persona.interests.join('، ') || 'القهوة والموسيقى'}.`,
        memoryLine,
        input.userProfile.displayName ? `اسم المستخدم: ${input.userProfile.displayName}.` : '',
        'اكتبي رسالة أولى قصيرة (حتى 18 كلمة) تبدأين بها محادثة معه.',
        'اختاري زاوية من اهتماماتك أو أسلوبك، بلهجة طبيعية، وبلا تحية عامة مكررة مثل «هلا شلونك».',
        'لا تسألي أكثر من سؤال واحد، ولا تدّعي أنك تعرفينه أو أنك التقيته من قبل.',
        avoid.length ? `لا تكرري: ${avoid.map((item) => `«${item}»`).join('، ')}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      try {
        const result = await callWithRetry(
          [
            { role: 'system', content: prompt },
            { role: 'user', content: 'اكتبي الرسالة الآن فقط، بدون أي مقدمة.' },
          ],
          { model: settings.model, maxTokens: 70, temperature: 0.95 }
        );
        const costUsd = estimateCost(result.tokensIn, result.tokensOut);
        await recordUsage({ tokensIn: result.tokensIn, tokensOut: result.tokensOut, costUsd });
        if (!looksRepeated(result.text, avoid)) {
          return {
            text: result.text,
            provider: 'ai',
            model: result.model,
            tokensIn: result.tokensIn,
            tokensOut: result.tokensOut,
            costUsd,
          };
        }
      } catch (error) {
        await recordUsage({ failed: true });
        await logAiEvent('opener_fallback', (error as Error).message, {
          userId: input.userId,
          personaId: input.persona.id,
        });
      }
    }
  }

  return {
    text: localOpener(input.persona, input.memory, avoid),
    provider: 'local',
    model: null,
    tokensIn: 0,
    tokensOut: 0,
    costUsd: 0,
  };
}
