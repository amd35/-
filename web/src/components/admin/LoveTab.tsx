import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { formatCoins, useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Stat, Table, Toggle, adminError, useAdminData } from './shared';

interface LoveSettings {
  enabled: boolean;
  challengesEnabled: boolean;
  targetHearts: number;
  dailyCap: number;
  heartsMessage: number;
  heartsGift: number;
  heartsChallenge: number;
  heartsDaily: number;
  relationshipPrice: number;
}

interface ChallengeRow {
  id: string;
  key: string;
  title: string;
  description: string;
  kind: string;
  target: number;
  hearts: number;
  active: boolean;
  sort_order: number;
}

interface FrameRow {
  id: string;
  name: string;
  kind: string;
  design: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  minHearts: number;
  active?: boolean;
}

interface RequestRow {
  id: string;
  status: string;
  price: number;
  created_at: string;
  responded_at: string | null;
  requester_id: string;
  target_id: string;
  requester_name: string;
  requester_username: string;
  target_name: string;
  target_username: string;
}

interface RelationshipRow {
  id: string;
  status: string;
  started_at: string;
  ended_at: string | null;
  end_reason: string | null;
  hearts: number;
  a_name: string;
  a_username: string;
  b_name: string;
  b_username: string;
}

interface EventRow {
  id: string;
  kind: string;
  hearts: number;
  day: string;
  created_at: string;
  actor_name: string | null;
  actor_username: string | null;
  a_name: string;
  b_name: string;
}

interface LogRow {
  id: number;
  admin_name: string | null;
  action: string;
  detail: Record<string, unknown>;
  created_at: string;
}

interface SuspiciousRow {
  pair_id: string;
  day: string;
  events: number;
  hearts: number;
  a_id: string;
  a_name: string;
  b_id: string;
  b_name: string;
}

interface Overview {
  settings: LoveSettings;
  counters: { active: number; ended: number; pairs: number; hearts: number; pending: number };
  requests: RequestRow[];
  relationships: RelationshipRow[];
  events: EventRow[];
  challenges: ChallengeRow[];
  frames: FrameRow[];
  logs: LogRow[];
  suspicious: SuspiciousRow[];
}

interface TxRow {
  id: string;
  type: string;
  amount: number;
  created_at: string;
  display_name: string | null;
  username: string | null;
  meta: Record<string, unknown>;
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'معلّق',
  accepted: 'مقبول',
  rejected: 'مرفوض',
  cancelled: 'ملغى',
  active: 'نشط',
  ended: 'منتهي',
};

const KIND_LABEL: Record<string, string> = {
  messages: 'رسائل متبادلة',
  gift: 'هدية',
  question: 'سؤال تعارف',
  activity: 'نشاط يومي',
};

const EVENT_LABEL: Record<string, string> = {
  message_exchange: 'رسالة متبادلة',
  gift: 'هدية',
  challenge: 'تحدي يومي',
  daily: 'تفاعل يومي',
};

/** «ROYAL LOVE ❤️» — every knob, catalogue and ledger of the love system. */
export default function LoveTab() {
  const toast = useToast();
  const { data, loading, reload } = useAdminData<Overview>('/admin/love');
  const { data: ledger, reload: reloadLedger } = useAdminData<{ transactions: TxRow[] }>(
    '/admin/love/transactions'
  );
  const [form, setForm] = useState<LoveSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState({
    key: '',
    title: '',
    description: '',
    kind: 'messages',
    target: 5,
    hearts: 5,
  });
  const [frame, setFrame] = useState({
    name: '',
    kind: 'design',
    design: 'royal',
    imageUrl: '',
    videoUrl: '',
    minHearts: 100,
  });

  useEffect(() => {
    if (data?.settings) setForm(data.settings);
  }, [data?.settings]);

  const save = async (patch: Partial<LoveSettings>, note: string) => {
    setBusy(true);
    try {
      await api('/admin/love/settings', { method: 'PATCH', admin: true, body: patch });
      toast.push(note, 'success');
      reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const createChallenge = async () => {
    setBusy(true);
    try {
      await api('/admin/love/challenges', { method: 'POST', admin: true, body: challenge });
      toast.push('أُضيف التحدي', 'success');
      setChallenge({ key: '', title: '', description: '', kind: 'messages', target: 5, hearts: 5 });
      reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const createFrame = async () => {
    setBusy(true);
    try {
      await api('/admin/love/frames', { method: 'POST', admin: true, body: frame });
      toast.push('أُضيف الإطار الملكي', 'success');
      setFrame({ name: '', kind: 'design', design: 'royal', imageUrl: '', videoUrl: '', minHearts: 100 });
      reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const patchFrame = async (id: string, body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api(`/admin/love/frames/${id}`, { method: 'PATCH', admin: true, body });
      toast.push('حُفظ الإطار', 'success');
      reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const removeFrame = async (id: string) => {
    setBusy(true);
    try {
      await api(`/admin/love/frames/${id}`, { method: 'DELETE', admin: true });
      toast.push('حُذف/أُخفي الإطار', 'success');
      reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const banUser = async (id: string, name: string) => {
    setBusy(true);
    try {
      await api(`/admin/users/${id}/ban`, {
        method: 'POST',
        admin: true,
        body: { reason: 'مخالفة نظام الحب المزدوج' },
      });
      toast.push(`تم إيقاف الحساب: ${name}`, 'success');
      reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <Empty text="جاري تحميل نظام الحب المزدوج…" />;
  if (!data || !form) return <Empty text="تعذّر تحميل البيانات" />;

  const num = (key: keyof LoveSettings) => ({
    type: 'number',
    value: String(form[key] as number),
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      setForm((current) => (current ? { ...current, [key]: Number(event.target.value) } : current)),
    dir: 'ltr' as const,
  });

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="grid-4">
        <Stat label="ارتباطات نشطة" value={formatCoins(data.counters.active)} accent="#ffd75e" />
        <Stat label="ارتباطات منتهية" value={formatCoins(data.counters.ended)} />
        <Stat label="أزواج الحب" value={formatCoins(data.counters.pairs)} />
        <Stat label="مجموع القلوب" value={formatCoins(data.counters.hearts)} />
        <Stat label="طلبات معلّقة" value={formatCoins(data.counters.pending)} accent="#ff8fc4" />
      </div>

      <AdminCard title="إعدادات الحب المزدوج" subtitle="تُطبّق فوراً على كل الأزواج">
        <div className="grid-2">
          <Toggle
            label="تشغيل نظام الحب المزدوج"
            checked={form.enabled}
            onChange={(value) => setForm({ ...form, enabled: value })}
          />
          <Toggle
            label="تشغيل التحديات اليومية"
            checked={form.challengesEnabled}
            onChange={(value) => setForm({ ...form, challengesEnabled: value })}
          />
        </div>
        <div className="grid-2">
          <Field label="عدد القلوب المطلوبة">
            <input className="input" {...num('targetHearts')} />
          </Field>
          <Field label="الحد اليومي للقلوب">
            <input className="input" {...num('dailyCap')} />
          </Field>
          <Field label="قلوب الرسالة المتبادلة">
            <input className="input" {...num('heartsMessage')} />
          </Field>
          <Field label="قلوب الهدية">
            <input className="input" {...num('heartsGift')} />
          </Field>
          <Field label="قلوب التحدي اليومي">
            <input className="input" {...num('heartsChallenge')} />
          </Field>
          <Field label="قلوب التفاعل اليومي">
            <input className="input" {...num('heartsDaily')} />
          </Field>
          <Field label="سعر الارتباط الملكي (ماسة)">
            <input className="input" {...num('relationshipPrice')} />
          </Field>
        </div>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void save(form, 'حُفظت الإعدادات')}>
          حفظ الإعدادات
        </button>
      </AdminCard>

      <AdminCard title="التحديات اليومية" subtitle="تدور تلقائياً بين الأزواج كل يوم">
        <Table head={['المفتاح', 'العنوان', 'النوع', 'الهدف', 'القلوب', 'الحالة', 'إجراء']}>
          {data.challenges.map((row) => (
            <tr key={row.id}>
              <td dir="ltr">{row.key}</td>
              <td>{row.title}</td>
              <td>{KIND_LABEL[row.kind] ?? row.kind}</td>
              <td>{row.target}</td>
              <td>{row.hearts}</td>
              <td>{row.active ? 'مفعّل' : 'موقوف'}</td>
              <td>
                <button
                  className="btn btn-ghost btn-xs"
                  disabled={busy}
                  onClick={() =>
                    void api(`/admin/love/challenges/${row.id}`, {
                      method: 'PATCH',
                      admin: true,
                      body: { active: !row.active },
                    })
                      .then(() => reload())
                      .catch((error) => toast.push(adminError(error), 'error'))
                  }
                >
                  {row.active ? 'إيقاف' : 'تفعيل'}
                </button>
              </td>
            </tr>
          ))}
        </Table>
        <div className="grid-2">
          <Field label="المفتاح (إنجليزي)">
            <input
              className="input"
              dir="ltr"
              value={challenge.key}
              onChange={(event) => setChallenge({ ...challenge, key: event.target.value })}
            />
          </Field>
          <Field label="العنوان">
            <input
              className="input"
              value={challenge.title}
              onChange={(event) => setChallenge({ ...challenge, title: event.target.value })}
            />
          </Field>
          <Field label="الوصف">
            <input
              className="input"
              value={challenge.description}
              onChange={(event) => setChallenge({ ...challenge, description: event.target.value })}
            />
          </Field>
          <Field label="النوع">
            <select
              className="select"
              value={challenge.kind}
              onChange={(event) => setChallenge({ ...challenge, kind: event.target.value })}
            >
              {Object.entries(KIND_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="الهدف">
            <input
              className="input"
              type="number"
              value={challenge.target}
              onChange={(event) => setChallenge({ ...challenge, target: Number(event.target.value) })}
            />
          </Field>
          <Field label="القلوب">
            <input
              className="input"
              type="number"
              value={challenge.hearts}
              onChange={(event) => setChallenge({ ...challenge, hearts: Number(event.target.value) })}
            />
          </Field>
        </div>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void createChallenge()}>
          إضافة تحدي
        </button>
      </AdminCard>

      <AdminCard title="إطارات الارتباط الملكية" subtitle="صورة أو فيديو أو تصميم متحرك">
        <div className="grid-2">
          {data.frames.map((row) => (
            <div key={row.id} className="card stack" style={{ gap: 6 }}>
              {row.kind === 'image' && row.imageUrl ? (
                <img src={row.imageUrl} alt="" style={{ width: '100%', borderRadius: 10 }} />
              ) : null}
              {row.kind === 'video' && row.videoUrl ? (
                <video src={row.videoUrl} muted loop autoPlay playsInline style={{ width: '100%', borderRadius: 10 }} />
              ) : null}
              <b className="tiny">{row.name}</b>
              <span className="tiny muted">
                {row.kind} · {row.design ?? '—'} · {row.minHearts} قلب
              </span>
              <div className="inline" style={{ gap: 4 }}>
                <button
                  className="btn btn-ghost btn-xs grow"
                  disabled={busy}
                  onClick={() => void patchFrame(row.id, { minHearts: Math.min(100, row.minHearts + 1) })}
                >
                  + مستوى
                </button>
                <button
                  className="btn btn-ghost btn-xs grow"
                  disabled={busy}
                  onClick={() => void patchFrame(row.id, { minHearts: Math.max(0, row.minHearts - 1) })}
                >
                  − مستوى
                </button>
                <button className="btn btn-danger btn-xs" disabled={busy} onClick={() => void removeFrame(row.id)}>
                  حذف
                </button>
              </div>
            </div>
          ))}
        </div>
        <div className="grid-2">
          <Field label="اسم الإطار">
            <input
              className="input"
              value={frame.name}
              onChange={(event) => setFrame({ ...frame, name: event.target.value })}
            />
          </Field>
          <Field label="النوع">
            <select
              className="select"
              value={frame.kind}
              onChange={(event) => setFrame({ ...frame, kind: event.target.value })}
            >
              <option value="design">تصميم متحرك</option>
              <option value="image">صورة</option>
              <option value="video">فيديو</option>
            </select>
          </Field>
          <Field label="مفتاح التصميم" hint="royal | golden | eternal">
            <input
              className="input"
              dir="ltr"
              value={frame.design}
              onChange={(event) => setFrame({ ...frame, design: event.target.value })}
            />
          </Field>
          <Field label="رابط الصورة">
            <input
              className="input"
              dir="ltr"
              value={frame.imageUrl}
              onChange={(event) => setFrame({ ...frame, imageUrl: event.target.value })}
            />
          </Field>
          <Field label="رابط الفيديو">
            <input
              className="input"
              dir="ltr"
              value={frame.videoUrl}
              onChange={(event) => setFrame({ ...frame, videoUrl: event.target.value })}
            />
          </Field>
          <Field label="أقل عدد قلوب">
            <input
              className="input"
              type="number"
              value={frame.minHearts}
              onChange={(event) => setFrame({ ...frame, minHearts: Number(event.target.value) })}
            />
          </Field>
        </div>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void createFrame()}>
          إضافة إطار
        </button>
      </AdminCard>

      <AdminCard title="طلبات الارتباط" subtitle="كل طلب ومبلغه المحجوز">
        <Table head={['الطالب', 'الطرف الآخر', 'المبلغ', 'الحالة', 'التاريخ', 'إجراء']}>
          {data.requests.map((row) => (
            <tr key={row.id}>
              <td>
                {row.requester_name} <span className="tiny muted">#{row.requester_username}</span>
              </td>
              <td>
                {row.target_name} <span className="tiny muted">#{row.target_username}</span>
              </td>
              <td>{formatCoins(row.price)}</td>
              <td>{STATUS_LABEL[row.status] ?? row.status}</td>
              <td>{new Date(row.created_at).toLocaleDateString('ar-IQ')}</td>
              <td>
                <button
                  className="btn btn-danger btn-xs"
                  disabled={busy}
                  onClick={() => void banUser(row.requester_id, row.requester_name)}
                >
                  إيقاف الطالب
                </button>
              </td>
            </tr>
          ))}
        </Table>
        {data.requests.length === 0 ? <Empty text="لا توجد طلبات بعد" /> : null}
      </AdminCard>

      <AdminCard title="الارتباطات" subtitle="النشطة والسابقة">
        <Table head={['الطرف الأول', 'الطرف الثاني', 'القلوب', 'الحالة', 'البداية', 'النهاية']}>
          {data.relationships.map((row) => (
            <tr key={row.id}>
              <td>
                {row.a_name} <span className="tiny muted">#{row.a_username}</span>
              </td>
              <td>
                {row.b_name} <span className="tiny muted">#{row.b_username}</span>
              </td>
              <td>{row.hearts}</td>
              <td>{STATUS_LABEL[row.status] ?? row.status}</td>
              <td>{new Date(row.started_at).toLocaleDateString('ar-IQ')}</td>
              <td>{row.ended_at ? new Date(row.ended_at).toLocaleDateString('ar-IQ') : '—'}</td>
            </tr>
          ))}
        </Table>
        {data.relationships.length === 0 ? <Empty text="لا توجد ارتباطات بعد" /> : null}
      </AdminCard>

      <AdminCard title="مراقبة القلوب وكشف التلاعب" subtitle="أزواج تجاوزت 10 أحداث في يوم واحد">
        <Table head={['الطرفان', 'اليوم', 'الأحداث', 'القلوب', 'إجراء']}>
          {data.suspicious.map((row) => (
            <tr key={`${row.pair_id}-${row.day}`}>
              <td>
                {row.a_name} ↔ {row.b_name}
              </td>
              <td>{row.day}</td>
              <td>{row.events}</td>
              <td>{row.hearts}</td>
              <td>
                <button
                  className="btn btn-danger btn-xs"
                  disabled={busy}
                  onClick={() => void banUser(row.a_id, row.a_name)}
                >
                  إيقاف {row.a_name}
                </button>{' '}
                <button
                  className="btn btn-danger btn-xs"
                  disabled={busy}
                  onClick={() => void banUser(row.b_id, row.b_name)}
                >
                  إيقاف {row.b_name}
                </button>
              </td>
            </tr>
          ))}
        </Table>
        {data.suspicious.length === 0 ? <Empty text="لا توجد مؤشرات تلاعب" /> : null}
        <Table head={['الحدث', 'الطرفان', 'القلوب', 'الفاعل', 'اليوم']}>
          {data.events.slice(0, 40).map((row) => (
            <tr key={row.id}>
              <td>{EVENT_LABEL[row.kind] ?? row.kind}</td>
              <td>
                {row.a_name} ↔ {row.b_name}
              </td>
              <td>{row.hearts}</td>
              <td>
                {row.actor_name ?? '—'} <span className="tiny muted">#{row.actor_username ?? ''}</span>
              </td>
              <td>{row.day}</td>
            </tr>
          ))}
        </Table>
      </AdminCard>

      <AdminCard
        title="العمليات المالية"
        subtitle="حجز، رسوم نهائية، واسترجاع"
        actions={
          <button className="btn btn-ghost btn-sm" onClick={() => void reloadLedger()}>
            تحديث
          </button>
        }
      >
        <Table head={['العملية', 'العضو', 'المبلغ', 'التاريخ']}>
          {(ledger?.transactions ?? []).map((row) => (
            <tr key={row.id}>
              <td dir="ltr">{row.type}</td>
              <td>
                {row.display_name ?? '—'} <span className="tiny muted">#{row.username ?? ''}</span>
              </td>
              <td style={{ color: row.amount < 0 ? '#ff8fc4' : '#7dffb2' }}>{formatCoins(row.amount)}</td>
              <td>{new Date(row.created_at).toLocaleString('ar-IQ')}</td>
            </tr>
          ))}
        </Table>
        {(ledger?.transactions ?? []).length === 0 ? <Empty text="لا توجد عمليات بعد" /> : null}
      </AdminCard>

      <AdminCard title="السجل الإداري" subtitle="كل تعديل على النظام">
        <Table head={['الإجراء', 'المشرف', 'التفاصيل', 'الوقت']}>
          {data.logs.map((row) => (
            <tr key={row.id}>
              <td dir="ltr">{row.action}</td>
              <td>{row.admin_name ?? '—'}</td>
              <td dir="ltr" style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {JSON.stringify(row.detail)}
              </td>
              <td>{new Date(row.created_at).toLocaleString('ar-IQ')}</td>
            </tr>
          ))}
        </Table>
        {data.logs.length === 0 ? <Empty text="لا يوجد سجل بعد" /> : null}
      </AdminCard>
    </div>
  );
}
