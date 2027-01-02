import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { moneyEntryPath } from '../lib/moneyEntry';
import { useRealtime } from '../lib/realtime';
import { Avatar, formatCoinsCompact, Icon, Sheet, useToast } from '../lib/ui';
import { AppShell, BellButton } from '../components/AppShell';
import { CurrencyIcon } from '../components/CurrencyIcon';
import { HomeBanners } from '../components/home/HomeBanners';
import { HomeRankCards } from '../components/home/HomeRankCards';
import { HomeFlags, countryCodeOf } from '../components/home/HomeFlags';
import { HomeRoomCard } from '../components/home/HomeRoomCard';
import { MemberFeed } from '../components/home/MemberFeed';
import { WelcomeGiftModal } from '../components/home/WelcomeGiftModal';
import { DEFAULT_HOME_ORDER, type HomeBoard, type HomeBanner, type HomeLayout, type HomeRoom } from '../components/home/types';
import '../home.css';

type RoomTab = 'mine' | 'discover' | 'popular';

/**
 * الصفحة الرئيسية — the reference layout, top to bottom:
 *   1. bar (picture · name · wallet · settings · notifications)
 *   2. rooms bar (زرتها · شائع · إنشاء غرفة · بحث · المستخدمون)
 *   3. banner rail (admin banners, several of them)
 *   4. three ranking cards (العشاق · الشرف · اللاعبون)
 *   5. country flags
 *   6. room cards
 *   7. bottom navigation (AppShell)
 * Every number and picture comes from the live API — no placeholder content.
 */
export default function Home() {
  const { me } = useAuth();
  const { onCoalesced } = useRealtime();
  const navigate = useNavigate();
  const toast = useToast();

  const [banners, setBanners] = useState<HomeBanner[]>([]);
  const [layout, setLayout] = useState<HomeLayout>({ order: [...DEFAULT_HOME_ORDER], hidden: [] });
  const [boards, setBoards] = useState<HomeBoard[]>([]);
  const [rooms, setRooms] = useState<HomeRoom[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(true);

  const [roomTab, setRoomTab] = useState<RoomTab>('popular');
  const [country, setCountry] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [roomDesc, setRoomDesc] = useState('');
  const [saving, setSaving] = useState(false);

  // Hidden admin entry: press and hold the name in the top bar for 0.8s to open
  // the admin panel. Nothing is drawn on screen, so members never see a button.
  const adminPress = useRef<number | null>(null);
  const adminOpened = useRef(false);

  const adminPressStart = () => {
    adminOpened.current = false;
    if (adminPress.current) window.clearTimeout(adminPress.current);
    adminPress.current = window.setTimeout(() => {
      adminPress.current = null;
      adminOpened.current = true;
      navigate('/admin');
    }, 800);
  };

  const adminPressEnd = () => {
    if (adminPress.current) {
      window.clearTimeout(adminPress.current);
      adminPress.current = null;
    }
  };

  useEffect(() => adminPressEnd, []);

  const openProfile = () => {
    if (adminOpened.current) {
      adminOpened.current = false;
      return;
    }
    navigate('/profile');
  };

  const loadHome = useCallback(async () => {
    try {
      const response = await api<{ banners: HomeBanner[]; layout: HomeLayout }>('/home');
      setBanners(response.banners ?? []);
      if (response.layout?.order?.length) setLayout(response.layout);
      else setLayout({ order: [...DEFAULT_HOME_ORDER], hidden: [] });
    } catch {
      // A missing banner must never stop the home screen from rendering.
    }
  }, []);

  const loadBoards = useCallback(async () => {
    try {
      const response = await api<{ boards: HomeBoard[] }>('/leaderboards/home?period=week');
      setBoards(response.boards ?? []);
    } catch {
      setBoards([]);
    }
  }, []);

  const loadRooms = useCallback(
    async (quiet = false) => {
      if (!quiet) setRoomsLoading(true);
      try {
        const response = await api<{ rooms: HomeRoom[] }>('/rooms');
        setRooms(response.rooms ?? []);
      } catch (error) {
        if (!quiet) toast.push((error as Error).message, 'error');
      } finally {
        setRoomsLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    void loadHome();
    void loadBoards();
    void loadRooms();
  }, [loadHome, loadBoards, loadRooms]);

  // Rooms change while the screen is open (someone walks in, a seat frees up):
  // presence and room events arrive in bursts, so they share one refresh.
  useEffect(() => {
    const offRoom = onCoalesced('room', () => { if (!document.hidden) void loadRooms(true); }, 2500);
    const offPresence = onCoalesced('presence', () => { if (!document.hidden) void loadRooms(true); }, 4000);
    return () => {
      offRoom();
      offPresence();
    };
  }, [onCoalesced, loadRooms]);

  const visibleRooms = useMemo(() => {
    let list = rooms;
    if (roomTab === 'mine') list = list.filter((room) => room.member || room.mine);
    if (country) list = list.filter((room) => countryCodeOf(room.country) === country);
    if (roomTab === 'popular') {
      list = [...list].sort((a, b) => b.present - a.present || b.members - a.members || b.level - a.level);
    }
    return list;
  }, [rooms, roomTab, country]);

  const createRoom = async () => {
    if (saving) return;
    if (roomName.trim().length < 2) {
      toast.push('اكتب اسم الغرفة', 'error');
      return;
    }
    setSaving(true);
    try {
      const response = await api<{ room: { id: string } }>('/rooms', {
        method: 'POST',
        body: { name: roomName.trim(), description: roomDesc.trim() },
      });
      setCreateOpen(false);
      setRoomName('');
      setRoomDesc('');
      toast.push('تم إنشاء غرفتك', 'success');
      navigate(`/rooms/${response.room.id}`);
    } catch (error) {
      const code = (error as { code?: string }).code;
      toast.push(
        code === 'room_exists' ? 'عندك غرفة وحدة فقط — افتحها من القائمة' : (error as Error).message,
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const hidden = new Set(layout.hidden ?? []);
  const order = layout.order?.length ? layout.order : [...DEFAULT_HOME_ORDER];
  const shows = (key: string) => !hidden.has(key) && order.includes(key);

  const section = (key: string) => {
    if (key === 'banner') return shows(key) && banners.length ? <HomeBanners banners={banners} /> : null;
    if (key === 'rankings') return shows(key) && boards.length ? <HomeRankCards boards={boards} /> : null;
    if (key === 'flags') return shows(key) ? <HomeFlags rooms={rooms} value={country} onChange={setCountry} /> : null;
    if (key === 'rooms') {
      if (!shows(key)) return null;
      return (
        <div className="hp-rooms">
          {roomsLoading ? (
            [0, 1].map((index) => <div key={index} className="skeleton" style={{ height: 190, borderRadius: 20 }} />)
          ) : visibleRooms.length === 0 ? (
            <div className="hp-empty">
              <Icon name="mic" size={22} />
              <b>
                {roomTab === 'mine'
                  ? 'لم تدخل أي غرفة بعد'
                  : country
                    ? 'لا توجد غرف لهذه الدولة بعد'
                    : 'لا توجد غرف بعد'}
              </b>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
                <Icon name="plus" size={14} /> أنشئ غرفتك
              </button>
            </div>
          ) : (
            visibleRooms.map((room) => <HomeRoomCard key={room.id} room={room} />)
          )}
        </div>
      );
    }
    return null;
  };

  return (
    <AppShell title="يلا فون" bare active="home">
      <div className="hp">
        {/* 1 · top bar */}
        <header className="hp-bar">
          <button
            type="button"
            className="hp-user"
            onClick={openProfile}
            onPointerDown={adminPressStart}
            onPointerUp={adminPressEnd}
            onPointerLeave={adminPressEnd}
            onPointerCancel={adminPressEnd}
            onContextMenu={(event) => event.preventDefault()}
          >
            <Avatar user={me?.user ?? null} size={44} />
            <span className="hp-user-txt">
              <b>{me?.user.displayName || 'يلا فون'}</b>
              <em>ID {me?.user.username || '—'}</em>
            </span>
          </button>
          <div className="hp-bar-actions">
            <button type="button" className="hp-wallet" onClick={() => navigate(moneyEntryPath(me?.user.gender))}>
              <CurrencyIcon code="DIAMOND" size={14} />
              <span>{formatCoinsCompact(me?.wallet.balance ?? 0)}</span>
              <i aria-hidden="true">
                <Icon name="plus" size={10} />
              </i>
            </button>
            <button
              type="button"
              className="hp-icon"
              onClick={() => navigate('/explore')}
              aria-label="مركز الأقسام"
            >
              <Icon name="layers" size={18} />
            </button>
            <button
              type="button"
              className="hp-icon"
              onClick={() => navigate('/settings')}
              aria-label="الإعدادات"
            >
              <Icon name="settings" size={18} />
            </button>
            <BellButton />
          </div>
        </header>

        {/* 2 · rooms bar */}
        <div className="hp-roomsbar">
          <button
            type="button"
            className={`hp-chip ${roomTab === 'mine' ? 'is-on' : ''}`}
            onClick={() => setRoomTab('mine')}
          >
            غرفي
          </button>
          <button
            type="button"
            className={`hp-chip ${roomTab === 'discover' ? 'is-on' : ''}`}
            onClick={() => setRoomTab('discover')}
          >
            اكتشاف
          </button>
          <button
            type="button"
            className={`hp-chip ${roomTab === 'popular' ? 'is-on' : ''}`}
            onClick={() => setRoomTab('popular')}
          >
            شائع
          </button>
          <span className="hp-roomsbar-spacer" />
          <button type="button" className="hp-create" onClick={() => setCreateOpen(true)}>
            <Icon name="plus" size={14} />
            إنشاء غرفة
          </button>
          {/* زرّا البحث والمستخدمين كانا يفتحان نفس القائمة — لكل واحد الآن قسمه. */}
          <button
            type="button"
            className="hp-mini"
            onClick={() => navigate('/search')}
            aria-label="البحث الشامل"
          >
            <Icon name="search" size={16} />
          </button>
          <button
            type="button"
            className="hp-mini"
            onClick={() => navigate('/users')}
            aria-label="قسم المستخدمين"
          >
            <Icon name="users" size={16} />
          </button>
        </div>

        {/* 3 · the member discovery list (التوصيات · أونلاين · جديد · رائج) */}
        <MemberFeed />

        {/* 4–7 · the admin-ordered sections */}
        {order.map((key) => (
          <Fragment key={key}>{section(key)}</Fragment>
        ))}
      </div>

      <WelcomeGiftModal />

      <Sheet open={createOpen} onClose={() => setCreateOpen(false)} title="إنشاء غرفة">
        <div className="hp-form">
          <label htmlFor="hp-room-name">اسم الغرفة</label>
          <input
            id="hp-room-name"
            value={roomName}
            onChange={(event) => setRoomName(event.target.value)}
            placeholder="مثال: غرفة الأصدقاء"
            maxLength={60}
          />
          <label htmlFor="hp-room-desc">وصف مختصر (اختياري)</label>
          <input
            id="hp-room-desc"
            value={roomDesc}
            onChange={(event) => setRoomDesc(event.target.value)}
            placeholder="عن ماذا تتحدث الغرفة؟"
            maxLength={160}
          />
          <button type="button" className="btn btn-primary btn-block" onClick={() => void createRoom()} disabled={saving}>
            {saving ? '...' : 'إنشاء الغرفة'}
          </button>
          <span className="tiny muted">غرفة واحدة لكل مستخدم — 5 مايكات تزيد مع مستوى الغرفة.</span>
        </div>
      </Sheet>
    </AppShell>
  );
}
