import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError, assetUrl } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { visibleInterval } from '../lib/timers';
import { Avatar, EmptyState, Icon, Sheet, Spinner, formatCoinsCompact, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { CrystalBurst } from '../components/topup/CrystalBurst';
import { CelebrationOverlay, celebrationTier, type CelebrationTier } from '../components/topup/CelebrationOverlay';
import { TopupReceipt } from '../components/topup/TopupReceipt';
import type { PublicAgent } from '../components/topup/AgentCard';
import '../topup.css';

/**
 * ICE TOPUP — الشحن المرن بالجواهر.
 *
 * The member asks for any amount inside the admin's limits; the price is computed
 * from the live rate on the server, the request goes to one official agency with
 * the payment proof, and the diamonds land in the wallet only when that agency
 * approves it (`POST /api/topup/agent/requests/:id/approve`).
 *
 * Nothing here is simulated: the amount, the price and the credit are the server's.
 */

interface Settings {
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
}

interface Desk {
  settings: Settings;
  auto: { available: boolean; provider: string | null };
  agents: PublicAgent[];
  examples: Array<{ diamonds: number; amountIqd: number; commissionIqd: number; agentShareIqd: number }>;
  me: {
    id: string;
    accountId: string | null;
    displayName: string | null;
    avatarUrl: string | null;
    balance: number;
  };
  activeRequestId: string | null;
}

interface TopupRow {
  id: string;
  diamonds: number;
  amountIqd: number;
  status: 'pending' | 'reviewing' | 'confirmed' | 'approved' | 'rejected' | 'cancelled' | 'suspended';
  createdAt: string;
  resolvedAt: string | null;
  agentNote: string | null;
  proofUrl: string | null;
  invoiceNo: string | null;
  myRating?: number | null;
  agent: { id: string; username: string | null; displayName: string | null; avatarUrl: string | null };
  user: { id: string; username: string | null; displayName: string | null; avatarUrl: string | null };
}

const STATUS_LABEL: Record<TopupRow['status'], string> = {
  pending: 'بانتظار إثبات الدفع',
  reviewing: 'قيد المراجعة عند الوكيل',
  confirmed: 'تم تأكيد استلام المبلغ',
  approved: 'تم الشحن',
  rejected: 'مرفوض',
  cancelled: 'ملغى',
  suspended: 'موقوف للمراجعة',
};

function money(value: number): string {
  return `${value.toLocaleString('en-US')} د.ع`;
}

function when(value: string): string {
  try {
    return new Date(value).toLocaleString('ar-IQ', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return value;
  }
}

export default function Topup() {
  const { lang } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const preferredAgent = params.get('agent');
  const toast = useToast();

  const [desk, setDesk] = useState<Desk | null>(null);
  const [rows, setRows] = useState<TopupRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [diamonds, setDiamonds] = useState(1000);
  const [agentId, setAgentId] = useState<string>('');
  const [note, setNote] = useState('');
  const [contact, setContact] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [burst, setBurst] = useState<number | null>(null);
  const [celebration, setCelebration] = useState<{ diamonds: number; tier: CelebrationTier } | null>(null);
  const [receipt, setReceipt] = useState<TopupRow | null>(null);
  const [ratingRow, setRatingRow] = useState<TopupRow | null>(null);
  const [stars, setStars] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);

  const statuses = useRef<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const [deskData, history] = await Promise.all([
        api<Desk>('/topup/desk', { fresh: true }),
        api<{ requests: TopupRow[] }>('/topup/requests', { fresh: true }),
      ]);
      setDesk(deskData);
      setRows(history.requests);
      setAgentId((current) => {
        if (current) return current;
        const wanted = preferredAgent
          ? deskData.agents.find((row) => row.id === preferredAgent)
          : undefined;
        return wanted?.id || deskData.agents[0]?.id || '';
      });
      setDiamonds((current) =>
        Math.min(deskData.settings.maxDiamonds, Math.max(deskData.settings.minDiamonds, current))
      );
      // An approval that arrived while the screen was open → crystal effect.
      history.requests.forEach((row) => {
        const before = statuses.current[row.id];
        if (before && before !== 'approved' && row.status === 'approved') {
          if (deskData.settings.celebrationEnabled) {
            const tier = celebrationTier(row.diamonds, {
              medium: deskData.settings.celebrationMediumFrom,
              large: deskData.settings.celebrationLargeFrom,
              epic: deskData.settings.celebrationEpicFrom,
            });
            if (tier === 'small') setBurst(row.diamonds);
            else setCelebration({ diamonds: row.diamonds, tier });
          }
        }
        statuses.current[row.id] = row.status;
      });
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast, preferredAgent]);

  useEffect(() => {
    void load();
  }, [load]);

  const active = useMemo(
    () => rows.find((row) => row.status === 'pending' || row.status === 'reviewing') ?? null,
    [rows]
  );

  // While a request is open the agent may approve it at any moment.
  useEffect(() => {
    if (!active) return;
    return visibleInterval(() => void load(), 8000);
  }, [active, load]);

  useEffect(() => {
    if (!proof) {
      setProofPreview(null);
      return;
    }
    const url = URL.createObjectURL(proof);
    setProofPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [proof]);

  const settings = desk?.settings;
  const price = settings
    ? Math.max(1, Math.round((diamonds * settings.pricePer1000Iqd) / 1000))
    : 0;
  const agent = desk?.agents.find((item) => item.id === agentId) ?? null;

  const setAmount = (value: number) => {
    if (!settings) return;
    setDiamonds(Math.min(settings.maxDiamonds, Math.max(settings.minDiamonds, Math.trunc(value) || 0)));
  };

  const submit = async () => {
    if (!settings || busy) return;
    if (diamonds < settings.minDiamonds || diamonds > settings.maxDiamonds) {
      toast.push(`الكمية بين ${settings.minDiamonds} و${settings.maxDiamonds} جوهرة`, 'error');
      return;
    }
    if (!agentId) {
      toast.push('اختر وكيل الشحن', 'error');
      return;
    }
    setBusy(true);
    try {
      const created = await api<{ request: { id: string } }>('/topup/requests', {
        method: 'POST',
        body: { agentId, diamonds, note: note.trim() || undefined, contact: contact.trim() || undefined },
      });
      if (proof) await uploadProof(created.request.id, proof);
      setProof(null);
      setNote('');
      toast.push('أُرسل طلب الشحن إلى الوكيل ❄️', 'success');
      await load();
    } catch (error) {
      const failure = error as ApiError;
      toast.push(failure.message, 'error');
      if (failure.code === 'request_pending') await load();
    } finally {
      setBusy(false);
    }
  };

  const uploadProof = async (requestId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    await api(`/topup/requests/${requestId}/proof`, { method: 'POST', form });
  };

  const sendProofToActive = async () => {
    if (!active || !proof || busy) return;
    setBusy(true);
    try {
      await uploadProof(active.id, proof);
      setProof(null);
      toast.push('وصل إثبات الدفع إلى الوكيل', 'success');
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!active || busy) return;
    setBusy(true);
    try {
      await api(`/topup/requests/${active.id}/cancel`, { method: 'POST' });
      toast.push('أُلغي الطلب', 'info');
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openAgentChat = async () => {
    if (!agent) return;
    try {
      const result = await api<{ conversationId: string }>('/chat/conversations', {
        method: 'POST',
        body: { userId: agent.id },
      });
      navigate(`/chats/${result.conversationId}`);
    } catch (error) {
      const failure = error as ApiError;
      if (failure.code === 'follow_required') {
        toast.push('تابع الوكيل أولاً ثم افتح المحادثة', 'info');
        navigate(`/u/${agent.id}`);
        return;
      }
      toast.push(failure.message, 'error');
    }
  };

  const copyId = async () => {
    const id = desk?.me.accountId;
    if (!id) return;
    try {
      await navigator.clipboard.writeText(id);
      toast.push('تم نسخ رقم حسابك', 'success');
    } catch {
      toast.push(`رقم حسابك: ${id}`, 'info');
    }
  };

  const submitRating = async () => {
    if (!ratingRow || ratingBusy) return;
    setRatingBusy(true);
    try {
      await api(`/topup/requests/${ratingRow.id}/rating`, {
        method: 'POST',
        body: { stars, comment: ratingComment.trim() || undefined },
      });
      toast.push('شكراً لتقييمك ⭐', 'success');
      setRatingRow(null);
      setRatingComment('');
      setStars(5);
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setRatingBusy(false);
    }
  };

  if (loading || !desk || !settings) {
    return (
      <AppShell title="ICE TOPUP" active="profile">
        <Spinner label={lang === 'ar' ? 'جارٍ التحميل…' : 'Loading…'} />
      </AppShell>
    );
  }

  return (
    <AppShell title="ICE TOPUP" subtitle="شحن جواهر مرن — بدون باقات ثابتة" active="profile">
      <div className="page tp-page">
        <section className="tp-hero">
          <div className="tp-hero-top">
            <span className="tp-hero-mark">
              <Icon name="sparkle" size={22} />
            </span>
            <div>
              <h2 className="tp-hero-title">
                <span>ICE TOPUP</span>
              </h2>
              <p className="tp-hero-sub">اطلب أي كمية جواهر — السعر يُحسب تلقائياً</p>
            </div>
          </div>
          <div className="tp-hero-facts">
            <div className="tp-fact">
              <b>{formatCoinsCompact(desk.me.balance)}</b>
              <span>رصيد الجواهر</span>
            </div>
            <div className="tp-fact">
              <b>{settings.pricePer1000Iqd.toLocaleString('en-US')}</b>
              <span>د.ع لكل 1000 جوهرة</span>
            </div>
            <div className="tp-fact">
              <b>
                {settings.minDiamonds.toLocaleString('en-US')}–{settings.maxDiamonds.toLocaleString('en-US')}
              </b>
              <span>حدود الشحن</span>
            </div>
          </div>
        </section>

        {!settings.enabled ? (
          <div className="tp-card">
            <div className="tp-status">
              <span className="tp-pill suspended">متوقف</span>
              <div className="tp-status-body">
                <b>الشحن متوقف مؤقتاً</b>
                <span>ستعود الخدمة قريباً — رصيدك ومحفظتك كما هما.</span>
              </div>
            </div>
          </div>
        ) : null}

        {active ? (
          <section className="tp-card">
            <div className="tp-card-head">
              <Icon name="clock" size={16} />
              <h3>طلبك الحالي</h3>
              <span className={`tp-pill ${active.status}`}>{STATUS_LABEL[active.status]}</span>
            </div>
            <div className="tp-qgrid">
              <div>
                <b>{active.diamonds.toLocaleString('en-US')}</b>
                <span>جوهرة</span>
              </div>
              <div>
                <b>{money(active.amountIqd)}</b>
                <span>المبلغ</span>
              </div>
              <div>
                <b>{active.agent.displayName || active.agent.username || '—'}</b>
                <span>الوكيل</span>
              </div>
            </div>

            {active.status === 'pending' ? (
              <div className="tp-proof">
                <label className="tp-drop">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) => setProof(event.target.files?.[0] ?? null)}
                  />
                  {proofPreview ? (
                    <img className="tp-drop-preview" src={proofPreview} alt="" />
                  ) : (
                    <span className="tp-drop-preview" style={{ display: 'grid', placeItems: 'center' }}>
                      <Icon name="image" size={20} />
                    </span>
                  )}
                  <span className="tp-drop-body">
                    <b>{proof ? 'جاهز للإرسال' : 'أرسل إثبات الدفع'}</b>
                    <span>صورة الحوالة أو الإشعار — تُحفظ على السيرفر</span>
                  </span>
                </label>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void sendProofToActive()}
                  disabled={!proof || busy}
                >
                  <Icon name="send" size={15} /> إرسال الإثبات
                </button>
              </div>
            ) : (
              <p className="tiny muted" style={{ margin: '0 0 10px' }}>
                وصل إثباتك للوكيل — سيتم الشحن بعد التأكد من الدفع.
              </p>
            )}

            {active.proofUrl ? (
              <img className="tp-proof-shot" src={assetUrl(active.proofUrl)} alt="إثبات الدفع" loading="lazy" />
            ) : null}

            <div className="tp-actions">
              <button type="button" className="btn btn-ghost" onClick={() => void openAgentChat()}>
                <Icon name="chat" size={15} /> تواصل مع الوكيل
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => void cancel()} disabled={busy}>
                <Icon name="x" size={15} /> إلغاء الطلب
              </button>
            </div>
          </section>
        ) : null}

        <section className="tp-card">
          <div className="tp-card-head">
            <Icon name="sparkle" size={16} />
            <h3>كمية الجواهر</h3>
            <span className="tiny muted">السعر يتحدّث فوراً</span>
          </div>
          <div className="tp-amount">
            <button
              type="button"
              className="tp-step"
              aria-label="تقليل"
              onClick={() => setAmount(diamonds - 1000)}
            >
              −
            </button>
            <label className="tp-amount-field">
              <input
                type="number"
                inputMode="numeric"
                value={diamonds}
                min={settings.minDiamonds}
                max={settings.maxDiamonds}
                onChange={(event) => setAmount(Number(event.target.value))}
              />
              <Icon name="sparkle" size={16} />
            </label>
            <button
              type="button"
              className="tp-step"
              aria-label="زيادة"
              onClick={() => setAmount(diamonds + 1000)}
            >
              +
            </button>
          </div>
          <div className="tp-chips">
            {desk.examples.map((example) => (
              <button
                key={example.diamonds}
                type="button"
                className={`tp-chip ${example.diamonds === diamonds ? 'on' : ''}`}
                onClick={() => setAmount(example.diamonds)}
              >
                {example.diamonds.toLocaleString('en-US')}
              </button>
            ))}
          </div>
          <div className="tp-price">
            <span>المبلغ المطلوب</span>
            <b>{money(price)}</b>
          </div>
        </section>

        <section className="tp-card">
          <div className="tp-card-head">
            <Icon name="card" size={16} />
            <h3>رقم حسابك (يُجلب تلقائياً)</h3>
          </div>
          <div className="tp-id">
            <span className="tp-id-code">{desk.me.accountId ?? '—'}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyId()}>
              <Icon name="copy" size={14} /> نسخ
            </button>
          </div>
          <p className="tiny muted" style={{ margin: '8px 0 0' }}>
            الجواهر تُضاف إلى هذا الحساب فقط — لا يكتب الوكيل أي رصيد يدوياً.
          </p>
        </section>

        <section className="tp-card">
          <div className="tp-card-head">
            <Icon name="users" size={16} />
            <h3>وكيل الشحن</h3>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ marginInlineStart: 'auto' }}
              onClick={() => navigate('/topup/agents')}
            >
              كل الوكلاء
            </button>
          </div>
          {desk.agents.length === 0 ? (
            <EmptyState icon="users" title="لا يوجد وكيل متاح الآن" hint="جرّب بعد قليل أو راجع الدعم." />
          ) : (
            <div className="tp-agents">
              {desk.agents.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`tp-agent ${item.id === agentId ? 'on' : ''}`}
                  onClick={() => setAgentId(item.id)}
                >
                  <Avatar user={{ displayName: item.displayName, avatarUrl: item.avatarUrl }} size={32} />
                  <span className="tp-agent-body">
                    <span className="tp-agent-name">
                      {item.displayName || item.username}
                      {item.verified ? <span className="tp-verify" style={{ marginInlineStart: 4 }} /> : null}
                    </span>
                    <span className="tp-agent-meta">
                      ID {item.username} · {item.available ? 'متاح' : 'غير متاح'}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {!active && settings.enabled ? (
          <section className="tp-card">
            <div className="tp-card-head">
              <Icon name="image" size={16} />
              <h3>إثبات الدفع (اختياري الآن)</h3>
            </div>
            <div className="tp-proof">
              <label className="tp-drop">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) => setProof(event.target.files?.[0] ?? null)}
                />
                {proofPreview ? (
                  <img className="tp-drop-preview" src={proofPreview} alt="" />
                ) : (
                  <span className="tp-drop-preview" style={{ display: 'grid', placeItems: 'center' }}>
                    <Icon name="image" size={20} />
                  </span>
                )}
                <span className="tp-drop-body">
                  <b>{proof ? 'صورة جاهزة' : 'اختر صورة الإشعار'}</b>
                  <span>يمكنك إرسالها بعد إنشاء الطلب أيضاً</span>
                </span>
              </label>
              <input
                className="input"
                placeholder="رقمك للتواصل (واتساب/تيليجرام) — اختياري"
                value={contact}
                maxLength={120}
                onChange={(event) => setContact(event.target.value)}
              />
              <input
                className="input"
                placeholder="ملاحظة للوكيل — اختياري"
                value={note}
                maxLength={300}
                onChange={(event) => setNote(event.target.value)}
              />
              <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy}>
                <Icon name="send" size={15} /> إنشاء طلب شحن
              </button>
              <p className="tiny muted" style={{ margin: 0 }}>
                {desk.auto.available
                  ? `الشحن الآلي متاح عبر ${desk.auto.provider}`
                  : 'الشحن الآلي غير مفعّل — الطلب يمر عبر وكيل رسمي.'}
              </p>
            </div>
          </section>
        ) : null}

        <section className="tp-card">
          <div className="tp-card-head">
            <Icon name="clock" size={16} />
            <h3>سجل الشحن</h3>
            <span className="tiny muted">{rows.length} عملية</span>
          </div>
          {rows.length === 0 ? (
            <EmptyState icon="sparkle" title="لا يوجد سجل بعد" hint="أول طلب شحن سيظهر هنا بحالته." />
          ) : (
            <div className="tp-history">
              {rows.map((row) => (
                <div key={row.id} className="tp-row" style={{ flexWrap: 'wrap' }}>
                  <span className="tp-row-icon">
                    <Icon name="sparkle" size={16} />
                  </span>
                  <span className="tp-row-body">
                    <b>{row.diamonds.toLocaleString('en-US')} 💎</b>
                    <span>
                      {money(row.amountIqd)} · {when(row.createdAt)} ·{' '}
                      {row.agent.displayName || row.agent.username || 'وكيل'}
                    </span>
                    {row.agentNote ? <span> · {row.agentNote}</span> : null}
                  </span>
                  <span className={`tp-pill ${row.status}`}>{STATUS_LABEL[row.status]}</span>
                  {row.status === 'approved' ? (
                    <div className="tp-actions" style={{ flexBasis: '100%', marginTop: 8 }}>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReceipt(row)}>
                        <Icon name="card" size={14} /> بطاقة الشحن
                      </button>
                      {row.myRating ? (
                        <span className="tiny muted" style={{ alignSelf: 'center' }}>
                          تقييمك {row.myRating}/5 ⭐
                        </span>
                      ) : (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRatingRow(row)}>
                          <Icon name="star" size={14} /> قيّم الوكيل
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {burst !== null ? <CrystalBurst diamonds={burst} onDone={() => setBurst(null)} /> : null}

      {celebration ? (
        <CelebrationOverlay
          diamonds={celebration.diamonds}
          name={desk.me.displayName || `ID ${desk.me.accountId}`}
          tier={celebration.tier}
          sound={settings.celebrationSound}
          vibration={settings.celebrationVibration}
          onDone={() => setCelebration(null)}
        />
      ) : null}

      <Sheet open={Boolean(receipt)} onClose={() => setReceipt(null)} title="بطاقة الشحن">
        {receipt ? <TopupReceipt row={receipt} /> : null}
      </Sheet>

      <Sheet open={Boolean(ratingRow)} onClose={() => setRatingRow(null)} title="قيّم وكيل الشحن">
        <div className="stack">
          <div className="row" style={{ gap: 8, justifyContent: 'center' }}>
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                className={`btn ${value <= stars ? 'btn-primary' : 'btn-ghost'} btn-sm`}
                aria-label={`${value} نجوم`}
                onClick={() => setStars(value)}
              >
                ★ {value}
              </button>
            ))}
          </div>
          <textarea
            className="input"
            rows={3}
            maxLength={300}
            placeholder="اكتب تعليقك — اختياري"
            value={ratingComment}
            onChange={(event) => setRatingComment(event.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void submitRating()}
            disabled={ratingBusy}
          >
            <Icon name="star" size={15} /> إرسال التقييم
          </button>
          <p className="tiny muted" style={{ margin: 0 }}>
            التقييم متاح بعد اكتمال الشحن فقط، ومرة واحدة لكل عملية.
          </p>
        </div>
      </Sheet>
    </AppShell>
  );
}
