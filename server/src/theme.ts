import { one, q } from './db';
import { broadcast } from './realtime';
import { HttpError } from './utils';

/**
 * «ألوان التطبيق» — the General Admin's colour board.
 *
 * The whole interface is painted from a small set of CSS variables (`web/src/styles.css`
 * `:root`). The admin picks the colours of those variables, and every screen — headers,
 * cards, fields, buttons, sheets, the room stage — follows without a rebuild: the client
 * applies the map to `document.documentElement` and reloads it on the realtime `theme`
 * event.
 *
 * Only the tokens listed here are editable, so a save can never inject an arbitrary
 * CSS variable. The stored map lives in one `app_settings` row (`app_theme`); a token the
 * admin never touched keeps its code default.
 */

export interface ThemeToken {
  /** CSS variable name without the leading `--`. */
  key: string;
  label: string;
  group: string;
  /** Code default — the value the stylesheet ships with. */
  default: string;
}

export const THEME_TOKENS: ThemeToken[] = [
  // الهوية
  { key: 'pink', label: 'الأزرق الثلجي العميق', group: 'هوية التطبيق', default: '#79bde0' },
  { key: 'pink-bright', label: 'الأزرق السماوي المتجمد', group: 'هوية التطبيق', default: '#a9ddf5' },
  { key: 'pink-soft', label: 'الأزرق الشفاف', group: 'هوية التطبيق', default: '#ddf4ff' },
  { key: 'pink-pale', label: 'الأزرق الثلجي الباهت', group: 'هوية التطبيق', default: '#eaf7ff' },
  { key: 'magenta', label: 'الأزرق الجليدي الداكن', group: 'هوية التطبيق', default: '#367fa8' },
  { key: 'violet', label: 'الأزرق الجليدي', group: 'هوية التطبيق', default: '#6bb2d6' },
  { key: 'violet-bright', label: 'الأزرق الجليدي الفاتح', group: 'هوية التطبيق', default: '#a9ddf5' },
  { key: 'violet-deep', label: 'الأزرق الجليدي الغامق', group: 'هوية التطبيق', default: '#367fa8' },
  { key: 'violet-soft', label: 'الأزرق الجليدي الناعم', group: 'هوية التطبيق', default: '#cfe9f8' },
  { key: 'blue', label: 'الأزرق المتوسط', group: 'هوية التطبيق', default: '#4e9bc4' },
  { key: 'gold', label: 'الفضي الجليدي', group: 'هوية التطبيق', default: '#c9d5df' },
  { key: 'gold-bright', label: 'الأبيض الثلجي', group: 'هوية التطبيق', default: '#f8fcff' },
  { key: 'gold-soft', label: 'الفضي الناعم', group: 'هوية التطبيق', default: '#c9d5df' },
  { key: 'gold-pale', label: 'الفضي الباهت', group: 'هوية التطبيق', default: '#eaf7ff' },
  { key: 'gold-deep', label: 'الفضي الغامق', group: 'هوية التطبيق', default: '#8faec0' },
  { key: 'gold-ink', label: 'النص فوق الفضي', group: 'هوية التطبيق', default: '#0a2637' },
  { key: 'green', label: 'النجاح (فيروزي ثلجي)', group: 'هوية التطبيق', default: '#2fb3c4' },
  { key: 'red', label: 'الخطأ (أحمر بارد)', group: 'هوية التطبيق', default: '#e4636f' },

  // الخلفيات والأسطح
  { key: 'bg', label: 'خلفية التطبيق', group: 'الخلفيات والأسطح', default: '#071a26' },
  { key: 'bg-2', label: 'الخلفية الثانية', group: 'الخلفيات والأسطح', default: '#0b2a3c' },
  { key: 'bg-3', label: 'الخلفية الثالثة', group: 'الخلفيات والأسطح', default: '#103a52' },
  { key: 'surface', label: 'البطاقات والحقول', group: 'الخلفيات والأسطح', default: '#f8fcff' },

  // النصوص
  { key: 'text', label: 'النص الأساسي', group: 'النصوص', default: '#f8fcff' },
  { key: 'muted', label: 'النص الثانوي', group: 'النصوص', default: '#a9c4d4' },
  { key: 'muted-2', label: 'النص الخافت', group: 'النصوص', default: '#7c9caf' },
];

export const THEME_DEFAULTS: Record<string, string> = Object.fromEntries(
  THEME_TOKENS.map((token) => [token.key, token.default])
);

export interface ThemePreset {
  key: string;
  /** Arabic name shown on the template card. */
  label: string;
  emoji: string;
  hint: string;
  /** The whole palette — every token, so one tap recolours the entire app. */
  colors: Record<string, string>;
}

/**
 * «قوالب جاهزة» — ready-made palettes the General Admin applies with one tap.
 *
 * A template is a complete token map (not a patch), so the app never keeps a colour
 * from the previous look. `ice` is the shipped palette; the rest are the reference
 * themes (green, fire, gold, black, white).
 */
export const THEME_PRESETS: ThemePreset[] = [
  {
    key: 'ice',
    label: 'قالب الأزرق الثلجي العميق',
    emoji: '❄️',
    hint: 'DEEP ICE BLUE — هوية التطبيق الرسمية',
    colors: { ...THEME_DEFAULTS },
  },
  {
    key: 'green',
    label: 'قالب حشيشي',
    emoji: '🌿',
    hint: 'أخضر غامق بلمسة ليموني',
    colors: {
      pink: '#2ecc71',
      'pink-bright': '#58e08d',
      'pink-soft': '#a7f3c6',
      'pink-pale': '#e6fbf0',
      magenta: '#1faa5c',
      violet: '#34d399',
      'violet-bright': '#6ee7b7',
      'violet-deep': '#14804a',
      'violet-soft': '#b7f0d4',
      blue: '#16a34a',
      gold: '#b9f36a',
      'gold-bright': '#d9ff9e',
      'gold-soft': '#a8e07a',
      'gold-pale': '#efffdc',
      'gold-deep': '#7ba83f',
      'gold-ink': '#10230a',
      green: '#22c55e',
      red: '#ef4444',
      bg: '#04100a',
      'bg-2': '#082014',
      'bg-3': '#0d2c1b',
      surface: '#ffffff',
      text: '#f0fff6',
      muted: '#9dc7ae',
      'muted-2': '#6f9a80',
    },
  },
  {
    key: 'fire',
    label: 'قالب ناري',
    emoji: '🔥',
    hint: 'برتقالي ونار على خلفية سوداء',
    colors: {
      pink: '#ff6a2b',
      'pink-bright': '#ff9152',
      'pink-soft': '#ffbf94',
      'pink-pale': '#ffe7d6',
      magenta: '#e0451a',
      violet: '#ff8a3d',
      'violet-bright': '#ffab63',
      'violet-deep': '#a8320c',
      'violet-soft': '#ffd2b0',
      blue: '#d13b13',
      gold: '#ffb03a',
      'gold-bright': '#ffd06a',
      'gold-soft': '#ffc98a',
      'gold-pale': '#fff0d4',
      'gold-deep': '#b87414',
      'gold-ink': '#2b1203',
      green: '#22c55e',
      red: '#ff3b30',
      bg: '#120503',
      'bg-2': '#220907',
      'bg-3': '#33100b',
      surface: '#ffffff',
      text: '#fff4ee',
      muted: '#d6a292',
      'muted-2': '#a87a6b',
    },
  },
  {
    key: 'gold',
    label: 'قالب ذهبي',
    emoji: '👑',
    hint: 'ذهبي ملكي على أسود',
    colors: {
      pink: '#e6b23c',
      'pink-bright': '#ffd76a',
      'pink-soft': '#ffe6a8',
      'pink-pale': '#fff6da',
      magenta: '#c9962a',
      violet: '#f0c65a',
      'violet-bright': '#ffe08a',
      'violet-deep': '#9c7418',
      'violet-soft': '#ffeeb8',
      blue: '#b8871f',
      gold: '#ffd75e',
      'gold-bright': '#fff0a8',
      'gold-soft': '#f3d489',
      'gold-pale': '#fff8dd',
      'gold-deep': '#a8791b',
      'gold-ink': '#2a1d02',
      green: '#34c759',
      red: '#ef4444',
      bg: '#0d0a03',
      'bg-2': '#1a1305',
      'bg-3': '#241b08',
      surface: '#ffffff',
      text: '#fffaf0',
      muted: '#cbb387',
      'muted-2': '#9d8862',
    },
  },
  {
    key: 'black',
    label: 'قالب اسود',
    emoji: '🖤',
    hint: 'أسود صافٍ بلمسة فضية',
    colors: {
      pink: '#b9c2cc',
      'pink-bright': '#d8dee6',
      'pink-soft': '#e8ecf1',
      'pink-pale': '#f5f7f9',
      magenta: '#8c96a3',
      violet: '#aab4c0',
      'violet-bright': '#cdd5df',
      'violet-deep': '#5f6874',
      'violet-soft': '#dfe5ec',
      blue: '#8f9aa8',
      gold: '#d7dde4',
      'gold-bright': '#f2f5f8',
      'gold-soft': '#c8d0d8',
      'gold-pale': '#f0f3f6',
      'gold-deep': '#8d97a2',
      'gold-ink': '#10151a',
      green: '#22c55e',
      red: '#ef4444',
      bg: '#000000',
      'bg-2': '#0a0a0a',
      'bg-3': '#141414',
      surface: '#ffffff',
      text: '#f7f9fb',
      muted: '#a2abb5',
      'muted-2': '#747d87',
    },
  },
  {
    key: 'white',
    label: 'قالب ابيض',
    emoji: '🤍',
    hint: 'خلفية فاتحة ونصوص غامقة',
    colors: {
      pink: '#2f7fe0',
      'pink-bright': '#5a9df0',
      'pink-soft': '#a9c9f5',
      'pink-pale': '#e7f0fd',
      magenta: '#1f6fd0',
      violet: '#4a8ee8',
      'violet-bright': '#7cb0f2',
      'violet-deep': '#1b5aa8',
      'violet-soft': '#c6ddfa',
      blue: '#2563eb',
      gold: '#d9a02b',
      'gold-bright': '#f0be4a',
      'gold-soft': '#f5d489',
      'gold-pale': '#fff6df',
      'gold-deep': '#a8791b',
      'gold-ink': '#3a2606',
      green: '#16a34a',
      red: '#dc2626',
      bg: '#f2f5f9',
      'bg-2': '#e8eef6',
      'bg-3': '#dfe7f1',
      // A light screen needs dark overlays: --card/--line are mixed from --surface.
      surface: '#0b1220',
      text: '#101a26',
      muted: '#56657a',
      'muted-2': '#7d8b9e',
    },
  },
];

/** A template without its palette, plus four swatches for the card. */
export function themePresetsForClient() {
  return THEME_PRESETS.map(({ colors, ...preset }) => ({
    ...preset,
    preview: [colors.pink, colors.violet, colors.gold, colors.bg],
  }));
}

const SETTINGS_KEY = 'app_theme';
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** Every editable colour with the admin's value applied on top of the defaults. */
export async function readTheme(): Promise<Record<string, string>> {
  const row = await one<{ value: unknown }>('SELECT value FROM app_settings WHERE key = $1', [SETTINGS_KEY]);
  const stored = (row?.value ?? {}) as Record<string, unknown>;
  const colors: Record<string, string> = { ...THEME_DEFAULTS };
  for (const token of THEME_TOKENS) {
    const value = stored[token.key];
    if (typeof value === 'string' && HEX_COLOR.test(value)) colors[token.key] = value.toLowerCase();
  }
  return colors;
}

/** Saves the colours the admin sent; unknown tokens are ignored, bad values refused. */
export async function updateTheme(input: unknown): Promise<Record<string, string>> {
  const patch = (input ?? {}) as Record<string, unknown>;
  const colors = await readTheme();
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in THEME_DEFAULTS)) continue;
    const text = String(value ?? '').trim();
    if (!HEX_COLOR.test(text)) throw new HttpError(400, 'Invalid color value', 'invalid_color');
    colors[key] = text.toLowerCase();
  }

  await q(
    `INSERT INTO app_settings (key, value) VALUES ($1, $2::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, updated_at = now()`,
    [SETTINGS_KEY, JSON.stringify(colors)]
  );
  broadcast('theme', {});
  return colors;
}

/** Back to the shipped palette. */
export async function resetTheme(): Promise<Record<string, string>> {
  await q('DELETE FROM app_settings WHERE key = $1', [SETTINGS_KEY]);
  broadcast('theme', {});
  return { ...THEME_DEFAULTS };
}

/** Applies a ready-made template — a complete palette, published exactly like a save. */
export async function applyThemePreset(key: string): Promise<Record<string, string>> {
  const preset = THEME_PRESETS.find((entry) => entry.key === key);
  if (!preset) throw new HttpError(404, 'Unknown theme template', 'unknown_preset');
  return updateTheme(preset.colors);
}

/** The template a palette exactly matches, so the panel can mark it as applied. */
export function matchThemePreset(colors: Record<string, string>): string | null {
  const found = THEME_PRESETS.find((preset) =>
    Object.entries(preset.colors).every(
      ([key, value]) => (colors[key] ?? '').toLowerCase() === value.toLowerCase()
    )
  );
  return found?.key ?? null;
}
