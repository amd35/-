import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useCall, type CallKind, type GenderPref } from '../lib/call';
import { visibleInterval } from '../lib/timers';
import { Icon } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import '../random-calls.css';

interface RandomConfig {
  enabled: boolean;
  voiceEnabled: boolean;
  videoEnabled: boolean;
  genderFilter: boolean;
  minLevel: number;
  myLevel: number;
  myGender: string | null;
  allowed: boolean;
  waitingNow: number;
}

const GENDERS: Array<{ id: GenderPref; label: string; hint: string; icon: string }> = [
  { id: 'male', label: 'ذكر', hint: 'شباب', icon: 'user' },
  { id: 'female', label: 'أنثى', hint: 'بنات', icon: 'heart' },
  { id: 'any', label: 'الجميع', hint: 'بدون تفضيل', icon: 'globe' },
];

function clock(seconds: number): string {
  const value = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

/**
 * «الاتصال العشوائي» — pick a call type and a gender, and the server pairs the
 * member with the first available stranger. The actual call runs through the
 * ordinary call overlay (consent, billing, WebRTC, mute/camera controls).
 */
export default function RandomCalls() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { randomSearch, startRandomSearch, cancelRandomSearch, phase } = useCall();
  const [config, setConfig] = useState<RandomConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<CallKind | null>(() => {
    const value = params.get('kind');
    return value === 'voice' || value === 'video' ? value : null;
  });
  const [gender, setGender] = useState<GenderPref>('any');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    void api<RandomConfig>('/random-calls/config')
      .then((response) => {
        if (alive) setConfig(response);
      })
      .catch((err: Error) => {
        if (alive) setError(err.message);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!randomSearch) return;
    return visibleInterval(() => setNow(Date.now()), 1000);
  }, [randomSearch]);

  const elapsed = randomSearch ? Math.floor((now - randomSearch.since) / 1000) : 0;
  const genderLabel = GENDERS.find((item) => item.id === (randomSearch?.gender ?? gender))?.label ?? 'الجميع';

  const begin = async () => {
    if (!kind || !config) return;
    setBusy(true);
    setError(null);
    try {
      await startRandomSearch(kind, config.genderFilter ? gender : 'any');
    } finally {
      setBusy(false);
    }
  };

  const blockedReason = !config
    ? null
    : !config.enabled
      ? 'الاتصال العشوائي متوقف حالياً من الإدارة'
      : config.myLevel < config.minLevel
        ? `الاتصال العشوائي متاح من المستوى ${config.minLevel}`
        : !config.allowed
          ? 'المكالمات العشوائية متوقفة من إعدادات الخصوصية'
          : null;

  return (
    <AppShell title="الاتصال العشوائي" active="calls">
      <div className="page page-tight rc-page">
        {!config ? (
          <div className="skeleton" style={{ height: 280 }} />
        ) : randomSearch ? (
          <section className="rc-search">
            <div className="rc-radar">
              <span />
              <span />
              <span />
              <Icon name="search" size={30} />
            </div>
            <h2 className="rc-title">جارٍ البحث عن شريك…</h2>
            <p className="rc-sub">
              {randomSearch.kind === 'video' ? 'اتصال فيديو عشوائي' : 'اتصال صوتي عشوائي'} • {genderLabel}
            </p>
            <div className="rc-timer">{clock(elapsed)}</div>
            <p className="rc-hint">
              سيتم وصلك بأول عضو متاح الآن — يمكنك الإلغاء في أي وقت.
            </p>
            <button className="btn btn-danger btn-block" onClick={() => void cancelRandomSearch()}>
              <Icon name="x" size={16} /> إلغاء البحث
            </button>
          </section>
        ) : phase !== 'idle' ? (
          <section className="rc-card rc-center">
            <div className="rc-kind-icon">
              <Icon name={kind === 'video' ? 'video' : 'phone'} size={26} />
            </div>
            <h2 className="rc-title">المكالمة جارية</h2>
            <p className="rc-sub">أنهِ المكالمة للعودة إلى البحث العشوائي.</p>
          </section>
        ) : blockedReason ? (
          <section className="rc-card rc-center">
            <div className="rc-kind-icon muted-icon">
              <Icon name="lock" size={24} />
            </div>
            <h2 className="rc-title">{blockedReason}</h2>
            {config.allowed || !config.enabled ? null : (
              <button className="btn btn-primary" onClick={() => navigate('/settings')}>
                فتح الإعدادات
              </button>
            )}
          </section>
        ) : !kind ? (
          <>
            <section className="rc-hero">
              <span className="rc-hero-glow" />
              <h2>تعرّف على أعضاء جدد</h2>
              <p>اختر نوع الاتصال، وسنجد لك شريكاً متاحاً الآن.</p>
              <div className="rc-stats">
                <span className="rc-stat">
                  <Icon name="users" size={14} /> {config.waitingNow} في الانتظار
                </span>
                <span className="rc-stat">
                  <Icon name="shield" size={14} /> بموافقة الطرفين
                </span>
              </div>
            </section>
            <div className="rc-kinds">
              <button
                type="button"
                className="rc-kind"
                disabled={!config.voiceEnabled}
                onClick={() => setKind('voice')}
              >
                <span className="rc-kind-icon">
                  <Icon name="phone" size={24} />
                </span>
                <strong>اتصال صوتي</strong>
                <span className="rc-kind-sub">تحدث بصوتك مع عضو جديد</span>
                {!config.voiceEnabled ? <em className="rc-off">متوقف</em> : null}
              </button>
              <button
                type="button"
                className="rc-kind"
                disabled={!config.videoEnabled}
                onClick={() => setKind('video')}
              >
                <span className="rc-kind-icon pink">
                  <Icon name="video" size={24} />
                </span>
                <strong>اتصال فيديو</strong>
                <span className="rc-kind-sub">شاهد وتحدث مباشرة</span>
                {!config.videoEnabled ? <em className="rc-off">متوقف</em> : null}
              </button>
            </div>
          </>
        ) : (
          <section className="rc-card">
            <div className="rc-head">
              <button className="icon-btn" onClick={() => setKind(null)} aria-label="رجوع">
                <Icon name="arrowRight" size={18} />
              </button>
              <div>
                <h2 className="rc-title">
                  {kind === 'video' ? 'اتصال فيديو عشوائي' : 'اتصال صوتي عشوائي'}
                </h2>
                <p className="rc-sub">من تريد أن تتصل به؟</p>
              </div>
            </div>

            {config.genderFilter ? (
              <div className="rc-genders">
                {GENDERS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`rc-gender ${gender === item.id ? 'active' : ''}`}
                    onClick={() => setGender(item.id)}
                  >
                    <Icon name={item.icon} size={20} />
                    <strong>{item.label}</strong>
                    <span>{item.hint}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {!config.myGender ? (
              <p className="rc-warn">
                لم تحدد جنسك في ملفك الشخصي — لن تستطيع المطابقة مع من يختار جنساً محدداً.{' '}
                <button className="rc-link" onClick={() => navigate('/profile')}>
                  حدّده الآن
                </button>
              </p>
            ) : null}

            {error ? <p className="rc-error">{error}</p> : null}

            <button className="btn btn-primary btn-block" disabled={busy} onClick={() => void begin()}>
              <Icon name="search" size={16} /> {busy ? 'جارٍ البدء…' : 'ابدأ البحث'}
            </button>
            <p className="rc-hint">
              لا تبدأ المكالمة إلا بعد موافقة الطرف الآخر — ويمكنك الإبلاغ أو الحظر داخل المكالمة.
            </p>
          </section>
        )}
      </div>
    </AppShell>
  );
}
