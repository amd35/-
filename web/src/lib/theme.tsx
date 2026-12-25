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

/**
 * «ألوان التطبيق» — the General Admin's palette.
 *
 * `GET /api/theme` returns every editable colour token (the same names as the CSS
 * variables in `styles.css`). Applying them to `document.documentElement` repaints the
 * whole app — headers, cards, fields, buttons, sheets and the room stage — because the
 * stylesheet is written against those variables. Saving in the admin panel pushes a
 * realtime `theme` event, so every open client recolours without a reload.
 */

export type ThemeColors = Record<string, string>;

interface ThemeValue {
  colors: ThemeColors;
  reload: () => Promise<void>;
}

const ThemeContext = createContext<ThemeValue | null>(null);

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** Paints a palette on the document root. Bad values are ignored, never injected. */
export function applyThemeColors(colors: ThemeColors) {
  const root = document.documentElement;
  for (const [key, value] of Object.entries(colors)) {
    if (!HEX_COLOR.test(value)) continue;
    root.style.setProperty(`--${key}`, value);
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [colors, setColors] = useState<ThemeColors>({});
  const { on } = useRealtime();

  const reload = useCallback(async () => {
    try {
      const response = await api<{ colors: ThemeColors }>('/theme');
      setColors(response.colors);
      applyThemeColors(response.colors);
    } catch {
      /* keep the shipped palette when the API is unreachable */
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => on('theme', () => void reload()), [on, reload]);

  const value = useMemo(() => ({ colors, reload }), [colors, reload]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used inside ThemeProvider');
  return context;
}
