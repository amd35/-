/**
 * «إعدادات قسم الألعاب» — the one board the administration publishes for the games
 * hub: the game cards, the section switches and the reward overrides.
 *
 * It holds **no rule and no price**. The entry fee a table really charges lives in
 * `ludo_settings` / `game_settings`, a match result lives in the games' own engines,
 * and every number the hub prints is computed from the real game tables. This file
 * only decides what the hub *shows* — which cards exist, their name/description/
 * cover, which sections appear, and what a completed mission or an achievement pays
 * (the override is read by `gameProgress.ts`, so the claim pays the published value).
 *
 * The published config is cached for a few seconds and `saveGamesHubConfig()`
 * broadcasts `games:hub`, so a save reaches every open phone without an app update.
 */
import { one } from './db';
import { broadcast } from './realtime';
import { HttpError } from './utils';

export interface GamesHubCard {
  key: string;
  nameAr: string;
  nameEn: string;
  desc: string;
  cover: string;
  /** The game's real screen. `null` = no engine yet, drawn as «قريباً». */
  to: string | null;
  enabled: boolean;
  hot: boolean;
}

export interface GamesHubConfig {
  version: number;
  publishedAt: string | null;
  cards: GamesHubCard[];
  tasks: { daily: boolean; weekly: boolean; login: boolean; dice: boolean; wins: boolean };
  achievements: { enabled: boolean };
  rooms: { enabled: boolean; quickJoin: boolean; createRoom: boolean; search: boolean };
  effects: { snow: boolean; stars: boolean };
  /** `"<game>:<mission>"` → gold a completed mission pays. */
  rewards: Record<string, number>;
  /** `"<game>:<achievement>"` → points an achievement pays. */
  points: Record<string, number>;
}

/** The cards shipped with the hub — the reference board's six games. */
export const DEFAULT_CARDS: GamesHubCard[] = [
  {
    key: 'ludo',
    nameAr: 'لودو',
    nameEn: 'Ludo',
    desc: 'طاولة ملكية من 2 إلى 4 لاعبين',
    cover: '/games/covers/ludo.jpg',
    to: '/ludo',
    enabled: true,
    hot: true,
  },
  {
    key: 'cards',
    nameAr: 'يلا كاردز',
    nameEn: 'Yalla Cards',
    desc: 'أوراق يلا فون — قيد التطوير',
    cover: '/games/covers/yalla-cards.jpg',
    to: null,
    enabled: true,
    hot: false,
  },
  {
    key: 'jackaroo',
    nameAr: 'جاكارو',
    nameEn: 'Jackaroo',
    desc: 'فرق الثنائي وأربعة أحجار لكل لاعب',
    cover: '/games/covers/jackaroo.jpg',
    to: '/jackaroo',
    enabled: true,
    hot: true,
  },
  {
    key: 'kerm',
    nameAr: 'كيرم',
    nameEn: 'Kerm',
    desc: 'طاولة كيرم كلاسيكية بالعملات',
    cover: '/games/covers/kerm.jpg',
    to: '/game',
    enabled: true,
    hot: false,
  },
  {
    key: 'umalhajar',
    nameAr: 'أم الحجار',
    nameEn: 'Um Alhajar',
    desc: 'أم الحجار — قيد التطوير',
    cover: '/games/covers/um-alhajar.jpg',
    to: null,
    enabled: true,
    hot: false,
  },
  {
    key: 'tavla',
    nameAr: 'طاولة',
    nameEn: 'Tavla',
    desc: 'الطاولة الشعبية — قيد التطوير',
    cover: '/games/covers/tavla.jpg',
    to: null,
    enabled: true,
    hot: false,
  },
];

/** A card can only open a screen that really exists in the app's router. */
export const CARD_ROUTES = ['/ludo', '/jackaroo', '/game', '/bet-games'] as const;

/** The artwork shipped inside the app, offered as ready covers in the panel. */
export const SHIPPED_COVERS = [
  '/games/covers/ludo.jpg',
  '/games/covers/jackaroo.jpg',
  '/games/covers/kerm.jpg',
  '/games/covers/yalla-cards.jpg',
  '/games/covers/um-alhajar.jpg',
  '/games/covers/tavla.jpg',
];

export const GAMES_HUB_DEFAULTS: Omit<GamesHubConfig, 'version' | 'publishedAt'> = {
  cards: DEFAULT_CARDS,
  tasks: { daily: true, weekly: true, login: true, dice: true, wins: true },
  achievements: { enabled: true },
  rooms: { enabled: true, quickJoin: true, createRoom: true, search: true },
  effects: { snow: true, stars: true },
  rewards: {},
  points: {},
};

const MAX_CARDS = 12;
const CACHE_MS = 8_000;

function text(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

function bool(value: unknown, fallback: boolean): boolean {
  return value === undefined ? fallback : Boolean(value);
}

function cover(value: unknown, fallback: string): string {
  const raw = text(value, 400);
  if (!raw) return fallback;
  if (!/^(\/|https?:\/\/)/.test(raw)) return fallback;
  return raw;
}

function slug(value: unknown): string {
  return text(value, 40)
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
}

function route(value: unknown): string | null {
  const raw = text(value, 40);
  if (!raw) return null;
  return (CARD_ROUTES as readonly string[]).includes(raw) ? raw : null;
}

function amountMap(value: unknown, max: number): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const name = text(key, 60);
    if (!/^[a-z]+:[a-z0-9_]+$/i.test(name)) continue;
    const amount = Math.trunc(Number(raw));
    if (!Number.isFinite(amount) || amount < 0 || amount > max) continue;
    out[name] = amount;
  }
  return out;
}

/** One card, validated. An unknown key is refused instead of silently renamed. */
function readCard(raw: unknown, fallback?: GamesHubCard): GamesHubCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as Record<string, unknown>;
  const key = slug(body.key ?? fallback?.key);
  if (!key) return null;
  const nameAr = text(body.nameAr ?? fallback?.nameAr, 40) || fallback?.nameAr || key;
  return {
    key,
    nameAr,
    nameEn: text(body.nameEn ?? fallback?.nameEn, 40) || fallback?.nameEn || nameAr,
    desc: text(body.desc ?? fallback?.desc, 120),
    cover: cover(body.cover ?? fallback?.cover, fallback?.cover || SHIPPED_COVERS[0]),
    to: body.to === undefined ? (fallback?.to ?? null) : route(body.to),
    enabled: bool(body.enabled, fallback?.enabled ?? true),
    hot: bool(body.hot, fallback?.hot ?? false),
  };
}

/**
 * The whole config, validated field by field: a hand-edited row (or an old saved
 * payload) can never reach a client with an unknown route or a broken shape.
 */
export function sanitizeConfig(
  raw: unknown,
  version = 1,
  publishedAt: string | null = null
): GamesHubConfig {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const incomingCards = Array.isArray(body.cards) ? body.cards : [];
  const cards: GamesHubCard[] = [];
  const seen = new Set<string>();

  for (const entry of incomingCards) {
    const card = readCard(entry);
    if (!card || seen.has(card.key)) continue;
    seen.add(card.key);
    cards.push(card);
    if (cards.length >= MAX_CARDS) break;
  }
  // A board that lost every card (a fresh row, or an old payload) shows the shipped ones.
  const finalCards = cards.length ? cards : DEFAULT_CARDS;

  const tasks = body.tasks ?? {};
  const achievements = body.achievements ?? {};
  const rooms = body.rooms ?? {};
  const effects = body.effects ?? {};

  return {
    version: Math.max(1, Math.trunc(Number(version) || 1)),
    publishedAt,
    cards: finalCards,
    tasks: {
      daily: bool(tasks.daily, true),
      weekly: bool(tasks.weekly, true),
      login: bool(tasks.login, true),
      dice: bool(tasks.dice, true),
      wins: bool(tasks.wins, true),
    },
    achievements: { enabled: bool(achievements.enabled, true) },
    rooms: {
      enabled: bool(rooms.enabled, true),
      quickJoin: bool(rooms.quickJoin, true),
      createRoom: bool(rooms.createRoom, true),
      search: bool(rooms.search, true),
    },
    effects: { snow: bool(effects.snow, true), stars: bool(effects.stars, true) },
    rewards: amountMap(body.rewards, 10_000_000),
    points: amountMap(body.points, 100_000),
  };
}

interface SettingsRow {
  config: unknown;
  version: number;
  published_at: string | null;
}

let cache: { at: number; value: GamesHubConfig } | null = null;

async function readRow(): Promise<SettingsRow> {
  const row = await one<SettingsRow>(
    'SELECT config, version, published_at FROM games_hub_settings WHERE id = true'
  );
  return row ?? { config: {}, version: 1, published_at: null };
}

/** The published board (cached for a few seconds; every read is validated). */
export async function getGamesHubConfig(force = false): Promise<GamesHubConfig> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const row = await readRow();
  const value = sanitizeConfig(
    row.config,
    row.version,
    row.published_at ? new Date(row.published_at).toISOString() : null
  );
  cache = { at: Date.now(), value };
  return value;
}

/** Saves and publishes in one write, then tells every open screen to refresh. */
export async function saveGamesHubConfig(body: unknown, actor: string | null): Promise<GamesHubConfig> {
  const current = await getGamesHubConfig(true);
  const next = sanitizeConfig(body, current.version, current.publishedAt);
  const saved = await one<SettingsRow>(
    `UPDATE games_hub_settings
        SET config = $1::jsonb,
            version = version + 1,
            published_at = now(),
            updated_at = now()
      WHERE id = true
      RETURNING config, version, published_at`,
    [JSON.stringify({ ...next, version: undefined, publishedAt: undefined })]
  );
  cache = null;
  const value = sanitizeConfig(
    saved?.config ?? {},
    saved?.version ?? current.version + 1,
    saved?.published_at ? new Date(saved.published_at).toISOString() : new Date().toISOString()
  );
  broadcast('games:hub', { version: value.version, publishedAt: value.publishedAt, actor });
  return value;
}

/** Back to the shipped board (the games themselves are never touched). */
export async function resetGamesHubConfig(actor: string | null): Promise<GamesHubConfig> {
  return saveGamesHubConfig(GAMES_HUB_DEFAULTS, actor);
}

/** What `gameProgress.ts` pays: the admin's override, else the code's own number. */
export async function progressOverrides(): Promise<{
  rewards: Record<string, number>;
  points: Record<string, number>;
}> {
  const config = await getGamesHubConfig();
  return { rewards: config.rewards, points: config.points };
}

/** Router guard for a card edit: a missing card is a clean 404. */
export function requireCard(config: GamesHubConfig, key: unknown): GamesHubCard {
  const found = config.cards.find((card) => card.key === slug(key));
  if (!found) throw new HttpError(404, 'البطاقة غير موجودة', 'card_not_found');
  return found;
}
