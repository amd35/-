import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, assetUrl } from '../lib/api';
import { useRealtime } from '../lib/realtime';
import { visibleInterval } from '../lib/timers';
import { Icon, Spinner, formatCoins, formatCoinsCompact } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { VipBadge, type VipInfo } from '../components/ProgressionBadges';

/**
 * «التصنيفات والترتيب» — the public rankings of Yalla Phone.
 *
 * Two boards, each with its own luxury design: the supporters' consumption
 * ranking (diamonds actually spent on gifts) and the voice-room ranking
 * (activity, attendance and interaction). Both are computed from the real
 * ledgers by the server, refreshed automatically, and every row opens the
 * player's profile or walks straight into the room.
 */

type Period = 'day' | 'week' | 'month' | 'all';
type RoomSort = 'active' | 'members' | 'interaction';
type View = 'supporters' | 'rooms';

interface SupporterEntry {
  rank: number;
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  level: number;
  vip: VipInfo | null;
  diamonds: number;
  gifts: number;
}

interface RoomEntry {
  rank: number;
  id: string;
  code: string;
  name: string;
  coverUrl: string | null;
  avatarUrl: string | null;
  ownerId: string | null;
  ownerName: string;
  ownerAvatarUrl: string | null;
  members: number;
  present: number;
  micSeats: number;
  level: number;
  xp: number;
  diamonds: number;
  likes: number;
}

const PERIODS: { key: Period; label: string }[] = [
  { key: 'day', label: 'يومي' },
  { key: 'week', label: 'أسبوعي' },
  { key: 'month', label: 'شهري' },
  { key: 'all', label: 'إجمالي' },
];

const ROOM_SORTS: { key: RoomSort; label: string }[] = [
  { key: 'active', label: 'الأكثر نشاطاً' },
  { key: 'members', label: 'الأكثر حضوراً' },
  { key: 'interaction', label: 'الأكثر تفاعلاً' },
];

const MEDALS = ['#ffd75e', '#d9dee8', '#e0a35c'];

function Crown({ size = 22, color = '#ffd75e' }: { size?: number; color?: string }) {
  return (
    <svg viewBox="0 0 24 20" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id={`lb-crown-${color.replace('#', '')}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff6cf" />
          <stop offset="45%" stopColor={color} />
          <stop offset="100%" stopColor="#8a5206" />
        </linearGradient>
      </defs>
      <path
        d="M2 5.5 7 9l5-6 5 6 5-3.5-2 11H4z"
        fill={`url(#lb-crown-${color.replace('#', '')})`}
        stroke="#6b3f05"
        strokeWidth="0.6"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="15.2" r="1.5" fill="#fff6cf" opacity="0.9" />
    </svg>
  );
}

function TrophyArt() {
  return (
    <svg viewBox="0 0 180 130" className="lb-hero-art" aria-hidden="true">
      <defs>
        <linearGradient id="lb-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff3c2" />
          <stop offset="40%" stopColor="#ffd24a" />
          <stop offset="100%" stopColor="#9a6208" />
        </linearGradient>
        <radialGradient id="lb-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffd75e" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#ffd75e" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="90" cy="66" rx="78" ry="58" fill="url(#lb-glow)" />
      <g fill="url(#lb-gold)" stroke="#7a4d0a" strokeWidth="0.8">
        <path d="M62 18h56v18c0 17-12 30-28 30s-28-13-28-30z" />
        <path d="M62 22h-14a14 14 0 0 0 14 14z" />
        <path d="M118 22h14a14 14 0 0 1-14 14z" />
        <rect x="85" y="64" width="10" height="16" rx="2" />
        <path d="M70 82h40l-5 12H75z" />
        <rect x="64" y="94" width="52" height="9" rx="3" />
      </g>
      <path d="M90 28l3.4 7.2 7.9 1-5.8 5.5 1.4 7.8L90 45.8l-6.9 3.7 1.4-7.8-5.8-5.5 7.9-1z" fill="#fff6cf" opacity="0.95" />
      <g fill="#ffd75e" opacity="0.85">
        <path d="M24 30l2 4 4 2-4 2-2 4-2-4-4-2 4-2z" />
        <path d="M156 34l1.6 3.2 3.2 1.6-3.2 1.6L156 44l-1.6-3.2-3.2-1.6 3.2-1.6z" />
        <path d="M148 96l1.3 2.6 2.6 1.3-2.6 1.3-1.3 2.6-1.3-2.6-2.6-1.3 2.6-1.3z" />
      </g>
    </svg>
  );
}

function MicArt() {
  return (
    <svg viewBox="0 0 200 120" className="lb-hero-art" aria-hidden="true">
      <defs>
        <linearGradient id="lb-mic-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff3c2" />
          <stop offset="45%" stopColor="#ffd24a" />
          <stop offset="100%" stopColor="#9a6208" />
        </linearGradient>
        <radialGradient id="lb-mic-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#c084fc" stopOpacity="0.6" />
          <stop offset="100%" stopColor="#c084fc" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="100" cy="60" rx="92" ry="54" fill="url(#lb-mic-glow)" />
      <g fill="url(#lb-mic-gold)" stroke="#7a4d0a" strokeWidth="0.8">
        <rect x="88" y="18" width="24" height="42" rx="12" />
        <path d="M76 50a24 24 0 0 0 48 0" fill="none" strokeWidth="4" />
        <rect x="96" y="76" width="8" height="14" rx="2" />
        <rect x="80" y="90" width="40" height="8" rx="3" />
      </g>
      <g fill="url(#lb-mic-gold)" stroke="#7a4d0a" strokeWidth="0.7">
        <path d="M44 46h16v34H44a6 6 0 0 1-6-6V52a6 6 0 0 1 6-6z" />
        <path d="M140 46h16a6 6 0 0 1 6 6v22a6 6 0 0 1-6 6h-16z" />
      </g>
      <g fill="#ffd75e" opacity="0.9">
        <path d="M100 2l2.4 5 5 2.4-5 2.4-2.4 5-2.4-5-5-2.4 5-2.4z" />
      </g>
    </svg>
  );
}

function Avatar({
  url,
  name,
  ring,
  size = 48,
}: {
  url: string | null;
  name: string;
  ring?: string;
  size?: number;
}) {
  return (
    <span
      className="lb-avatar"
      style={{
        width: size,
        height: size,
        boxShadow: ring ? `0 0 0 2px ${ring}, 0 0 14px ${ring}66` : undefined,
      }}
    >
      {url ? (
        <img src={assetUrl(url)} alt={name} loading="lazy" />
      ) : (
        <span className="lb-avatar-fallback">{(name || '؟').slice(0, 1)}</span>
      )}
    </span>
  );
}

export default function Leaderboards() {
  const navigate = useNavigate();
  const { onCoalesced } = useRealtime();
  const [view, setView] = useState<View>('supporters');
  const [period, setPeriod] = useState<Period>('all');
  const [sort, setSort] = useState<RoomSort>('active');
  const [supporters, setSupporters] = useState<SupporterEntry[]>([]);
  const [supportersTotal, setSupportersTotal] = useState(0);
  const [rooms, setRooms] = useState<RoomEntry[]>([]);
  const [roomsTotal, setRoomsTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      if (view === 'supporters') {
        const response = await api<{ supporters: SupporterEntry[]; totalDiamonds: number }>(
          `/leaderboards/supporters?period=${period}`
        );
        if (request !== requestRef.current) return;
        setSupporters(response.supporters);
        setSupportersTotal(response.totalDiamonds);
      } else {
        const response = await api<{ rooms: RoomEntry[]; totalMembers: number }>(
          `/leaderboards/rooms?period=${period}&sort=${sort}`
        );
        if (request !== requestRef.current) return;
        setRooms(response.rooms);
        setRoomsTotal(response.totalMembers);
      }
      setError(null);
    } catch (err) {
      if (request === requestRef.current) setError((err as Error).message);
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [period, sort, view]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  // The board keeps itself current: a light poll plus an immediate refresh when
  // the room presence changes or the tab becomes visible again.
  useEffect(() => {
    // Polls only while the board is on screen, and presence bursts refresh once.
    const stopPolling = visibleInterval(() => void load(), 25_000);
    const off = onCoalesced(
      'presence',
      () => {
        if (view === 'rooms') void load();
      },
      2500
    );
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopPolling();
      off();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load, onCoalesced, view]);

  const podium = useMemo(() => {
    const list = view === 'supporters' ? supporters : rooms;
    return list.slice(0, 3);
  }, [rooms, supporters, view]);

  const list = view === 'supporters' ? supporters : rooms;
  const rest = list.slice(3);

  return (
    <AppShell title="التصنيفات والترتيب" subtitle="يلا فون .. عالم من المتعة والصداقات" active="home">
      <div className="page lb-page">
        <div className="lb-switch" role="tablist" aria-label="نوع الترتيب">
          <button
            type="button"
            className={view === 'supporters' ? 'active' : ''}
            onClick={() => setView('supporters')}
            role="tab"
            aria-selected={view === 'supporters'}
          >
            <span className="lb-switch-icon">
              <Crown size={15} />
            </span>
            ترتيب الداعمين
          </button>
          <button
            type="button"
            className={view === 'rooms' ? 'active' : ''}
            onClick={() => setView('rooms')}
            role="tab"
            aria-selected={view === 'rooms'}
          >
            <span className="lb-switch-icon">
              <Icon name="mic" size={14} />
            </span>
            ترتيب الغرف
          </button>
        </div>

        <section className="lb-hero">
          {view === 'supporters' ? <TrophyArt /> : <MicArt />}
          <div className="lb-hero-text">
            <h2>{view === 'supporters' ? 'ترتيب الداعمين' : 'ترتيب الغرف'}</h2>
            <p>
              {view === 'supporters'
                ? 'أكثر الداعمين استهلاكاً للماس من إرسال الهدايا'
                : sort === 'members'
                  ? 'الغرف الأكثر حضوراً وأعضاءً في يلا فون'
                  : sort === 'interaction'
                    ? 'الغرف الأكثر تفاعلاً وهدايا'
                    : 'الغرف الأكثر نشاطاً وحضوراً'}
            </p>
          </div>
        </section>

        {view === 'rooms' ? (
          <div className="lb-tabs lb-tabs-sort">
            {ROOM_SORTS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={sort === item.key ? 'active' : ''}
                onClick={() => setSort(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
        ) : null}

        <div className="lb-tabs">
          {PERIODS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={period === item.key ? 'active' : ''}
              onClick={() => setPeriod(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {loading && !list.length ? (
          <Spinner label="جارٍ تحميل الترتيب" />
        ) : error ? (
          <div className="lb-empty">
            <Icon name="alert" size={22} />
            <span>{error}</span>
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => void load()}>
              إعادة المحاولة
            </button>
          </div>
        ) : !list.length ? (
          <div className="lb-empty">
            <Icon name="sparkle" size={22} />
            <span>
              {view === 'supporters'
                ? 'لا يوجد استهلاك مسجّل في هذه الفترة بعد — أول هدية ماسية تفتح الترتيب'
                : 'لا توجد غرف منشورة بعد'}
            </span>
          </div>
        ) : (
          <>
            <div className={`lb-podium lb-podium-${view}`}>
              {[1, 0, 2].map((index) => {
                const entry = podium[index];
                if (!entry) return <div key={index} className="lb-podium-slot empty" />;
                const place = index + 1;
                const color = MEDALS[index];
                const isSupporter = view === 'supporters';
                const supporter = entry as SupporterEntry;
                const room = entry as RoomEntry;
                return (
                  <button
                    key={entry.rank}
                    type="button"
                    className={`lb-podium-slot place-${place}`}
                    onClick={() =>
                      navigate(isSupporter ? `/u/${supporter.id}` : `/rooms/${room.id}`)
                    }
                    style={{ '--medal': color } as CSSProperties}
                  >
                    {place === 1 ? (
                      <span className="lb-podium-crown">
                        <Crown size={30} />
                      </span>
                    ) : null}
                    <span className="lb-podium-rank">{place}</span>
                    <Avatar
                      url={isSupporter ? supporter.avatarUrl : room.avatarUrl || room.coverUrl}
                      name={isSupporter ? supporter.displayName : room.name}
                      ring={color}
                      size={place === 1 ? 66 : 54}
                    />
                    {place === 1 ? (
                      <span className="lb-podium-badge">
                        {isSupporter ? 'ملك الداعمين' : 'ملك الغرف'}
                      </span>
                    ) : null}
                    <span className="lb-podium-name">
                      {isSupporter ? supporter.displayName : room.name}
                    </span>
                    {isSupporter ? (
                      <>
                        {supporter.vip ? <VipBadge vip={supporter.vip} size={15} /> : null}
                        <span className="lb-podium-value">
                          {formatCoins(supporter.diamonds)} <small>ماسة</small>
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="lb-podium-value">
                          {sort === 'members'
                            ? `${formatCoins(room.members)} عضو`
                            : sort === 'interaction'
                              ? `${formatCoinsCompact(room.diamonds)} ماسة`
                              : `${formatCoins(room.members)} عضو`}
                        </span>
                        <span className="lb-podium-sub">
                          <Icon name="users" size={11} /> {room.present} الآن
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="lb-list">
              {rest.map((entry) => {
                const isSupporter = view === 'supporters';
                const supporter = entry as SupporterEntry;
                const room = entry as RoomEntry;
                return (
                  <button
                    key={entry.rank}
                    type="button"
                    className="lb-row"
                    onClick={() =>
                      navigate(isSupporter ? `/u/${supporter.id}` : `/rooms/${room.id}`)
                    }
                  >
                    <span className={`lb-rank${entry.rank <= 10 ? ' top' : ''}`}>{entry.rank}</span>
                    <Avatar
                      url={isSupporter ? supporter.avatarUrl : room.avatarUrl || room.coverUrl}
                      name={isSupporter ? supporter.displayName : room.name}
                      size={44}
                    />
                    <span className="lb-row-main">
                      <span className="lb-row-name">
                        {isSupporter ? supporter.displayName : room.name}
                        {isSupporter && supporter.vip ? <VipBadge vip={supporter.vip} size={14} /> : null}
                      </span>
                      <span className="lb-row-sub">
                        {isSupporter ? (
                          <>
                            <Icon name="gift" size={11} /> {supporter.gifts} هدية
                          </>
                        ) : (
                          <>
                            <Icon name="users" size={11} /> {room.members} عضو
                            {room.code ? <> • ID {room.code}</> : null}
                            {room.ownerName ? <> • {room.ownerName}</> : null}
                          </>
                        )}
                      </span>
                    </span>
                    <span className="lb-row-value">
                      {isSupporter ? (
                        <>
                          <b>{formatCoinsCompact(supporter.diamonds)}</b>
                          <small>ماسة</small>
                        </>
                      ) : sort === 'members' ? (
                        <>
                          <b>{formatCoinsCompact(room.members)}</b>
                          <small>عضو</small>
                        </>
                      ) : sort === 'interaction' ? (
                        <>
                          <b>{formatCoinsCompact(room.diamonds)}</b>
                          <small>ماسة</small>
                        </>
                      ) : (
                        <>
                          <b>{formatCoinsCompact(room.xp)}</b>
                          <small>نشاط</small>
                        </>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="lb-total">
              <span className="lb-total-icon">
                {view === 'supporters' ? <Icon name="gift" size={18} /> : <Icon name="users" size={18} />}
              </span>
              <div>
                <span className="tiny muted">
                  {view === 'supporters' ? 'مجموع استهلاك الداعمين' : 'مجموع أعضاء الغرف'}
                </span>
                <b>
                  {formatCoins(view === 'supporters' ? supportersTotal : roomsTotal)}{' '}
                  <small>{view === 'supporters' ? 'ماسة' : 'عضو'}</small>
                </b>
              </div>
              <span className="lb-total-glow" aria-hidden="true" />
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
