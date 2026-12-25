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
  { key: 'pink', label: 'الوردي الأساسي', group: 'هوية التطبيق', default: '#3d9fdd' },
  { key: 'pink-bright', label: 'الوردي الفاتح', group: 'هوية التطبيق', default: '#6cc4f7' },
  { key: 'pink-soft', label: 'الوردي الناعم', group: 'هوية التطبيق', default: '#a5daf9' },
  { key: 'pink-pale', label: 'الوردي الباهت', group: 'هوية التطبيق', default: '#e3f2fb' },
  { key: 'magenta', label: 'الماجنتا', group: 'هوية التطبيق', default: '#2f8ecb' },
  { key: 'violet', label: 'البنفسجي', group: 'هوية التطبيق', default: '#4fb0e8' },
  { key: 'violet-bright', label: 'البنفسجي الفاتح', group: 'هوية التطبيق', default: '#74c8f5' },
  { key: 'violet-deep', label: 'البنفسجي الغامق', group: 'هوية التطبيق', default: '#2a74a8' },
  { key: 'violet-soft', label: 'البنفسجي الناعم', group: 'هوية التطبيق', default: '#bfe6fa' },
  { key: 'blue', label: 'الأزرق', group: 'هوية التطبيق', default: '#2f86c9' },
  { key: 'gold', label: 'الذهبي', group: 'هوية التطبيق', default: '#8fd0f7' },
  { key: 'gold-bright', label: 'الذهبي الساطع', group: 'هوية التطبيق', default: '#cdeeff' },
  { key: 'gold-soft', label: 'الذهبي الفاتح', group: 'هوية التطبيق', default: '#b6dff5' },
  { key: 'gold-pale', label: 'الذهبي الباهت', group: 'هوية التطبيق', default: '#eaf8ff' },
  { key: 'gold-deep', label: 'الذهبي الغامق', group: 'هوية التطبيق', default: '#5aa5cc' },
  { key: 'gold-ink', label: 'النص فوق الذهبي', group: 'هوية التطبيق', default: '#06202f' },
  { key: 'green', label: 'الأخضر', group: 'هوية التطبيق', default: '#22c55e' },
  { key: 'red', label: 'الأحمر', group: 'هوية التطبيق', default: '#ef4444' },

  // الخلفيات والأسطح
  { key: 'bg', label: 'خلفية التطبيق', group: 'الخلفيات والأسطح', default: '#060b10' },
  { key: 'bg-2', label: 'الخلفية الثانية', group: 'الخلفيات والأسطح', default: '#0b1622' },
  { key: 'bg-3', label: 'الخلفية الثالثة', group: 'الخلفيات والأسطح', default: '#121c28' },
  { key: 'surface', label: 'البطاقات والحقول', group: 'الخلفيات والأسطح', default: '#ffffff' },

  // النصوص
  { key: 'text', label: 'النص الأساسي', group: 'النصوص', default: '#f5fafc' },
  { key: 'muted', label: 'النص الثانوي', group: 'النصوص', default: '#9cb4bd' },
  { key: 'muted-2', label: 'النص الخافت', group: 'النصوص', default: '#708891' },
];

export const THEME_DEFAULTS: Record<string, string> = Object.fromEntries(
  THEME_TOKENS.map((token) => [token.key, token.default])
);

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
