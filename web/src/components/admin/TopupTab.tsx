import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { formatCoinsCompact, Icon, useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Stat, Table, useAdminData } from './shared';
import '../../topup.css';

/**
 * إدارة ICE TOPUP — أسعار الجواهر وحدود الشحن وعمولة الوكلاء ومراقبة العمليات.
 *
 * The administration sets the rate (`price per 1,000 diamonds`), the allowed range
 * and the agency share, watches every agency's volume, and can freeze a suspicious
 * request — a frozen request can never be approved by an agency.
 */

interface Overview {
  settings: {
    enabled: boolean;
    minDiamonds: number;
    maxDiamonds: number;
    pricePer1000Iqd: number;
    commissionPercent: number;
    autoEnabled: boolean;
  };
  auto: { available: boolean; provider: string | null };
  requests: Array<{
    id: string;
    diamonds: number;
    amountIqd: number;
    commissionIqd: number;
    status: string;
    createdAt: string;
    proofUrl: string | null;
    agentNote: string | null;
    user: { username: string | null; displayName: string | null };
    agent: { username: string | null; displayName: string | null };
  }>;
  agents: Array<{
    id: string;
    username: string;
    displayName: string;
    status: string;
    commissionPercent: number;
    requests: number;
    approved: number;
    diamonds: number;
    iqd: number;
    commission: number;
  }>;
  totals: { pending: number; approved: number; suspended: number; diamonds: number; iqd: number };
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'بانتظار الإثبات',
  reviewing: 'بانتظار المراجعة',
  approved: 'تم الشحن',
  rejected: 'مرفوض',
  cancelled: 'ملغى',
  suspended: 'موقوف',
};

export default function TopupTab() {
  const toast = useToast();
  const { data, loading, error, reload } = useAdminData<Overview>('/admin/topup');
  const [form, setForm] = useState<Overview['settings'] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data?.settings) setForm(data.settings);
  }, [data?.settings]);

  const save = useCallback(async () => {
    if (!form || saving) return;
    setSaving(true);
    try {
      await api('/admin/topup/settings', { method: 'PATCH', admin: true, body: form });
      toast.push('تم حفظ إعدادات ICE TOPUP', 'success');
      reload();
    } catch (err) {
      toast.push((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }, [form, saving, toast, reload]);

  const act = async (id: string, action: 'suspend' | 'release') => {
    try {
      await api(`/admin/topup/requests/${id}/${action}`, { method: 'POST', admin: true });
      toast.push(action === 'suspend' ? 'تم إيقاف الطلب للمراجعة' : 'تم رفع الإيقاف', 'info');
      reload();
    } catch (err) {
      toast.push((err as Error).message, 'error');
    }
  };

  if (loading && !data) return <Empty text="جارٍ التحميل…" />;
  if (error && !data) return <Empty text={error} />;
  if (!data) return null;

  return (
    <div className="stack">
      <div className="tp-admin-grid">
        <Stat label="طلبات مفتوحة" value={data.totals.pending} />
        <Stat label="عمليات منفّذة" value={data.totals.approved} />
        <Stat label="موقوفة للمراجعة" value={data.totals.suspended} />
        <Stat label="جواهر مشحونة" value={formatCoinsCompact(data.totals.diamonds)} />
        <Stat label="د.ع محصّلة" value={data.totals.iqd.toLocaleString('en-US')} />
      </div>

      <AdminCard title="أسعار الشحن والحدود" subtitle="كل الأسعار تُحسب على السيرفر — لا يرسلها التطبيق">
        {form ? (
          <>
            <div className="tp-admin-form">
              <Field label="سعر 1000 جوهرة (د.ع)">
                <input
                  className="input"
                  type="number"
                  value={form.pricePer1000Iqd}
                  onChange={(event) =>
                    setForm({ ...form, pricePer1000Iqd: Number(event.target.value) || 0 })
                  }
                />
              </Field>
              <Field label="أقل كمية (جوهرة)">
                <input
                  className="input"
                  type="number"
                  value={form.minDiamonds}
                  onChange={(event) => setForm({ ...form, minDiamonds: Number(event.target.value) || 0 })}
                />
              </Field>
              <Field label="أعلى كمية (جوهرة)">
                <input
                  className="input"
                  type="number"
                  value={form.maxDiamonds}
                  onChange={(event) => setForm({ ...form, maxDiamonds: Number(event.target.value) || 0 })}
                />
              </Field>
              <Field label="عمولة المنصة %">
                <input
                  className="input"
                  type="number"
                  value={form.commissionPercent}
                  onChange={(event) =>
                    setForm({ ...form, commissionPercent: Number(event.target.value) || 0 })
                  }
                />
              </Field>
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <label className="row" style={{ gap: 6 }}>
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(event) => setForm({ ...form, enabled: event.target.checked })}
                />
                <span className="tiny">الشحن مفعّل</span>
              </label>
              <label className="row" style={{ gap: 6 }}>
                <input
                  type="checkbox"
                  checked={form.autoEnabled}
                  onChange={(event) => setForm({ ...form, autoEnabled: event.target.checked })}
                />
                <span className="tiny">السماح بالشحن الآلي</span>
              </label>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={saving}>
                <Icon name="check" size={14} /> حفظ
              </button>
            </div>
            <p className="tiny muted" style={{ margin: 0 }}>
              {data.auto.available
                ? `تكامل الشحن الآلي مُهيّأ عبر ${data.auto.provider}`
                : 'لا يوجد مزوّد شحن آلي مُهيّأ على السيرفر — كل الشحن يمر عبر وكيل رسمي.'}
            </p>
          </>
        ) : null}
      </AdminCard>

      <AdminCard title="عمليات الوكلاء" subtitle="حجم كل وكالة وعمولتها من العمليات المنفّذة فقط">
        {data.agents.length === 0 ? (
          <Empty text="لا يوجد وكلاء بعد — أضفهم من «إدارة الوكلاء»." />
        ) : (
          <Table head={['الوكيل', 'الحالة', 'الطلبات', 'المنفّذة', 'الجواهر', 'د.ع', 'العمولة']}>
            {data.agents.map((row) => (
              <tr key={row.id}>
                <td>
                  {row.displayName} <span className="tiny muted">ID {row.username}</span>
                </td>
                <td>{row.status === 'active' ? 'نشط' : row.status === 'suspended' ? 'موقوف' : 'ملغى'}</td>
                <td>{row.requests}</td>
                <td>{row.approved}</td>
                <td>{formatCoinsCompact(row.diamonds)}</td>
                <td>{row.iqd.toLocaleString('en-US')}</td>
                <td>{row.commission.toLocaleString('en-US')}</td>
              </tr>
            ))}
          </Table>
        )}
      </AdminCard>

      <AdminCard title="طلبات ICE TOPUP" subtitle="مراجعة كل الطلبات وإيقاف أي عملية مشبوهة">
        {data.requests.length === 0 ? (
          <Empty text="لا طلبات شحن بعد." />
        ) : (
          <Table head={['العضو', 'الوكيل', 'الجواهر', 'المبلغ', 'الحالة', 'إثبات', 'إجراء']}>
            {data.requests.map((row) => (
              <tr key={row.id}>
                <td>
                  {row.user.displayName || 'عضو'}{' '}
                  <span className="tiny muted">ID {row.user.username}</span>
                </td>
                <td>{row.agent.displayName || row.agent.username || '—'}</td>
                <td>{row.diamonds.toLocaleString('en-US')}</td>
                <td>{row.amountIqd.toLocaleString('en-US')}</td>
                <td>{STATUS_LABEL[row.status] ?? row.status}</td>
                <td>{row.proofUrl ? 'موجود' : '—'}</td>
                <td>
                  {row.status === 'suspended' ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void act(row.id, 'release')}>
                      رفع الإيقاف
                    </button>
                  ) : row.status === 'pending' || row.status === 'reviewing' ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void act(row.id, 'suspend')}>
                      إيقاف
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
