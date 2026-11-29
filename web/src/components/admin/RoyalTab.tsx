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

interface Overview {
  levels: AdminLevel[];
  privileges: AdminPrivilege[];
  requests: IdRequest[];
  history: HistoryRow[];
  counts: { level: number; total: number }[];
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
  const [levelForm, setLevelForm] = useState({ nameAr: '', requiredDiamonds: '0', titleAr: '' });

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchUser[]>([]);
  const [target, setTarget] = useState<SearchUser | null>(null);
  const [targetLevel, setTargetLevel] = useState('1');
  const [targetPinned, setTargetPinned] = useState(false);

  const levels = data?.levels ?? [];

  useEffect(() => {
    const row = levels.find((item) => item.level === levelPick);
    if (row) {
      setLevelForm({
        nameAr: row.nameAr,
        requiredDiamonds: String(row.requiredDiamonds),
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
          </div>
        ) : null}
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
    </>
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

