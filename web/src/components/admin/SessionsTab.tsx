import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Avatar, Icon, useToast } from '../../lib/ui';
import { AdminCard, Empty, Stat, Table, adminError, useAdminData } from './shared';

interface SessionRow {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  device: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
}

interface SessionsResponse {
  status: 'active' | 'ended';
  sessions: SessionRow[];
  stats: { active: number; accounts: number; ended24h: number; logins24h: number };
}

const REASON_LABELS: Record<string, string> = {
  replaced: 'دخل جهاز آخر بنفس الحساب',
  logout: 'تسجيل خروج',
  logout_all: 'خروج من كل الأجهزة',
  admin: 'أنهتها الإدارة',
};

function when(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-IQ', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * «إدارة جلسات المستخدمين»: the one active session of every account, the device and
 * IP it is connected from, the last activity, the ended-session log, and a real
 * «إنهاء الجلسة» that revokes it on the server (and closes its socket) at once.
 */
export default function SessionsTab() {
  const toast = useToast();
  const [status, setStatus] = useState<'active' | 'ended'>('active');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const { data, loading, reload } = useAdminData<SessionsResponse>(
    `/admin/sessions?status=${status}${query ? `&q=${encodeURIComponent(query)}` : ''}`
  );
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const end = async (session: SessionRow) => {
    if (!window.confirm(`إنهاء جلسة «${session.displayName}» على ${session.device}؟ سيخرج الجهاز فوراً.`)) return;
    setBusy(session.id);
    try {
      await api(`/admin/sessions/${session.id}`, { admin: true, method: 'DELETE' });
      toast.push('تم إنهاء الجلسة', 'success');
      void reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack">
      <div className="stat-grid">
        <Stat label="جلسات نشطة الآن" value={data?.stats.active ?? 0} />
        <Stat label="حسابات متصلة" value={data?.stats.accounts ?? 0} />
        <Stat label="جلسات انتهت (24 ساعة)" value={data?.stats.ended24h ?? 0} />
        <Stat label="عمليات دخول (24 ساعة)" value={data?.stats.logins24h ?? 0} />
      </div>

      <AdminCard
        title="إدارة جلسات المستخدمين"
        subtitle="حساب واحد · جلسة نشطة واحدة — دخول جهاز جديد ينهي جلسة الجهاز السابق تلقائياً"
      >
        <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${status === 'active' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setStatus('active')}
          >
            <Icon name="shield" size={13} /> الجلسات النشطة
          </button>
          <button
            type="button"
            className={`btn btn-sm ${status === 'ended' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setStatus('ended')}
          >
            <Icon name="clock" size={13} /> سجل الجلسات المنتهية
          </button>
          <input
            style={{ flex: '1 1 180px', minWidth: 160 }}
            placeholder="ابحث بالاسم أو رقم الحساب أو البريد"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </AdminCard>

      {loading && !data ? (
        <Empty text="جارٍ تحميل الجلسات…" />
      ) : !data?.sessions.length ? (
        <Empty text={status === 'active' ? 'لا توجد جلسات نشطة' : 'لا توجد جلسات منتهية'} />
      ) : (
        <AdminCard title={status === 'active' ? 'الأجهزة المتصلة' : 'الجلسات المنتهية'}>
          <Table head={['الحساب', 'الجهاز', 'IP', 'آخر نشاط', status === 'active' ? 'بدأت' : 'انتهت', '']}>
            {data.sessions.map((session) => (
              <tr key={session.id}>
                <td>
                  <div className="inline" style={{ gap: 8 }}>
                    <Avatar
                      user={{ displayName: session.displayName, avatarUrl: session.avatarUrl }}
                      size={28}
                    />
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <b style={{ fontSize: 12.5 }}>{session.displayName}</b>
                      <span className="tiny muted">ID {session.username}</span>
                    </div>
                  </div>
                </td>
                <td>
                  <span style={{ fontSize: 12 }}>{session.device}</span>
                </td>
                <td>
                  <span className="tiny muted">{session.ip || '—'}</span>
                </td>
                <td>
                  <span className="tiny muted">{when(session.lastSeenAt)}</span>
                </td>
                <td>
                  <span className="tiny muted">
                    {status === 'active'
                      ? when(session.createdAt)
                      : `${when(session.revokedAt)} · ${REASON_LABELS[session.revokeReason || ''] || 'انتهت'}`}
                  </span>
                </td>
                <td>
                  {status === 'active' ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-xs"
                      disabled={busy === session.id}
                      onClick={() => void end(session)}
                    >
                      <Icon name="x" size={12} /> إنهاء
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </Table>
        </AdminCard>
      )}
    </div>
  );
}
