import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, assetUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Avatar, formatCoins, Icon, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { RoyalLevelBadge } from '../components/profile/RoyalLevelBadge';

interface RoyalLevelInfo {
  level: number;
  nameAr: string;
  titleAr: string | null;
  color: string;
  requiredDiamonds: number;
}

interface RoyalPrivilege {
  key: string;
  nameAr: string;
  kind: string;
  icon: string;
  level: number;
  description: string;
  unlocked: boolean;
}

interface RoyalState {
  enabled: boolean;
  level: number;
  pinned: boolean;
  royalId: string | null;
  current: RoyalLevelInfo | null;
  next: RoyalLevelInfo | null;
  levels: RoyalLevelInfo[];
  levelGifts: {
    id: string;
    name: string;
    coverUrl: string | null;
    design: string | null;
    price: number;
    minRoyalLevel: number;
  }[];
  totals: { recharge: number; consumption: number; total: number };
  progress: number;
  remaining: number;
  privileges: RoyalPrivilege[];
  history: { id: string; level: number; previousLevel: number | null; source: string; createdAt: string }[];
  pendingRequest: { id: string; royalId: string; createdAt: string } | null;
  cycleDays: number;
}

interface HallRow {
  rank: number;
  userId: string;
  level: number;
  royalId: string | null;
  displayName: string;
  avatarUrl: string | null;
  titleAr: string | null;
  color: string | null;
  levelName: string | null;
}

interface PalaceRow {
  userId: string;
  royalId: string | null;
  displayName: string;
  avatarUrl: string | null;
  titleAr: string | null;
  reachedAt: string | null;
}

const SOURCE_LABELS: Record<string, string> = {
  auto: 'ترقية تلقائية',
  monthly_decay: 'انخفاض الدورة الشهرية',
  admin: 'تعديل إداري',
};

const PRIV_ICONS: Record<string, string> = {
  badge: 'star',
  frame: 'frame',
  color: 'sparkle',
  card: 'card',
  background: 'image',
  entry: 'game',
  sound: 'volume',
  bubble: 'chat',
  sticker: 'heart',
  gift: 'gift',
  box: 'package',
  crown: 'star',
  effect: 'sparkle',
  list: 'chart',
  supporters: 'chart',
};

export default function Royal() {
  const navigate = useNavigate();
  const toast = useToast();
  const { refresh } = useAuth();
  const [state, setState] = useState<RoyalState | null>(null);
  const [hall, setHall] = useState<{ top: HallRow[]; palace: PalaceRow[] } | null>(null);
  const [royalIdInput, setRoyalIdInput] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [nextState, nextHall] = await Promise.all([
      api<RoyalState>('/royal'),
      api<{ top: HallRow[]; palace: PalaceRow[] }>('/royal/hall'),
    ]);
    setState(nextState);
    setHall(nextHall);
  }, []);

  useEffect(() => {
    void load().catch((error) => toast.push((error as Error).message, 'error'));
  }, [load, toast]);

  const sendRequest = async () => {
    if (!/^[0-9]{4}$/.test(royalIdInput.trim())) {
      toast.push('أدخل رقماً من 4 أرقام', 'error');
      return;
    }
    setBusy(true);
    try {
      await api('/royal/id-request', {
        method: 'POST',
        body: { royalId: royalIdInput.trim() },
      });
      toast.push('تم إرسال طلب الهوية إلى الادمن العام', 'success');
      setRoyalIdInput('');
      await Promise.all([load(), refresh()]);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!state) {
    return (
      <AppShell title="التميّز الملكي" active="profile">
        <Spinner label="جارٍ التحميل…" />
      </AppShell>
    );
  }

  const color = state.current?.color ?? '#ffd75e';
  const unlocked = state.privileges.filter((item) => item.unlocked);
  const locked = state.privileges.filter((item) => !item.unlocked);

  return (
    <AppShell
      title="التميّز الملكي"
      active="profile"
      right={
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="رجوع">
          <Icon name="arrowRight" size={19} />
        </button>
      }
    >
      <div className="page page-tight royal-page">
        <section className="royal-hero" style={{ ['--royal' as string]: color }}>
          <span className="royal-crown" aria-hidden="true">👑</span>
          <div className="royal-medal-badge">
            <RoyalLevelBadge level={state.level} color={color} size={104} />
            <span className="royal-medal-total">المستوى {state.level} من 50</span>
          </div>
          <h2>{state.current?.nameAr ?? `المستوى ${state.level}`}</h2>
          {state.current?.titleAr ? <span className="royal-title">{state.current.titleAr}</span> : null}
          {state.royalId ? (
            <span className="royal-id">
              <Icon name="card" size={14} /> الهوية الملكية: <b dir="ltr">{state.royalId}</b>
            </span>
          ) : null}
          {state.pinned ? <span className="royal-pinned">مستوى مثبّت إدارياً</span> : null}

          <div className="royal-progress">
            <div className="royal-progress-track">
              <div
                className="royal-progress-fill"
                style={{ width: `${Math.round(state.progress * 100)}%` }}
              />
            </div>
            {state.next ? (
              <span className="tiny">
                المستوى التالي: {state.next.nameAr} • يتبقى {formatCoins(state.remaining)} ماسة
              </span>
            ) : (
              <span className="tiny">وصلت لأعلى مستوى ملكي 🎉</span>
            )}
          </div>
        </section>

        <div className="royal-stats">
          <div className="royal-stat">
            <span className="tiny muted">إجمالي الشحن</span>
            <b>{formatCoins(state.totals.recharge)}</b>
          </div>
          <div className="royal-stat">
            <span className="tiny muted">إجمالي الاستهلاك</span>
            <b>{formatCoins(state.totals.consumption)}</b>
          </div>
          <div className="royal-stat">
            <span className="tiny muted">الإجمالي المؤهل</span>
            <b>{formatCoins(state.totals.total)}</b>
          </div>
        </div>

        {state.level >= 50 ? (
          <section className="card royal-request">
            <div className="section-head">
              <div>
                <h2 style={{ fontSize: 15 }}>هوية الإمبراطور</h2>
                <span className="tiny muted">اختر رقماً من 4 أرقام ويراجعه الادمن العام</span>
              </div>
            </div>
            {state.pendingRequest ? (
              <div className="royal-pending">
                <Icon name="clock" size={16} /> طلبك <b dir="ltr">{state.pendingRequest.royalId}</b> قيد
                المراجعة
              </div>
            ) : (
              <div className="inline" style={{ gap: 8 }}>
                <input
                  className="input"
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="0000"
                  value={royalIdInput}
                  onChange={(event) => setRoyalIdInput(event.target.value.replace(/[^0-9]/g, ''))}
                />
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void sendRequest()}>
                  إرسال الطلب
                </button>
              </div>
            )}
          </section>
        ) : null}

        <section className="stack">
          <div className="section-head">
            <h2>الامتيازات الملكية</h2>
            <span className="tiny muted">
              {unlocked.length} / {state.privileges.length}
            </span>
          </div>
          <div className="royal-priv-grid">
            {[...unlocked, ...locked].map((item) => (
              <div
                key={item.key}
                className={`royal-priv${item.unlocked ? ' unlocked' : ''}`}
                title={item.description}
              >
                <span className="royal-priv-icon">
                  <Icon name={PRIV_ICONS[item.kind] ?? 'star'} size={17} />
                </span>
                <b>{item.nameAr}</b>
                <span className="tiny muted">
                  {item.unlocked ? 'مفتوح' : `يفتح في المستوى ${item.level}`}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="stack">
          <div className="section-head">
            <h2>كل المستويات</h2>
            <span className="tiny muted">
              {state.level} / {state.levels.length}
            </span>
          </div>
          <div className="royal-level-list">
            {state.levels.map((row) => {
              const owned = state.level >= row.level;
              const rowPrivs = state.privileges.filter((item) => item.level === row.level);
              const rowGifts = state.levelGifts.filter((gift) => gift.minRoyalLevel === row.level);
              return (
                <div
                  key={row.level}
                  className={`royal-level-row${owned ? ' is-owned' : ''}${
                    row.level === state.level ? ' is-current' : ''
                  }`}
                  style={{ ['--royal' as string]: row.color }}
                >
                  <RoyalLevelBadge level={row.level} color={row.color} size={46} locked={!owned} />
                  <div className="royal-level-main">
                    <b>{row.nameAr}</b>
                    {row.titleAr && row.titleAr !== row.nameAr ? (
                      <span className="tiny muted">{row.titleAr}</span>
                    ) : null}
                    {rowPrivs.length || rowGifts.length ? (
                      <span className="royal-level-chips">
                        {rowPrivs.map((item) => (
                          <span key={item.key} className="royal-level-chip">
                            <Icon name={PRIV_ICONS[item.kind] ?? 'star'} size={11} /> {item.nameAr}
                          </span>
                        ))}
                        {rowGifts.map((gift) => (
                          <span key={gift.id} className="royal-level-gift">
                            {gift.coverUrl ? (
                              <img src={assetUrl(gift.coverUrl)} alt="" />
                            ) : (
                              <Icon name="gift" size={11} />
                            )}
                            {gift.name}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </div>
                  <div className="royal-level-side">
                    <span className="tiny">{formatCoins(row.requiredDiamonds)} 💎</span>
                    <span className={`royal-level-state${owned ? ' is-owned' : ''}`}>
                      {row.level === state.level ? 'مستواك' : owned ? 'مفتوح' : 'مغلق'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="stack">
          <div className="section-head">
            <h2>لوحة الشرف</h2>
            <span className="tiny muted">أعلى 50</span>
          </div>
          <div className="royal-hall">
            {(hall?.top ?? []).map((row) => (
              <button
                key={row.userId}
                type="button"
                className="royal-hall-row"
                onClick={() => navigate(`/u/${row.userId}`)}
              >
                <span className="royal-hall-rank">{row.rank}</span>
                <Avatar user={{ displayName: row.displayName, avatarUrl: row.avatarUrl }} size={34} />
                <span className="royal-hall-main">
                  <b style={{ color: row.color ?? undefined }}>{row.displayName}</b>
                  <span className="tiny muted">
                    {row.titleAr ?? row.levelName ?? ''} {row.royalId ? `• ID ${row.royalId}` : ''}
                  </span>
                </span>
                <RoyalLevelBadge level={row.level} color={row.color} size={30} />
              </button>
            ))}
            {hall && hall.top.length === 0 ? (
              <span className="tiny muted center">لا يوجد أصحاب مستويات بعد</span>
            ) : null}
          </div>
        </section>

        <section className="stack">
          <div className="section-head">
            <h2>القصر الملكي</h2>
            <span className="tiny muted">أصحاب المستوى 50</span>
          </div>
          {hall && hall.palace.length ? (
            <div className="royal-palace">
              {hall.palace.map((row) => (
                <button
                  key={row.userId}
                  type="button"
                  className="royal-palace-card"
                  onClick={() => navigate(`/u/${row.userId}`)}
                >
                  {row.avatarUrl ? (
                    <img src={assetUrl(row.avatarUrl)} alt="" />
                  ) : (
                    <span className="royal-palace-initial">{row.displayName.slice(0, 1)}</span>
                  )}
                  <RoyalLevelBadge level={50} size={38} />
                  <b>{row.displayName}</b>
                  <span className="tiny muted">{row.titleAr ?? 'الإمبراطور الخالد'}</span>
                  <span className="tiny royal-palace-id" dir="ltr">
                    {row.royalId ?? '—'}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <span className="tiny muted center">القصر بانتظار أول إمبراطور 👑</span>
          )}
        </section>

        <section className="stack">
          <div className="section-head">
            <h2>سجل الترقيات</h2>
            <span className="tiny muted">دورة {state.cycleDays} يوم</span>
          </div>
          <div className="royal-history">
            {state.history.map((row) => (
              <div key={row.id} className="royal-history-row">
                <span className="royal-history-level">{row.level}</span>
                <span className="royal-history-main">
                  <b>{SOURCE_LABELS[row.source] ?? row.source}</b>
                  <span className="tiny muted">
                    {row.previousLevel ? `من المستوى ${row.previousLevel} • ` : ''}
                    {new Date(row.createdAt).toLocaleDateString('ar-IQ')}
                  </span>
                </span>
              </div>
            ))}
            {state.history.length === 0 ? (
              <span className="tiny muted center">لا ترقيات بعد — اشحن واستهلك للترقية</span>
            ) : null}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
