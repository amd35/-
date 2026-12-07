import { useCallback, useEffect, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { compressImage } from '../../lib/imageCompress';
import { Icon, useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Toggle } from './shared';

interface AdminBanner {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  imageUrl: string | null;
  linkUrl: string | null;
  isActive: boolean;
  sortOrder: number;
}

interface Layout {
  order: string[];
  hidden: string[];
}

interface FormState {
  id: string | null;
  title: string;
  subtitle: string;
  badge: string;
  imageUrl: string;
  linkUrl: string;
  sortOrder: number;
  isActive: boolean;
}

const SECTION_LABEL: Record<string, string> = {
  banner: 'البانر الإعلاني',
  rankings: 'بطاقات الترتيب (العشاق · الشرف · اللاعبون)',
  flags: 'شريط أعلام الدول',
  rooms: 'بطاقات الغرف',
};

const EMPTY_FORM: FormState = {
  id: null,
  title: '',
  subtitle: '',
  badge: '',
  imageUrl: '',
  linkUrl: '',
  sortOrder: 10,
  isActive: true,
};

/**
 * «الرئيسية والبانرات»: everything the home screen takes from the administration —
 * the banner rail (several banners, each with its own artwork and destination) and
 * which sections are visible, in what order.
 */
export default function HomeTab() {
  const toast = useToast();
  const [banners, setBanners] = useState<AdminBanner[]>([]);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<FormState | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [bannerRes, layoutRes] = await Promise.all([
        api<{ banners: AdminBanner[] }>('/admin/home-banners', { admin: true }),
        api<Layout>('/admin/home-layout', { admin: true }),
      ]);
      setBanners(bannerRes.banners ?? []);
      setLayout(layoutRes);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => (current ? { ...current, [key]: value } : current));

  const pickImage = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    try {
      const compressed = await compressImage(file);
      const body = new FormData();
      body.append('file', compressed);
      const uploaded = await api<{ url: string }>('/admin/home-banners/upload', {
        method: 'POST',
        admin: true,
        form: body,
      });
      set('imageUrl', uploaded.url);
      toast.push('تم رفع صورة البانر', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (!form || saving) return;
    if (form.title.trim().length < 2) {
      toast.push('اكتب عنوان البانر', 'error');
      return;
    }
    setSaving(true);
    try {
      const body = {
        title: form.title.trim(),
        subtitle: form.subtitle.trim(),
        badge: form.badge.trim(),
        imageUrl: form.imageUrl.trim(),
        linkUrl: form.linkUrl.trim(),
        sortOrder: Number(form.sortOrder) || 0,
        isActive: form.isActive,
      };
      if (form.id) {
        await api(`/admin/home-banners/${form.id}`, { method: 'PATCH', admin: true, body });
      } else {
        await api('/admin/home-banners', { method: 'POST', admin: true, body });
      }
      setForm(null);
      toast.push('تم الحفظ', 'success');
      void load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const patchBanner = async (banner: AdminBanner, patch: Partial<AdminBanner>) => {
    try {
      await api(`/admin/home-banners/${banner.id}`, {
        method: 'PATCH',
        admin: true,
        body: {
          title: banner.title,
          subtitle: banner.subtitle,
          badge: banner.badge,
          imageUrl: banner.imageUrl ?? '',
          linkUrl: banner.linkUrl ?? '',
          sortOrder: banner.sortOrder,
          isActive: banner.isActive,
          ...patch,
        },
      });
      void load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const remove = async (banner: AdminBanner) => {
    try {
      await api(`/admin/home-banners/${banner.id}`, { method: 'DELETE', admin: true });
      toast.push('تم حذف البانر', 'success');
      void load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const move = async (index: number, direction: -1 | 1) => {
    const next = index + direction;
    if (next < 0 || next >= banners.length) return;
    const a = banners[index];
    const b = banners[next];
    await Promise.all([
      patchBanner(a, { sortOrder: b.sortOrder }),
      patchBanner(b, { sortOrder: a.sortOrder }),
    ]);
  };

  const saveLayout = async (next: Layout) => {
    setLayout(next);
    try {
      await api('/admin/home-layout', { method: 'PATCH', admin: true, body: next });
    } catch (error) {
      toast.push((error as Error).message, 'error');
      void load();
    }
  };

  const toggleSection = (key: string) => {
    if (!layout) return;
    const hidden = layout.hidden.includes(key)
      ? layout.hidden.filter((item) => item !== key)
      : [...layout.hidden, key];
    void saveLayout({ ...layout, hidden });
  };

  const moveSection = (key: string, direction: -1 | 1) => {
    if (!layout) return;
    const order = [...layout.order];
    const index = order.indexOf(key);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= order.length) return;
    [order[index], order[next]] = [order[next], order[index]];
    void saveLayout({ ...layout, order });
  };

  return (
    <div className="stack">
      <AdminCard
        title="بانرات الصفحة الرئيسية"
        subtitle="كل بانر بصورة وعنوان ورابط — تظهر بالترتيب نفسه في الشريط أعلى الرئيسية"
        actions={
          <button className="btn btn-primary btn-sm" onClick={() => setForm({ ...EMPTY_FORM })}>
            <Icon name="plus" size={14} /> بانر جديد
          </button>
        }
      >
        {loading ? (
          <span className="tiny muted">...</span>
        ) : banners.length === 0 ? (
          <Empty text="لا توجد بانرات بعد" />
        ) : (
          <div className="stack">
            {banners.map((banner, index) => (
              <div key={banner.id} className="card" style={{ padding: 10 }}>
                <div className="inline" style={{ gap: 10, alignItems: 'flex-start' }}>
                  <span
                    style={{
                      width: 108,
                      height: 52,
                      borderRadius: 10,
                      overflow: 'hidden',
                      flex: '0 0 auto',
                      background: 'rgba(255,255,255,.06)',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    {banner.imageUrl ? (
                      <img
                        src={assetUrl(banner.imageUrl)}
                        alt=""
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <Icon name="image" size={18} />
                    )}
                  </span>
                  <div className="stack" style={{ flex: '1 1 auto', minWidth: 0, gap: 2 }}>
                    <b style={{ fontSize: 13 }}>{banner.title}</b>
                    <span className="tiny muted">{banner.subtitle || '—'}</span>
                    <span className="tiny muted">
                      {banner.linkUrl || 'بلا رابط'} · ترتيب {banner.sortOrder}
                    </span>
                  </div>
                  <span className={`pill ${banner.isActive ? 'pill-green' : ''}`}>
                    {banner.isActive ? 'ظاهر' : 'مخفي'}
                  </span>
                </div>
                <div className="inline" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                  <button
                    className="btn btn-ghost btn-xs"
                    onClick={() =>
                      setForm({
                        id: banner.id,
                        title: banner.title,
                        subtitle: banner.subtitle,
                        badge: banner.badge,
                        imageUrl: banner.imageUrl ?? '',
                        linkUrl: banner.linkUrl ?? '',
                        sortOrder: banner.sortOrder,
                        isActive: banner.isActive,
                      })
                    }
                  >
                    تعديل
                  </button>
                  <button
                    className="btn btn-ghost btn-xs"
                    onClick={() => void patchBanner(banner, { isActive: !banner.isActive })}
                  >
                    {banner.isActive ? 'إخفاء' : 'إظهار'}
                  </button>
                  <button className="btn btn-ghost btn-xs" onClick={() => void move(index, -1)}>
                    ↑
                  </button>
                  <button className="btn btn-ghost btn-xs" onClick={() => void move(index, 1)}>
                    ↓
                  </button>
                  <button className="btn btn-ghost btn-xs" onClick={() => void remove(banner)}>
                    حذف
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </AdminCard>

      {form ? (
        <AdminCard
          title={form.id ? 'تعديل البانر' : 'بانر جديد'}
          actions={
            <button className="btn btn-ghost btn-sm" onClick={() => setForm(null)}>
              إلغاء
            </button>
          }
        >
          <div className="stack">
            <Field label="العنوان">
              <input
                className="input"
                value={form.title}
                onChange={(event) => set('title', event.target.value)}
                placeholder="نشاط إعادة الشحن"
              />
            </Field>
            <Field label="السطر الثاني">
              <input
                className="input"
                value={form.subtitle}
                onChange={(event) => set('subtitle', event.target.value)}
                placeholder="اشحن الآن واجمع هدايا المستويات"
              />
            </Field>
            <Field label="الشارة (اختياري)">
              <input
                className="input"
                value={form.badge}
                onChange={(event) => set('badge', event.target.value)}
                placeholder="نشاط"
              />
            </Field>
            <Field label="الرابط داخل التطبيق" hint="مسار داخلي فقط، مثل /activities أو /wallet">
              <input
                className="input"
                value={form.linkUrl}
                onChange={(event) => set('linkUrl', event.target.value)}
                placeholder="/activities"
                dir="ltr"
              />
            </Field>
            <Field label="الترتيب">
              <input
                className="input"
                type="number"
                value={form.sortOrder}
                onChange={(event) => set('sortOrder', Number(event.target.value) || 0)}
                dir="ltr"
              />
            </Field>
            <Field label="صورة البانر">
              <input
                type="file"
                accept="image/*"
                onChange={(event) => void pickImage(event.target.files?.[0] ?? null)}
              />
            </Field>
            {form.imageUrl ? (
              <img
                src={assetUrl(form.imageUrl)}
                alt=""
                style={{ width: '100%', borderRadius: 12, maxHeight: 160, objectFit: 'cover' }}
              />
            ) : null}
            {uploading ? <span className="tiny muted">جارٍ رفع الصورة…</span> : null}
            <Toggle
              checked={form.isActive}
              onChange={(value) => set('isActive', value)}
              label="ظاهر في الرئيسية"
            />
            <button className="btn btn-primary btn-block" onClick={() => void save()} disabled={saving}>
              {saving ? '...' : 'حفظ البانر'}
            </button>
          </div>
        </AdminCard>
      ) : null}

      <AdminCard title="أقسام الصفحة الرئيسية" subtitle="إظهار/إخفاء القسم وتغيير ترتيبه من الأعلى للأسفل">
        {layout ? (
          <div className="stack">
            {layout.order.map((key, index) => {
              const isHidden = layout.hidden.includes(key);
              return (
                <div key={key} className="row static" style={{ background: 'transparent' }}>
                  <div className="row-main">
                    <div className="row-title">{SECTION_LABEL[key] ?? key}</div>
                    <span className="tiny muted">{isHidden ? 'مخفي' : 'ظاهر'}</span>
                  </div>
                  <div className="inline" style={{ gap: 6 }}>
                    <button className="btn btn-ghost btn-xs" onClick={() => moveSection(key, -1)}>
                      ↑
                    </button>
                    <button className="btn btn-ghost btn-xs" onClick={() => moveSection(key, 1)}>
                      ↓
                    </button>
                    <button className="btn btn-ghost btn-xs" onClick={() => toggleSection(key)}>
                      {isHidden ? 'إظهار' : 'إخفاء'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <span className="tiny muted">...</span>
        )}
      </AdminCard>
    </div>
  );
}
