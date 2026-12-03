import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Stat, Table, Toggle, adminError, useAdminData } from './shared';

interface Overview {
  stats: {
    total: number;
    active: number;
    banned: number;
    withPhoto: number;
    pendingPhoto: number;
    members: number;
    conversations: number;
    messages: number;
    personaMessages24h: number;
    userMessages24h: number;
    subscribers: number;
    pendingOutbox: number;
    events24h: number;
  };
  engine: { provider: 'ai' | 'local'; ready: boolean; model: string; keyConfigured: boolean };
  budget: {
    spentToday: number;
    spentMonth: number;
    dailyBudgetUsd: number;
    monthlyBudgetUsd: number;
    callsToday: number;
    failuresToday: number;
    allowed: boolean;
  };
  settings: {
    enabled: boolean;
    autoMessagesEnabled: boolean;
    messagesPerHour: number;
    personaCooldownHours: number;
    quietStart: number;
    quietEnd: number;
    dailyBudgetUsd: number;
    monthlyBudgetUsd: number;
    model: string;
    maxReplyTokens: number;
    maleOnly: boolean;
    engineMode: 'auto' | 'local';
  };
  hourly: Array<{ hour: string; persona: number; member: number }>;
  top: Array<{ id: string; name: string; messagesSent: number }>;
}

interface AiEvent {
  id: string;
  kind: string;
  detail: string | null;
  createdAt: string;
  personaName: string | null;
  userName: string | null;
}

const EVENT_LABELS: Record<string, string> = {
  budget_stopped: 'توقف بسبب الميزانية',
  repeated_reply: 'رد مكرر',
  provider_fallback: 'رجوع للمحرك المحلي',
  opener_fallback: 'افتتاحية محلية',
  dispatch_failed: 'فشل إرسال',
  plan_failed: 'فشل جدولة',
};

/** «نظام الشخصيات 2500» — settings, budget, engine and quality monitoring. */
export default function CompanionSystemCard() {
  const toast = useToast();
  const { data, loading, reload } = useAdminData<Overview>('/admin/ai-companions/overview');
  const events = useAdminData<{ events: AiEvent[] }>('/admin/ai-companions/events?limit=25');
  const [form, setForm] = useState<Overview['settings'] | null>(null);
  const [busy, setBusy] = useState(false);
  const [testPersona, setTestPersona] = useState('');
  const [testText, setTestText] = useState('هلا، شلونك اليوم؟');
  const [testReply, setTestReply] = useState<{ text: string; provider: string } | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (data) setForm(data.settings);
  }, [data]);

  const save = async () => {
    if (!form) return;
    setBusy(true);
    try {
      await api('/admin/ai-companions/settings', { method: 'PATCH', admin: true, body: form });
      toast.push('تم حفظ إعدادات نظام الشخصيات', 'success');
      await reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const runTest = async () => {
    const personaId = testPersona || data?.top[0]?.id || '';
    if (!personaId || !testText.trim()) return;
    setTesting(true);
    setTestReply(null);
    try {
      const response = await api<{ reply: { text: string; provider: string }; latencyMs: number }>(
        '/admin/ai-companions/test',
        { method: 'POST', admin: true, body: { personaId, text: testText } }
      );
      setTestReply(response.reply);
      toast.push(`رد خلال ${response.latencyMs}ms`, 'success');
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setTesting(false);
    }
  };

  if (loading && !data) return <div className="skeleton" style={{ height: 280 }} />;
  if (!data) return <Empty text="تعذّر تحميل بيانات نظام الشخصيات" />;

  return (
    <div className="stack">
      <div className="stat-grid">
        <Stat label="كل الشخصيات" value={String(data.stats.total)} accent="#c084fc" />
        <Stat
          label="صور مرخّصة"
          value={`${data.stats.withPhoto}`}
          hint={`${data.stats.pendingPhoto} بانتظار صورة`}
          accent="#4ade80"
        />
        <Stat label="محظورة" value={String(data.stats.banned)} accent="#f87171" />
        <Stat label="محادثات" value={String(data.stats.conversations)} accent="#f472b6" />
        <Stat label="مشتركون بالرسائل" value={String(data.stats.subscribers)} accent="#60a5fa" />
        <Stat
          label="رسائل 24 ساعة"
          value={`${data.stats.personaMessages24h} / ${data.stats.userMessages24h}`}
          hint="من الشخصيات / من الأعضاء"
          accent="#fbbf24"
        />
      </div>

      <AdminCard
        title="محرّك الذكاء الاصطناعي والميزانية"
        subtitle={`${data.engine.model} • ${
          data.engine.provider === 'ai' ? 'نموذج حقيقي متصل' : 'المحرك المحلي (بدون مفتاح API)'
        }`}
      >
        <div className="inline" style={{ gap: 14, flexWrap: 'wrap' }}>
          <span className="tiny">
            اليوم: <b>${data.budget.spentToday.toFixed(3)}</b> / ${data.budget.dailyBudgetUsd}
          </span>
          <span className="tiny">
            الشهر: <b>${data.budget.spentMonth.toFixed(3)}</b> / ${data.budget.monthlyBudgetUsd}
          </span>
          <span className="tiny">طلبات اليوم: {data.budget.callsToday}</span>
          <span className="tiny">أخطاء اليوم: {data.budget.failuresToday}</span>
          <span className="tiny">في الانتظار: {data.stats.pendingOutbox}</span>
        </div>
        {!data.engine.keyConfigured ? (
          <p className="tiny" style={{ color: '#fbbf24', margin: 0, lineHeight: 1.7 }}>
            لا يوجد مفتاح مزوّد، لذلك تعمل الردود بالمحرك المحلي. أضف السر <code>AI_API_KEY</code> من صفحة
            الأسرار لتشغيل النموذج الحقيقي — التكلفة تُحسب من الاستهلاك الفعلي.
          </p>
        ) : null}
        {!data.budget.allowed ? (
          <p className="tiny" style={{ color: '#f87171', margin: 0 }}>
            الميزانية مستنفدة: الرسائل التلقائية تتوقف حتى تُرفع الميزانية أو يبدأ يوم جديد.
          </p>
        ) : null}
      </AdminCard>

      {form ? (
        <AdminCard title="إعدادات نظام الشخصيات" subtitle="الحد الأقصى 10 رسائل لكل عضو في الساعة">
          <div className="grid-2">
            <Field label="النظام مفعّل">
              <Toggle
                checked={form.enabled}
                onChange={(value) => setForm({ ...form, enabled: value })}
                label={form.enabled ? 'مفعّل' : 'متوقف'}
              />
            </Field>
            <Field label="الرسائل التلقائية">
              <Toggle
                checked={form.autoMessagesEnabled}
                onChange={(value) => setForm({ ...form, autoMessagesEnabled: value })}
                label={form.autoMessagesEnabled ? 'تعمل' : 'متوقفة'}
              />
            </Field>
            <Field label="رسائل في الساعة" hint="1 إلى 10">
              <input
                type="number"
                min={1}
                max={10}
                value={form.messagesPerHour}
                onChange={(event) =>
                  setForm({ ...form, messagesPerHour: Number(event.target.value) || 10 })
                }
              />
            </Field>
            <Field label="فترة منع تكرار الشخصية (ساعة)">
              <input
                type="number"
                min={1}
                max={168}
                value={form.personaCooldownHours}
                onChange={(event) =>
                  setForm({ ...form, personaCooldownHours: Number(event.target.value) || 24 })
                }
              />
            </Field>
            <Field label="بداية وقت الهدوء" hint="0 = بدون وقت هدوء">
              <input
                type="number"
                min={0}
                max={23}
                value={form.quietStart}
                onChange={(event) => setForm({ ...form, quietStart: Number(event.target.value) || 0 })}
              />
            </Field>
            <Field label="نهاية وقت الهدوء">
              <input
                type="number"
                min={0}
                max={23}
                value={form.quietEnd}
                onChange={(event) => setForm({ ...form, quietEnd: Number(event.target.value) || 0 })}
              />
            </Field>
            <Field label="ميزانية اليوم (دولار)">
              <input
                type="number"
                step="0.5"
                min={0}
                value={form.dailyBudgetUsd}
                onChange={(event) =>
                  setForm({ ...form, dailyBudgetUsd: Number(event.target.value) || 0 })
                }
              />
            </Field>
            <Field label="ميزانية الشهر (دولار)">
              <input
                type="number"
                step="1"
                min={0}
                value={form.monthlyBudgetUsd}
                onChange={(event) =>
                  setForm({ ...form, monthlyBudgetUsd: Number(event.target.value) || 0 })
                }
              />
            </Field>
            <Field label="النموذج">
              <input
                value={form.model}
                onChange={(event) => setForm({ ...form, model: event.target.value })}
              />
            </Field>
            <Field label="حد طول الرد (توكن)">
              <input
                type="number"
                min={40}
                max={500}
                value={form.maxReplyTokens}
                onChange={(event) =>
                  setForm({ ...form, maxReplyTokens: Number(event.target.value) || 160 })
                }
              />
            </Field>
            <Field label="الرسائل للذكور فقط">
              <Toggle
                checked={form.maleOnly}
                onChange={(value) => setForm({ ...form, maleOnly: value })}
                label={form.maleOnly ? 'ذكور فقط' : 'للجميع'}
              />
            </Field>
            <Field label="المحرك">
              <select
                value={form.engineMode}
                onChange={(event) =>
                  setForm({ ...form, engineMode: event.target.value === 'local' ? 'local' : 'auto' })
                }
              >
                <option value="auto">تلقائي (النموذج إن وُجد مفتاح)</option>
                <option value="local">محلي فقط (بدون تكلفة)</option>
              </select>
            </Field>
          </div>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
            حفظ الإعدادات
          </button>
        </AdminCard>
      ) : null}

      <AdminCard title="اختبار جودة الرد" subtitle="يشغّل المحرك فعلياً بدون تخزين رسالة">
        <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
          <select value={testPersona} onChange={(event) => setTestPersona(event.target.value)}>
            {data.top.map((persona) => (
              <option key={persona.id} value={persona.id}>
                {persona.name}
              </option>
            ))}
          </select>
          <input
            value={testText}
            onChange={(event) => setTestText(event.target.value)}
            style={{ flex: 1, minWidth: 200 }}
            placeholder="اكتب رسالة"
          />
          <button type="button" className="btn btn-ghost" disabled={testing} onClick={() => void runTest()}>
            {testing ? 'جارٍ الاختبار…' : 'اختبار'}
          </button>
        </div>
        {testReply ? (
          <div className="card" style={{ padding: 12 }}>
            <span className="tiny muted">{testReply.provider === 'ai' ? 'نموذج AI' : 'محرك محلي'}</span>
            <p style={{ margin: '6px 0 0', lineHeight: 1.7 }}>{testReply.text}</p>
          </div>
        ) : null}
      </AdminCard>

      <AdminCard title="مراقبة الأخطاء والجودة" subtitle="آخر 25 إشارة">
        {events.data?.events.length ? (
          <Table head={['النوع', 'التفاصيل', 'الشخصية', 'الوقت']}>
            {events.data.events.map((event) => (
              <tr key={event.id}>
                <td>{EVENT_LABELS[event.kind] || event.kind}</td>
                <td className="tiny muted" style={{ maxWidth: 320 }}>
                  {event.detail || '—'}
                </td>
                <td className="tiny">{event.personaName || '—'}</td>
                <td className="tiny muted">
                  {new Intl.DateTimeFormat('ar-IQ', { dateStyle: 'short', timeStyle: 'short' }).format(
                    new Date(event.createdAt)
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty text="لا أخطاء مسجّلة" />
        )}
      </AdminCard>
    </div>
  );
}
