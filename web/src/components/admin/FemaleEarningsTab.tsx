import { useCallback, useEffect, useMemo, useState } from 'react';
import { API_BASE, api, getAdminToken, getToken } from '../../lib/api';
import { Icon, Sheet, Spinner, formatCoins, useToast } from '../../lib/ui';
import { AdminCard, Field, Stat, Toggle, adminError } from './shared';

/**
 * «إدارة أرباح الإناث» — verification review (with the private clip), the
 * verified accounts, both reward streams, every earnings wallet, withdrawal
 * review and payment confirmation, the reward/rate settings, a per-account
 * suspension and the append-only admin log. Money writes are enforced again on
 * the server (general manager / accountant only).
 */

interface Settings {
  enabled: boolean;
  messageReward: number;
  giftReward: number;
  giftDiamondStep: number;
  dailyMessageLimit: number;
  diamondsPerUsd: number;
  minWithdrawalUsd: number;
  maxWithdrawalUsd: number;
  videoRetentionDays: number;
}

interface Overview {
  settings: Settings;
  counts: {
    pendingVerifications: number;
    verifiedAccounts: number;
    recheckAccounts: number;
    pendingWithdrawals: number;
    approvedWithdrawals: number;
    availableTotal: number;
    pendingTotal: number;
    earnedTotal: number;
    messageTotal: number;
    giftTotal: number;
    withdrawnUsd: number;
  };
  wallets: {
    userId: string;
    displayName: string;
    username: string;
    avatarUrl: string | null;
    verification: string;
    available: number;
    pending: number;
    totalEarned: number;
    messageEarned: number;
    giftEarned: number;
    giftProgress: number;
    withdrawnUsd: number;
    paused: boolean;
    pausedReason: string | null;
  }[];
  audit: {
    id: string;
    actor: string;
    action: string;
    targetName: string | null;
    meta: Record<string, unknown>;
    createdAt: string;
  }[];
}

interface Verification {
  userId: string;
  status: 'pending' | 'verified' | 'rejected' | 'recheck';
  ageConfirmed: boolean;
  fullName: string;
  note: string;
  adminNote: string;
  submittedAt: string;
  reviewedAt: string | null;
  hasVideo: boolean;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  gender: string | null;
}

interface Withdrawal {
  id: string;
  userId: string;
  displayName: string;
  username: string;
  usd: number;
  diamonds: number;
  method: string;
  details: string;
  status: 'pending' | 'approved' | 'rejected' | 'paid';
  adminNote: string;
  createdAt: string;
}

interface EarningRow {
  id: string;
  displayName: string;
  username: string;
  kind: string;
  amount: number;
  refId: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'قيد المراجعة',
  verified: 'موثّق',
  rejected: 'مرفوض',
  recheck: 'إعادة تحقق',
};

const WITHDRAW_LABEL: Record<string, string> = {
  pending: 'قيد المراجعة',
  approved: 'تمت الموافقة',
  rejected: 'مرفوض',
  paid: 'تم الدفع',
};

const AUDIT_LABEL: Record<string, string> = {
  verification_verified: 'توثيق حساب',
  verification_rejected: 'رفض توثيق',
  verification_recheck: 'طلب إعادة تحقق',
  verification_video_viewed: 'مشاهدة فيديو توثيق',
  withdrawal_approved: 'موافقة سحب',
  withdrawal_rejected: 'رفض سحب',
  withdrawal_paid: 'تأكيد دفع سحب',
  earnings_paused: 'تعليق أرباح',
  earnings_resumed: 'إعادة تفعيل أرباح',
  settings_updated: 'تعديل إعدادات الأرباح',
};

function when(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-IQ', { dateStyle: 'short', timeStyle: 'short' });
}

export default function FemaleEarningsTab() {
  const toast = useToast();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [verifications, setVerifications] = useState<Verification[]>([]);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [rewards, setRewards] = useState<EarningRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'verifications' | 'wallets' | 'rewards' | 'withdrawals' | 'audit'>(
    'verifications'
  );
  const [statusFilter, setStatusFilter] = useState<'pending' | 'verified' | 'all'>('pending');
  const [rewardKind, setRewardKind] = useState<'message' | 'gift'>('message');
  const [form, setForm] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [video, setVideo] = useState<{ name: string; url: string } | null>(null);
  const [videoBusy, setVideoBusy] = useState(false);
  const [reviewFor, setReviewFor] = useState<{ user: Verification; action: 'reject' | 'recheck' } | null>(
    null
  );
  const [reviewNote, setReviewNote] = useState('');
  const [payFor, setPayFor] = useState<Withdrawal | null>(null);
  const [transferRef, setTransferRef] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [head, list, withdrawalsData, rewardsData] = await Promise.all([
        api<Overview>('/admin/female-earnings', { admin: true }),
        api<{ verifications: Verification[] }>('/admin/female-earnings/verifications', { admin: true }),
        api<{ withdrawals: Withdrawal[] }>('/admin/female-earnings/withdrawals', { admin: true }),
        api<{ transactions: EarningRow[] }>('/admin/female-earnings/transactions?kind=message', {
          admin: true,
        }),
      ]);
      setOverview(head);
      setForm(head.settings);
      setVerifications(list.verifications);
      setWithdrawals(withdrawalsData.withdrawals);
      setRewards(rewardsData.transactions);
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadRewards = useCallback(
    async (kind: 'message' | 'gift') => {
      setRewardKind(kind);
      try {
        const data = await api<{ transactions: EarningRow[] }>(
          `/admin/female-earnings/transactions?kind=${kind}`,
          { admin: true }
        );
        setRewards(data.transactions);
      } catch (error) {
        toast.push(adminError(error), 'error');
      }
    },
    [toast]
  );

  const saveSettings = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const data = await api<{ settings: Settings }>('/admin/female-earnings/settings', {
        admin: true,
        method: 'PATCH',
        body: form,
      });
      setForm(data.settings);
      toast.push('تم حفظ إعدادات الأرباح', 'success');
      await load();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setSaving(false);
    }
  };

  const review = async (
    user: Verification,
    action: 'approve' | 'reject' | 'recheck',
    note = ''
  ) => {
    setBusyId(user.userId);
    try {
      await api(`/admin/female-earnings/verifications/${user.userId}/review`, {
        admin: true,
        method: 'POST',
        body: { action, note },
      });
      toast.push(action === 'approve' ? 'تم توثيق الحساب' : 'تم تحديث حالة الطلب', 'success');
      setReviewFor(null);
      setReviewNote('');
      await load();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openVideo = async (user: Verification) => {
    setVideoBusy(true);
    try {
      const token = getAdminToken() || getToken();
      const response = await fetch(
        `${API_BASE}/api/admin/female-earnings/verifications/${user.userId}/video`,
        { headers: token ? { authorization: `Bearer ${token}` } : {} }
      );
      if (!response.ok) throw new Error('تعذر فتح الفيديو');
      const blob = await response.blob();
      setVideo({ name: user.displayName, url: URL.createObjectURL(blob) });
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setVideoBusy(false);
    }
  };

  const togglePause = async (userId: string, paused: boolean) => {
    setBusyId(userId);
    try {
      await api(`/admin/female-earnings/wallets/${userId}/pause`, {
        admin: true,
        method: 'POST',
        body: { paused, reason: paused ? 'مراجعة إدارية للأرباح' : '' },
      });
      toast.push(paused ? 'تم تعليق الأرباح' : 'تم إعادة تفعيل الأرباح', 'success');
      await load();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const reviewWithdrawal = async (
    row: Withdrawal,
    action: 'approve' | 'reject' | 'paid',
    extra: { note?: string; transferRef?: string } = {}
  ) => {
    setBusyId(row.id);
    try {
      await api(`/admin/female-earnings/withdrawals/${row.id}/review`, {
        admin: true,
        method: 'POST',
        body: { action, ...extra },
      });
      toast.push(
        action === 'approve' ? 'تمت الموافقة على الطلب' : action === 'paid' ? 'تم تأكيد الدفع' : 'تم رفض الطلب',
        'success'
      );
      setPayFor(null);
      setTransferRef('');
      await load();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const shownVerifications = useMemo(
    () =>
      statusFilter === 'all'
        ? verifications
        : verifications.filter((row) => row.status === statusFilter),
    [statusFilter, verifications]
  );

  const pendingWithdrawals = withdrawals.filter((row) => row.status === 'pending' || row.status === 'approved');

  if (loading || !overview || !form) return <Spinner label="تحميل أرباح الإناث" />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="grid-4">
        <Stat label="طلبات توثيق معلّقة" value={overview.counts.pendingVerifications} accent="var(--gold)" />
        <Stat label="حسابات موثّقة" value={overview.counts.verifiedAccounts} accent="#7ef0b4" />
        <Stat label="طلبات سحب معلّقة" value={overview.counts.pendingWithdrawals} accent="#ffb4b4" />
        <Stat label="أرباح متاحة" value={formatCoins(overview.counts.availableTotal)} />
        <Stat label="أرباح معلّقة في طلبات" value={formatCoins(overview.counts.pendingTotal)} />
        <Stat label="إجمالي أرباح الرسائل" value={formatCoins(overview.counts.messageTotal)} />
        <Stat label="إجمالي أرباح الهدايا" value={formatCoins(overview.counts.giftTotal)} />
        <Stat label="إجمالي المسحوب" value={`${overview.counts.withdrawnUsd}$`} />
        <Stat label="إجمالي الأرباح" value={formatCoins(overview.counts.earnedTotal)} />
      </div>

      <AdminCard title="إعدادات الأرباح" subtitle="كل تعديل يُسجَّل في سجل الإدارة">
        <div className="grid-2">
          <Field label="مكافأة الرسالة (ألماسة)">
            <input
              className="input"
              type="number"
              value={form.messageReward}
              onChange={(event) => setForm({ ...form, messageReward: Number(event.target.value) })}
            />
          </Field>
          <Field label="مكافأة كل 1,000 ألماسة هدايا">
            <input
              className="input"
              type="number"
              value={form.giftReward}
              onChange={(event) => setForm({ ...form, giftReward: Number(event.target.value) })}
            />
          </Field>
          <Field label="عدد ألماسات الهدايا لكل مكافأة">
            <input
              className="input"
              type="number"
              value={form.giftDiamondStep}
              onChange={(event) => setForm({ ...form, giftDiamondStep: Number(event.target.value) })}
            />
          </Field>
          <Field label="الحد اليومي لمكافآت الرسائل">
            <input
              className="input"
              type="number"
              value={form.dailyMessageLimit}
              onChange={(event) => setForm({ ...form, dailyMessageLimit: Number(event.target.value) })}
            />
          </Field>
          <Field label="سعر التحويل (ألماسة لكل 1$)">
            <input
              className="input"
              type="number"
              value={form.diamondsPerUsd}
              onChange={(event) => setForm({ ...form, diamondsPerUsd: Number(event.target.value) })}
            />
          </Field>
          <Field label="الحد الأدنى للسحب ($)">
            <input
              className="input"
              type="number"
              value={form.minWithdrawalUsd}
              onChange={(event) => setForm({ ...form, minWithdrawalUsd: Number(event.target.value) })}
            />
          </Field>
          <Field label="الحد الأعلى لكل طلب ($)" hint="الحد الأقصى المسموح 100$">
            <input
              className="input"
              type="number"
              max={100}
              value={form.maxWithdrawalUsd}
              onChange={(event) => setForm({ ...form, maxWithdrawalUsd: Number(event.target.value) })}
            />
          </Field>
          <Field label="فترة الاحتفاظ بفيديوهات التحقق (أيام)">
            <input
              className="input"
              type="number"
              value={form.videoRetentionDays}
              onChange={(event) => setForm({ ...form, videoRetentionDays: Number(event.target.value) })}
            />
          </Field>
        </div>
        <Toggle
          checked={form.enabled}
          onChange={(value) => setForm({ ...form, enabled: value })}
          label="نظام أرباح الإناث مفعّل"
        />
        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void saveSettings()}>
          {saving ? <Spinner /> : 'حفظ الإعدادات'}
        </button>
      </AdminCard>

      <div className="fe-admin-tabs">
        {(
          [
            ['verifications', 'طلبات التوثيق'],
            ['wallets', 'المحافظ المالية'],
            ['rewards', 'مراقبة المكافآت'],
            ['withdrawals', 'طلبات السحب'],
            ['audit', 'سجل العمليات'],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'verifications' ? (
        <AdminCard
          title="طلبات التوثيق"
          subtitle="الفيديو متاح للإدارة فقط ولا يُخزَّن في مسار عام"
          actions={
            <div className="fe-admin-chips">
              {(['pending', 'verified', 'all'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={statusFilter === key ? 'on' : ''}
                  onClick={() => setStatusFilter(key)}
                >
                  {key === 'all' ? 'الكل' : STATUS_LABEL[key]}
                </button>
              ))}
            </div>
          }
        >
          {shownVerifications.length === 0 ? (
            <span className="tiny muted">لا توجد طلبات</span>
          ) : (
            <div className="fe-admin-list">
              {shownVerifications.map((row) => (
                <div key={row.userId} className="fe-admin-row">
                  <div className="fe-admin-person">
                    {row.avatarUrl ? <img src={row.avatarUrl} alt="" /> : <span>{row.displayName?.slice(0, 1)}</span>}
                    <div>
                      <strong>{row.displayName}</strong>
                      <em>
                        ID {row.username} · {when(row.submittedAt)}
                      </em>
                      {row.fullName ? <em>الاسم: {row.fullName}</em> : null}
                      {row.note ? <em>ملاحظة: {row.note}</em> : null}
                      {row.adminNote ? <em>رد الإدارة: {row.adminNote}</em> : null}
                    </div>
                  </div>
                  <div className="fe-admin-actions">
                    <span className={`fe-pill fe-pill-${row.status === 'verified' ? 'paid' : row.status === 'pending' ? 'pending' : 'rejected'}`}>
                      {STATUS_LABEL[row.status]}
                    </span>
                    {row.hasVideo ? (
                      <button type="button" className="btn btn-ghost" disabled={videoBusy} onClick={() => void openVideo(row)}>
                        مشاهدة الفيديو
                      </button>
                    ) : (
                      <span className="tiny muted">لا يوجد فيديو</span>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busyId === row.userId || row.status === 'verified'}
                      onClick={() => void review(row, 'approve')}
                    >
                      قبول
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={busyId === row.userId}
                      onClick={() => {
                        setReviewFor({ user: row, action: 'reject' });
                        setReviewNote('');
                      }}
                    >
                      رفض
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={busyId === row.userId}
                      onClick={() => {
                        setReviewFor({ user: row, action: 'recheck' });
                        setReviewNote('');
                      }}
                    >
                      إعادة تحقق
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </AdminCard>
      ) : null}

      {tab === 'wallets' ? (
        <AdminCard title="المحافظ المالية" subtitle="رصيد كل حساب موثّق وأرباحه وتعليقه عند الاشتباه">
          {overview.wallets.length === 0 ? (
            <span className="tiny muted">لا توجد محافظ بعد</span>
          ) : (
            <div className="fe-admin-list">
              {overview.wallets.map((row) => (
                <div key={row.userId} className="fe-admin-row">
                  <div className="fe-admin-person">
                    {row.avatarUrl ? <img src={row.avatarUrl} alt="" /> : <span>{row.displayName?.slice(0, 1)}</span>}
                    <div>
                      <strong>
                        {row.displayName} <em>ID {row.username}</em>
                      </strong>
                      <em>
                        متاح {formatCoins(row.available)} · معلّق {formatCoins(row.pending)} · إجمالي{' '}
                        {formatCoins(row.totalEarned)}
                      </em>
                      <em>
                        رسائل {formatCoins(row.messageEarned)} · هدايا {formatCoins(row.giftEarned)} · مسحوب{' '}
                        {row.withdrawnUsd}$
                      </em>
                      {row.paused ? <em style={{ color: '#ffb4b4' }}>معلّق: {row.pausedReason}</em> : null}
                    </div>
                  </div>
                  <div className="fe-admin-actions">
                    <span className={`fe-pill fe-pill-${row.verification === 'verified' ? 'paid' : 'pending'}`}>
                      {STATUS_LABEL[row.verification] ?? 'غير موثّق'}
                    </span>
                    <button
                      type="button"
                      className={row.paused ? 'btn btn-primary' : 'btn btn-ghost'}
                      disabled={busyId === row.userId}
                      onClick={() => void togglePause(row.userId, !row.paused)}
                    >
                      {row.paused ? 'إعادة التفعيل' : 'تعليق الأرباح'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </AdminCard>
      ) : null}

      {tab === 'rewards' ? (
        <AdminCard
          title="مراقبة المكافآت"
          subtitle="كل مكافأة تحمل مرجعاً فريداً يمنع التكرار"
          actions={
            <div className="fe-admin-chips">
              <button
                type="button"
                className={rewardKind === 'message' ? 'on' : ''}
                onClick={() => void loadRewards('message')}
              >
                أرباح الرسائل
              </button>
              <button
                type="button"
                className={rewardKind === 'gift' ? 'on' : ''}
                onClick={() => void loadRewards('gift')}
              >
                أرباح الهدايا
              </button>
            </div>
          }
        >
          {rewards.length === 0 ? (
            <span className="tiny muted">لا توجد مكافآت بعد</span>
          ) : (
            <div className="fe-admin-list">
              {rewards.map((row) => (
                <div key={row.id} className="fe-admin-row">
                  <div className="fe-admin-person">
                    <span>
                      <Icon name={row.kind === 'gift' ? 'gift' : 'chat'} size={15} />
                    </span>
                    <div>
                      <strong>
                        {row.displayName} <em>ID {row.username}</em>
                      </strong>
                      <em>
                        {when(row.createdAt)} · مرجع {row.refId?.slice(0, 8) ?? '—'}
                      </em>
                      {row.meta?.diamonds ? <em>هدية {formatCoins(Number(row.meta.diamonds))} ألماسة</em> : null}
                    </div>
                  </div>
                  <span className="fe-row-amount">+{formatCoins(row.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </AdminCard>
      ) : null}

      {tab === 'withdrawals' ? (
        <AdminCard
          title="طلبات السحب"
          subtitle="لا يُعد الطلب مدفوعاً إلا بعد تأكيد الدفع"
        >
          {withdrawals.length === 0 ? (
            <span className="tiny muted">لا توجد طلبات</span>
          ) : (
            <div className="fe-admin-list">
              {withdrawals.map((row) => (
                <div key={row.id} className="fe-admin-row">
                  <div className="fe-admin-person">
                    <span>
                      <Icon name="wallet" size={15} />
                    </span>
                    <div>
                      <strong>
                        {row.displayName} <em>ID {row.username}</em>
                      </strong>
                      <em>
                        {row.usd}$ · {formatCoins(row.diamonds)} ألماسة · {row.method}
                      </em>
                      <em>{row.details}</em>
                      <em>{when(row.createdAt)}</em>
                      {row.adminNote ? <em>ملاحظة: {row.adminNote}</em> : null}
                    </div>
                  </div>
                  <div className="fe-admin-actions">
                    <span
                      className={`fe-pill fe-pill-${
                        row.status === 'paid' ? 'paid' : row.status === 'approved' ? 'approved' : row.status === 'pending' ? 'pending' : 'rejected'
                      }`}
                    >
                      {WITHDRAW_LABEL[row.status]}
                    </span>
                    {row.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busyId === row.id}
                          onClick={() => void reviewWithdrawal(row, 'approve')}
                        >
                          موافقة
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          disabled={busyId === row.id}
                          onClick={() => void reviewWithdrawal(row, 'reject', { note: 'مرفوض من الإدارة' })}
                        >
                          رفض
                        </button>
                      </>
                    ) : null}
                    {row.status === 'approved' ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busyId === row.id}
                          onClick={() => {
                            setPayFor(row);
                            setTransferRef('');
                          }}
                        >
                          تأكيد الدفع
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          disabled={busyId === row.id}
                          onClick={() => void reviewWithdrawal(row, 'reject', { note: 'أُلغي بعد الموافقة' })}
                        >
                          رفض
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
          <span className="tiny muted">
            طلبات بانتظار إجراء: {pendingWithdrawals.length} · الحد الأعلى لكل طلب 100$
          </span>
        </AdminCard>
      ) : null}

      {tab === 'audit' ? (
        <AdminCard title="سجل العمليات الإدارية" subtitle="غير قابل للتعديل المباشر">
          {overview.audit.length === 0 ? (
            <span className="tiny muted">لا يوجد سجل</span>
          ) : (
            <div className="fe-admin-list">
              {overview.audit.map((row) => (
                <div key={row.id} className="fe-admin-row">
                  <div className="fe-admin-person">
                    <span>
                      <Icon name="shield" size={15} />
                    </span>
                    <div>
                      <strong>{AUDIT_LABEL[row.action] ?? row.action}</strong>
                      <em>
                        {row.actor} · {when(row.createdAt)}
                        {row.targetName ? ` · ${row.targetName}` : ''}
                      </em>
                    </div>
                  </div>
                  {row.meta?.usd ? <span className="fe-row-amount">{String(row.meta.usd)}$</span> : null}
                </div>
              ))}
            </div>
          )}
        </AdminCard>
      ) : null}

      {/* ------------------------------------------------- private clip sheet */}
      <Sheet open={Boolean(video)} onClose={() => setVideo(null)} title={`فيديو توثيق ${video?.name ?? ''}`} center>
        {video ? <video src={video.url} controls playsInline className="fe-camera-video" /> : null}
        <p className="tiny muted">يُعرض للمشرفين فقط — لا يمكن لأي عضو آخر الوصول إليه.</p>
      </Sheet>

      {/* --------------------------------------------------------- reject note */}
      <Sheet
        open={Boolean(reviewFor)}
        onClose={() => setReviewFor(null)}
        title={reviewFor?.action === 'reject' ? 'رفض طلب التوثيق' : 'طلب إعادة تحقق'}
        center
      >
        <Field label="سبب القرار (يظهر للمستخدمة)">
          <textarea
            className="input"
            rows={3}
            value={reviewNote}
            onChange={(event) => setReviewNote(event.target.value)}
          />
        </Field>
        <button
          type="button"
          className="btn btn-primary"
          disabled={Boolean(busyId)}
          onClick={() => reviewFor && void review(reviewFor.user, reviewFor.action, reviewNote)}
        >
          تأكيد
        </button>
      </Sheet>

      {/* ---------------------------------------------------------- payment ref */}
      <Sheet open={Boolean(payFor)} onClose={() => setPayFor(null)} title="تأكيد دفع السحب" center>
        <p className="tiny muted">
          {payFor ? `${payFor.displayName} — ${payFor.usd}$ عبر ${payFor.method}` : ''}
        </p>
        <Field label="رقم عملية التحويل / المرجع">
          <input className="input" value={transferRef} onChange={(event) => setTransferRef(event.target.value)} />
        </Field>
        <button
          type="button"
          className="btn btn-primary"
          disabled={Boolean(busyId)}
          onClick={() => payFor && void reviewWithdrawal(payFor, 'paid', { transferRef })}
        >
          تأكيد الدفع
        </button>
      </Sheet>
    </div>
  );
}
