import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/ui';
import CompanionSystemCard from './CompanionSystemCard';
import { AdminCard, Empty, Field, Stat, Table, Toggle, adminError, useAdminData } from './shared';

interface Persona {
  id: string;
  code: string;
  name: string;
  gender: string;
  age: number;
  country: string | null;
  dialect: string | null;
  personality: string | null;
  style: string | null;
  greeting: string | null;
  bio: string | null;
  interests: string[];
  tone: string | null;
  voicePitch: number;
  voiceRate: number;
  voiceHint: string | null;
  avatarUrl: string | null;
  photoStatus: string;
  photoLicense: string | null;
  isActive: boolean;
  isBanned: boolean;
}

interface Response {
  personas: Persona[];
  total: number;
  stats: { total: number; active: number; calls: number };
}

const DIALECTS = ['بغدادية', 'بصرية', 'موصلية', 'كردية', 'خليجية', 'شامية', 'مصرية', 'فصحى'];

const TONES = [
  { key: 'intro', label: 'التعارف والاهتمام' },
  { key: 'flirt', label: 'الغزل اللطيف' },
  { key: 'romance', label: 'الرومانسية والحنية' },
  { key: 'humor', label: 'المزاح والضحك' },
  { key: 'miss', label: 'الاشتياق التعبيري' },
  { key: 'daily', label: 'الحديث اليومي' },
  { key: 'care', label: 'السؤال عن الأحوال' },
  { key: 'calm', label: 'الحوار الهادئ المريح' },
];

/** «مكالمات الذكاء الاصطناعي» — add, edit and disable the virtual companions. */
export default function AiGirlsTab() {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | 'active' | 'disabled'>('all');
  const [editing, setEditing] = useState<Persona | null>(null);
  const [form, setForm] = useState({
    name: '',
    age: 22,
    gender: 'female',
    country: 'العراق',
    dialect: 'بغدادية',
    personality: '',
    greeting: '',
    bio: '',
    interests: '',
    tone: 'daily',
    voicePitch: 1,
    voiceRate: 1,
  });
  const [busy, setBusy] = useState(false);
  const [photoFor, setPhotoFor] = useState<Persona | null>(null);
  const [license, setLicense] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);

  const path = `/admin/ai-personas?limit=100&status=${status}${query ? `&q=${encodeURIComponent(query)}` : ''}`;
  const { data, loading, reload } = useAdminData<Response>(path);

  useEffect(() => {
    if (!editing) return;
    setForm({
      name: editing.name,
      age: editing.age,
      gender: editing.gender,
      country: editing.country || 'العراق',
      dialect: editing.dialect || 'بغدادية',
      personality: editing.personality || '',
      greeting: editing.greeting || '',
      bio: editing.bio || '',
      interests: (editing.interests ?? []).join('، '),
      tone: editing.tone || 'daily',
      voicePitch: editing.voicePitch,
      voiceRate: editing.voiceRate,
    });
  }, [editing]);

  const create = async () => {
    if (!form.name.trim()) {
      toast.push('اكتب اسم الشخصية', 'error');
      return;
    }
    setBusy(true);
    try {
      await api('/admin/ai-personas', {
        method: 'POST',
        admin: true,
        body: {
          name: form.name.trim(),
          age: form.age,
          gender: form.gender,
          country: form.country,
          dialect: form.dialect,
          personality: form.personality,
          style: 'تتكلم بهدوء وبجُمل قصيرة',
          greeting: form.greeting || `هلا بيك، أنا ${form.name.trim()} 🤍 خبرني شنو تحب نحچي عنه؟`,
          voicePitch: form.voicePitch,
          voiceRate: form.voiceRate,
        },
      });
      toast.push('تمت إضافة الشخصية', 'success');
      setForm({ ...form, name: '', personality: '', greeting: '' });
      await reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      await api(`/admin/ai-personas/${editing.id}`, {
        method: 'PATCH',
        admin: true,
        body: {
          name: form.name,
          age: form.age,
          gender: form.gender,
          country: form.country,
          dialect: form.dialect,
          personality: form.personality,
          greeting: form.greeting,
          bio: form.bio,
          interests: form.interests
            .split(/[،,]/)
            .map((item) => item.trim())
            .filter(Boolean),
          tone: form.tone,
          voicePitch: form.voicePitch,
          voiceRate: form.voiceRate,
        },
      });
      toast.push('تم حفظ الشخصية', 'success');
      setEditing(null);
      await reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (persona: Persona) => {
    try {
      await api(`/admin/ai-personas/${persona.id}`, {
        method: 'PATCH',
        admin: true,
        body: { isActive: !persona.isActive },
      });
      await reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  const uploadPhoto = async () => {
    if (!photoFor || !photoFile) {
      toast.push('اختر صورة أولاً', 'error');
      return;
    }
    if (!license.trim()) {
      toast.push('أدخل مرجع الترخيص وموافقة صاحب الصورة', 'error');
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      body.append('file', photoFile);
      body.append('license', license.trim());
      await api(`/admin/ai-personas/${photoFor.id}/photo-upload`, {
        method: 'POST',
        admin: true,
        form: body,
      });
      toast.push('تم رفع الصورة المرخّصة', 'success');
      setPhotoFor(null);
      setPhotoFile(null);
      setLicense('');
      await reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const clearPhoto = async (persona: Persona) => {
    try {
      await api(`/admin/ai-personas/${persona.id}/photo`, {
        method: 'PATCH',
        admin: true,
        body: { avatarUrl: '' },
      });
      toast.push('أُزيلت الصورة وعادت مؤقتة', 'success');
      await reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  const toggleBan = async (persona: Persona) => {
    try {
      await api(`/admin/ai-personas/${persona.id}/ban`, {
        method: 'POST',
        admin: true,
        body: { banned: !persona.isBanned },
      });
      await reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  const removePersona = async (persona: Persona) => {
    if (!window.confirm(`حذف «${persona.name}» نهائياً مع محادثاتها؟`)) return;
    try {
      await api(`/admin/ai-personas/${persona.id}`, { method: 'DELETE', admin: true });
      toast.push('تم حذف الشخصية', 'success');
      await reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  if (loading && !data) return <div className="skeleton" style={{ height: 280 }} />;

  return (
    <div className="stack">
      <CompanionSystemCard />

      {photoFor ? (
        <AdminCard
          title={`صورة مرخّصة: ${photoFor.name}`}
          subtitle="ارفع الصورة التي وافق صاحبها على استخدامها، وسجّل مرجع الترخيص"
        >
          <div className="grid-2">
            <Field label="ملف الصورة" hint="JPG أو PNG أو WebP">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => setPhotoFile(event.target.files?.[0] ?? null)}
              />
            </Field>
            <Field label="مرجع الترخيص / موافقة صاحبة الصورة">
              <input
                value={license}
                onChange={(event) => setLicense(event.target.value)}
                placeholder="اسم المصدر + تاريخ الموافقة + رقم العقد"
              />
            </Field>
          </div>
          <div className="inline" style={{ gap: 8 }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void uploadPhoto()}>
              رفع الصورة
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setPhotoFor(null);
                setPhotoFile(null);
                setLicense('');
              }}
            >
              إلغاء
            </button>
          </div>
        </AdminCard>
      ) : null}

      <div className="stat-grid">
        <Stat label="كل الشخصيات" value={String(data?.stats.total ?? 0)} accent="#c084fc" />
        <Stat label="المفعّلة" value={String(data?.stats.active ?? 0)} accent="#4ade80" />
        <Stat label="مكالمات AI" value={String(data?.stats.calls ?? 0)} accent="#f472b6" />
      </div>

      <AdminCard
        title="إضافة شخصية جديدة"
        subtitle="الشخصيات الافتراضية لا تُنشئ حساباً ولا محفظة — سجل مستقل فقط"
      >
        <div className="grid-2">
          <Field label="الاسم">
            <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </Field>
          <Field label="العمر">
            <input
              type="number"
              value={form.age}
              onChange={(event) => setForm({ ...form, age: Number(event.target.value) || 22 })}
            />
          </Field>
          <Field label="الجنس">
            <select value={form.gender} onChange={(event) => setForm({ ...form, gender: event.target.value })}>
              <option value="female">أنثى</option>
              <option value="male">ذكر</option>
            </select>
          </Field>
          <Field label="اللهجة">
            <select value={form.dialect} onChange={(event) => setForm({ ...form, dialect: event.target.value })}>
              {DIALECTS.map((dialect) => (
                <option key={dialect} value={dialect}>
                  {dialect}
                </option>
              ))}
            </select>
          </Field>
          <Field label="الشخصية">
            <input
              value={form.personality}
              onChange={(event) => setForm({ ...form, personality: event.target.value })}
              placeholder="حنونة وهادئة — تحب الموسيقى"
            />
          </Field>
          <Field label="الجملة الافتتاحية">
            <input
              value={form.greeting}
              onChange={(event) => setForm({ ...form, greeting: event.target.value })}
              placeholder="هلا بيك 🤍"
            />
          </Field>
        </div>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void create()}>
          إضافة الشخصية
        </button>
      </AdminCard>

      {editing ? (
        <AdminCard title={`تعديل: ${editing.name}`} subtitle={editing.code}>
          <div className="grid-2">
            <Field label="الاسم">
              <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </Field>
            <Field label="العمر">
              <input
                type="number"
                value={form.age}
                onChange={(event) => setForm({ ...form, age: Number(event.target.value) || 22 })}
              />
            </Field>
            <Field label="اللهجة">
              <select value={form.dialect} onChange={(event) => setForm({ ...form, dialect: event.target.value })}>
                {DIALECTS.map((dialect) => (
                  <option key={dialect} value={dialect}>
                    {dialect}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="الشخصية">
              <input
                value={form.personality}
                onChange={(event) => setForm({ ...form, personality: event.target.value })}
              />
            </Field>
            <Field label="نمط المحادثة">
              <select value={form.tone} onChange={(event) => setForm({ ...form, tone: event.target.value })}>
                {TONES.map((tone) => (
                  <option key={tone.key} value={tone.key}>
                    {tone.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="الاهتمامات" hint="افصل بينها بفاصلة">
              <input
                value={form.interests}
                onChange={(event) => setForm({ ...form, interests: event.target.value })}
                placeholder="الموسيقى، القهوة، السفر"
              />
            </Field>
            <Field label="نبذة عنها">
              <input value={form.bio} onChange={(event) => setForm({ ...form, bio: event.target.value })} />
            </Field>
            <Field label="نبرة الصوت (pitch)" hint="0.85 إلى 1.3">
              <input
                type="number"
                step="0.05"
                min="0.5"
                max="2"
                value={form.voicePitch}
                onChange={(event) => setForm({ ...form, voicePitch: Number(event.target.value) || 1 })}
              />
            </Field>
            <Field label="سرعة الكلام (rate)" hint="0.85 إلى 1.15">
              <input
                type="number"
                step="0.05"
                min="0.5"
                max="2"
                value={form.voiceRate}
                onChange={(event) => setForm({ ...form, voiceRate: Number(event.target.value) || 1 })}
              />
            </Field>
            <Field label="الجملة الافتتاحية">
              <input
                value={form.greeting}
                onChange={(event) => setForm({ ...form, greeting: event.target.value })}
              />
            </Field>
          </div>
          <div className="inline" style={{ gap: 8 }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
              حفظ
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(null)}>
              إلغاء
            </button>
          </div>
        </AdminCard>
      ) : null}

      <AdminCard title="مكتبة الشخصيات" subtitle={`${data?.total ?? 0} شخصية`}>
        <div className="inline" style={{ gap: 8, marginBottom: 10 }}>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="بحث بالاسم أو الكود"
            style={{ flex: 1 }}
          />
          <select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
            <option value="all">الكل</option>
            <option value="active">مفعّلة</option>
            <option value="disabled">معطّلة</option>
          </select>
        </div>
        {data?.personas.length ? (
          <Table head={['الشخصية', 'الصورة', 'اللهجة', 'العمر', 'الحالة', '']}>
            {data.personas.map((persona) => (
              <tr key={persona.id}>
                <td>
                  <b>{persona.name}</b>
                  <div className="tiny muted">{persona.code}</div>
                  {persona.isBanned ? <div className="tiny" style={{ color: '#f87171' }}>محظورة</div> : null}
                </td>
                <td className="tiny">
                  {persona.avatarUrl ? (
                    <span style={{ color: '#4ade80' }}>مرخّصة</span>
                  ) : (
                    <span style={{ color: '#fbbf24' }}>مؤقتة</span>
                  )}
                </td>
                <td>{persona.dialect}</td>
                <td>{persona.age}</td>
                <td>
                  <Toggle
                    checked={persona.isActive}
                    onChange={() => void toggle(persona)}
                    label={persona.isActive ? 'مفعّلة' : 'معطّلة'}
                  />
                </td>
                <td>
                  <div className="inline" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-ghost btn-xs" onClick={() => setEditing(persona)}>
                      تعديل
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => {
                        setPhotoFor(persona);
                        setLicense(persona.photoLicense || '');
                        setPhotoFile(null);
                      }}
                    >
                      صورة
                    </button>
                    {persona.avatarUrl ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => void clearPhoto(persona)}
                      >
                        إزالة
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => void toggleBan(persona)}
                    >
                      {persona.isBanned ? 'فك الحظر' : 'حظر'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => void removePersona(persona)}
                    >
                      حذف
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty text="لا توجد شخصيات مطابقة" />
        )}
      </AdminCard>
    </div>
  );
}
