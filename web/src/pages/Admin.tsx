import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, getAdminToken, setAdminToken } from '../lib/api';
import { Icon, useToast } from '../lib/ui';
import { adminError } from '../components/admin/shared';
import Overview from '../components/admin/Overview';
import HomeTab from '../components/admin/HomeTab';
import RewardsTab from '../components/admin/RewardsTab';
import UsersTab from '../components/admin/UsersTab';
import RanksTab from '../components/admin/RanksTab';
import LevelsVipTab from '../components/admin/LevelsVipTab';
import LevelGrantsTab from '../components/admin/LevelGrantsTab';
import CallsTab from '../components/admin/CallsTab';
import FreeCallsTab from '../components/admin/FreeCallsTab';
import PricingTab from '../components/admin/PricingTab';
import PackagesTab from '../components/admin/PackagesTab';
import GiftCodesTab from '../components/admin/GiftCodesTab';
import FramesTab from '../components/admin/FramesTab';
import AdminLookTab from '../components/admin/AdminLookTab';
import BackgroundsTab from '../components/admin/BackgroundsTab';
import ThemeTab from '../components/admin/ThemeTab';
import ChatBubblesTab from '../components/admin/ChatBubblesTab';
import RoyalTiersTab from '../components/admin/RoyalTiersTab';
import AdsTab from '../components/admin/AdsTab';
import RoomAdsTab from '../components/admin/RoomAdsTab';
import PremiumIdsTab from '../components/admin/PremiumIdsTab';
import GiftsTab from '../components/admin/GiftsTab';
import GiftPackagesTab from '../components/admin/GiftPackagesTab';
import GiftAnnouncementsTab from '../components/admin/GiftAnnouncementsTab';
import LuckyGiftsTab from '../components/admin/LuckyGiftsTab';
import OrdersTab from '../components/admin/OrdersTab';
import FinancialTab from '../components/admin/FinancialTab';
import FinanceTab from '../components/admin/FinanceTab';
import ReportsTab from '../components/admin/ReportsTab';
import BroadcastTab from '../components/admin/BroadcastTab';
import PushNotificationsTab from '../components/admin/PushNotificationsTab';
import SecurityTab from '../components/admin/SecurityTab';
import RoomsTab from '../components/admin/RoomsTab';
import MusicTab from '../components/admin/MusicTab';
import RoomUpgradesTab from '../components/admin/RoomUpgradesTab';
import RoomCupTab from '../components/admin/RoomCupTab';
import RoomFramesTab from '../components/admin/RoomFramesTab';
import SupportTab from '../components/admin/SupportTab';
import AgentsTab from '../components/admin/AgentsTab';
import TopupTab from '../components/admin/TopupTab';
import AiSecurityTab from '../components/admin/AiSecurityTab';
import AiGirlsTab from '../components/admin/AiGirlsTab';
import GameTab from '../components/admin/GameTab';
import BetGamesTab from '../components/admin/BetGamesTab';
import LudoTab from '../components/admin/LudoTab';
import RoyalDiceTab from '../components/admin/RoyalDiceTab';
import GamesHubTab from '../components/admin/GamesHubTab';
import ActivitiesTab from '../components/admin/ActivitiesTab';
import SessionsTab from '../components/admin/SessionsTab';
import FamiliesTab from '../components/admin/FamiliesTab';
import { AdminHub } from '../components/admin/AdminHub';
import { ADMIN_HUB_GROUPS, ADMIN_QUICK_TOOLS, groupKeyOf } from '../components/admin/adminHubModules';
import RoyalTab from '../components/admin/RoyalTab';
import LoveTab from '../components/admin/LoveTab';
import PermissionsTab from '../components/admin/PermissionsTab';
import StaffTab from '../components/admin/StaffTab';
import BadgesTab from '../components/admin/BadgesTab';
import FemaleEarningsTab from '../components/admin/FemaleEarningsTab';
import InteractiveTab from '../components/admin/InteractiveTab';

const TABS = [
  { id: 'hub', label: 'اللوحة المركزية', icon: 'shield' },
  { id: 'overview', label: 'نظرة عامة', icon: 'chart' },
  { id: 'home', label: 'الرئيسية والبانرات 🖼️', icon: 'image' },
  { id: 'support', label: 'الدعم الفني', icon: 'shield' },
  { id: 'agents', label: 'إدارة الوكلاء', icon: 'users' },
  { id: 'topup', label: 'ICE TOPUP ❄️', icon: 'sparkle' },
  { id: 'users', label: 'المستخدمون', icon: 'users' },
  { id: 'sessions', label: 'إدارة جلسات المستخدمين 🔐', icon: 'shield' },
  { id: 'permissions', label: 'الوظائف والصلاحيات 🔑', icon: 'lock' },
  { id: 'staff', label: 'إدارة الموظفين 👑', icon: 'users' },
  { id: 'badges', label: 'إدارة الأوسمة 🏅', icon: 'star' },
  { id: 'ranks', label: 'إدارة الرتب والبوكسات', icon: 'star' },
  { id: 'appearance', label: 'مظهر الإدارة', icon: 'sparkle' },
  { id: 'backgrounds', label: 'إدارة خلفيات التطبيق', icon: 'image' },
  { id: 'theme', label: 'ألوان التطبيق 🎨', icon: 'sparkle' },
  { id: 'chat-bubbles', label: 'فقاعات الدردشة 💬', icon: 'sparkle' },
  { id: 'ads', label: 'إدارة الإعلانات والأحداث', icon: 'play' },
  { id: 'room-ads', label: 'إعلانات الغرفة 📢', icon: 'gift' },
  { id: 'levels-vip', label: 'المستويات و VIP', icon: 'sparkle' },
  { id: 'royal-tiers', label: 'مستويات الرويال 👑', icon: 'crown' },
  { id: 'level-grants', label: 'إدارة مستويات المستخدمين', icon: 'star' },
  { id: 'calls', label: 'المكالمات', icon: 'phone' },
  { id: 'free', label: 'المحاولات المجانية', icon: 'gift' },
  { id: 'pricing', label: 'الأسعار والأرباح', icon: 'percent' },
  { id: 'packages', label: 'باقات الشحن', icon: 'package' },
  { id: 'gifts', label: 'أكواد الهدايا', icon: 'gift' },
  { id: 'frames', label: 'إطارات الصور الشخصية', icon: 'sparkle' },
  { id: 'premium-ids', label: 'أرقام ID المميزة', icon: 'card' },
  { id: 'gift-store', label: 'متجر الهدايا المتحركة', icon: 'gift' },
  { id: 'gift-packages', label: 'باقات الهدايا 🎒', icon: 'package' },
  { id: 'gift-announcements', label: 'إعلانات الهدايا', icon: 'sparkle' },
  { id: 'lucky-gifts', label: 'هدايا الحظ 🍀', icon: 'sparkle' },
  { id: 'activity-recharge', label: 'إدارة نشاط الشحن 💎', icon: 'card' },
  { id: 'activity-consumption', label: 'إدارة نشاط الاستهلاك 🎁', icon: 'gift' },
  { id: 'activity-leaderboards', label: 'إدارة التصنيفات والترتيب 🏆', icon: 'chart' },
  { id: 'rewards', label: 'مركز المزايا والدعوات 🎁', icon: 'crown' },
  { id: 'royal', label: 'النظام الملكي 👑', icon: 'star' },
  { id: 'love', label: 'ROYAL LOVE ❤️', icon: 'heart' },
  { id: 'families', label: 'العائلات وألعاب الرهن 👑', icon: 'users' },
  { id: 'rooms', label: 'غرف الدردشة والمايكات', icon: 'mic' },
  { id: 'music', label: 'إدارة الموسيقى 🎵', icon: 'music' },
  { id: 'room-upgrades', label: 'متجر ترقيات الغرف', icon: 'package' },
  { id: 'game', label: 'لعبة كيرم', icon: 'play' },
  { id: 'bet-games', label: 'ألعاب الرهان 🎰', icon: 'game' },
  { id: 'interactive', label: 'INTERACTIVE MANAGEMENT 🌐', icon: 'users' },
  { id: 'games-hub', label: 'إدارة قسم الألعاب 🎮', icon: 'game' },
  { id: 'ludo', label: 'لعبة لودو 🎲', icon: 'game' },
  { id: 'royal-dice', label: 'ROYAL DICE CONTROL 🎲', icon: 'game' },
  { id: 'room-cup', label: 'إدارة كأس الغرف والأرباح', icon: 'star' },
  { id: 'room-frames', label: 'إدارة الإطارات', icon: 'frame' },
  { id: 'orders', label: 'طلبات الشحن', icon: 'card' },
  { id: 'finance', label: 'العملات والسحب', icon: 'coins' },
  { id: 'financial', label: 'الأرباح والسحوبات', icon: 'coins' },
  { id: 'female-earnings', label: 'إدارة أرباح الإناث 💎', icon: 'wallet' },
  { id: 'reports', label: 'البلاغات', icon: 'alert' },
  { id: 'broadcast', label: 'إشعار عام', icon: 'bell' },
  { id: 'push', label: 'إدارة إشعارات الهاتف 📲', icon: 'bell' },
  { id: 'ai-girls', label: 'شخصيات الذكاء الاصطناعي 🤖', icon: 'video' },
  { id: 'ai-security', label: 'الحماية الذكية AI', icon: 'shield' },
  { id: 'security', label: 'الأمان', icon: 'lock' },
] as const;

type TabId = (typeof TABS)[number]['id'];

function AdminLogin({ onDone }: { onDone: (token: string) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await api<{ token: string }>('/admin/login', {
        method: 'POST',
        body: { username, password },
      });
      onDone(response.token);
    } catch (err) {
      setError(adminError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-login" dir="rtl">
      <form className="auth-card" style={{ width: '100%', maxWidth: 400 }} onSubmit={submit}>
        <div className="brand" style={{ marginBottom: 6 }}>
          <div className="brand-mark">
            <Icon name="shield" size={20} />
          </div>
          <div>
            <h2 style={{ fontSize: 20 }}>لوحة تحكم يلا فون</h2>
            <span className="tiny muted">لوحة الإدارة</span>
          </div>
        </div>
        <div className="field">
          <label>البريد الإلكتروني أو اسم المستخدم</label>
          <input
            className="input"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="admin أو بريدك الإلكتروني"
            autoComplete="username"
            dir="ltr"
          />
        </div>
        <div className="field">
          <label>كلمة المرور</label>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            dir="ltr"
            autoFocus
          />
        </div>
        {error ? <div className="error-text">{error}</div> : null}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? <span className="spinner" /> : 'تسجيل الدخول'}
        </button>
        <button type="button" className="btn btn-ghost btn-block btn-sm" onClick={() => navigate('/')}>
          العودة للتطبيق
        </button>
      </form>
    </div>
  );
}

export default function Admin() {
  const [token, setTokenState] = useState<string | null>(getAdminToken());
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const requestedTab = params.get('tab');
  // The old single «activities» link now opens the recharge section.
  const initialTab = requestedTab === 'activities' ? 'activity-recharge' : requestedTab;
  const [tab, setTab] = useState<TabId>(
    TABS.some((item) => item.id === initialTab) ? (initialTab as TabId) : 'hub'
  );
  const [nonce, setNonce] = useState(0);
  /**
   * An app account flagged as admin (users.is_admin) has no separate admin token:
   * every /api/admin/* route already accepts its own session, so a section opened
   * from the app lands on the real panel instead of a second login form.
   */
  const [inAppAdmin, setInAppAdmin] = useState<boolean | null>(null);
  /** Granted permission keys of an in-app admin; null = full access. */
  const [permissions, setPermissions] = useState<string[] | null>(null);
  /** On a phone the sidebar is a drawer, so 43 sections never sit in one long row. */
  const [navOpen, setNavOpen] = useState(false);
  /** Which hub section is expanded — also driven by the sidebar. */
  const [hubGroup, setHubGroup] = useState<string | null>(null);

  useEffect(() => {
    const endSession = () => setTokenState(null);
    window.addEventListener('connect:admin-session-ended', endSession);
    return () => window.removeEventListener('connect:admin-session-ended', endSession);
  }, []);

  useEffect(() => {
    if (token) {
      setInAppAdmin(null);
      return;
    }
    let alive = true;
    api<{ user?: { isAdmin?: boolean }; staffPermissions?: string[] }>('/auth/me')
      .then((me) => {
        if (!alive) return;
        const full = Boolean(me?.user?.isAdmin);
        setInAppAdmin(full);
        setPermissions(full ? null : me?.staffPermissions ?? []);
      })
      .catch(() => {
        if (alive) setInAppAdmin(false);
      });
    return () => {
      alive = false;
    };
  }, [token]);

  /** Keeps the address bar on the open section, so every section has its own URL. */
  const openTab = (next: TabId) => {
    setTab(next);
    setNavOpen(false);
    setParams(next === 'hub' ? {} : { tab: next }, { replace: true });
  };

  /** Leaving the panel: an admin token signs out, an in-app admin only goes home. */
  const exitPanel = () => {
    setNavOpen(false);
    if (token) {
      setAdminToken(null);
      setTokenState(null);
      return;
    }
    navigate('/');
  };

  /** The section highlighted in the sidebar for the open screen. */
  const activeGroup = tab === 'hub' ? hubGroup : groupKeyOf(tab) ?? null;

  // A deep link opened while the panel is already mounted (another tile, the browser's
  // back button) switches the section instead of leaving the old one on screen.
  const paramTab = params.get('tab');
  useEffect(() => {
    const next = TABS.some((item) => item.id === paramTab) ? (paramTab as TabId) : 'hub';
    setTab((current) => (current === next ? current : next));
  }, [paramTab]);

  if (!token && inAppAdmin === null) {
    return (
      <div className="admin-login" dir="rtl">
        <span className="spinner" />
      </div>
    );
  }

  if (!token && !inAppAdmin) {
    return (
      <AdminLogin
        onDone={(next) => {
          setAdminToken(next);
          setTokenState(next);
        }}
      />
    );
  }

  return (
    <div className="admin-shell" dir="rtl">
      <div className={`admin-nav-backdrop ${navOpen ? 'is-open' : ''}`} onClick={() => setNavOpen(false)} />
      <aside className={`admin-sidebar ${navOpen ? 'is-open' : ''}`}>
        <div className="brand" style={{ padding: '4px 8px 14px' }}>
          <div className="brand-mark">
            <Icon name="shield" size={19} />
          </div>
          <div>
            <div style={{ fontWeight: 700 }}>يلا فون</div>
            <div className="tiny muted">لوحة التحكم</div>
          </div>
        </div>
        <button
          className={`admin-nav-item ${tab === 'hub' && !hubGroup ? 'active' : ''}`}
          onClick={() => {
            setHubGroup(null);
            openTab('hub');
          }}
        >
          <Icon name="shield" size={17} />
          اللوحة المركزية
        </button>

        <div className="admin-nav-label">أقسام الإدارة</div>
        {ADMIN_HUB_GROUPS.map((group) => (
          <button
            key={group.key}
            className={`admin-nav-item ${activeGroup === group.key ? 'active' : ''}`}
            onClick={() => {
              setHubGroup(group.key);
              openTab('hub');
            }}
          >
            <Icon name={group.icon} size={17} />
            {group.label}
          </button>
        ))}

        <div className="admin-nav-label">أدوات سريعة</div>
        {ADMIN_QUICK_TOOLS.map((item) => (
          <button
            key={item.tab}
            className={`admin-nav-item ${tab === item.tab ? 'active' : ''}`}
            onClick={() => openTab(item.tab as TabId)}
          >
            <Icon name={item.icon} size={17} />
            {item.label}
          </button>
        ))}

        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <button className="admin-nav-item" onClick={() => setNonce((value) => value + 1)}>
            <Icon name="refresh" size={17} />
            تحديث البيانات
          </button>
          <button className="admin-nav-item" onClick={exitPanel}>
            <Icon name="logout" size={17} />
            {token ? 'تسجيل الخروج' : 'العودة للتطبيق'}
          </button>
        </div>
      </aside>

      <main className="admin-main" key={`${tab}-${nonce}`}>
        <div className="admin-head">
          <button
            type="button"
            className="admin-burger"
            aria-label="قائمة الأقسام"
            aria-expanded={navOpen}
            onClick={() => setNavOpen((value) => !value)}
          >
            <Icon name="layers" size={18} />
          </button>
          {tab !== 'hub' ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => openTab('hub')}>
              <Icon name="arrowRight" size={15} /> اللوحة المركزية
            </button>
          ) : null}
          <h1>{TABS.find((item) => item.id === tab)?.label}</h1>
          <div className="spacer" />
          <span className="pill">
            <Icon name="clock" size={13} /> بتوقيت بغداد
          </span>
          <a className="btn btn-ghost btn-sm" href="/">
            <Icon name="home" size={15} /> التطبيق
          </a>
        </div>

        {tab === 'hub' ? (
          <AdminHub
            onNavigate={(next) => openTab(next as TabId)}
            onHome={() => navigate('/')}
            onExit={exitPanel}
            exitLabel={token ? 'تسجيل الخروج' : 'العودة للتطبيق'}
            permissions={permissions}
            expandedGroup={hubGroup}
            onToggleGroup={setHubGroup}
          />
        ) : null}
        {tab === 'overview' ? <Overview /> : null}
        {tab === 'rewards' ? <RewardsTab /> : null}
        {tab === 'home' ? <HomeTab /> : null}
        {tab === 'support' ? <SupportTab /> : null}
        {tab === 'agents' ? <AgentsTab /> : null}
        {tab === 'topup' ? <TopupTab /> : null}
        {tab === 'users' ? <UsersTab /> : null}
        {tab === 'sessions' ? <SessionsTab /> : null}
        {tab === 'permissions' ? <PermissionsTab /> : null}
        {tab === 'staff' ? <StaffTab /> : null}
        {tab === 'badges' ? <BadgesTab /> : null}
        {tab === 'ranks' ? <RanksTab /> : null}
        {tab === 'appearance' ? <AdminLookTab /> : null}
        {tab === 'backgrounds' ? <BackgroundsTab /> : null}
        {tab === 'theme' ? <ThemeTab /> : null}
        {tab === 'chat-bubbles' ? <ChatBubblesTab /> : null}
        {tab === 'ads' ? <AdsTab /> : null}
        {tab === 'room-ads' ? <RoomAdsTab /> : null}
        {tab === 'levels-vip' ? <LevelsVipTab /> : null}
        {tab === 'royal-tiers' ? <RoyalTiersTab /> : null}
        {tab === 'level-grants' ? <LevelGrantsTab /> : null}
        {tab === 'calls' ? <CallsTab /> : null}
        {tab === 'free' ? <FreeCallsTab /> : null}
        {tab === 'pricing' ? <PricingTab /> : null}
        {tab === 'packages' ? <PackagesTab /> : null}
        {tab === 'gifts' ? <GiftCodesTab /> : null}
        {tab === 'frames' ? <FramesTab /> : null}
        {tab === 'premium-ids' ? <PremiumIdsTab /> : null}
        {tab === 'gift-store' ? <GiftsTab /> : null}
        {tab === 'gift-packages' ? <GiftPackagesTab /> : null}
        {tab === 'gift-announcements' ? <GiftAnnouncementsTab /> : null}
        {tab === 'lucky-gifts' ? <LuckyGiftsTab /> : null}
        {tab === 'activity-recharge' ? <ActivitiesTab section="recharge" /> : null}
        {tab === 'activity-consumption' ? <ActivitiesTab section="consumption" /> : null}
        {tab === 'activity-leaderboards' ? <ActivitiesTab section="leaderboards" /> : null}
        {tab === 'royal' ? <RoyalTab /> : null}
        {tab === 'love' ? <LoveTab /> : null}
        {tab === 'families' ? <FamiliesTab /> : null}
        {tab === 'rooms' ? <RoomsTab /> : null}
        {tab === 'music' ? <MusicTab /> : null}
        {tab === 'room-upgrades' ? <RoomUpgradesTab /> : null}
        {tab === 'game' ? <GameTab /> : null}
        {tab === 'bet-games' ? <BetGamesTab /> : null}
        {tab === 'interactive' ? <InteractiveTab /> : null}
        {tab === 'ludo' ? <LudoTab /> : null}
        {tab === 'games-hub' ? <GamesHubTab /> : null}
        {tab === 'royal-dice' ? <RoyalDiceTab /> : null}
        {tab === 'room-cup' ? <RoomCupTab /> : null}
        {tab === 'room-frames' ? <RoomFramesTab /> : null}
        {tab === 'orders' ? <OrdersTab /> : null}
        {tab === 'finance' ? <FinanceTab /> : null}
        {tab === 'financial' ? <FinancialTab /> : null}
        {tab === 'female-earnings' ? <FemaleEarningsTab /> : null}
        {tab === 'reports' ? <ReportsTab /> : null}
        {tab === 'broadcast' ? <BroadcastTab /> : null}
        {tab === 'push' ? <PushNotificationsTab /> : null}
        {tab === 'ai-girls' ? <AiGirlsTab /> : null}
        {tab === 'ai-security' ? <AiSecurityTab /> : null}
        {tab === 'security' ? <SecurityTab /> : null}
      </main>
    </div>
  );
}
