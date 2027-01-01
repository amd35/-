import { one, q } from './db';
import { broadcast } from './realtime';
import { HttpError } from './utils';

/**
 * «فقاعات الدردشة» — the room chat's bubble system.
 *
 * Seven looks live here (royal gold, romantic rose, neon violet, ice crystal,
 * emerald, black-and-gold and the VIP bubble), and every one of them is painted
 * from four colours the General Admin owns: background, frame, text and glow.
 * The client keeps them as CSS variables (`--cb-<key>-bg` …), so a save repaints
 * every open room chat through the realtime `chat_bubbles` event without a reload.
 *
 * The stored map lives in one `app_settings` row (`chat_bubbles`); a colour the
 * admin never touched keeps its code default. A member's bubble is chosen by the
 * server data itself (VIP subscription, royal level, official rank) and, for
 * everyone else, by a stable hash of their account id — the same member always
 * wears the same colour, and a reload never reshuffles the chat.
 */

export type BubbleKey = 'royal' | 'rose' | 'neon' | 'ice' | 'emerald' | 'black' | 'vip';

export interface BubbleColors {
  /** Bubble fill. */
  bg: string;
  /** Frame + sheen colour. */
  border: string;
  /** Message ink. */
  text: string;
  /** Glow around the frame. */
  glow: string;
}

export interface BubbleSkin {
  key: BubbleKey;
  label: string;
  hint: string;
  emoji: string;
  defaults: BubbleColors;
}

export const BUBBLE_SKINS: BubbleSkin[] = [
  {
    key: 'royal',
    label: 'ذهبية ملكية',
    hint: 'إطار مضيء وذهب ملكي',
    emoji: '👑',
    defaults: { bg: '#3a2a08', border: '#f6d27a', text: '#fff3d0', glow: '#ffcf5c' },
  },
  {
    key: 'rose',
    label: 'وردية رومانسية',
    hint: 'قلوب عائمة حول الفقاعة',
    emoji: '💗',
    defaults: { bg: '#4a1230', border: '#ff9ecb', text: '#ffe6f2', glow: '#ff5fa2' },
  },
  {
    key: 'neon',
    label: 'بنفسجية نيون',
    hint: 'توهج نيون بنفسجي',
    emoji: '💜',
    defaults: { bg: '#2a0f52', border: '#b46bff', text: '#efe0ff', glow: '#a94dff' },
  },
  {
    key: 'ice',
    label: 'زرقاء ثلجية',
    hint: 'كريستال ثلجي شفاف',
    emoji: '❄️',
    defaults: { bg: '#0d2b40', border: '#a9ddf5', text: '#e8f9ff', glow: '#6fd0ff' },
  },
  {
    key: 'emerald',
    label: 'خضراء زمردية',
    hint: 'زمرد بلمعة ناعمة',
    emoji: '💚',
    defaults: { bg: '#0c2f24', border: '#5fe3a1', text: '#e3fff2', glow: '#35d68a' },
  },
  {
    key: 'black',
    label: 'سوداء فاخرة',
    hint: 'أسود بلمسات ذهبية — للإدارة والرتب',
    emoji: '🖤',
    defaults: { bg: '#0a0a0c', border: '#d8b45c', text: '#f7ecd0', glow: '#c9a24a' },
  },
  {
    key: 'vip',
    label: 'فقاعة VIP',
    hint: 'لأصحاب المستويات العليا واشتراك VIP',
    emoji: '⭐',
    defaults: { bg: '#160a2e', border: '#ffd75e', text: '#fff6dd', glow: '#ffb84d' },
  },
];

const SETTINGS_KEY = 'chat_bubbles';
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const COLOR_FIELDS: (keyof BubbleColors)[] = ['bg', 'border', 'text', 'glow'];

/** Royal level that unlocks the VIP bubble on its own (a VIP subscription always does). */
export const DEFAULT_VIP_MIN_LEVEL = 20;

export const BUBBLE_DEFAULTS: Record<BubbleKey, BubbleColors> = Object.fromEntries(
  BUBBLE_SKINS.map((skin) => [skin.key, { ...skin.defaults }])
) as Record<BubbleKey, BubbleColors>;

export interface BubbleSettings {
  colors: Record<BubbleKey, BubbleColors>;
  vipMinLevel: number;
}

export async function readChatBubbles(): Promise<BubbleSettings> {
  const row = await one<{ value: unknown }>('SELECT value FROM app_settings WHERE key = $1', [SETTINGS_KEY]);
  const stored = (row?.value ?? {}) as { colors?: Record<string, unknown>; vipMinLevel?: unknown };
  const colors = {} as Record<BubbleKey, BubbleColors>;
  for (const skin of BUBBLE_SKINS) {
    const saved = (stored.colors?.[skin.key] ?? {}) as Record<string, unknown>;
    const next = { ...skin.defaults };
    for (const field of COLOR_FIELDS) {
      const value = saved[field];
      if (typeof value === 'string' && HEX_COLOR.test(value)) next[field] = value.toLowerCase();
    }
    colors[skin.key] = next;
  }
  const min = Number(stored.vipMinLevel);
  const vipMinLevel =
    Number.isFinite(min) && min >= 1 && min <= 100 ? Math.round(min) : DEFAULT_VIP_MIN_LEVEL;
  return { colors, vipMinLevel };
}

/** Only the seven known bubbles and their four colours can ever be written. */
export async function updateChatBubbles(input: unknown): Promise<BubbleSettings> {
  const patch = (input ?? {}) as { colors?: Record<string, unknown>; vipMinLevel?: unknown };
  const current = await readChatBubbles();
  const next: BubbleSettings = { colors: { ...current.colors }, vipMinLevel: current.vipMinLevel };

  for (const [key, value] of Object.entries(patch.colors ?? {})) {
    const skin = BUBBLE_SKINS.find((item) => item.key === key);
    if (!skin) continue;
    const fields = (value ?? {}) as Record<string, unknown>;
    const colors = { ...next.colors[skin.key] };
    for (const field of COLOR_FIELDS) {
      if (fields[field] === undefined) continue;
      const text = String(fields[field] ?? '').trim();
      if (!HEX_COLOR.test(text)) throw new HttpError(400, 'Invalid color value', 'invalid_color');
      colors[field] = text.toLowerCase();
    }
    next.colors[skin.key] = colors;
  }

  if (patch.vipMinLevel !== undefined) {
    const min = Number(patch.vipMinLevel);
    if (!Number.isFinite(min) || min < 1 || min > 100) {
      throw new HttpError(400, 'Invalid VIP level', 'invalid_vip_level');
    }
    next.vipMinLevel = Math.round(min);
  }

  await q(
    `INSERT INTO app_settings (key, value) VALUES ($1, $2::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, updated_at = now()`,
    [SETTINGS_KEY, JSON.stringify(next)]
  );
  broadcast('chat_bubbles', {});
  return next;
}

export async function resetChatBubbles(): Promise<BubbleSettings> {
  await q('DELETE FROM app_settings WHERE key = $1', [SETTINGS_KEY]);
  broadcast('chat_bubbles', {});
  return {
    colors: Object.fromEntries(
      BUBBLE_SKINS.map((skin) => [skin.key, { ...skin.defaults }])
    ) as Record<BubbleKey, BubbleColors>,
    vipMinLevel: DEFAULT_VIP_MIN_LEVEL,
  };
}
