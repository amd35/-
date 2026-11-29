import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, assetUrl } from '../lib/api';
import { AppShell } from '../components/AppShell';
import { Avatar, formatCoins, Icon, Spinner } from '../lib/ui';
import '../rankings.css';

type Period = 'daily' | 'weekly' | 'monthly' | 'total';
type RoomSort = 'activity' | 'members' | 'gifts';

interface VipInfo {
  tier: number;
  nameAr: string;
  color: string;
  badgeImageUrl: string | null;
}

interface Supporter {
  rank: number;
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  diamonds: number;
  vip: VipInfo | null;
  isMe: boolean;
}

interface SupportersResponse {
  period: Period;
  items: Supporter[];
  supporters: number;
  totalDiamonds: number;
  me: { rank: number; diamonds: number } | null;
}

interface RoomItem {
  rank: number;
  id: string;
  name: string;
  code: string;
  coverUrl: string | null;
  avatarUrl: string | null;
  ownerId: string | null;
  ownerName: string | null;
  level: number;
  members: number;
  present: number;
  activityXp: number;
  giftDiamonds: number;
}

interface RoomsResponse {
  period: Period;
  sort: RoomSort;
  items: RoomItem[];
  rooms: number;
  totalMembers: number;
  totalGiftDiamonds: number;
}

const PERIODS: { key: Period; label: string; icon: string }[] = [
  { key: 'daily', label: 'يومي', icon: 'clock' },
  { key: 'weekly', label: 'أسبوعي', icon: 'chart' },
  { key: 'monthly', label: 'شهري', icon: 'star' },
  { key: 'total', label: 'الإجمالي', icon: 'sparkle' },
];

const ROOM_SORTS: { key: RoomSort; label: string; icon: string }[] = [
  { key: 'activity', label: 'الأكثر نشاطاً', icon: 'sparkle' },
  { key: 'members', label: 'عدد الأعضاء', icon: 'users' },
  { key: 'gifts', label: 'التفاعل والهدايا', icon: 'gift' },
];

function Crown({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="rank-crown"
    >
      <path
        d="M3 18h18l-1.4-9.2-4.6 3.4L12 5.5 9 12.2 4.4 8.8z"
        fill="url(#rankCrownGold)"
        stroke="#fff3bd"
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      <defs>
        <linearGradient id="rankCrownGold" x1="4" y1="6" x2="20" y2="18" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fff6cc" />
          <stop offset="0.55" stopColor="#ffd75e" />
          <stop offset="1" stopColor="#b7791f" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function VipPill({ vip }: { vip: VipInfo | null }) {
  if (!vip) return null;
  return (
    <span className="rank-vip" style={{ color: vip.color, borderColor: vip.color }}>
      VIP {vip.tier}
    </span>
  );
}

function PodiumCard({
  user,
  place,
  onOpen,
}: {
  user: Supporter;
  place: 1 | 2 | 3;
  onOpen: () => void;
}) {
  return (
    <button type="button" className={`podium-card place-${place}`} onClick={onOpen}>
      <span className="podium-glow" aria-hidden="true" />
      {place === 1 ? (
        <span className="podium-crown">
          <Crown size={30} />
        </span>
      ) : null}
      <span className="podium-avatar">
        <Avatar user={{ displayName: user.displayName, avatarUrl: user.avatarUrl }} size={place === 1 ? 66 : 54} />
        <span className="podium-medal">{place}</span>
      </span>
      <span className="podium-name">{user.displayName}</span>
      <VipPill vip={user.vip} />
      <span className="podium-diamonds">
        <i className="rank-diamond" aria-hidden="true" />
        {formatCoins(user.diamonds)}
      </span>
      <span className="podium-base">
        <b>{place}</b>
      </span>
    </button>
  );
}

function SupporterRow({ user, onOpen }: { user: Supporter; onOpen: () => void }) {
  return (
    <button type="button" className={`rank-row ${user.isMe ? 'is-me' : ''}`} onClick={onOpen}>
      <span className="rank-number">{user.rank}</span>
      <Avatar user={{ displayName: user.displayName, avatarUrl: user.avatarUrl }} size={40} />
      <span className="rank-who">
        <span className="rank-name">
          {user.displayName}
          <VipPill vip={user.vip} />
        </span>
        <span className="rank-sub">رقم الحساب {user.username}</span>
      </span>
      <span className="rank-value">
        <i className="rank-diamond" aria-hidden="true" />
        <b dir="ltr">{formatCoins(user.diamonds)}</b>
        <small>ماسة</small>
      </span>
    </button>
  );
}

function RoomRow({ room, sort, onOpen }: { room: RoomItem; sort: RoomSort; onOpen: () => void }) {
  const art = assetUrl(room.avatarUrl || room.coverUrl);
  const metric =
    sort === 'members'
      ? { value: formatCoins(room.members), unit: 'عضو' }
      : sort === 'gifts'
        ? { value: formatCoins(room.giftDiamonds), unit: 'ماسة' }
        : { value: formatCoins(room.activityXp), unit: 'نشاط' };
  return (
    <button type="button" className="rank-row room-row" onClick={onOpen}>
      <span className="rank-number">{room.rank}</span>
      <span className="room-thumb">
        {art ? <img src={art} alt="" /> : <Icon name="mic" size={20} />}
      </span>
      <span className="rank-who">
        <span className="rank-name">
          {room.name}
          <span className="room-code">#{room.code}</span>
        </span>
        <span className="rank-sub">
          المالك: {room.ownerName || 'إدارة يلا فون'} · LV {room.level} · الموجودون {formatCoins(room.present)}
        </span>
      </span>
      <span className="rank-value">
        <b dir="ltr">{metric.value}</b>
        <small>{metric.unit}</small>
      </span>
    </button>
  );
}

export default function Rankings() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'supporters' | 'rooms'>('supporters');
  const [period, setPeriod] = useState<Period>('total');
  const [roomSort, setRoomSort] = useState<RoomSort>('activity');
  const [supporters, setSupporters] = useState<SupportersResponse | null>(null);
  const [rooms, setRooms] = useState<RoomsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  // Only the newest request may write state: a slow response for a period the
  // member already switched away from must never overwrite the current board.
  const requestId = useRef(0);

  const load = useCallback(
    async (quiet = false) => {
      const id = ++requestId.current;
      if (!quiet) setLoading(true);
      setRefreshing(quiet);
      try {
        if (tab === 'supporters') {
          const data = await api<SupportersResponse>(`/rankings/supporters?period=${period}`);
          if (id !== requestId.current) return;
          setSupporters(data);
        } else {
          const data = await api<RoomsResponse>(`/rankings/rooms?period=${period}&sort=${roomSort}`);
          if (id !== requestId.current) return;
          setRooms(data);
        }
        if (id === requestId.current) setError('');
      } catch (err) {
        if (id === requestId.current) setError((err as Error).message);
      } finally {
        if (id === requestId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [tab, period, roomSort]
  );

  useEffect(() => {
    setSupporters(null);
    setRooms(null);
    load();
    // «تحديث الترتيب تلقائياً»: the board is recomputed from the ledger on every
    // request, so a light poll keeps the open page in step with new gifts.
    const timer = window.setInterval(() => load(true), 30_000);
    return () => {
      requestId.current += 1;
      window.clearInterval(timer);
    };
  }, [load]);

  const podium = supporters ? supporters.items.slice(0, 3) : [];
  const rest = supporters ? supporters.items.slice(3) : [];
  const ordered = [podium[1], podium[0], podium[2]].filter(Boolean) as Supporter[];

  return (
    <AppShell
      title="التصنيفات والترتيب"
      subtitle="Yalla Phone"
      active=""
      right={
        <button
          type="button"
          className={`icon-btn rank-refresh ${refreshing ? 'spinning' : ''}`}
          onClick={() => load(true)}
          aria-label="تحديث الترتيب"
        >
          <Icon name="refresh" size={18} />
        </button>
      }
    >
      <div className="page rank-page">
        <section className="rank-hero">
          <span className="rank-hero-halo" aria-hidden="true" />
          <span className="rank-hero-mark">
            <Crown size={26} />
          </span>
          <h1>التصنيفات والترتيب</h1>
          <p>أرقام حقيقية من قاعدة البيانات — أفضل الداعمين والغرف الصوتية</p>
          <div className="rank-hero-sparks" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
        </section>

        <div className="rank-tabs">
          <button
            type="button"
            className={`rank-tab ${tab === 'supporters' ? 'active' : ''}`}
            onClick={() => setTab('supporters')}
          >
            <Icon name="star" size={16} />
            ترتيب الداعمين
          </button>
          <button
            type="button"
            className={`rank-tab ${tab === 'rooms' ? 'active' : ''}`}
            onClick={() => setTab('rooms')}
          >
            <Icon name="mic" size={16} />
            ترتيب الغرف
          </button>
        </div>

        <div className="rank-filters">
          {PERIODS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`rank-chip ${period === item.key ? 'active' : ''}`}
              onClick={() => setPeriod(item.key)}
            >
              <Icon name={item.icon} size={13} />
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'rooms' ? (
          <div className="rank-filters rank-filters-rooms">
            {ROOM_SORTS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`rank-chip ${roomSort === item.key ? 'active' : ''}`}
                onClick={() => setRoomSort(item.key)}
              >
                <Icon name={item.icon} size={13} />
                {item.label}
              </button>
            ))}
          </div>
        ) : null}

        {loading ? (
          <Spinner />
        ) : error ? (
          <div className="card center">
            <p className="muted">{error}</p>
            <button type="button" className="btn" onClick={() => load()}>
              إعادة المحاولة
            </button>
          </div>
        ) : tab === 'supporters' ? (
          !supporters || supporters.items.length === 0 ? (
            <div className="rank-empty">
              <span className="rank-empty-mark">
                <Icon name="gift" size={26} />
              </span>
              <b>لا يوجد داعمون في هذه الفترة بعد</b>
              <span>أرسل هدية داخل غرفة صوتية لتظهر في الترتيب</span>
            </div>
          ) : (
            <>
              <section className="rank-podium">
                {ordered.map((user) => (
                  <PodiumCard
                    key={user.id}
                    user={user}
                    place={user.rank as 1 | 2 | 3}
                    onOpen={() => navigate(`/u/${user.id}`)}
                  />
                ))}
              </section>

              {rest.length > 0 ? (
                <section className="rank-list">
                  <div className="rank-list-head">
                    <span>
                      <Icon name="chart" size={16} />
                      أفضل {Math.min(100, supporters.items.length)} داعماً
                    </span>
                    <span className="tiny muted">تحديث تلقائي</span>
                  </div>
                  {rest.map((user) => (
                    <SupporterRow key={user.id} user={user} onOpen={() => navigate(`/u/${user.id}`)} />
                  ))}
                </section>
              ) : null}

              <footer className="rank-footer">
                <div className="rank-footer-total">
                  <Icon name="star" size={15} />
                  <span>مجموع استهلاك الداعمين</span>
                  <b dir="ltr">{formatCoins(supporters.totalDiamonds)}</b>
                  <i className="rank-diamond" aria-hidden="true" />
                </div>
                {supporters.me ? (
                  <p className="rank-footer-mine">
                    ترتيبك {supporters.me.rank} · استهلاكك {formatCoins(supporters.me.diamonds)} ماسة
                  </p>
                ) : (
                  <p className="rank-footer-mine">أرسل هدية داخل غرفة صوتية لتدخل الترتيب</p>
                )}
                <span className="rank-footer-brand">يلا فون .. عالم من المتعة والصداقات 💜</span>
              </footer>
            </>
          )
        ) : !rooms || rooms.items.length === 0 ? (
          <div className="rank-empty">
            <span className="rank-empty-mark">
              <Icon name="mic" size={26} />
            </span>
            <b>لا توجد غرف في هذه الفترة بعد</b>
            <span>نشاط الغرف يُحتسب من الدردشة والمايك والهدايا الحقيقية</span>
          </div>
        ) : (
          <>
            <section className="rank-list">
              <div className="rank-list-head">
                <span>
                  <Icon name="mic" size={16} />
                  أفضل {Math.min(100, rooms.items.length)} غرفة
                </span>
                <span className="tiny muted">تحديث تلقائي</span>
              </div>
              {rooms.items.map((room) => (
                <RoomRow
                  key={room.id}
                  room={room}
                  sort={rooms.sort}
                  onOpen={() => navigate(`/rooms/${room.id}`)}
                />
              ))}
            </section>

            <footer className="rank-footer">
              <div className="rank-footer-total">
                <Icon name="users" size={15} />
                <span>مجموع أعضاء الغرف</span>
                <b dir="ltr">{formatCoins(rooms.totalMembers)}</b>
              </div>
              <p className="rank-footer-mine">
                {rooms.rooms} غرفة · هدايا الفترة {formatCoins(rooms.totalGiftDiamonds)} ماسة
              </p>
              <span className="rank-footer-brand">يلا فون .. عالم من المتعة والصداقات 💜</span>
            </footer>
          </>
        )}
      </div>
    </AppShell>
  );
}
