import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Icon, useToast } from '../../lib/ui';
import { AdminCard, Field, Table, useAdminData } from './shared';

interface AdminLevel {
  level: number;
  nameAr: string;
  nameEn: string;
  color: string;
  titleAr: string | null;
  requiredDiamonds: number;
  requiredRecharge: number;
  requiredConsumption: number;
  isActive: boolean;
}

interface AdminPrivilege {
  key: string;
  nameAr: string;
  kind: string;
  level: number;
  isActive: boolean;
}

interface IdRequest {
  id: string;
  royal_id: string;
  status: string;
  note: string | null;
  admin_note: string | null;
  created_at: string;
  user_id: string;
  display_name: string;
  username: string;
  level: number | null;
}

interface HistoryRow {
  id: string;
  level: number;
  previous_level: number | null;
  source: string;
  created_at: string;
  display_name: string;
  username: string;
}

interface AdminReward {
  id: string;
  level: number;
  kind: string;
  name: string;
  amount: number;
  frameSlug: string | null;
  giftSlug: string | null;
  isActive: boolean;
}

interface AdminLog {
  id: string;
  action: string;
  admin_name: string;
  target_name: string | null;
  target_display: string | null;
  old_value: string | null;
  new_value: string | null;
  reason: string | null;
  created_at: string;
}

interface AdminClaim {
  id: string;
  level: number;
  kind: string;
  name: string;
  amount: number;
  grantedBy: string;
  createdAt: string;
  displayName: string;
  username: string;
}

interface Overview {
  levels: AdminLevel[];
  privileges: AdminPrivilege[];
  requests: IdRequest[];
  history: HistoryRow[];
  counts: { level: number; total: number }[];
  rewards: AdminReward[];
  claims: AdminClaim[];
  logs: AdminLog[];
  settings: {
    enabled: boolean;
    cycleDays: number;
    mode: 'combined' | 'separate';
    cycleStart: string | null;
    cycleEnd: string | null;
  };
  cycles: { id: string; cycle_start: string; cycle_end: string; reviewed: number; downgraded: number }[];
}

interface SearchUser {
  id: string;
  username: string;
  display_name: string;
}

const STATUS_LABELS: Record<string, string> = {
  pending: 'قيد المراجعة',
  approved: 'معتمد',
  rejected: 'مرفوض',
};

export default function RoyalTab() {
  const toast = useToast();
  const { data, reload } = useAdminData<Overview>('/admin/royal');
  const [busy, setBusy] = useState(false);

  const [levelPick, setLevelPick] = useState(1);
  const [levelForm, setLevelForm] = useState({
    nameAr: '',
    requiredDiamonds: '0',
    requiredRecharge: '0',
    requiredConsumption: '0',
    titleAr: '',
  });

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchUser[]>([]);
  const [target, setTarget] = useState<SearchUser | null>(null);
  const [targetLevel, setTargetLevel] = useState('1');
  const [targetPinned, setTargetPinned] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);

  const levels = data?.levels ?? [];

  useEffect(() => {
    const row = levels.find((item) => item.level === levelPick);
    if (row) {
      setLevelForm({
        nameAr: row.nameAr,
        requiredDiamonds: String(row.requiredDiamonds),
        requiredRecharge: String(row.requiredRecharge ?? 0),
        requiredConsumption: String(row.requiredConsumption ?? 0),
        titleAr: row.titleAr ?? '',
      });
    }
  }, [levelPick, levels]);

  const search = async () => {
    if (!query.trim()) return;
    try {
      const response = await api<{ users: SearchUser[] }>(
        `/admin/users?q=${encodeURIComponent(query.trim())}`,
        { admin: true }
      );
      setResults(response.users.slice(0, 8));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const saveLevel = async () => {
    setBusy(true);
    try {
      await api(`/admin/royal/levels/${levelPick}`, {
        method: 'PATCH',
        admin: true,
        body: {
          nameAr: levelForm.nameAr,
          requiredDiamonds: Number(levelForm.requiredDiamonds) || 0,
          requiredRecharge: Number(levelForm.requiredRecharge) || 0,
          requiredConsumption: Number(levelForm.requiredConsumption) || 0,
          titleAr: levelForm.titleAr || null,
        },
      });
      toast.push('تم حفظ المستوى', 'success');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const savePrivilege = async (privilege: AdminPrivilege, level: number) => {
    try {
      await api(`/admin/royal/privileges/${privilege.key}`, {
        method: 'PATCH',
        admin: true,
        body: { level },
      });
      toast.push(`تم تحديث مستوى «${privilege.nameAr}»`, 'success');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const review = async (request: IdRequest, approve: boolean) => {
    try {
      await api(`/admin/royal/id-requests/${request.id}/review`, {
        method: 'POST',
        admin: true,
        body: { approve },
      });
      toast.push(approve ? 'تم اعتماد الهوية' : 'تم رفض الطلب', 'success');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const applyLevel = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await api(`/admin/royal/users/${target.id}/level`, {
        method: 'POST',
        admin: true,
        body: { level: Number(targetLevel) || 1, pinned: targetPinned },
      });
      toast.push('تم تحديث المستوى الملكي', 'success');
      setTarget(null);
      setResults([]);
      setQuery('');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const pending = (data?.requests ?? []).filter((row) => row.status === 'pending');

  return (
    <>
      <AdminCard
        title="طلبات الهوية الملكية"
        subtitle="هوية من 4 أرقام لأصحاب المستوى 50 — الاعتماد يثبّتها نهائياً"
      >
        {pending.length ? (
          <Table head={['المستخدم', 'الرقم المطلوب', 'المستوى', 'التاريخ', '']}>
            {pending.map((request) => (
              <tr key={request.id}>
                <td>{request.display_name}</td>
                <td dir="ltr">{request.royal_id}</td>
                <td>{request.level ?? '—'}</td>
                <td dir="ltr">{new Date(request.created_at).toLocaleDateString('ar-IQ')}</td>
                <td>
                  <div className="inline" style={{ gap: 6 }}>
                    <button className="btn btn-primary btn-xs" onClick={() => void review(request, true)}>
                      <Icon name="checkCheck" size={13} /> اعتماد
                    </button>
                    <button className="btn btn-ghost btn-xs" onClick={() => void review(request, false)}>
                      <Icon name="x" size={13} /> رفض
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <span className="tiny muted">لا طلبات معلّقة حالياً</span>
        )}
        {(data?.requests ?? []).some((row) => row.status !== 'pending') ? (
          <div className="tiny muted">
            آخر الطلبات المراجعة:{' '}
            {data?.requests
              .filter((row) => row.status !== 'pending')
              .slice(0, 5)
              .map((row) => `${row.display_name} (${row.royal_id}) — ${STATUS_LABELS[row.status] ?? row.status}`)
              .join(' • ')}
          </div>
        ) : null}
      </AdminCard>

      <AdminCard title="إعدادات المستويات" subtitle="اسم المستوى واللقب والماسات المطلوبة للوصول">
        <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
          <Field label="المستوى">
            <select
              className="input"
              value={levelPick}
              onChange={(event) => setLevelPick(Number(event.target.value))}
            >
              {levels.map((row) => (
                <option key={row.level} value={row.level}>
                  {row.level} — {row.nameAr}
                </option>
              ))}
            </select>
          </Field>
          <Field label="اسم المستوى">
            <input
              className="input"
              value={levelForm.nameAr}
              onChange={(event) => setLevelForm({ ...levelForm, nameAr: event.target.value })}
            />
          </Field>
          <Field label="اللقب">
            <input
              className="input"
              value={levelForm.titleAr}
              onChange={(event) => setLevelForm({ ...levelForm, titleAr: event.target.value })}
            />
          </Field>
          <Field label="الماسات المطلوبة">
            <input
              className="input"
              dir="ltr"
              value={levelForm.requiredDiamonds}
              onChange={(event) =>
                setLevelForm({ ...levelForm, requiredDiamonds: event.target.value.replace(/[^0-9]/g, '') })
              }
            />
          </Field>
          <Field label="شحن مستقل مطلوب (وضع الشروط المستقلة)">
            <input
              className="input"
              dir="ltr"
              value={levelForm.requiredRecharge}
              onChange={(event) =>
                setLevelForm({ ...levelForm, requiredRecharge: event.target.value.replace(/[^0-9]/g, '') })
              }
            />
          </Field>
          <Field label="استهلاك مستقل مطلوب">
            <input
              className="input"
              dir="ltr"
              value={levelForm.requiredConsumption}
              onChange={(event) =>
                setLevelForm({
                  ...levelForm,
                  requiredConsumption: event.target.value.replace(/[^0-9]/g, ''),
                })
              }
            />
          </Field>
          <button className="btn btn-primary" disabled={busy} onClick={() => void saveLevel()}>
            حفظ
          </button>
        </div>
        {data?.counts.length ? (
          <div className="tiny muted">
            التوزيع الحالي:{' '}
            {data.counts.slice(0, 8).map((row) => `م${row.level}: ${row.total}`).join(' • ')}
          </div>
        ) : null}
      </AdminCard>

      <AdminCard title="الامتيازات الملكية" subtitle="حدّد المستوى الذي يُفتح عنده كل امتياز">
        <Table head={['الامتياز', 'النوع', 'يُفتح في المستوى', '']}>
          {(data?.privileges ?? []).map((privilege) => (
            <PrivilegeRow key={privilege.key} privilege={privilege} onSave={savePrivilege} />
          ))}
        </Table>
      </AdminCard>

      <AdminCard title="تعديل مستوى مستخدم" subtitle="رفع/تخفيض يدوي وتثبيت المستوى ضد الدورة الشهرية">
        <div className="inline" style={{ gap: 8 }}>
          <input
            className="input"
            placeholder="ابحث بالاسم أو رقم الحساب"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void search();
            }}
          />
          <button className="btn btn-ghost" onClick={() => void search()}>
            بحث
          </button>
        </div>
        {results.length ? (
          <div className="stack" style={{ gap: 6 }}>
            {results.map((user) => (
              <button
                key={user.id}
                type="button"
                className={`btn ${target?.id === user.id ? 'btn-primary' : 'btn-ghost'} btn-sm`}
                onClick={() => setTarget(user)}
              >
                {user.display_name} • <span dir="ltr">{user.username}</span>
              </button>
            ))}
          </div>
        ) : null}
        {target ? (
          <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="pill">{target.display_name}</span>
            <Field label="المستوى">
              <input
                className="input"
                dir="ltr"
                value={targetLevel}
                onChange={(event) => setTargetLevel(event.target.value.replace(/[^0-9]/g, ''))}
              />
            </Field>
            <label className="tiny inline" style={{ gap: 6 }}>
              <input
                type="checkbox"
                checked={targetPinned}
                onChange={(event) => setTargetPinned(event.target.checked)}
              />
              تثبيت المستوى
            </label>
            <button className="btn btn-primary" disabled={busy} onClick={() => void applyLevel()}>
              تطبيق
            </button>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => setDetailOpen((value) => !value)}
            >
              <Icon name="eye" size={14} /> الملف الملكي الكامل
            </button>
          </div>
        ) : null}
        {target && detailOpen ? <RoyalMemberDetail userId={target.id} onChanged={reload} /> : null}
      </AdminCard>

      <AdminCard title="سجل الترقيات الملكية" subtitle="آخر الترقيات والانخفاضات الشهرية">
        <Table head={['المستخدم', 'المستوى', 'السابق', 'المصدر', 'التاريخ']}>
          {(data?.history ?? []).map((row) => (
            <tr key={row.id}>
              <td>{row.display_name}</td>
              <td>{row.level}</td>
              <td>{row.previous_level ?? '—'}</td>
              <td>{row.source === 'auto' ? 'ترقية' : row.source === 'admin' ? 'إداري' : 'دورة شهرية'}</td>
              <td dir="ltr">{new Date(row.created_at).toLocaleDateString('ar-IQ')}</td>
            </tr>
          ))}
        </Table>
      </AdminCard>

      <RoyalSettingsCard settings={data?.settings} onSaved={reload} />

      <RoyalRewardsCard levels={levels} rewards={data?.rewards ?? []} onChanged={reload} />

      <AdminCard
        title="سجل المكافآت الملكية"
        subtitle="كل مكافأة سُلّمت فعلياً — لا يظهر هنا إلا ما وصل إلى حساب العضو"
      >
        <Table head={['العضو', 'المستوى', 'المكافأة', 'القيمة', 'المصدر', 'التاريخ']}>
          {(data?.claims ?? []).slice(0, 30).map((claim) => (
            <tr key={claim.id}>
              <td>
                {claim.displayName} <span className="tiny muted" dir="ltr">{claim.username}</span>
              </td>
              <td>{claim.level}</td>
              <td>{claim.name}</td>
              <td dir="ltr">{claim.amount || '—'}</td>
              <td>{claim.grantedBy === 'admin' ? 'إدارية' : 'تلقائية'}</td>
              <td dir="ltr">{new Date(claim.createdAt).toLocaleDateString('ar-IQ')}</td>
            </tr>
          ))}
        </Table>
      </AdminCard>

      <AdminCard title="سجل الإدارة الملكية" subtitle="من عدّل، ماذا غيّر، ولماذا — سجل دائم">
        <Table head={['الأدمن', 'العملية', 'العضو', 'السابق', 'الجديد', 'السبب', 'التاريخ']}>
          {(data?.logs ?? []).slice(0, 30).map((log) => (
            <tr key={log.id}>
              <td>{log.admin_name}</td>
              <td className="tiny">{log.action}</td>
              <td>{log.target_display ?? log.target_name ?? '—'}</td>
              <td className="tiny" dir="ltr">{log.old_value ?? '—'}</td>
              <td className="tiny" dir="ltr">{log.new_value ?? '—'}</td>
              <td className="tiny">{log.reason ?? '—'}</td>
              <td dir="ltr">{new Date(log.created_at).toLocaleDateString('ar-IQ')}</td>
            </tr>
          ))}
        </Table>
      </AdminCard>

      <AdminCard title="الدورات الشهرية" subtitle="آخر مراجعات المستويات التي نُفّذت فعلياً">
        <Table head={['بداية الدورة', 'نهاية الدورة', 'تمت مراجعته', 'انخفض']}>
          {(data?.cycles ?? []).map((cycle) => (
            <tr key={cycle.id}>
              <td dir="ltr">{cycle.cycle_start}</td>
              <td dir="ltr">{cycle.cycle_end}</td>
              <td>{cycle.reviewed}</td>
              <td>{cycle.downgraded}</td>
            </tr>
          ))}
        </Table>
      </AdminCard>
    </>
  );
}

function RoyalSettingsCard({
  settings,
  onSaved,
}: {
  settings?: Overview['settings'];
  onSaved: () => Promise<void> | void;
}) {
  const toast = useToast();
  const [enabled, setEnabled] = useState(settings?.enabled ?? true);
  const [days, setDays] = useState(String(settings?.cycleDays ?? 30));
  const [mode, setMode] = useState<'combined' | 'separate'>(settings?.mode ?? 'combined');
  const [cycleStart, setCycleStart] = useState(settings?.cycleStart ?? '');
  const [cycleEnd, setCycleEnd] = useState(settings?.cycleEnd ?? '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setEnabled(settings.enabled);
    setDays(String(settings.cycleDays));
    setMode(settings.mode);
    setCycleStart(settings.cycleStart ?? '');
    setCycleEnd(settings.cycleEnd ?? '');
  }, [settings]);

  const save = async () => {
    setBusy(true);
    try {
      await api('/admin/royal/settings', {
        method: 'PATCH',
        admin: true,
        body: {
          enabled,
          cycleDays: Number(days) || 30,
          mode,
          cycleStart: cycleStart || null,
          cycleEnd: cycleEnd || null,
        },
      });
      toast.push('تم حفظ إعدادات النظام الملكي', 'success');
      await onSaved();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminCard
      title="إعدادات النظام الملكي"
      subtitle="تشغيل/إيقاف الدورة الشهرية وتحديد طول الدورة — المستوى 50 لا ينخفض أبداً"
    >
      <div className="inline" style={{ gap: 12, flexWrap: 'wrap' }}>
        <label className="tiny inline" style={{ gap: 6 }}>
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          النظام الشهري مفعّل
        </label>
        <Field label="طول الدورة (أيام)">
          <input
            className="input"
            dir="ltr"
            style={{ width: 100 }}
            value={days}
            onChange={(event) => setDays(event.target.value.replace(/[^0-9]/g, ''))}
          />
        </Field>
        <Field label="طريقة احتساب الترقية">
          <select
            className="input"
            value={mode}
            onChange={(event) => setMode(event.target.value === 'separate' ? 'separate' : 'combined')}
          >
            <option value="combined">مجموع الشحن والاستهلاك</option>
            <option value="separate">شروط مستقلة لكل منهما</option>
          </select>
        </Field>
        <Field label="بداية الدورة">
          <input
            className="input"
            type="date"
            dir="ltr"
            value={cycleStart}
            onChange={(event) => setCycleStart(event.target.value)}
          />
        </Field>
        <Field label="نهاية الدورة">
          <input
            className="input"
            type="date"
            dir="ltr"
            value={cycleEnd}
            onChange={(event) => setCycleEnd(event.target.value)}
          />
        </Field>
        <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>
          حفظ الإعدادات
        </button>
        <button
          className="btn btn-ghost"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const result = await api<{ reviewed: number; downgraded: number }>(
                '/admin/royal/run-cycle',
                { method: 'POST', admin: true }
              );
              toast.push(
                `تمت مراجعة ${result.reviewed} حساباً — انخفض ${result.downgraded}`,
                'success'
              );
              await onSaved();
            } catch (error) {
              toast.push((error as Error).message, 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          مراجعة الدورة الآن
        </button>
      </div>
    </AdminCard>
  );
}

const REWARD_KIND_OPTIONS = [
  'diamonds',
  'gold',
  'gift',
  'frame',
  'card',
  'bubble',
  'entry',
  'title',
  'badge',
  'crown',
  'background',
  'effect',
  'sticker',
  'sound',
  'color',
  'box',
  'privilege',
];

function RoyalRewardsCard({
  levels,
  rewards,
  onChanged,
}: {
  levels: AdminLevel[];
  rewards: AdminReward[];
  onChanged: () => Promise<void> | void;
}) {
  const toast = useToast();
  const [levelPick, setLevelPick] = useState(1);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ kind: 'diamonds', name: '', amount: '', frameSlug: '', giftSlug: '' });

  const rows = rewards.filter((reward) => reward.level === levelPick && reward.isActive);

  const add = async () => {
    if (!form.name.trim()) {
      toast.push('اكتب اسم المكافأة', 'error');
      return;
    }
    setBusy(true);
    try {
      await api('/admin/royal/rewards', {
        method: 'POST',
        admin: true,
        body: {
          level: levelPick,
          kind: form.kind,
          name: form.name.trim(),
          amount: Number(form.amount) || 0,
          frameSlug: form.frameSlug.trim() || null,
          giftSlug: form.giftSlug.trim() || null,
        },
      });
      toast.push('تمت إضافة المكافأة', 'success');
      setForm({ kind: form.kind, name: '', amount: '', frameSlug: '', giftSlug: '' });
      await onChanged();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (reward: AdminReward) => {
    setBusy(true);
    try {
      const result = await api<{ deleted?: boolean; disabled?: boolean }>(
        `/admin/royal/rewards/${reward.id}`,
        { method: 'DELETE', admin: true }
      );
      toast.push(result.disabled ? 'المكافأة مدفوعة لعضو — تم إخفاؤها فقط' : 'تم حذف المكافأة', 'success');
      await onChanged();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const needsFrame = ['frame', 'card', 'bubble', 'entry'].includes(form.kind);

  return (
    <AdminCard
      title="مكافآت المستويات"
      subtitle="لكل مستوى مكافآته الحقيقية — تُسلّم تلقائياً عند الوصول ولا تُصرف مرتين"
    >
      <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Field label="المستوى">
          <select
            className="input"
            value={levelPick}
            onChange={(event) => setLevelPick(Number(event.target.value))}
          >
            {levels.map((row) => (
              <option key={row.level} value={row.level}>
                {row.level} — {row.nameAr}
              </option>
            ))}
          </select>
        </Field>
        <Field label="النوع">
          <select
            className="input"
            value={form.kind}
            onChange={(event) => setForm({ ...form, kind: event.target.value })}
          >
            {REWARD_KIND_OPTIONS.map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </select>
        </Field>
        <Field label="اسم المكافأة">
          <input
            className="input"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
        </Field>
        <Field label="المقدار (ماسات/ذهب)">
          <input
            className="input"
            dir="ltr"
            style={{ width: 120 }}
            value={form.amount}
            onChange={(event) => setForm({ ...form, amount: event.target.value.replace(/[^0-9]/g, '') })}
          />
        </Field>
        {needsFrame ? (
          <Field label="slug الإطار/البطاقة">
            <input
              className="input"
              dir="ltr"
              placeholder="entry-crown"
              value={form.frameSlug}
              onChange={(event) => setForm({ ...form, frameSlug: event.target.value })}
            />
          </Field>
        ) : null}
        {form.kind === 'gift' ? (
          <Field label="slug الهدية">
            <input
              className="input"
              dir="ltr"
              placeholder="royal-yacht"
              value={form.giftSlug}
              onChange={(event) => setForm({ ...form, giftSlug: event.target.value })}
            />
          </Field>
        ) : null}
        <button className="btn btn-primary" disabled={busy} onClick={() => void add()}>
          إضافة مكافأة
        </button>
      </div>

      <Table head={['المكافأة', 'النوع', 'القيمة', 'الحالة', '']}>
        {rows.map((reward) => (
          <tr key={reward.id}>
            <td>{reward.name}</td>
            <td className="tiny muted">{reward.kind}</td>
            <td dir="ltr">{reward.amount || '—'}</td>
            <td>{reward.isActive ? 'نشطة' : 'مخفية'}</td>
            <td>
              <button className="btn btn-ghost btn-xs" disabled={busy} onClick={() => void remove(reward)}>
                <Icon name="trash" size={13} /> حذف
              </button>
            </td>
          </tr>
        ))}
      </Table>
      {rows.length === 0 ? <span className="tiny muted">لا مكافآت لهذا المستوى</span> : null}
    </AdminCard>
  );
}

interface MemberDetail {
  user: { id: string; displayName: string; username: string; avatarUrl: string | null; title: string | null };
  level: number;
  pinned: boolean;
  royalId: string | null;
  royalIdFinal: boolean;
  cycleStart: string;
  rewardsLevel: number;
  totals: { recharge: number; consumption: number; total: number };
  claims: { id: string; level: number; kind: string; name: string; amount: number; grantedBy: string; createdAt: string }[];
  vault: {
    items: { id: string; kind: string; name: string; level: number; equipped: boolean }[];
    cosmetics: { id: string; name: string; category: string; equipped: boolean }[];
  };
  history: { id: string; level: number; previousLevel: number | null; source: string; createdAt: string }[];
  ids: { id: string; royalId: string; level: number | null; status: string; createdAt: string }[];
}

function RoyalMemberDetail({ userId, onChanged }: { userId: string; onChanged?: () => Promise<void> | void }) {
  const toast = useToast();
  const [data, setData] = useState<MemberDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [grant, setGrant] = useState({ kind: 'diamonds', name: '', amount: '', reason: '' });
  const [idForm, setIdForm] = useState({ royalId: '', final: false, reason: '' });
  const [revoke, setRevoke] = useState({ itemId: '', source: 'item', reason: '' });

  const load = () => {
    api<MemberDetail>(`/admin/royal/users/${userId}`, { admin: true })
      .then(setData)
      .catch((error) => toast.push((error as Error).message, 'error'));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const after = async () => {
    load();
    await onChanged?.();
  };

  const sendGrant = async () => {
    if (!grant.name.trim() || !grant.reason.trim()) {
      toast.push('اسم المكافأة والسبب مطلوبان', 'error');
      return;
    }
    setBusy(true);
    try {
      await api(`/admin/royal/users/${userId}/grant`, {
        method: 'POST',
        admin: true,
        body: {
          kind: grant.kind,
          name: grant.name.trim(),
          amount: Number(grant.amount) || 0,
          reason: grant.reason.trim(),
        },
      });
      toast.push('تم منح المكافأة الاستثنائية', 'success');
      setGrant({ ...grant, name: '', amount: '', reason: '' });
      await after();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const setId = async () => {
    if (!idForm.reason.trim()) {
      toast.push('اكتب سبب تغيير الهوية', 'error');
      return;
    }
    setBusy(true);
    try {
      await api(`/admin/royal/users/${userId}/id`, {
        method: 'POST',
        admin: true,
        body: { royalId: idForm.royalId.trim(), final: idForm.final, reason: idForm.reason.trim() },
      });
      toast.push('تم تحديث الهوية الملكية', 'success');
      setIdForm({ royalId: '', final: false, reason: '' });
      await after();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const revokeId = async () => {
    setBusy(true);
    try {
      await api(`/admin/royal/users/${userId}/id`, {
        method: 'DELETE',
        admin: true,
        body: { reason: idForm.reason.trim() || 'قرار إداري' },
      });
      toast.push('تم إلغاء صلاحية الهوية مع الاحتفاظ بها في الأرشيف', 'success');
      await after();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const revokeItem = async () => {
    if (!revoke.itemId || !revoke.reason.trim()) {
      toast.push('اختر المقتنى واكتب السبب', 'error');
      return;
    }
    setBusy(true);
    try {
      await api(`/admin/royal/users/${userId}/revoke-item`, {
        method: 'POST',
        admin: true,
        body: { itemId: revoke.itemId, source: revoke.source, reason: revoke.reason.trim() },
      });
      toast.push('تم سحب المقتنى', 'success');
      setRevoke({ itemId: '', source: 'item', reason: '' });
      await after();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <span className="tiny muted">جارٍ تحميل الملف الملكي…</span>;

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
        <span className="pill">{data.user.displayName}</span>
        <span className="pill">ID <b dir="ltr">{data.user.username}</b></span>
        <span className="pill">المستوى {data.level}</span>
        {data.pinned ? <span className="pill">مثبّت</span> : null}
        {data.royalId ? (
          <span className="pill">
            الهوية <b dir="ltr">{data.royalId}</b> {data.royalIdFinal ? '(نهائية)' : ''}
          </span>
        ) : null}
      </div>
      <div className="tiny muted">
        الشحن المؤكد: {data.totals.recharge.toLocaleString('ar-IQ')} • الاستهلاك المؤكد:{' '}
        {data.totals.consumption.toLocaleString('ar-IQ')} • الإجمالي:{' '}
        {data.totals.total.toLocaleString('ar-IQ')} • المكافآت المسلّمة: {data.claims.length} • بداية الدورة:{' '}
        {String(data.cycleStart).slice(0, 10)}
      </div>

      <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Field label="مكافأة استثنائية">
          <select
            className="input"
            value={grant.kind}
            onChange={(event) => setGrant({ ...grant, kind: event.target.value })}
          >
            {REWARD_KIND_OPTIONS.map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </select>
        </Field>
        <Field label="الاسم">
          <input className="input" value={grant.name} onChange={(event) => setGrant({ ...grant, name: event.target.value })} />
        </Field>
        <Field label="المقدار">
          <input
            className="input"
            dir="ltr"
            style={{ width: 100 }}
            value={grant.amount}
            onChange={(event) => setGrant({ ...grant, amount: event.target.value.replace(/[^0-9]/g, '') })}
          />
        </Field>
        <Field label="السبب (يُسجَّل)">
          <input
            className="input"
            value={grant.reason}
            onChange={(event) => setGrant({ ...grant, reason: event.target.value })}
          />
        </Field>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void sendGrant()}>
          منح
        </button>
      </div>

      <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Field label="هوية ملكية (4-5 أرقام)">
          <input
            className="input"
            dir="ltr"
            style={{ width: 110 }}
            value={idForm.royalId}
            onChange={(event) =>
              setIdForm({ ...idForm, royalId: event.target.value.replace(/[^0-9]/g, '').slice(0, 5) })
            }
          />
        </Field>
        <label className="tiny inline" style={{ gap: 6 }}>
          <input
            type="checkbox"
            checked={idForm.final}
            onChange={(event) => setIdForm({ ...idForm, final: event.target.checked })}
          />
          نهائية
        </label>
        <Field label="السبب">
          <input
            className="input"
            value={idForm.reason}
            onChange={(event) => setIdForm({ ...idForm, reason: event.target.value })}
          />
        </Field>
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void setId()}>
          منح/تغيير الهوية
        </button>
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void revokeId()}>
          إلغاء صلاحية الهوية
        </button>
      </div>

      <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Field label="سحب مقتنى من الخزانة">
          <select
            className="input"
            value={`${revoke.source}:${revoke.itemId}`}
            onChange={(event) => {
              const [source, itemId] = event.target.value.split(':');
              setRevoke({ ...revoke, source: source || 'item', itemId: itemId || '' });
            }}
          >
            <option value="item:">— اختر —</option>
            {data.vault.items.map((item) => (
              <option key={item.id} value={`item:${item.id}`}>
                {item.kind} — {item.name}
              </option>
            ))}
            {data.vault.cosmetics.map((item) => (
              <option key={item.id} value={`frame:${item.id}`}>
                {item.category} — {item.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="السبب">
          <input
            className="input"
            value={revoke.reason}
            onChange={(event) => setRevoke({ ...revoke, reason: event.target.value })}
          />
        </Field>
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void revokeItem()}>
          سحب
        </button>
      </div>

      <div className="tiny muted">
        آخر الهويات: {data.ids.slice(0, 6).map((row) => `${row.royalId} (${row.status})`).join(' • ') || '—'}
      </div>
      <div className="tiny muted">
        آخر الترقيات:{' '}
        {data.history.slice(0, 6).map((row) => `م${row.level} ${row.source}`).join(' • ') || '—'}
      </div>
    </div>
  );
}

function PrivilegeRow({
  privilege,
  onSave,
}: {
  privilege: AdminPrivilege;
  onSave: (privilege: AdminPrivilege, level: number) => void;
}) {
  const [level, setLevel] = useState(String(privilege.level));
  return (
    <tr>
      <td>{privilege.nameAr}</td>
      <td className="tiny muted">{privilege.kind}</td>
      <td>
        <input
          className="input"
          dir="ltr"
          style={{ width: 80 }}
          value={level}
          onChange={(event) => setLevel(event.target.value.replace(/[^0-9]/g, ''))}
        />
      </td>
      <td>
        <button
          className="btn btn-ghost btn-xs"
          onClick={() => onSave(privilege, Math.min(50, Math.max(1, Number(level) || 1)))}
        >
          حفظ
        </button>
      </td>
    </tr>
  );
}

