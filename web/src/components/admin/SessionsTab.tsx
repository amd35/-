import { useState } from 'react';
import { api } from '../../lib/api';
import { Avatar, useToast } from '../../lib/ui';
import { AdminCard, Empty, Stat, Table, useAdminData } from './shared';

interface SessionRow {
  id: string;
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  method: string;
  device: string | null;
  ip: string | null;
  created_at: string;
  last_seen_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
  online?: boolean;
}

const METHOD_LABEL: Record<string, string> = {
  password: 'كلمة المرور',
  register: 'حساب جديد',
  google: 'Google',
  logout_all: 'خروج من كل الأجهزة',
};

const REASON_LABEL: Record<string, string> = {
  new_login: 'دخول من جهاز آخر',
  logout: 'خروج',
  logout_all: 'خروج من كل الأجهزة',
  admin: 'إنهاء من الإدارة',
};

function when(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('ar-IQ');
}

export default function SessionsTab() {
  const toast = useToast();
  const [status, setStatus] = useState<'active' | 'ended'>('active');
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');

  const path = `/admin/sessions?status=${status}&q=${encodeURIComponent(applied)}`;
  const { data, loading, reload } = useAdminData<{ sessions: SessionRow[] }>(path);
  const stats = useAdminData<Record<string, number>>('/admin/sessions/stats');

  const endSession = async (row: SessionRow) => {
    if (!window.confirm(`إنهاء جلسة «${row.display_name}» على ${row.device || 'جهاز غير معروف'}؟`)) {
      return;
    }
    try {
      await api(`/admin/sessions/${row.id}/revoke`, { method: 'POST', admin: true, body: {} });
      toast.push('تم إنهاء الجلسة', 'success');
      await reload();
      await stats.reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  return (
    <div className="stack">
      <div className="stat-grid">
        <Stat label="جلسات نشطة الآن" value={stats.data?.active_sessions ?? '—'} accent="var(--green)" />
        <Stat label="حسابات متصلة" value={stats.data?.active_accounts ?? '—'} />
        <Stat label="دخول آخر 24 ساعة" value={stats.data?.logins_today ?? '—'} />
        <Stat label="جلسات منتهية" value={stats.data?.ended_sessions ?? '—'} accent="var(--muted)" />
      </div>

      <AdminCard
        title="إدارة جلسات المستخدمين"
        subtitle="كل حساب بجلسة واحدة نشطة: تسجيل الدخول من جهاز جديد ينهي الجلسة القديمة تلقائياً"
        actions={
          <div className="row" style={{ gap: 6 }}>
            {(['active', 'ended'] as const).map((key) => (
              <button
                key={key}
                className={`chip ${status === key ? 'chip-on' : ''}`}
                onClick={() => setStatus(key)}
              >
                {key === 'active' ? 'الجلسات النشطة' : 'سجل الجلسات المنتهية'}
              </button>
            ))}
          </div>
        }
      >
        <form
          className="row"
          style={{ gap: 8 }}
          onSubmit={(event) => {
            event.preventDefault();
            setApplied(search.trim());
          }}
        >
          <input
            className="input"
            placeholder="بحث بالاسم أو رقم الحساب"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button className="btn btn-ghost btn-sm" type="submit">
            بحث
          </button>
        </form>

        {loading ? (
          <div className="skeleton" style={{ height: 160 }} />
        ) : (data?.sessions.length ?? 0) === 0 ? (
          <Empty text={status === 'active' ? 'لا توجد جلسات نشطة' : 'لا توجد جلسات منتهية'} />
        ) : (
          <Table head={['الحساب', 'الجهاز', 'IP', 'بدأت', status === 'active' ? 'آخر نشاط' : 'انتهت', 'الحالة', 'إجراء']}>
            {data?.sessions.map((row) => (
              <tr key={row.id}>
                <td>
                  <div className="row" style={{ gap: 8 }}>
                    <Avatar size={34} user={{ displayName: row.display_name, avatarUrl: row.avatar_url }} />
                    <div>
                      <div style={{ fontWeight: 700 }}>{row.display_name}</div>
                      <div className="tiny muted">#{row.username}</div>
                    </div>
                  </div>
                </td>
                <td className="tiny">
                  {row.device || 'جهاز غير معروف'}
                  <div className="tiny muted">{METHOD_LABEL[row.method] || row.method}</div>
                </td>
                <td className="tiny muted">{row.ip || '—'}</td>
                <td className="tiny">{when(row.created_at)}</td>
                <td className="tiny">{when(status === 'active' ? row.last_seen_at : row.revoked_at)}</td>
                <td className="tiny">
                  {status === 'active' ? (
                    <span className={`pill ${row.online ? 'pill-green' : ''}`}>
                      {row.online ? 'متصل الآن' : 'بانتظار نشاط'}
                    </span>
                  ) : (
                    <span className="pill">{REASON_LABEL[row.revoked_reason || ''] || row.revoked_reason || 'منتهية'}</span>
                  )}
                </td>
                <td>
                  {status === 'active' ? (
                    <button className="btn btn-ghost btn-sm" onClick={() => void endSession(row)}>
                      إنهاء الجلسة
                    </button>
                  ) : (
                    <span className="tiny muted">—</span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </AdminCard>
    </div>
  );
}
