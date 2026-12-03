import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import CompanionAvatar from '../components/ai/CompanionAvatar';
import {
  companionInbox,
  companionStatus,
  setCompanionSubscription,
  type CompanionInboxItem,
  type CompanionStatus,
} from '../lib/aiCompanions';
import { Icon, useDebounced, useToast } from '../lib/ui';
import { useRealtime } from '../lib/realtime';
import {
  aiCallHistory,
  favoritePersonas,
  listPersonas,
  randomPersona,
  toggleFavorite,
  type AiCallRecord,
  type AiPersona,
} from '../lib/aiPersonas';
import '../ai-girls.css';

const PAGE = 60;

type Tab = 'chats' | 'library' | 'favorites' | 'history';

function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

export default function AiGirls() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const [gender, setGender] = useState<'female' | 'male'>('female');
  const [tab, setTab] = useState<Tab>(searchParams.get('tab') === 'chats' ? 'chats' : 'library');
  const [inbox, setInbox] = useState<CompanionInboxItem[]>([]);
  const [status, setStatus] = useState<CompanionStatus | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  const realtime = useRealtime();
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query);
  const [personas, setPersonas] = useState<AiPersona[]>([]);
  const [total, setTotal] = useState(0);
  const [calls, setCalls] = useState<AiCallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadLibrary = useCallback(
    async (offset = 0) => {
      const response = await listPersonas({
        gender,
        q: debouncedQuery,
        limit: PAGE,
        offset,
      });
      setTotal(response.total);
      setPersonas((current) =>
        offset === 0 ? response.personas : [...current, ...response.personas.filter((p) => !current.some((c) => c.id === p.id))]
      );
    },
    [gender, debouncedQuery]
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const run = async () => {
      try {
        if (tab === 'chats') {
          const response = await companionInbox();
          if (!cancelled) setInbox(response.conversations);
        }
        if (tab === 'library') await loadLibrary(0);
        if (tab === 'favorites') {
          const response = await favoritePersonas();
          if (!cancelled) {
            setPersonas(response.personas);
            setTotal(response.personas.length);
          }
        }
        if (tab === 'history') {
          const response = await aiCallHistory();
          if (!cancelled) setCalls(response.calls);
        }
      } catch (error) {
        if (!cancelled) toast.push((error as Error).message, 'error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [tab, loadLibrary, toast]);

  useEffect(() => {
    companionStatus()
      .then(setStatus)
      .catch(() => undefined);
  }, []);

  // A new automatic message refreshes the inbox badge while the list is open.
  useEffect(() => {
    if (tab !== 'chats') return undefined;
    return realtime.onCoalesced(
      'ai:message',
      () => {
        companionInbox()
          .then((response) => setInbox(response.conversations))
          .catch(() => undefined);
      },
      800
    );
  }, [tab, realtime]);

  const toggleAutoMessages = async () => {
    if (!status || autoBusy) return;
    setAutoBusy(true);
    try {
      const response = await setCompanionSubscription(!status.subscription.enabled);
      setStatus({ ...status, subscription: { enabled: response.enabled } });
      toast.push(
        response.enabled ? 'فعّلت رسائل الشخصيات التلقائية' : 'أوقفت رسائل الشخصيات',
        'success'
      );
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setAutoBusy(false);
    }
  };

  const callRandom = async (kind: 'video' | 'voice') => {
    setBusy(true);
    try {
      const response = await randomPersona(gender);
      navigate(`/ai-call/${response.persona.id}?kind=${kind}`);
    } catch (error) {
      toast.push(
        gender === 'male'
          ? 'لا توجد شخصيات ذكور متاحة حالياً — يمكن للإدارة إضافتها من لوحة التحكم'
          : (error as Error).message,
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      await loadLibrary(personas.length);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoadingMore(false);
    }
  };

  const onFavorite = async (persona: AiPersona) => {
    try {
      const response = await toggleFavorite(persona.id);
      setPersonas((current) =>
        tab === 'favorites' && !response.favorite
          ? current.filter((item) => item.id !== persona.id)
          : current.map((item) => (item.id === persona.id ? { ...item, isFavorite: response.favorite } : item))
      );
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const visible = useMemo(() => (tab === 'history' ? [] : personas), [tab, personas]);

  return (
    <AppShell
      title="شخصيات يلا فون"
      subtitle="2500 شخصية افتراضية للمحادثة والمكالمات"
      active="calls"
      right={
        <button className="icon-btn plain" onClick={() => navigate('/')} aria-label="home">
          <Icon name="heart" size={18} />
        </button>
      }
    >
      <div className="page ai-page">
        <div className="ai-notice">
          <Icon name="alert" size={16} />
          <span>
            كل الشخصيات هنا افتراضية ومولّدة بالذكاء الاصطناعي وليست نساءً حقيقيات. الصور تُرفع بترخيص من
            أصحابها، وما زالت الصورة مؤقتة تظهر بعلامة واضحة.
          </span>
        </div>

        {status ? (
          <div className="ac-auto-card">
            <div className="ac-auto-copy">
              <b>رسائل الشخصيات التلقائية</b>
              <span className="tiny muted">
                حتى {status.settings.messagesPerHour} رسائل بالساعة من شخصيات مختلفة، بأوقات متفرقة — تصل حتى
                لو كان التطبيق مغلقاً.
              </span>
              {!status.eligible ? (
                <span className="tiny ac-warn">هذه الميزة مخصّصة لحسابات الذكور حالياً.</span>
              ) : null}
            </div>
            <button
              type="button"
              className={`ac-switch ${status.subscription.enabled ? 'on' : ''}`}
              disabled={autoBusy || !status.settings.enabled || !status.settings.autoMessagesEnabled}
              onClick={() => void toggleAutoMessages()}
              aria-pressed={status.subscription.enabled}
              aria-label="تشغيل أو إيقاف الرسائل التلقائية"
            >
              <span />
            </button>
          </div>
        ) : null}

        <div className="ai-gender" role="radiogroup" aria-label="اختيار الجنس">
          <button
            type="button"
            className={gender === 'female' ? 'active' : ''}
            onClick={() => setGender('female')}
          >
            <span>♀️</span> أنثى
          </button>
          <button type="button" className={gender === 'male' ? 'active' : ''} onClick={() => setGender('male')}>
            <span>♂️</span> ذكر
          </button>
        </div>

        <div className="ai-hero">
          <div className="ai-hero-copy">
            <b>اتصال فيديو مع شخصية {gender === 'female' ? 'أنثوية' : 'ذكورية'}</b>
            <span className="tiny">يتم اختيار شخصية متاحة تلقائياً والحديث معها صوتياً</span>
          </div>
          <div className="ai-hero-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void callRandom('video')}
            >
              <Icon name="video" size={16} /> فيديو
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void callRandom('voice')}>
              <Icon name="phone" size={16} /> صوتي
            </button>
          </div>
        </div>

        <div className="ai-tabs">
          <button type="button" className={tab === 'chats' ? 'active' : ''} onClick={() => setTab('chats')}>
            المحادثات
          </button>
          <button type="button" className={tab === 'library' ? 'active' : ''} onClick={() => setTab('library')}>
            الشخصيات
          </button>
          <button
            type="button"
            className={tab === 'favorites' ? 'active' : ''}
            onClick={() => setTab('favorites')}
          >
            المفضلة
          </button>
          <button type="button" className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>
            سجل المكالمات
          </button>
        </div>

        {tab === 'library' ? (
          <div className="search">
            <Icon name="search" size={18} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث باسم أو لهجة" />
          </div>
        ) : null}

        {loading ? (
          <div className="ai-grid">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="skeleton" style={{ height: 210 }} />
            ))}
          </div>
        ) : tab === 'chats' ? (
          inbox.length ? (
            <div className="ac-inbox">
              {inbox.map((item) => (
                <button
                  key={item.personaId}
                  type="button"
                  className="ac-inbox-row"
                  onClick={() => navigate(`/ai-chat/${item.personaId}`)}
                >
                  <CompanionAvatar name={item.name} avatarUrl={item.avatarUrl} size={52} />
                  <span className="ac-inbox-main">
                    <span className="ac-inbox-top">
                      <b>{item.name}</b>
                      {item.unread > 0 ? <span className="ac-badge">{item.unread}</span> : null}
                    </span>
                    <span className="tiny muted ac-inbox-last">
                      {item.lastMessage?.body || 'ابدأ المحادثة'}
                    </span>
                    <span className="ac-inbox-tags">
                      <span className="ac-virtual">شخصية افتراضية</span>
                      {item.photoStatus === 'pending' ? <span className="ac-temp">صورة مؤقتة</span> : null}
                      {item.blocked ? <span className="ac-temp">محظورة</span> : null}
                    </span>
                  </span>
                  <Icon name="arrowLeft" size={16} />
                </button>
              ))}
            </div>
          ) : (
            <div className="card center muted">
              لا توجد محادثات بعد — افتح أي شخصية واضغط «تحدث» لتبدأ.
            </div>
          )
        ) : tab === 'history' ? (
          calls.length ? (
            <div className="ai-history">
              {calls.map((call) => (
                <button
                  key={call.id}
                  type="button"
                  className="ai-history-row"
                  onClick={() => navigate(`/ai-call/${call.persona.id}?kind=${call.kind}`)}
                >
                  <CompanionAvatar name={call.persona.name} avatarUrl={null} size={46} />
                  <span className="ai-history-main">
                    <b>{call.persona.name}</b>
                    <span className="tiny muted">
                      {new Intl.DateTimeFormat('ar-IQ', { dateStyle: 'short', timeStyle: 'short' }).format(
                        new Date(call.startedAt)
                      )}{' '}
                      • {duration(call.seconds)} • {call.turns} رسالة
                    </span>
                  </span>
                  <Icon name={call.kind === 'video' ? 'video' : 'phone'} size={16} />
                </button>
              ))}
            </div>
          ) : (
            <div className="card center muted">لا يوجد سجل مكالمات بعد</div>
          )
        ) : visible.length === 0 ? (
          <div className="card center muted">
            {tab === 'favorites'
              ? 'لا توجد شخصيات في المفضلة — اضغط النجمة على أي شخصية'
              : 'لا توجد شخصيات مطابقة'}
          </div>
        ) : (
          <>
            <div className="ai-grid">
              {visible.map((persona) => (
                <div key={persona.id} className="ai-card">
                  <button
                    type="button"
                    className="ai-card-portrait"
                    onClick={() => navigate(`/ai-call/${persona.id}?kind=video`)}
                    aria-label={`اتصال مع ${persona.name}`}
                  >
                    <CompanionAvatar
                      name={persona.name}
                      avatarUrl={persona.avatarUrl}
                      size={148}
                      className="ac-card-photo"
                    />
                    <span className="ai-card-live">
                      <span className="dot" /> AI
                    </span>
                  </button>
                  <div className="ai-card-body">
                    <div className="ai-card-name">
                      <b>{persona.name}</b>
                      <button
                        type="button"
                        className={`ai-star ${persona.isFavorite ? 'on' : ''}`}
                        onClick={() => void onFavorite(persona)}
                        aria-label="المفضلة"
                      >
                        <Icon name="star" size={14} />
                      </button>
                    </div>
                    <span className="tiny muted">
                      {persona.age} سنة • {persona.dialect}
                    </span>
                    <span className="ai-card-tag">{persona.personality}</span>
                    {persona.photoStatus === 'pending' ? (
                      <span className="ac-temp">صورة مؤقتة</span>
                    ) : null}
                  </div>
                  <div className="ai-card-actions">
                    <button
                      type="button"
                      className="ai-call-btn chat"
                      onClick={() => navigate(`/ai-chat/${persona.id}`)}
                      aria-label={`تحدث مع ${persona.name}`}
                    >
                      <Icon name="chat" size={15} />
                    </button>
                    <button
                      type="button"
                      className="ai-call-btn video"
                      onClick={() => navigate(`/ai-call/${persona.id}?kind=video`)}
                    >
                      <Icon name="video" size={15} />
                    </button>
                    <button
                      type="button"
                      className="ai-call-btn"
                      onClick={() => navigate(`/ai-call/${persona.id}?kind=voice`)}
                    >
                      <Icon name="phone" size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {tab === 'library' && personas.length < total ? (
              <button
                type="button"
                className="btn btn-ghost btn-block"
                disabled={loadingMore}
                onClick={() => void loadMore()}
              >
                {loadingMore ? '...' : `عرض المزيد (${personas.length} من ${total})`}
              </button>
            ) : null}
          </>
        )}
      </div>
    </AppShell>
  );
}
