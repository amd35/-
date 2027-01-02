import { useCallback, useEffect, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { formatCoinsCompact, Icon, useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Stat, Table, useAdminData } from './shared';
import '../../topup.css';

/**
 * إدارة ICE TOPUP — أسعار الجواهر وحدود الشحن وتوثيق الوكلاء ومخزونهم.
 *
 * The administration sets the rate, the limits and the celebration levels, grants the
 * blue verification badge (`agents.verified` — the only writer), hides an agency from
 * the public list, reviews the agencies' stock purchases (nothing is added before this
 * approval), watches every agency's volume, freezes a suspicious request so no agency
 * can ship it, and reviews the members' ratings and reports.
 */
interface Overview {
  settings: {
    enabled: boolean;
    minDiamonds: number;
    maxDiamonds: number;
    pricePer1000Iqd: number;
    commissionPercent: number;
    autoEnabled: boolean;
    celebrationEnabled: boolean;
    celebrationSound: boolean;
    celebrationVibration: boolean;
    celebrationMediumFrom: number;
    celebrationLargeFrom: number;
    celebrationEpicFrom: number;
  };
  auto: { available: boolean; provider: string | null };
  requests: Array<{
    id: string;
    diamonds: number;
    amountIqd: number;
    status: string;
    createdAt: string;
    invoiceNo: string | null;
    proofUrl: string | null;
    user: { username: string | null; displayName: string | null };
    agent: { username: string | null; displayName: string | null };
  }>;
  agents: Array<{
    id: string;
    username: string;
    displayName: string;
    status: string;
    commissionPercent: number;
    verified: boolean;
    available: boolean;
    listed: boolean;
    whatsapp: string | null;
    telegram: string | null;
    stock: number;
    requests: number;
    approved: number;
    diamonds: number;
    iqd: number;
    commission: number;
  }>;
  purchases: Array<{
    id: string;
    diamonds: number;
    amountIqd: number;
    status: string;
    method: string | null;
    proofUrl: string | null;
    invoiceNo: string | null;
    adminNote: string | null;
    createdAt: string;
    agent: { username: string | null; displayName: string | null };
  }>;
  ratings: Array<{
    id: string;
    stars: number;
    comment: string | null;
    createdAt: string;
    agent: { username: string | null; displayName: string | null };
    user: { username: string | null; displayName: string | null };
  }>;
  reports: Array<{
    id: string;
    reason: string;
    status: string;
    adminNote: string | null;
    createdAt: string;
    agent: { username: string | null; displayName: string | null };
    user: { username: string | null; displayName: string | null };
  }>;
  totals: { pending: number; approved: number; suspended: number; diamonds: number; iqd: number };
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'بانتظار الإثبات',
  reviewing: 'بانتظار المراجعة',
  confirmed: 'تم تأكيد الدفع',
  approved: 'تم الشحن',
  rejected: 'مرفوع',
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

  const act = async (path: string, body?: Record<string, unknown>) => {
    try {
      await api(path, { method: 'POST', admin: true, body });
      toast.push('تم تنفيذ الإجراء', 'success');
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
              <Field label="سعر الشراء للوكيل = نفس السعر">
                <input className="input" value={`${form.pricePer1000Iqd.toLocaleString('en-US')} د.ع / 1000`} readOnly />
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

      <AdminCard title="مستويات الاحتفال" subtitle="حدود الجواهر التي تحدّد حجم مؤثر النجاح عند العضو">
        {form ? (
          <>
            <div className="tp-admin-form">
              <Field label="متوسط من (جوهرة)">
                <input
                  className="input"
                  type="number"
                  value={form.celebrationMediumFrom}
                  onChange={(event) =>
                    setForm({ ...form, celebrationMediumFrom: Number(event.target.value) || 0 })
                  }
                />
              </Field>
              <Field label="كبير من (جوهرة)">
                <input
                  className="input"
                  type="number"
                  value={form.celebrationLargeFrom}
                  onChange={(event) =>
                    setForm({ ...form, celebrationLargeFrom: Number(event.target.value) || 0 })
                  }
                />
              </Field>
              <Field label="استثنائي من (جوهرة)">
                <input
                  className="input"
                  type="number"
                  value={form.celebrationEpicFrom}
                  onChange={(event) =>
                    setForm({ ...form, celebrationEpicFrom: Number(event.target.value) || 0 })
                  }
                />
              </Field>
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <label className="row" style={{ gap: 6 }}>
                <input
                  type="checkbox"
                  checked={form.celebrationEnabled}
                  onChange={(event) => setForm({ ...form, celebrationEnabled: event.target.checked })}
                />
                <span className="tiny">المؤثرات مفعّلة</span>
              </label>
              <label className="row" style={{ gap: 6 }}>
                <input
                  type="checkbox"
                  checked={form.celebrationSound}
                  onChange={(event) => setForm({ ...form, celebrationSound: event.target.checked })}
                />
                <span className="tiny">الصوت</span>
              </label>
              <label className="row" style={{ gap: 6 }}>
                <input
                  type="checkbox"
                  checked={form.celebrationVibration}
                  onChange={(event) => setForm({ ...form, celebrationVibration: event.target.checked })}
                />
                <span className="tiny">الاهتزاز</span>
              </label>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={saving}>
                <Icon name="check" size={14} /> حفظ
              </button>
            </div>
          </>
        ) : null}
      </AdminCard>

      <AdminCard title="الوكلاء والتوثيق الأزرق" subtitle="التوثيق والإخفاء من القائمة العامة — الإدارة فقط">
        {data.agents.length === 0 ? (
          <Empty text="لا يوجد وكلاء بعد — أضفهم من «إدارة الوكلاء»." />
        ) : (
          <Table head={['الوكيل', 'الحالة', 'التوثيق', 'المخزون', 'المنفّذة', 'د.ع', 'إجراء']}>
            {data.agents.map((row) => (
              <tr key={row.id}>
                <td>
                  {row.displayName} <span className="tiny muted">ID {row.username}</span>
                </td>
                <td>
                  {row.status === 'active' ? 'نشط' : row.status === 'suspended' ? 'موقوف' : 'ملغى'}
                  {!row.listed ? <span className="tiny muted"> · مخفي</span> : null}
                </td>
                <td>{row.verified ? 'موثّق ✓' : 'غير موثّق'}</td>
                <td>{formatCoinsCompact(row.stock)}</td>
                <td>{row.approved}</td>
                <td>{row.iqd.toLocaleString('en-US')}</td>
                <td>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() =>
                        void act(`/admin/topup/agents/${row.id}/verify`, { verified: !row.verified })
                      }
                    >
                      {row.verified ? 'إلغاء التوثيق' : 'توثيق'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void act(`/admin/topup/agents/${row.id}/listed`, { listed: !row.listed })}
                    >
                      {row.listed ? 'إخفاء' : 'إظهار'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </AdminCard>

      <AdminCard title="طلبات شراء الوكلاء" subtitle="لا يُضاف أي رصيد للمخزون قبل الموافقة هنا">
        {data.purchases.length === 0 ? (
          <Empty text="لا طلبات شراء بعد." />
        ) : (
          <Table head={['الوكيل', 'الجواهر', 'المبلغ', 'الطريقة', 'الإثبات', 'الحالة', 'إجراء']}>
            {data.purchases.map((row) => (
              <tr key={row.id}>
                <td>
                  {row.agent.displayName || 'وكيل'}{' '}
                  <span className="tiny muted">ID {row.agent.username}</span>
                </td>
                <td>{row.diamonds.toLocaleString('en-US')}</td>
                <td>{row.amountIqd.toLocaleString('en-US')}</td>
                <td>{row.method || '—'}</td>
                <td>
                  {row.proofUrl ? (
                    <a href={assetUrl(row.proofUrl)} target="_blank" rel="noreferrer">
                      عرض
                    </a>
                  ) : (
                    <span className="tiny muted">ناقص</span>
                  )}
                </td>
                <td>{row.status === 'pending' ? 'بانتظار المراجعة' : row.status === 'approved' ? 'مقبول' : 'مرفوض'}</td>
                <td>
                  {row.status === 'pending' ? (
                    <div className="row" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void act(`/admin/topup/purchases/${row.id}/approve`)}
                      >
                        تأكيد الاستلام
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void act(`/admin/topup/purchases/${row.id}/reject`)}
                      >
                        رفض
                      </button>
                    </div>
                  ) : (
                    <span className="tiny muted">{row.invoiceNo || '—'}</span>
                  )}
                </td>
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
                <td>
                  {row.proofUrl ? (
                    <a href={assetUrl(row.proofUrl)} target="_blank" rel="noreferrer">
                      عرض
                    </a>
                  ) : (
                    <span className="tiny muted">—</span>
                  )}
                </td>
                <td>
                  {row.status === 'suspended' ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void act(`/admin/topup/requests/${row.id}/release`)}
                    >
                      رفع الإيقاف
                    </button>
                  ) : ['pending', 'reviewing', 'confirmed'].includes(row.status) ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void act(`/admin/topup/requests/${row.id}/suspend`)}
                    >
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

      <AdminCard title="تقييمات الوكلاء" subtitle="تقييمات حقيقية من عمليات شحن مكتملة فقط">
        {data.ratings.length === 0 ? (
          <Empty text="لا تقييمات بعد." />
        ) : (
          <Table head={['الوكيل', 'العضو', 'النجوم', 'التعليق', 'التاريخ']}>
            {data.ratings.map((row) => (
              <tr key={row.id}>
                <td>{row.agent.displayName || row.agent.username}</td>
                <td>{row.user.displayName || row.user.username}</td>
                <td>{row.stars}/5 ⭐</td>
                <td>{row.comment || '—'}</td>
                <td className="tiny muted">{new Date(row.createdAt).toLocaleDateString('ar-IQ')}</td>
              </tr>
            ))}
          </Table>
        )}
      </AdminCard>

      <AdminCard title="بلاغات الوكلاء" subtitle="بلاغات الأعضاء — تُعالج هنا">
        {data.reports.length === 0 ? (
          <Empty text="لا بلاغات." />
        ) : (
          <Table head={['الوكيل', 'المُبلّغ', 'السبب', 'الحالة', 'إجراء']}>
            {data.reports.map((row) => (
              <tr key={row.id}>
                <td>{row.agent.displayName || row.agent.username}</td>
                <td>{row.user.displayName || row.user.username}</td>
                <td>{row.reason}</td>
                <td>{row.status === 'open' ? 'مفتوح' : row.status === 'resolved' ? 'تمت المعالجة' : 'مُستبعد'}</td>
                <td>
                  {row.status === 'open' ? (
                    <div className="row" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void act(`/admin/topup/reports/${row.id}/resolve`, { status: 'resolved' })}
                      >
                        معالجة
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void act(`/admin/topup/reports/${row.id}/resolve`, { status: 'dismissed' })}
                      >
                        استبعاد
                      </button>
                    </div>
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
