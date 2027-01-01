import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/ui';
import { applyThemeColors, useTheme } from '../../lib/theme';
import { AdminCard, Empty, useAdminData } from './shared';

interface ThemeToken {
  key: string;
  label: string;
  group: string;
  default: string;
}

interface ThemePreset {
  key: string;
  label: string;
  emoji: string;
  hint: string;
  /** Four swatches: primary, secondary, accent, background. */
  preview: string[];
}

interface Overview {
  tokens: ThemeToken[];
  colors: Record<string, string>;
  defaults: Record<string, string>;
  presets?: ThemePreset[];
  /** The template the current palette matches, if any. */
  preset?: string | null;
}

/**
 * «ألوان التطبيق» — the General Admin paints the whole app from one board.
 *
 * Every editable token is a CSS variable the stylesheet already uses, so a colour
 * change reaches headers, cards, fields, buttons, sheets and the room stage at once.
 * Editing previews live on the admin's own screen; «حفظ الألوان» publishes it to every
 * client (realtime `theme`), «الألوان الافتراضية» restores the shipped palette.
 */
export default function ThemeTab() {
  const toast = useToast();
  const { data, loading, reload } = useAdminData<Overview>('/admin/theme');
  const { colors: liveColors, reload: reloadLive } = useTheme();

  const [colors, setColors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [applied, setApplied] = useState<string | null>(null);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);

  useEffect(() => {
    if (data?.colors) setColors(data.colors);
  }, [data]);

  useEffect(() => {
    setApplied(data?.preset ?? null);
  }, [data?.preset]);

  // Leaving the tab without saving restores what the app really shows.
  useEffect(() => {
    return () => applyThemeColors(liveColors);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groups = useMemo(() => {
    const map = new Map<string, ThemeToken[]>();
    for (const token of data?.tokens ?? []) {
      const list = map.get(token.group) ?? [];
      list.push(token);
      map.set(token.group, list);
    }
    return [...map.entries()];
  }, [data]);

  const setColor = (key: string, value: string) => {
    setColors((current) => {
      const next = { ...current, [key]: value };
      applyThemeColors({ [key]: value });
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const valid = Object.fromEntries(
        Object.entries(colors).filter(([, value]) => /^#[0-9a-fA-F]{6}$/.test(value))
      );
      const response = await api<{ colors: Record<string, string> }>('/admin/theme', {
        method: 'PUT',
        admin: true,
        body: { colors: valid },
      });
      applyThemeColors(response.colors);
      await reloadLive();
      toast.push('تم حفظ ألوان التطبيق لكل المستخدمين', 'success');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  /** One tap: a ready-made template paints the whole app for every member. */
  const applyPreset = async (key: string) => {
    setApplyingKey(key);
    try {
      const response = await api<{ colors: Record<string, string> }>(`/admin/theme/preset/${key}`, {
        method: 'POST',
        admin: true,
      });
      setColors(response.colors);
      applyThemeColors(response.colors);
      setApplied(key);
      await reloadLive();
      toast.push('تم تطبيق القالب على كل التطبيق', 'success');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setApplyingKey(null);
    }
  };

  const reset = async () => {
    setResetting(true);
    try {
      const response = await api<{ colors: Record<string, string> }>('/admin/theme/reset', {
        method: 'POST',
        admin: true,
      });
      setColors(response.colors);
      applyThemeColors(response.colors);
      await reloadLive();
      toast.push('تمت إعادة الألوان الافتراضية', 'success');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setResetting(false);
    }
  };

  if (loading && !data) return <AdminCard title="ألوان التطبيق">…</AdminCard>;
  if (!data) return <Empty text="تعذر تحميل الألوان" />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <AdminCard
        title="ألوان التطبيق 🎨"
        subtitle="اختر لون أي عنصر — يُطبَّق فوراً على كل الشاشات بعد الحفظ"
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void reset()}
              disabled={saving || resetting}
            >
              {resetting ? 'جارٍ الإرجاع…' : 'الألوان الافتراضية'}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void save()}
              disabled={saving || resetting}
            >
              {saving ? 'جارٍ الحفظ…' : 'حفظ الألوان'}
            </button>
          </div>
        }
      >
        <p className="tiny muted" style={{ margin: 0 }}>
          التغييرات تظهر على شاشتك مباشرة كمعاينة. «حفظ الألوان» يعمّمها على كل مستخدمي التطبيق فوراً،
          و«الألوان الافتراضية» ترجع الهوية الأصلية.
        </p>
      </AdminCard>

      {data.presets?.length ? (
        <AdminCard
          title="قوالب جاهزة 🎨"
          subtitle="قالب واحد يغيّر ألوان التطبيق كامل — بلمسة واحدة"
        >
          <div className="theme-presets">
            {data.presets.map((preset) => (
              <button
                key={preset.key}
                type="button"
                className={`theme-preset${applied === preset.key ? ' on' : ''}`}
                onClick={() => void applyPreset(preset.key)}
                disabled={applyingKey !== null}
                aria-label={preset.label}
              >
                <span
                  className="theme-preset-tag"
                  style={{ background: `linear-gradient(135deg, ${preset.preview[0]}, ${preset.preview[1]})` }}
                >
                  {preset.label} {preset.emoji}
                </span>
                <span className="theme-preset-swatches" aria-hidden="true">
                  {preset.preview.map((color, index) => (
                    <i key={`${preset.key}-${index}`} style={{ background: color }} />
                  ))}
                </span>
                <span className="theme-preset-hint">{preset.hint}</span>
                <span className="theme-preset-state">
                  {applyingKey === preset.key
                    ? 'جارٍ التطبيق…'
                    : applied === preset.key
                      ? 'مُطبَّق ✓'
                      : 'تطبيق'}
                </span>
              </button>
            ))}
          </div>
        </AdminCard>
      ) : null}

      {groups.map(([group, tokens]) => (
        <AdminCard key={group} title={group}>
          <div className="theme-grid">
            {tokens.map((token) => {
              const value = colors[token.key] ?? token.default;
              return (
                <label key={token.key} className="theme-swatch">
                  <input
                    type="color"
                    value={value}
                    onChange={(event) => setColor(token.key, event.target.value)}
                    aria-label={token.label}
                  />
                  <span className="theme-swatch-text">
                    <b>{token.label}</b>
                    <input
                      className="theme-hex"
                      dir="ltr"
                      value={value}
                      onChange={(event) => {
                        const text = event.target.value.trim();
                        if (/^#[0-9a-fA-F]{0,6}$/.test(text)) setColor(token.key, text);
                      }}
                      onBlur={(event) => {
                        if (!/^#[0-9a-fA-F]{6}$/.test(event.target.value.trim())) {
                          setColor(token.key, data.colors[token.key] ?? token.default);
                        }
                      }}
                    />
                  </span>
                </label>
              );
            })}
          </div>
        </AdminCard>
      ))}
    </div>
  );
}
