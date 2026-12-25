import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { AppShell } from '../components/AppShell';
import { Icon, Sheet, Spinner, formatCoins, useToast } from '../lib/ui';

/**
 * «أرباح الإناث الموثّقات» — the member's own screen: identity verification with
 * a live clip, the earnings wallet, both reward streams, the ledger and a USD
 * withdrawal request. Every number is read from the server's own ledger.
 */

type VerificationStatus = 'none' | 'pending' | 'verified' | 'rejected' | 'recheck';

interface EarningsPayload {
  gender: string | null;
  verified: boolean;
  verification: {
    status: VerificationStatus;
    ageConfirmed: boolean;
    submittedAt: string | null;
    reviewedAt: string | null;
    adminNote: string;
    hasVideo: boolean;
    retentionUntil: string | null;
  };
  wallet: {
    available: number;
    pending: number;
    totalEarned: number;
    messageEarned: number;
    giftEarned: number;
    giftProgress: number;
    withdrawnUsd: number;
    paused: boolean;
    pausedReason: string | null;
  };
  settings: {
    enabled: boolean;
    messageReward: number;
    giftReward: number;
    giftDiamondStep: number;
    dailyMessageLimit: number;
    diamondsPerUsd: number;
    minWithdrawalUsd: number;
    maxWithdrawalUsd: number;
  };
  transactions: {
    id: string;
    kind: string;
    amount: number;
    availableAfter: number;
    meta: Record<string, unknown>;
    createdAt: string;
  }[];
  withdrawals: {
    id: string;
    diamonds: number;
    usd: number;
    method: string;
    details: string;
    status: 'pending' | 'approved' | 'rejected' | 'paid';
    adminNote: string;
    createdAt: string;
  }[];
}

const STATUS_LABEL: Record<VerificationStatus, string> = {
  none: 'لم يُرسل طلب بعد',
  pending: 'قيد المراجعة',
  verified: 'موثّق',
  rejected: 'مرفوض',
  recheck: 'إعادة التحقق',
};

const WITHDRAW_STATUS: Record<string, string> = {
  pending: 'قيد المراجعة',
  approved: 'تمت الموافقة',
  rejected: 'مرفوض',
  paid: 'تم الدفع',
};

const KIND_LABEL: Record<string, string> = {
  message: 'أرباح رسائل',
  gift: 'أرباح هدايا',
  withdrawal_hold: 'حجز سحب',
  withdrawal_release: 'إرجاع سحب',
  withdrawal_paid: 'دفع سحب',
  adjustment: 'تعديل إداري',
};

const METHODS = ['زين كاش', 'آسيا حوالة', 'تحويل بنكي', 'USDT'];

function money(value: number): string {
  return `${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}$`;
}

function when(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-IQ', { dateStyle: 'short', timeStyle: 'short' });
}

export default function FemaleEarnings() {
  const toast = useToast();
  const [data, setData] = useState<EarningsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [tab, setTab] = useState<'rewards' | 'withdrawals'>('rewards');

  const load = useCallback(async () => {
    try {
      setData(await api<EarningsPayload>('/female-earnings', { fresh: true }));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const wallet = data?.wallet;
  const settings = data?.settings;
  const status = data?.verification.status ?? 'none';
  const availableUsd = settings ? wallet!.available / settings.diamondsPerUsd : 0;

  const progress = useMemo(() => {
    if (!settings || !wallet) return 0;
    return Math.min(100, Math.round((wallet.giftProgress / settings.giftDiamondStep) * 100));
  }, [settings, wallet]);

  return (
    <AppShell title="أرباح الإناث" subtitle="نظام أرباح موثّق للرسائل والهدايا" active="me">
      {loading ? (
        <div className="fe-loading">
          <Spinner />
        </div>
      ) : !data ? (
        <div className="fe-empty">تعذر تحميل بيانات الأرباح</div>
      ) : (
        <div className="fe-page">
          {/* -------------------------------------------------- verification */}
          <section className={`fe-hero fe-hero-${status}`}>
            <div className="fe-hero-glow" aria-hidden="true" />
            <div className="fe-hero-head">
              <span className="fe-crown" aria-hidden="true">
                <Icon name="crown" size={22} />
              </span>
              <div>
                <div className="fe-hero-title">
                  {status === 'verified' ? 'حساب موثّق — الأرباح مفعّلة' : 'توثيق الحساب للأرباح'}
                </div>
                <div className="fe-hero-sub">
                  {status === 'verified'
                    ? 'تحصلين على أرباح الرسائل والهدايا تلقائياً'
                    : 'التوثيق إلزامي قبل استلام أي أرباح'}
                </div>
              </div>
              <span className={`fe-status fe-status-${status}`}>{STATUS_LABEL[status]}</span>
            </div>

            {data.verification.adminNote && status !== 'none' ? (
              <p className="fe-note">ملاحظة الإدارة: {data.verification.adminNote}</p>
            ) : null}
            {status === 'pending' ? (
              <p className="fe-note">تم إرسال الفيديو إلى الإدارة العامة — أُرسل في {when(data.verification.submittedAt)}</p>
            ) : null}
            {status === 'verified' ? (
              <p className="fe-note">تم التوثيق في {when(data.verification.reviewedAt)}</p>
            ) : null}

            {data.gender !== 'female' ? (
              <p className="fe-note fe-note-warn">التوثيق والأرباح متاحة للحسابات النسائية فقط.</p>
            ) : status !== 'verified' && status !== 'pending' ? (
              <button type="button" className="fe-btn-gold" onClick={() => setVerifyOpen(true)}>
                <Icon name="camera" size={16} /> توثيق الحساب الآن
              </button>
            ) : null}
          </section>

          {wallet?.paused ? (
            <section className="fe-alert">
              <Icon name="alert" size={16} />
              <div>
                <strong>الأرباح معلّقة مؤقتاً</strong>
                <span>{wallet.pausedReason || 'مراجعة إدارية'}</span>
              </div>
            </section>
          ) : null}

          {/* -------------------------------------------------------- wallet */}
          <section className="fe-wallet">
            <div className="fe-wallet-main">
              <div className="fe-wallet-label">الرصيد المتاح للسحب</div>
              <div className="fe-wallet-value">{formatCoins(wallet!.available)}</div>
              <div className="fe-wallet-usd">≈ {money(availableUsd)}</div>
              <div className="fe-wallet-bar">
                <span style={{ width: `${progress}%` }} />
              </div>
              <div className="fe-wallet-bar-label">
                {formatCoins(wallet!.giftProgress)} / {formatCoins(settings!.giftDiamondStep)} ألماسة هدايا حتى المكافأة القادمة
              </div>
              <button
                type="button"
                className="fe-btn-gold fe-btn-wide"
                onClick={() => setWithdrawOpen(true)}
                disabled={!data.verified || wallet!.paused}
              >
                <Icon name="wallet" size={16} /> طلب سحب
              </button>
            </div>
            <div className="fe-wallet-grid">
              <div className="fe-tile">
                <span className="fe-tile-label">إجمالي الأرباح</span>
                <strong>{formatCoins(wallet!.totalEarned)}</strong>
              </div>
              <div className="fe-tile">
                <span className="fe-tile-label">أرباح الرسائل</span>
                <strong>{formatCoins(wallet!.messageEarned)}</strong>
              </div>
              <div className="fe-tile">
                <span className="fe-tile-label">أرباح الهدايا</span>
                <strong>{formatCoins(wallet!.giftEarned)}</strong>
              </div>
              <div className="fe-tile">
                <span className="fe-tile-label">معلّق في طلبات</span>
                <strong>{formatCoins(wallet!.pending)}</strong>
              </div>
              <div className="fe-tile fe-tile-wide">
                <span className="fe-tile-label">إجمالي المسحوب</span>
                <strong>{money(wallet!.withdrawnUsd)}</strong>
              </div>
            </div>
          </section>

          {/* --------------------------------------------------------- rules */}
          <section className="fe-rules">
            <div className="fe-rule">
              <Icon name="chat" size={16} />
              <div>
                <strong>{formatCoins(settings!.messageReward)} ألماسة</strong>
                <span>لكل رسالة خاصة من عضو ذكر تردين عليها</span>
              </div>
            </div>
            <div className="fe-rule">
              <Icon name="gift" size={16} />
              <div>
                <strong>{formatCoins(settings!.giftReward)} ألماسة</strong>
                <span>لكل {formatCoins(settings!.giftDiamondStep)} ألماسة هدايا مؤهلة</span>
              </div>
            </div>
            <div className="fe-rule">
              <Icon name="star" size={16} />
              <div>
                <strong>{formatCoins(settings!.dailyMessageLimit)}</strong>
                <span>الحد اليومي لمكافآت الرسائل</span>
              </div>
            </div>
          </section>

          {/* ------------------------------------------------------- history */}
          <div className="fe-tabs">
            <button
              type="button"
              className={tab === 'rewards' ? 'on' : ''}
              onClick={() => setTab('rewards')}
            >
              سجل المكافآت
            </button>
            <button
              type="button"
              className={tab === 'withdrawals' ? 'on' : ''}
              onClick={() => setTab('withdrawals')}
            >
              طلبات السحب
            </button>
          </div>

          {tab === 'rewards' ? (
            <section className="fe-list">
              {data.transactions.length === 0 ? (
                <div className="fe-empty">لا توجد مكافآت بعد</div>
              ) : (
                data.transactions.map((row) => (
                  <div key={row.id} className="fe-row">
                    <span className={`fe-row-icon fe-row-${row.kind}`}>
                      <Icon name={row.kind === 'gift' ? 'gift' : row.kind === 'message' ? 'chat' : 'wallet'} size={14} />
                    </span>
                    <div className="fe-row-body">
                      <strong>{KIND_LABEL[row.kind] ?? row.kind}</strong>
                      <span>{when(row.createdAt)}</span>
                    </div>
                    <span className={`fe-row-amount ${row.amount < 0 ? 'neg' : ''}`}>
                      {row.amount > 0 ? '+' : ''}
                      {formatCoins(row.amount)}
                    </span>
                  </div>
                ))
              )}
            </section>
          ) : (
            <section className="fe-list">
              {data.withdrawals.length === 0 ? (
                <div className="fe-empty">لا توجد طلبات سحب</div>
              ) : (
                data.withdrawals.map((row) => (
                  <div key={row.id} className="fe-row">
                    <span className={`fe-row-icon fe-row-${row.status}`}>
                      <Icon name="wallet" size={14} />
                    </span>
                    <div className="fe-row-body">
                      <strong>
                        {money(row.usd)} — {row.method}
                      </strong>
                      <span>
                        {when(row.createdAt)} · {formatCoins(row.diamonds)} ألماسة
                      </span>
                      {row.adminNote ? <em>{row.adminNote}</em> : null}
                    </div>
                    <span className={`fe-pill fe-pill-${row.status}`}>{WITHDRAW_STATUS[row.status]}</span>
                  </div>
                ))
              )}
            </section>
          )}
        </div>
      )}

      <VerifySheet
        open={verifyOpen}
        onClose={() => setVerifyOpen(false)}
        onDone={() => {
          setVerifyOpen(false);
          void load();
        }}
        retentionDays={90}
      />

      <WithdrawSheet
        open={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        available={wallet?.available ?? 0}
        settings={settings}
        onDone={() => {
          setWithdrawOpen(false);
          void load();
        }}
      />
    </AppShell>
  );
}

/* ------------------------------------------------------------- verification */

function VerifySheet({
  open,
  onClose,
  onDone,
  retentionDays,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
  retentionDays: number;
}) {
  const toast = useToast();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [clip, setClip] = useState<{ blob: Blob; url: string } | null>(null);
  const [age, setAge] = useState(false);
  const [fullName, setFullName] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const reset = useCallback(() => {
    stopStream();
    recorderRef.current = null;
    setRecording(false);
    setClip((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
  }, [stopStream]);

  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
        audio: true,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.muted = true;
        void videoRef.current.play().catch(() => undefined);
      }
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mime });
        setClip({ blob, url: URL.createObjectURL(blob) });
        stopStream();
        setRecording(false);
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
    } catch (error) {
      toast.push(
        (error as Error)?.name === 'NotAllowedError'
          ? 'يجب السماح بالكاميرا والميكروفون لتسجيل فيديو التوثيق'
          : 'تعذر تشغيل الكاميرا',
        'error'
      );
    }
  };

  const stop = () => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  };

  const submit = async () => {
    if (!clip) return;
    if (!age) {
      toast.push('أكدي أن عمرك 18 سنة أو أكثر', 'error');
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append('video', clip.blob, 'verification.webm');
      form.append('ageConfirmed', 'true');
      form.append('fullName', fullName);
      form.append('note', note);
      await api('/female-earnings/verification', { method: 'POST', form });
      toast.push('تم إرسال طلب التوثيق إلى الإدارة العامة', 'success');
      reset();
      onDone();
    } catch (error) {
      const message =
        error instanceof ApiError && error.code === 'verification_pending'
          ? 'طلبك قيد المراجعة بالفعل'
          : (error as Error).message;
      toast.push(message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="توثيق الحساب" center>
      <div className="fe-verify">
        <p className="fe-verify-intro">
          سجّلي مقطعاً قصيراً يظهر فيه وجهك بوضوح مع ذكر اسمك وعمرك. يُرسل الفيديو إلى الإدارة العامة فقط،
          ولا يمكن لأي عضو آخر مشاهدته، ويُحذف بعد {retentionDays} يوماً.
        </p>
        <div className="fe-camera">
          {clip ? (
            <video src={clip.url} controls playsInline className="fe-camera-video" />
          ) : (
            <video ref={videoRef} playsInline muted className="fe-camera-video" />
          )}
          {!clip && !recording ? <span className="fe-camera-hint">الكاميرا متوقفة</span> : null}
          {recording ? <span className="fe-rec">● تسجيل</span> : null}
        </div>
        <div className="fe-verify-actions">
          {clip ? (
            <button type="button" className="btn btn-ghost" onClick={reset}>
              إعادة التسجيل
            </button>
          ) : recording ? (
            <button type="button" className="btn btn-primary" onClick={stop}>
              إيقاف التسجيل
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => void start()}>
              <Icon name="camera" size={15} /> بدء التسجيل
            </button>
          )}
        </div>
        <label className="fe-check">
          <input type="checkbox" checked={age} onChange={(event) => setAge(event.target.checked)} />
          <span>أؤكد أن عمري 18 سنة أو أكثر وأن البيانات المقدمة صحيحة</span>
        </label>
        <div className="field">
          <label>الاسم الكامل</label>
          <input className="input" value={fullName} onChange={(event) => setFullName(event.target.value)} />
        </div>
        <div className="field">
          <label>ملاحظة للإدارة (اختياري)</label>
          <textarea className="input" rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
        </div>
        <button
          type="button"
          className="fe-btn-gold fe-btn-wide"
          disabled={!clip || busy || !age}
          onClick={() => void submit()}
        >
          {busy ? <Spinner /> : 'إرسال طلب التوثيق'}
        </button>
      </div>
    </Sheet>
  );
}

/* --------------------------------------------------------------- withdrawal */

function WithdrawSheet({
  open,
  onClose,
  available,
  settings,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  available: number;
  settings?: EarningsPayload['settings'];
  onDone: () => void;
}) {
  const toast = useToast();
  const [usd, setUsd] = useState('');
  const [method, setMethod] = useState(METHODS[0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const rate = settings?.diamondsPerUsd ?? 1000;
  const min = settings?.minWithdrawalUsd ?? 10;
  const max = settings?.maxWithdrawalUsd ?? 100;
  const needed = Math.ceil((Number(usd) || 0) * rate);
  const availableUsd = available / rate;

  const submit = async () => {
    setBusy(true);
    try {
      await api('/female-earnings/withdrawals', {
        method: 'POST',
        body: { usd: Number(usd), method, details },
      });
      toast.push('تم إرسال طلب السحب — سيُراجع من الإدارة', 'success');
      setUsd('');
      setDetails('');
      onDone();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="طلب سحب" center>
      <div className="fe-withdraw">
        <div className="fe-withdraw-balance">
          <span>الرصيد المتاح</span>
          <strong>{money(availableUsd)}</strong>
          <em>{formatCoins(available)} ألماسة</em>
        </div>
        <div className="field">
          <label>قيمة السحب بالدولار</label>
          <input
            className="input"
            type="number"
            inputMode="decimal"
            min={min}
            max={max}
            step="0.01"
            placeholder={`${min} - ${max}`}
            value={usd}
            onChange={(event) => setUsd(event.target.value)}
          />
        </div>
        <div className="fe-withdraw-hint">
          الحد الأدنى {money(min)} · الحد الأعلى لكل طلب {money(max)} · سعر التحويل {formatCoins(rate)} ألماسة
          لكل دولار
        </div>
        <div className="field">
          <label>وسيلة السحب</label>
          <div className="fe-methods">
            {METHODS.map((item) => (
              <button
                key={item}
                type="button"
                className={method === item ? 'on' : ''}
                onClick={() => setMethod(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label>معلومات المستلم</label>
          <textarea
            className="input"
            rows={2}
            placeholder="رقم المحفظة أو الحساب البنكي والاسم"
            value={details}
            onChange={(event) => setDetails(event.target.value)}
          />
        </div>
        {Number(usd) > 0 ? (
          <div className="fe-withdraw-total">سيُخصم {formatCoins(needed)} ألماسة من رصيدك</div>
        ) : null}
        <button
          type="button"
          className="fe-btn-gold fe-btn-wide"
          disabled={busy || !usd || Number(usd) <= 0 || needed > available}
          onClick={() => void submit()}
        >
          {busy ? <Spinner /> : 'تقديم الطلب'}
        </button>
      </div>
    </Sheet>
  );
}
