import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/ui';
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
  voicePitch: number;
  voiceRate: number;
  voiceHint: string | null;
  isActive: boolean;
}

interface Response {
  personas: Persona[];
  total: number;
  stats: { total: number; active: number; calls: number };
}

const DIALECTS = ['بغدادية', 'بصرية', 'موصلية', 'كردية', 'خليجية', 'شامية', 'مصرية', 'فصحى'];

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
    voicePitch: 1,
    voiceRate: 1,
  });
  const [busy, setBusy] = useState(false);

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

  if (loading && !data) return <div className="skeleton" style={{ height: 280 }} />;

  return (
    <div className="stack">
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
          <Table head={['الشخصية', 'اللهجة', 'العمر', 'الصوت', 'الحالة', '']}>
            {data.personas.map((persona) => (
              <tr key={persona.id}>
                <td>
                  <b>{persona.name}</b>
                  <div className="tiny muted">{persona.code}</div>
                </td>
                <td>{persona.dialect}</td>
                <td>{persona.age}</td>
                <td className="tiny muted">
                  {persona.voicePitch.toFixed(2)} / {persona.voiceRate.toFixed(2)}
                </td>
                <td>
                  <Toggle
                    checked={persona.isActive}
                    onChange={() => void toggle(persona)}
                    label={persona.isActive ? 'مفعّلة' : 'معطّلة'}
                  />
                </td>
                <td>
                  <button type="button" className="btn btn-ghost btn-xs" onClick={() => setEditing(persona)}>
                    تعديل
                  </button>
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
