import { useEffect, useMemo, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Toggle, useAdminData } from './shared';
import { LudoDice3D } from '../ludo/LudoDice3D';
import { RoyalDiceSix } from '../ludo/RoyalDiceSix';
import RoyalDiceDesignForm, { type RoyalDiceDesign } from './RoyalDiceDesignForm';
import {
  invalidateRoyalDiceClient,
  ROYAL_DICE_FALLBACK,
  type RoyalDiceConfig,
} from '../../lib/royalDice';

interface RoyalDiceSettingsForm {
  enabled: boolean;
  threeD: boolean;
  size: number;
  spinMs: number;
  celebrateMs: number;
  soundEnabled: boolean;
  volume: number;
  dragonOnSix: boolean;
  activeDesignId: string | null;
}

interface RoyalDiceHistoryEntry {
  id: number;
  action: string;
  actor: string | null;
  createdAt: string;
  designName: string | null;
}

interface RoyalDiceAdminData {
  settings: RoyalDiceSettingsForm;
  designs: RoyalDiceDesign[];
  published: RoyalDiceConfig;
  history: RoyalDiceHistoryEntry[];
  defaults: typeof ROYAL_DICE_FALLBACK;
}

const ACTION_LABEL: Record<string, string> = {
  publish: 'نشر للاعبين',
  restore: 'استعادة نسخة',
  reset: 'إعادة الافتراضي',
  design_create: 'تصميم جديد',
  design_update: 'تعديل تصميم',
  design_delete: 'حذف تصميم',
};

/**
 * ROYAL DICE CONTROL — the general administration's panel.
 *
 * Two separate things on purpose: «حفظ التعديلات» writes the admin's own controls
 * and design (nobody sees a change yet), and «نشر التعديلات» is what makes them
 * live for every player. Publishing keeps the previous payload in the history, so
 * «استعادة التصميم السابق» is a real rollback of what players see.
 *
 * Nothing here can touch a dice result: the number is rolled by the game server.
 */
export default function RoyalDiceTab() {
  const { data, loading, reload } = useAdminData<RoyalDiceAdminData>('/admin/royal-dice');
  const toast = useToast();
  const [form, setForm] = useState<RoyalDiceSettingsForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [working, setWorking] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<RoyalDiceDesign | null>(null);

  // Live preview (uses the form's unsaved values, so the admin sees it before publishing).
  const [previewValue, setPreviewValue] = useState(1);
  const [previewRolling, setPreviewRolling] = useState(false);
  const [previewSix, setPreviewSix] = useState<number | null>(null);

  useEffect(() => {
    if (data) setForm(data.settings);
  }, [data]);

  const designs = data?.designs ?? [];
  const activeDesign = useMemo(
    () => designs.find((design) => design.id === form?.activeDesignId) ?? null,
    [designs, form?.activeDesignId]
  );

  /** Exactly what a player would draw with the current (unsaved) form. */
  const previewConfig: RoyalDiceConfig = useMemo(() => {
    const base = form ?? data?.settings ?? ROYAL_DICE_FALLBACK;
    return {
      enabled: base.enabled,
      threeD: base.threeD,
      size: base.size,
      spinMs: base.spinMs,
      celebrateMs: base.celebrateMs,
      soundEnabled: base.soundEnabled,
      volume: base.volume,
      dragonOnSix: base.dragonOnSix,
      design: activeDesign ?? null,
      publishedAt: data?.published.publishedAt ?? null,
    };
  }, [form, data?.settings, data?.published.publishedAt, activeDesign]);

  const rollPreview = () => {
    if (previewRolling) return;
    setPreviewSix(null);
    setPreviewRolling(true);
    const value = 1 + Math.floor(Math.random() * 6);
    window.setTimeout(() => {
      setPreviewValue(value);
      setPreviewRolling(false);
      if (value === 6) setPreviewSix(Date.now());
    }, 40);
  };

  const saveSettings = async () => {
    if (!form) return;
    setSaving(true);
    try {
      await api('/admin/royal-dice/settings', { method: 'PUT', admin: true, body: form });
      toast.push('تم حفظ التعديلات — اضغط «نشر» ليصل للاعبين', 'success');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const publish = async () => {
    setWorking('publish');
    try {
      await api('/admin/royal-dice/publish', { method: 'POST', admin: true });
      invalidateRoyalDiceClient();
      toast.push('تم نشر النرد الملكي لجميع المستخدمين', 'success');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setWorking('');
    }
  };

  const restore = async (id: number) => {
    setWorking(`restore-${id}`);
    try {
      await api(`/admin/royal-dice/restore/${id}`, { method: 'POST', admin: true });
      invalidateRoyalDiceClient();
      toast.push('تمت استعادة التصميم السابق ونشره', 'success');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setWorking('');
    }
  };

  const reset = async () => {
    setWorking('reset');
    try {
      await api('/admin/royal-dice/reset', { method: 'POST', admin: true });
      invalidateRoyalDiceClient();
      toast.push('تمت إعادة الإعدادات الافتراضية', 'success');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setWorking('');
    }
  };

  const removeDesign = async (design: RoyalDiceDesign) => {
    setWorking(`delete-${design.id}`);
    try {
      await api(`/admin/royal-dice/designs/${design.id}`, { method: 'DELETE', admin: true });
      toast.push('تم حذف التصميم', 'success');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setWorking('');
    }
  };

  if (loading || !data || !form) return <Empty text="جاري تحميل النرد الملكي…" />;

  const publishedDesign = data.published.design?.name || 'النرد الافتراضي';
  const publishedAt = data.published.publishedAt
    ? new Date(data.published.publishedAt).toLocaleString('ar-IQ')
    : 'لم يُنشر بعد';

  return (
    <div className="stack">
      <AdminCard
        title="ROYAL DICE CONTROL 🎲"
        subtitle="نرد ملكي ثلاثي الأبعاد: الصور والأوجه وفيديو الرقم ٦ والمؤثرات — نتيجة النرد تبقى من نظام اللعبة"
        actions={
          <div className="inline" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-gold btn-sm" disabled={Boolean(working)} onClick={() => void publish()}>
              {working === 'publish' ? 'جارٍ النشر…' : 'نشر التعديلات'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(working)} onClick={() => void reset()}>
              إعادة الإعدادات الافتراضية
            </button>
          </div>
        }
      >
        <div className="rds-status">
          <span className="rds-status-dot" data-on={form.enabled ? '1' : '0'} aria-hidden="true" />
          <b>{form.enabled ? 'النرد الملكي مفعّل' : 'النرد الملكي معطّل'}</b>
          <span className="tiny muted">
            المنشور الآن: {publishedDesign} · {publishedAt}
          </span>
        </div>

        <div className="grid-2">
          <Toggle
            checked={form.enabled}
            onChange={(value) => setForm({ ...form, enabled: value })}
            label="تفعيل نظام النرد الملكي"
          />
          <Toggle
            checked={form.threeD}
            onChange={(value) => setForm({ ...form, threeD: value })}
            label="حركة 3D"
          />
          <Toggle
            checked={form.soundEnabled}
            onChange={(value) => setForm({ ...form, soundEnabled: value })}
            label="تشغيل الأصوات"
          />
          <Toggle
            checked={form.dragonOnSix}
            onChange={(value) => setForm({ ...form, dragonOnSix: value })}
            label="تنين ذهبي متوهج على الرقم ٦"
          />
        </div>

        <div className="grid-2">
          <Field
            label={`حجم النرد — ${form.size}px`}
            hint="بين 28 و 140 — يُصغَّر تلقائياً على شاشات الهاتف الضيقة كي لا يتجاوز الطاولة"
          >
            <input
              className="input"
              type="range"
              min={28}
              max={140}
              value={form.size}
              onChange={(event) => setForm({ ...form, size: Number(event.target.value) })}
            />
          </Field>
          <Field label={`سرعة الدوران — ${form.spinMs}ms`} hint="مدة تدحرج النرد قبل أن يستقر على الرقم">
            <input
              className="input"
              type="range"
              min={200}
              max={2000}
              step={20}
              value={form.spinMs}
              onChange={(event) => setForm({ ...form, spinMs: Number(event.target.value) })}
            />
          </Field>
          <Field label={`مدة الاحتفال — ${(form.celebrateMs / 1000).toFixed(1)} ثانية`} hint="مدة فيديو ومؤثرات الرقم ٦">
            <input
              className="input"
              type="range"
              min={800}
              max={15000}
              step={100}
              value={form.celebrateMs}
              onChange={(event) => setForm({ ...form, celebrateMs: Number(event.target.value) })}
            />
          </Field>
          <Field label={`مستوى الصوت — ${form.volume}%`} hint="صوت الرمي وصوت الرقم ٦">
            <input
              className="input"
              type="range"
              min={0}
              max={100}
              value={form.volume}
              onChange={(event) => setForm({ ...form, volume: Number(event.target.value) })}
            />
          </Field>
          <Field label="تصميم النرد المعتمد" hint="اختر التصميم ثم احفظ ثم انشر ليصل للاعبين">
            <select
              className="input"
              value={form.activeDesignId ?? ''}
              onChange={(event) => setForm({ ...form, activeDesignId: event.target.value || null })}
            >
              <option value="">النرد الافتراضي (بدون صور)</option>
              {designs.map((design) => (
                <option key={design.id} value={design.id}>
                  {design.name}
                  {design.isActive ? '' : ' (متوقف)'}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="inline" style={{ gap: 8 }}>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void saveSettings()}>
            {saving ? 'جارٍ الحفظ…' : 'حفظ التعديلات'}
          </button>
        </div>
      </AdminCard>

      <AdminCard
        title="معاينة مباشرة"
        subtitle="هذه هي النرد كما سيراها اللاعب — قبل النشر"
        actions={
          <div className="inline" style={{ gap: 6 }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={rollPreview}>
              معاينة الرمي
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPreviewSix(Date.now())}>
              معاينة احتفال ٦
            </button>
          </div>
        }
      >
        <div className="rds-preview">
          <LudoDice3D
            value={previewValue}
            rolling={previewRolling}
            size={previewConfig.size}
            spinMs={previewConfig.spinMs}
            faceImages={previewConfig.design?.faces}
            flat={!previewConfig.threeD}
            onClick={rollPreview}
          />
          <div className="rds-preview-copy">
            <b>{previewConfig.design?.name || 'النرد الافتراضي'}</b>
            <span className="tiny muted">حجم {previewConfig.size}px · دوران {previewConfig.spinMs}ms</span>
            {previewConfig.design?.videoUrl ? (
              <span className="tiny muted">فيديو الرقم ٦ جاهز ✓</span>
            ) : (
              <span className="tiny muted">بدون فيديو — يُستخدم انفجار ملكي مرسوم</span>
            )}
          </div>
        </div>
        <RoyalDiceSix event={previewSix} config={previewConfig} onDone={() => setPreviewSix(null)} />
      </AdminCard>

      <AdminCard
        title="تصاميم النرد"
        subtitle="كل تصميم يحفظ أوجهه الستة وصورته وفيديو الرقم ٦ وأصواته — والاختيار بينها بنقرة"
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>
            + تصميم جديد
          </button>
        }
      >
        {designs.length ? (
          <div className="stack" style={{ gap: 8 }}>
            {designs.map((design) => {
              const selected = form.activeDesignId === design.id;
              return (
                <div key={design.id} className={`rds-design${selected ? ' is-active' : ''}`}>
                  <span className="rds-design-art">
                    {design.faces.find(Boolean) || design.image ? (
                      <img
                        src={assetUrl(design.faces.find(Boolean) || design.image)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <b>🎲</b>
                    )}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b className="tiny" style={{ display: 'block' }}>
                      {design.name}
                    </b>
                    <span className="tiny muted">
                      {design.faces.filter(Boolean).length}/6 أوجه · {design.videoUrl ? 'فيديو ✓' : 'بدون فيديو'} ·{' '}
                      {design.sixSoundUrl ? 'صوت ٦ ✓' : 'بدون صوت ٦'}
                      {design.isActive ? '' : ' · متوقف'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setForm({ ...form, activeDesignId: design.id })}
                  >
                    {selected ? 'معتمد' : 'اختيار'}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(design)}>
                    تعديل
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label="حذف التصميم"
                    disabled={working === `delete-${design.id}`}
                    onClick={() => void removeDesign(design)}
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <Empty text="لا تصاميم بعد — ارفع صورة الوجه الأول أو صورة النرد كاملة" />
        )}
      </AdminCard>

      <AdminCard title="سجل التغييرات والنسخ" subtitle="كل نشر واستعادة وتعديل مسجّل باسم المشرف — والنسخة قابلة للاستعادة">
        {data.history.length ? (
          <div className="stack" style={{ gap: 6 }}>
            {data.history.map((entry) => (
              <div key={entry.id} className="rds-history">
                <span className="tiny" style={{ flex: 1 }}>
                  <b>{ACTION_LABEL[entry.action] ?? entry.action}</b>
                  {entry.designName ? ` · ${entry.designName}` : ''}
                  <span className="muted"> — {entry.actor ?? 'الإدارة'}</span>
                </span>
                <span className="tiny muted">{new Date(entry.createdAt).toLocaleString('ar-IQ')}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={Boolean(working)}
                  onClick={() => void restore(entry.id)}
                >
                  {working === `restore-${entry.id}` ? '…' : 'استعادة'}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <Empty text="لا تغييرات مسجّلة بعد" />
        )}
      </AdminCard>

      <RoyalDiceDesignForm
        open={creating || Boolean(editing)}
        initial={editing}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
        onSaved={() => {
          setCreating(false);
          setEditing(null);
          void reload();
        }}
      />
    </div>
  );
}
