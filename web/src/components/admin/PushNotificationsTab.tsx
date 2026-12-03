import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/ui';
import { AdminCard, Field, Table, adminError } from './shared';

interface Campaign {
  id: string;
  title: string;
  body: string;
  imageUrl: string | null;
  route: string | null;
  kind: string;
  priority: string;
  audience: { type?: string; segment?: string; userIds?: string[] };
  status: string;
  scheduledAt: string | null;
  sentAt: string | null;
  createdByName: string | null;
  targetCount: number;
  successCount: number;
  failureCount: number;
  lastError: string | null;
  createdAt: string;
}

interface StaffRow {
  id: string;
  username: string;
  displayName: string;
  role: string;
  canSendPush: boolean;
}

interface Overview {
  configured: boolean;
  enabled: boolean;
  devices: { total: number; users: number };
  deliveries24h: { sent: number; failed: number; pending: number };
  campaigns: Campaign[];
  staff: StaffRow[];
  segments: { key: string; label: string }[];
}

interface PickedUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

const KIND_OPTIONS = [
  { key: 'admin', label: 'إعلان إداري عام' },
  { key: 'urgent', label: 'إشعار عاجل 🚨' },
  { key: 'update', label: 'تحديث التطبيق' },
  { key: 'maintenance', label: 'صيانة التطبيق' },
  { key: 'return', label: 'عودة التطبيق للعمل' },
  { key: 'warning', label: 'تحذير إداري' },
  { key: 'event', label: 'مسابقة أو فعالية' },
  { key: 'reward', label: 'إعلان مكافآت' },
  { key: 'promo', label: 'عرض ترويجي' },
];

const QUICK_TEMPLATES = [
  { key: 'urgent', label: 'إعلان عاجل', title: 'إعلان عاجل من إدارة يلا فون' },
  { key: 'update', label: 'تحديث التطبيق', title: 'تحديث جديد لتطبيق يلا فون 🚀' },
  { key: 'maintenance', label: 'صيانة', title: 'صيانة مجدولة في يلا فون 🛠' },
  { key: 'return', label: 'عودة الخدمة', title: 'عادت يلا فون للعمل ✅' },
  { key: 'warning', label: 'تحذير إداري', title: 'تنبيه إداري مهم ⚠️' },
  { key: 'event', label: 'مسابقة', title: 'مسابقة جديدة في يلا فون 🏆' },
  { key: 'reward', label: 'مكافآت', title: 'مكافآت تنتظرك في يلا فون 🎁' },
];

const STATUS_LABELS: Record<string, string> = {
  draft: 'مسودة',
  scheduled: 'مجدول',
  paused: 'موقوف',
  sending: 'قيد الإرسال',
  sent: 'تم الإرسال',
  failed: 'فشل',
  cancelled: 'ملغى',
};

function localInput(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function formatWhen(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-IQ', { dateStyle: 'short', timeStyle: 'short' });
}

const SEGMENT_LABELS: Record<string, string> = {
  vip: 'أعضاء VIP',
  premium: 'مميزون وملكيون',
  new: 'حسابات جديدة',
  active: 'نشطون',
  inactive: 'غير نشطين',
  agents: 'وكلاء الشحن',
  female: 'إناث',
  male: 'ذكور',
  royal: 'ملكي ١٠+',
};

function audienceLabel(audience: Campaign['audience']): string {
  if (!audience || audience.type === 'all') return 'جميع المستخدمين';
  if (audience.type === 'offline') return 'غير المتصلين';
  if (audience.type === 'segment') return `فئة: ${SEGMENT_LABELS[audience.segment || ''] || audience.segment || ''}`;
  return `${audience.userIds?.length || 0} مستخدم محدد`;
}

export default function PushNotificationsTab() {
  const toast = useToast();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [kind, setKind] = useState('admin');
  const [priority, setPriority] = useState<'high' | 'normal'>('high');
  const [imageUrl, setImageUrl] = useState('');
  const [route, setRoute] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [audienceType, setAudienceType] = useState<'all' | 'users' | 'segment' | 'offline'>('all');
  const [segment, setSegment] = useState('vip');
  const [picked, setPicked] = useState<PickedUser[]>([]);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<PickedUser[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api<Overview>('/admin/push/overview', { admin: true, fresh: true }));
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (search.trim().length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      void api<{ users: PickedUser[] }>(`/admin/push/users?q=${encodeURIComponent(search.trim())}`, {
        admin: true,
        fresh: true,
      })
        .then((response) => setResults(response.users))
        .catch(() => setResults([]));
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const resetForm = () => {
    setTitle('');
    setBody('');
    setKind('admin');
    setPriority('high');
    setImageUrl('');
    setRoute('');
    setScheduledAt('');
    setAudienceType('all');
    setSegment('vip');
    setPicked([]);
    setSearch('');
    setResults([]);
    setEditingId(null);
  };

  const payload = () => ({
    title,
    body,
    kind,
    priority,
    imageUrl: imageUrl || null,
    route: route || null,
    scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
    audience:
      audienceType === 'users'
        ? { type: 'users', userIds: picked.map((user) => user.id) }
        : audienceType === 'segment'
          ? { type: 'segment', segment }
          : { type: audienceType },
  });

  const send = async () => {
    if (!title.trim()) {
      toast.push('اكتب عنوان الإشعار', 'error');
      return;
    }
    if (audienceType === 'users' && !picked.length) {
      toast.push('اختر مستخدماً واحداً على الأقل', 'error');
      return;
    }
    setBusy(true);
    try {
      if (editingId) {
        await api(`/admin/push/campaigns/${editingId}`, {
          method: 'PATCH',
          admin: true,
          body: payload(),
        });
        toast.push('تم حفظ التعديل', 'success');
      } else {
        const response = await api<{
          result?: { sent: number; failed: number; targeted: number; configured: boolean };
        }>('/admin/push/send', { method: 'POST', admin: true, body: payload() });
        if (response.result) {
          if (!response.result.configured) {
            toast.push('FCM غير مهيأ على الخادم — لم يُرسل أي إشعار للهاتف', 'error');
          } else {
            toast.push(
              `أُرسل إلى ${response.result.sent} جهاز (فشل ${response.result.failed}) — الهدف ${response.result.targeted}`,
              'success'
            );
          }
        } else {
          toast.push('تم جدولة الإشعار', 'success');
        }
      }
      resetForm();
      await load();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const editCampaign = (campaign: Campaign) => {
    setEditingId(campaign.id);
    setTitle(campaign.title);
    setBody(campaign.body);
    setKind(campaign.kind);
    setPriority(campaign.priority === 'normal' ? 'normal' : 'high');
    setImageUrl(campaign.imageUrl || '');
    setRoute(campaign.route || '');
    setScheduledAt(localInput(campaign.scheduledAt));
    const audience = campaign.audience || {};
    if (audience.type === 'users') {
      setAudienceType('users');
      setPicked(
        (audience.userIds || []).map((id) => ({ id, username: '', displayName: id.slice(0, 8), avatarUrl: null }))
      );
    } else if (audience.type === 'segment') {
      setAudienceType('segment');
      setSegment(audience.segment || 'vip');
    } else if (audience.type === 'offline') {
      setAudienceType('offline');
    } else {
      setAudienceType('all');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelCampaign = async (campaign: Campaign) => {
    if (!window.confirm(`إلغاء الإشعار «${campaign.title}»؟`)) return;
    try {
      await api(`/admin/push/campaigns/${campaign.id}`, { method: 'DELETE', admin: true });
      toast.push('تم إلغاء الإشعار', 'success');
      await load();
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  const sendNow = async (campaign: Campaign) => {
    setBusy(true);
    try {
      const response = await api<{ result: { sent: number; failed: number; configured: boolean } }>(
        `/admin/push/campaigns/${campaign.id}/send`,
        { method: 'POST', admin: true }
      );
      toast.push(
        response.result.configured
          ? `تم الإرسال إلى ${response.result.sent} جهاز`
          : 'FCM غير مهيأ على الخادم — لم يُرسل أي إشعار للهاتف',
        response.result.configured ? 'success' : 'error'
      );
      await load();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleEnabled = async () => {
    if (!data) return;
    try {
      await api('/admin/push/toggle', { method: 'POST', admin: true, body: { enabled: !data.enabled } });
      toast.push(data.enabled ? 'تم إيقاف إرسال الإشعارات' : 'تم تفعيل إرسال الإشعارات', 'success');
      await load();
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  const toggleStaff = async (staff: StaffRow) => {
    try {
      await api(`/admin/push/staff/${staff.id}`, {
        method: 'PATCH',
        admin: true,
        body: { canSendPush: !staff.canSendPush },
      });
      await load();
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  const uploadImage = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const response = await api<{ url: string }>('/admin/push/upload', {
        method: 'POST',
        admin: true,
        form,
      });
      setImageUrl(response.url);
      toast.push('تم رفع الصورة', 'success');
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setUploading(false);
    }
  };

  const previewAudience = async () => {
    try {
      const response = await api<{ users: number }>('/admin/push/audience', {
        method: 'POST',
        admin: true,
        body: { audience: payload().audience },
      });
      toast.push(`عدد المستهدفين: ${response.users}`, 'success');
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  const campaigns = data?.campaigns || [];
  const scheduled = campaigns.filter((row) => row.status === 'scheduled' || row.status === 'paused');
  const history = campaigns.filter((row) => row.status !== 'scheduled' && row.status !== 'paused');

  return (
    <div className="stack">
      <AdminCard
        title="حالة نظام الإشعارات"
        subtitle="Firebase Cloud Messaging — إشعارات حقيقية على الهاتف"
        actions={
          <button className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={loading}>
            تحديث
          </button>
        }
      >
        {data ? (
          <div className="stack">
            <div className="inline" style={{ flexWrap: 'wrap', gap: 10 }}>
              <span className={`pill ${data.configured ? '' : 'pill-danger'}`}>
                {data.configured ? 'FCM متصل' : 'FCM غير مهيأ'}
              </span>
              <span className="pill">أجهزة مسجلة: {data.devices.total}</span>
              <span className="pill">حسابات: {data.devices.users}</span>
              <span className="pill">مقبول ٢٤س: {data.deliveries24h.sent}</span>
              <span className="pill">فشل ٢٤س: {data.deliveries24h.failed}</span>
              <span className="pill">معلّق: {data.deliveries24h.pending}</span>
            </div>
            {!data.configured ? (
              <p className="tiny muted" style={{ lineHeight: 1.8 }}>
                أضف مفتاح خدمة Firebase في إعدادات الخادم باسم <code>FCM_SERVICE_ACCOUNT_JSON</code> ثم أعد
                تشغيل الخدمة. لن يصل أي إشعار للهاتف قبل ذلك، والسجل سيبقى يوضح أن الإرسال فشل.
              </p>
            ) : null}
            <div className="inline" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <strong>إرسال الإشعارات {data.enabled ? 'مفعّل' : 'موقوف'}</strong>
                <div className="tiny muted">
                  عند الإيقاف تُحفظ الجدولة ولا يُرسل أي إشعار حتى إعادة التفعيل.
                </div>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => void toggleEnabled()}>
                {data.enabled ? 'إيقاف الإرسال' : 'إعادة التفعيل'}
              </button>
            </div>
          </div>
        ) : (
          <span className="tiny muted">جارٍ التحميل…</span>
        )}
      </AdminCard>

      <AdminCard
        title={editingId ? 'تعديل إشعار مجدول' : 'إرسال إشعار جديد'}
        subtitle="جميع المستخدمين · مستخدم محدد · مجموعة · فئة · غير المتصلين"
        actions={
          editingId ? (
            <button className="btn btn-ghost btn-sm" onClick={resetForm}>
              إلغاء التعديل
            </button>
          ) : null
        }
      >
        <div className="stack" style={{ maxWidth: 720 }}>
          <div className="inline" style={{ flexWrap: 'wrap', gap: 6 }}>
            {QUICK_TEMPLATES.map((template) => (
              <button
                key={template.key}
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => {
                  setKind(template.key);
                  setTitle(template.title);
                  setPriority('high');
                }}
              >
                {template.label}
              </button>
            ))}
          </div>

          <Field label="عنوان الإشعار">
            <input className="input" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} />
          </Field>
          <Field label="نص الإشعار">
            <textarea
              className="textarea"
              value={body}
              maxLength={800}
              onChange={(event) => setBody(event.target.value)}
            />
          </Field>

          <div className="grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label="نوع الإشعار">
              <select className="input" value={kind} onChange={(event) => setKind(event.target.value)}>
                {KIND_OPTIONS.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="الأولوية">
              <select
                className="input"
                value={priority}
                onChange={(event) => setPriority(event.target.value === 'normal' ? 'normal' : 'high')}
              >
                <option value="high">عالية (فوري)</option>
                <option value="normal">عادية</option>
              </select>
            </Field>
          </div>

          <Field label="صورة الإشعار (اختياري)" hint="تُعرض الصورة في الإشعار عند دعم الجهاز — رابط https أو ملف مرفوع.">
            <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
              <input
                className="input"
                value={imageUrl}
                dir="ltr"
                placeholder="https://…"
                onChange={(event) => setImageUrl(event.target.value)}
                style={{ flex: 1, minWidth: 200 }}
              />
              <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer' }}>
                {uploading ? 'جارٍ الرفع…' : 'رفع صورة'}
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadImage(file);
                    event.target.value = '';
                  }}
                />
              </label>
            </div>
          </Field>

          <Field label="الصفحة التي يفتحها الضغط (اختياري)" hint="مثال: /notifications أو /rooms أو /levels أو /wallet">
            <input
              className="input"
              value={route}
              dir="ltr"
              placeholder="/notifications"
              onChange={(event) => setRoute(event.target.value)}
            />
          </Field>

          <Field label="الجمهور المستهدف">
            <div className="inline" style={{ flexWrap: 'wrap', gap: 6 }}>
              {[
                { key: 'all', label: 'جميع المستخدمين' },
                { key: 'users', label: 'مستخدمون محددون' },
                { key: 'segment', label: 'فئة معينة' },
                { key: 'offline', label: 'غير المتصلين' },
              ].map((option) => (
                <button
                  key={option.key}
                  type="button"
                  className={`btn btn-sm ${audienceType === option.key ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setAudienceType(option.key as typeof audienceType)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </Field>

          {audienceType === 'users' ? (
            <div className="stack">
              <Field label="ابحث عن مستخدم (رقم الحساب أو الاسم)">
                <input
                  className="input"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="اكتب رقم الحساب أو الاسم"
                />
              </Field>
              {results.length ? (
                <div className="stack" style={{ gap: 4 }}>
                  {results.map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      className="row"
                      style={{ textAlign: 'right' }}
                      onClick={() => {
                        setPicked((current) =>
                          current.some((row) => row.id === user.id) ? current : [...current, user]
                        );
                        setSearch('');
                        setResults([]);
                      }}
                    >
                      <span className="row-main">
                        <span className="row-title">{user.displayName || user.username}</span>
                        <span className="row-sub">ID: {user.username}</span>
                      </span>
                      <span className="pill">إضافة</span>
                    </button>
                  ))}
                </div>
              ) : null}
              {picked.length ? (
                <div className="inline" style={{ flexWrap: 'wrap', gap: 6 }}>
                  {picked.map((user) => (
                    <span key={user.id} className="pill">
                      {user.displayName || user.username || user.id.slice(0, 8)}
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => setPicked((current) => current.filter((row) => row.id !== user.id))}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {audienceType === 'segment' ? (
            <Field label="الفئة">
              <select className="input" value={segment} onChange={(event) => setSegment(event.target.value)}>
                {(data?.segments || []).map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          <Field label="وقت الإرسال (اتركه فارغاً للإرسال الآن)">
            <input
              className="input"
              type="datetime-local"
              value={scheduledAt}
              onChange={(event) => setScheduledAt(event.target.value)}
            />
          </Field>

          <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={() => void send()} disabled={busy}>
              {editingId ? 'حفظ التعديل' : scheduledAt ? 'جدولة الإشعار' : 'إرسال الآن'}
            </button>
            <button className="btn btn-ghost" onClick={() => void previewAudience()} disabled={busy}>
              معاينة عدد المستهدفين
            </button>
            {editingId ? (
              <button className="btn btn-ghost" onClick={resetForm}>
                إلغاء
              </button>
            ) : null}
          </div>
        </div>
      </AdminCard>

      <AdminCard title="الإشعارات المجدولة" subtitle="تعديل · إرسال الآن · إلغاء">
        {scheduled.length ? (
          <Table head={['العنوان', 'الجمهور', 'الوقت', 'الحالة', 'الأدمن', 'إجراءات']}>
            {scheduled.map((campaign) => (
              <tr key={campaign.id}>
                <td>{campaign.title}</td>
                <td className="tiny">{audienceLabel(campaign.audience)}</td>
                <td className="tiny">{formatWhen(campaign.scheduledAt)}</td>
                <td className="tiny">{STATUS_LABELS[campaign.status] || campaign.status}</td>
                <td className="tiny">{campaign.createdByName || '—'}</td>
                <td>
                  <div className="inline" style={{ gap: 4, flexWrap: 'wrap' }}>
                    <button className="btn btn-ghost btn-xs" onClick={() => editCampaign(campaign)}>
                      تعديل
                    </button>
                    <button className="btn btn-ghost btn-xs" onClick={() => void sendNow(campaign)} disabled={busy}>
                      إرسال الآن
                    </button>
                    <button className="btn btn-danger btn-xs" onClick={() => void cancelCampaign(campaign)}>
                      إلغاء
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <span className="tiny muted">لا توجد إشعارات مجدولة.</span>
        )}
      </AdminCard>

      <AdminCard title="سجل الإشعارات" subtitle="العنوان · النص · الوقت · المستهدفون · النجاح · الفشل · من أرسل">
        {history.length ? (
          <Table head={['العنوان', 'النص', 'الوقت', 'الهدف', 'نجح', 'فشل', 'الحالة', 'الأدمن']}>
            {history.map((campaign) => (
              <tr key={campaign.id}>
                <td>{campaign.title}</td>
                <td className="tiny" style={{ maxWidth: 220 }}>
                  {campaign.body || '—'}
                </td>
                <td className="tiny">{formatWhen(campaign.sentAt || campaign.scheduledAt || campaign.createdAt)}</td>
                <td className="tiny">{campaign.targetCount}</td>
                <td className="tiny">{campaign.successCount}</td>
                <td className="tiny">{campaign.failureCount}</td>
                <td className="tiny">
                  {STATUS_LABELS[campaign.status] || campaign.status}
                  {campaign.lastError ? <div className="tiny muted">{campaign.lastError}</div> : null}
                </td>
                <td className="tiny">{campaign.createdByName || '—'}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <span className="tiny muted">لم يُرسل أي إشعار بعد.</span>
        )}
      </AdminCard>

      {data?.staff.length ? (
        <AdminCard
          title="صلاحيات إرسال الإشعارات"
          subtitle="الموظف لا يستطيع الإرسال حتى يمنحه الأدمن العام الإذن"
        >
          <Table head={['الحساب', 'الدور', 'يستطيع الإرسال']}>
            {data.staff.map((staff) => (
              <tr key={staff.id}>
                <td>
                  {staff.displayName} <span className="tiny muted">({staff.username})</span>
                </td>
                <td className="tiny">{staff.role}</td>
                <td>
                  <button
                    className={`btn btn-xs ${staff.canSendPush ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => void toggleStaff(staff)}
                    disabled={staff.role === 'superadmin'}
                  >
                    {staff.canSendPush ? 'مسموح' : 'ممنوع'}
                  </button>
                </td>
              </tr>
            ))}
          </Table>
        </AdminCard>
      ) : null}
    </div>
  );
}
