import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api } from './api';
import { useRealtime } from './realtime';
import type { RoomMessageData } from '../components/RoomGiftSheet';

/**
 * «فقاعات الدردشة» — the room chat's bubble palette.
 *
 * `GET /api/chat-bubbles` returns the seven looks and the four colours each one is
 * painted from. They are written onto `document.documentElement` as
 * `--cb-<key>-bg|border|text|glow`, so the stylesheet paints every bubble from the
 * admin's own values. Saving in the admin panel pushes a realtime `chat_bubbles`
 * event, so every open room chat recolours without a reload.
 */

export type BubbleKey = 'royal' | 'rose' | 'neon' | 'ice' | 'emerald' | 'black' | 'vip';

export interface BubbleColors {
  bg: string;
  border: string;
  text: string;
  glow: string;
}

export interface BubbleSkin {
  key: BubbleKey;
  label: string;
  hint: string;
  emoji: string;
  defaults: BubbleColors;
}

export interface BubblePalette {
  styles: BubbleSkin[];
  colors: Record<string, BubbleColors>;
  vipMinLevel: number;
}

interface BubbleValue extends BubblePalette {
  reload: () => Promise<void>;
}

const BubbleContext = createContext<BubbleValue | null>(null);

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const FIELDS: (keyof BubbleColors)[] = ['bg', 'border', 'text', 'glow'];

/** Paints a palette on the document root. Bad values are ignored, never injected. */
export function applyBubbleColors(colors: Record<string, BubbleColors>) {
  const root = document.documentElement;
  for (const [key, value] of Object.entries(colors)) {
    for (const field of FIELDS) {
      const color = value?.[field];
      if (typeof color !== 'string' || !HEX_COLOR.test(color)) continue;
      root.style.setProperty(`--cb-${key}-${field}`, color);
    }
  }
}

/** The five colours handed out to ordinary members, in a stable order. */
const MEMBER_KEYS: BubbleKey[] = ['royal', 'rose', 'neon', 'ice', 'emerald'];

/**
 * Which bubble a message wears. VIP members and high royal levels get the VIP
 * bubble, official ranks get the black-and-gold one, and everyone else keeps a
 * colour of their own — derived from their account id, so it never changes.
 */
export function bubbleKeyFor(
  message: Pick<RoomMessageData, 'userId' | 'level' | 'vip' | 'rank'>,
  vipMinLevel: number
): BubbleKey {
  if (message.vip) return 'vip';
  if ((message.level ?? 0) >= vipMinLevel) return 'vip';
  if (message.rank) return 'black';
  // FNV-1a: a real avalanche, so neighbouring account ids do not share a colour.
  let hash = 2166136261;
  for (let index = 0; index < message.userId.length; index += 1) {
    hash ^= message.userId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return MEMBER_KEYS[(hash >>> 0) % MEMBER_KEYS.length];
}

export function ChatBubblesProvider({ children }: { children: ReactNode }) {
  const [palette, setPalette] = useState<BubblePalette>({ styles: [], colors: {}, vipMinLevel: 20 });
  const { on } = useRealtime();

  const reload = useCallback(async () => {
    try {
      const response = await api<BubblePalette>('/chat-bubbles');
      setPalette(response);
      applyBubbleColors(response.colors);
    } catch {
      /* keep the shipped bubbles when the API is unreachable */
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => on('chat_bubbles', () => void reload()), [on, reload]);

  const value = useMemo(() => ({ ...palette, reload }), [palette, reload]);
  return <BubbleContext.Provider value={value}>{children}</BubbleContext.Provider>;
}

export function useChatBubbles(): BubbleValue {
  const context = useContext(BubbleContext);
  if (!context) throw new Error('useChatBubbles must be used inside ChatBubblesProvider');
  return context;
}
