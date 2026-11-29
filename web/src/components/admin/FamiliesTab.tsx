import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { formatCoins, Icon, useToast } from '../../lib/ui';
import { AdminCard, AdminLoading, Field, Table, adminError } from './shared';

interface AdminFamily {
  id: string;
  name: string;
  description: string;
  points: number;
  level: number;
  members: number;
  pending: number;
  status: 'active' | 'suspended';
  leaderName: string;
}

interface AdminFamilyDetail {
  family: AdminFamily;
  members: { id: string; displayName: string; role: string; points: number }[];
  requests: { id: string; displayName: string; status: string }[];
}

/** «العائلات»: مراجعة العائلات وطلباتها وإيقاف أو حذف المخالف منها. */
export default function FamiliesTab() {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [families, setFamilies] = useState<AdminFamily[] | null>(null);
  const [detail, setDetail] = useState<AdminFamilyDetail | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { name: string; points: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    async (term: string) => {
      try {
        const response = await api<{ families: AdminFamily[] }>(
          `/admin/families?q=${encodeURIComponent(term)}`,
          { admin: true }
        );
        setFamilies(response.families);
      } catch (err) {
        toast.push(adminError(err), 'error');
      }
    },
    [toast]
  );

  useEffect(() => {
    void load('');
  }, [load]);

  const openDetail = async (familyId: string) => {
    try {
      setDetail(await api<AdminFamilyDetail>(`/admin/families/${familyId}`, { admin: true }));
    } catch (err) {
      toast.push(adminError(err), 'error');
    }
  };

  const save = async (family: AdminFamily) => {
    const draft = drafts[family.id];
    if (!draft) return;
    setBusy(family.id);
    try {
      await api(`/admin/families/${family.id}`, {
        admin: true,
        method: 'PATCH',
        body: { name: draft.name, points: Number(draft.points) },
      });
      toast.push('تم تحديث العائلة', 'success');
      void load(search);
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (family: AdminFamily) => {
    setBusy(family.id);
    try {
      await api(`/admin/families/${family.id}`, {
        admin: true,
        method: 'PATCH',
        body: { status: family.status === 'active' ? 'suspended' : 'active' },
      });
      toast.push(family.status === 'active' ? 'تم إيقاف العائلة' : 'تم تنشيط العائلة', 'success');
      void load(search);
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (family: AdminFamily) => {
    setBusy(family.id);
    try {
      await api(`/admin/families/${family.id}`, { admin: true, method: 'DELETE' });
      toast.push('تم حذف العائلة', 'success');
      setDetail(null);
      void load(search);
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="admin-stack">
      <AdminCard
        title="العائلات"
        subtitle="ابحث باسم العائلة أو باسم القائد"
        actions={
          <div className="admin-inline">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="بحث…"
            />
            <button type="button" className="btn btn-sm" onClick={() => void load(search)}>
              <Icon name="search" size={15} />
            </button>
          </div>
        }
      >
        {!families ? (
          <AdminLoading label="جارٍ تحميل العائلات" />
        ) : families.length === 0 ? (
          <p className="tiny muted">لا توجد عائلات</p>
        ) : (
          <Table head={['العائلة', 'القائد', 'الأعضاء', 'الطلبات', 'النقاط', 'الحالة', '']}>
            {families.map((family) => (
              <tr key={family.id}>
                <td>{family.name}</td>
                <td>{family.leaderName}</td>
                <td>{family.members}</td>
                <td>{family.pending}</td>
                <td dir="ltr">{formatCoins(family.points)}</td>
                <td>{family.status === 'active' ? 'نشطة' : 'موقوفة'}</td>
                <td>
                  <div className="admin-inline">
                    <button type="button" className="btn btn-sm" onClick={() => void openDetail(family.id)}>
                      تفاصيل
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy === family.id}
                      onClick={() => void toggle(family)}
                    >
                      {family.status === 'active' ? 'إيقاف' : 'تنشيط'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      disabled={busy === family.id}
                      onClick={() => void remove(family)}
                    >
                      حذف
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </AdminCard>

      {families && families.length ? (
        <AdminCard title="تعديل عائلة" subtitle="الاسم ونقاط النشاط">
          <div className="admin-stack">
            {families.map((family) => (
              <div key={family.id} className="admin-grid-3">
                <Field label={family.name}>
                  <input
                    value={drafts[family.id]?.name ?? family.name}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [family.id]: {
                          name: event.target.value,
                          points: current[family.id]?.points ?? String(family.points),
                        },
                      }))
                    }
                  />
                </Field>
                <Field label="نقاط النشاط">
                  <input
                    inputMode="numeric"
                    value={drafts[family.id]?.points ?? String(family.points)}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [family.id]: {
                          name: current[family.id]?.name ?? family.name,
                          points: event.target.value,
                        },
                      }))
                    }
                  />
                </Field>
                <Field label=" ">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy === family.id || !drafts[family.id]}
                    onClick={() => void save(family)}
                  >
                    حفظ
                  </button>
                </Field>
              </div>
            ))}
          </div>
        </AdminCard>
      ) : null}

      {detail ? (
        <AdminCard
          title={detail.family.name}
          subtitle={`${detail.members.length} عضو · ${detail.requests.length} طلب`}
        >
          <Table head={['العضو', 'الرتبة', 'النقاط']}>
            {detail.members.map((member) => (
              <tr key={member.id}>
                <td>{member.displayName}</td>
                <td>{member.role}</td>
                <td dir="ltr">{formatCoins(member.points)}</td>
              </tr>
            ))}
          </Table>
          <Table head={['الطلب', 'الحالة']}>
            {detail.requests.map((request) => (
              <tr key={request.id}>
                <td>{request.displayName}</td>
                <td>{request.status}</td>
              </tr>
            ))}
          </Table>
        </AdminCard>
      ) : null}
    </div>
  );
}
