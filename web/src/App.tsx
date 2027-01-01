import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { AppErrorBoundary, BootGate } from './components/AppErrorBoundary';
import { captureStatusRef } from './lib/statusLink';
import { BackgroundLayer } from './lib/backgrounds';
import { Spinner } from './lib/ui';
import { CallOverlay } from './components/CallOverlay';
import { GiftTicker } from './components/GiftTicker';
import { BigGiftBanner } from './components/BigGiftBanner';
import { SnowFall } from './lib/snow';
import { GuestBanner } from './components/GuestBanner';
import { GenderPrompt } from './components/GenderPrompt';
import { SessionEndedNotice } from './components/SessionEndedNotice';
import { DailyBoxModal } from './components/DailyBoxModal';
import { LoginRewardModal } from './components/LoginRewardModal';
import { LevelUpOverlay } from './components/LevelUpOverlay';
import { RoyalTierCelebration } from './components/RoyalTierCelebration';
import { BottomNav } from './components/AppShell';
import Home from './pages/Home';
import Chats from './pages/Chats';
// Only the two first screens stay in the initial bundle; every other route is
// fetched when it is opened, so the app starts fast on low-end phones.
const Welcome = lazy(() => import('./pages/Welcome'));
// «شاشة تسجيل الدخول الرئيسية» — the reference design, wired to the real API.
const LoginGate = lazy(() => import('./pages/LoginGate'));
const GuestUpgrade = lazy(() => import('./pages/GuestUpgrade'));
const Register = lazy(() => import('./pages/Auth').then((m) => ({ default: m.Register })));
const ForgotPassword = lazy(() => import('./pages/Auth').then((m) => ({ default: m.ForgotPassword })));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'));
const ChatRoom = lazy(() => import('./pages/ChatRoom'));
const Love = lazy(() => import('./pages/Love'));
const Calls = lazy(() => import('./pages/Calls'));
const RandomCalls = lazy(() => import('./pages/RandomCalls'));
const Wallet = lazy(() => import('./pages/Wallet'));
const Topup = lazy(() => import('./pages/Topup'));
const AgentsDirectory = lazy(() => import('./pages/AgentsDirectory'));
const FemaleEarnings = lazy(() => import('./pages/FemaleEarnings'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Profile = lazy(() => import('./pages/Profile').then((m) => ({ default: m.Profile })));
const UserProfile = lazy(() => import('./pages/Profile').then((m) => ({ default: m.UserProfile })));
const Settings = lazy(() => import('./pages/Settings'));
// Heavy screens (the admin panel alone pulls ~35 tabs) are split out of the first
// bundle and loaded on demand, so opening the app stays fast on phones.
const Frames = lazy(() => import('./pages/Frames'));
const Rewards = lazy(() => import('./pages/Rewards'));
const Invite = lazy(() => import('./pages/Invite'));
const Ranks = lazy(() => import('./pages/Ranks'));
const Levels = lazy(() => import('./pages/Levels'));
// The three activities are three independent routes with their own pages and data.
const RechargeActivity = lazy(() => import('./pages/activities/RechargeActivity'));
const ConsumptionActivity = lazy(() => import('./pages/activities/ConsumptionActivity'));
const LeaderboardsActivity = lazy(() => import('./pages/activities/LeaderboardsActivity'));
const Royal = lazy(() => import('./pages/Royal'));
const Rooms = lazy(() => import('./pages/Rooms'));
const Room = lazy(() => import('./pages/Room'));
const Ads = lazy(() => import('./pages/Ads'));
const AdDetails = lazy(() => import('./pages/AdDetails'));
const Admin = lazy(() => import('./pages/Admin'));
const AgentPanel = lazy(() => import('./pages/AgentPanel'));
const StaffPanel = lazy(() => import('./pages/StaffPanel'));
// الأوسمة والموظفون — مركز الأوسمة ولوحة تحكم الموظفين.
const BadgeCenter = lazy(() => import('./pages/BadgeCenter'));
const StaffCenter = lazy(() => import('./pages/StaffCenter'));
const Agents = lazy(() => import('./pages/Agents'));
const Games = lazy(() => import('./pages/Games'));
const TaskCenter = lazy(() => import('./pages/TaskCenter'));
const BetGames = lazy(() => import('./pages/BetGames'));
const Game = lazy(() => import('./pages/Game'));
const GameMatch = lazy(() => import('./pages/GameMatch'));
const Ludo = lazy(() => import('./pages/Ludo'));
const LudoMatch = lazy(() => import('./pages/LudoMatch'));
const Jackaroo = lazy(() => import('./pages/Jackaroo'));
const JackarooMatch = lazy(() => import('./pages/JackarooMatch'));
const Leaderboards = lazy(() => import('./pages/Leaderboards'));
const Families = lazy(() => import('./pages/Families'));
const FamilyPage = lazy(() => import('./pages/FamilyPage'));
const AiGirls = lazy(() => import('./pages/AiGirls'));
const AiCall = lazy(() => import('./pages/AiCall'));
const AiChat = lazy(() => import('./pages/AiChat'));
const YouTube = lazy(() => import('./pages/YouTube'));
// «الأقسام» — كل قسم صفحة مستقلة بتبويباته ومحتواه.
const Users = lazy(() => import('./pages/Users'));
const Search = lazy(() => import('./pages/Search'));
const Support = lazy(() => import('./pages/Support'));
const Explore = lazy(() => import('./pages/Explore'));

function Protected({ children }: { children: ReactNode }) {
  const { token, me, bootError, retry } = useAuth();
  if (!token) return <Navigate to="/login" replace />;
  // Never render a signed-in screen without the profile: it used to open with
  // `me = null` after a failed request, which left the page half-empty or crashed.
  // The gate shows a real loading screen, then an Arabic error card with retry.
  if (!me) return <BootGate bootError={bootError} onRetry={retry} />;
  return <>{children}</>;
}

export default function App() {
  const { token } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // «رابط الحالة»: keep the code when the link opens inside the running app too.
  useEffect(() => {
    captureStatusRef();
  }, [location.search]);

  return (
    <>
      <BackgroundLayer />
      <GenderPrompt />
      <SessionEndedNotice />
      <GiftTicker />
      <BigGiftBanner />
      <SnowFall />
      {/* «دخول زائر»: a temporary read-only account is always told how to keep it. */}
      <GuestBanner />
      <Suspense
        fallback={
          <div className="app-shell">
            <Spinner />
          </div>
        }
      >
        {/* A crash inside one screen shows its own card and leaves the shell alive;
            navigating away resets it. */}
        <AppErrorBoundary key={location.pathname} scope="route">
        <Routes>
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/login" element={<LoginGate />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot" element={<ForgotPassword />} />
        {/* «ترقية حساب الزائر»: the guest keeps its history and becomes permanent. */}
        <Route path="/upgrade" element={<GuestUpgrade />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route
          path="/"
          element={
            <Protected>
              <Home />
            </Protected>
          }
        />
        <Route
          path="/chats"
          element={
            <Protected>
              <Chats />
            </Protected>
          }
        />
        <Route
          path="/chats/:id"
          element={
            <Protected>
              <ChatRoom />
            </Protected>
          }
        />
        {/* الأقسام: المستخدمون · البحث الشامل · الدعم الفني · مركز الأقسام */}
        <Route
          path="/users"
          element={
            <Protected>
              <Users />
            </Protected>
          }
        />
        <Route
          path="/search"
          element={
            <Protected>
              <Search />
            </Protected>
          }
        />
        <Route
          path="/support"
          element={
            <Protected>
              <Support />
            </Protected>
          }
        />
        <Route
          path="/explore"
          element={
            <Protected>
              <Explore />
            </Protected>
          }
        />
        <Route
          path="/love"
          element={
            <Protected>
              <Love />
            </Protected>
          }
        />
        <Route
          path="/calls"
          element={
            <Protected>
              <Calls />
            </Protected>
          }
        />
        <Route
          path="/random-calls"
          element={
            <Protected>
              <RandomCalls />
            </Protected>
          }
        />
        <Route
          path="/wallet"
          element={
            <Protected>
              <Wallet />
            </Protected>
          }
        />
        {/* «ICE TOPUP»: flexible diamond top-up through an official agency. */}
        <Route
          path="/topup"
          element={
            <Protected>
              <Topup />
            </Protected>
          }
        />
        {/* «الوكلاء المعتمدون من يلا فون» — the public directory. */}
        <Route
          path="/topup/agents"
          element={
            <Protected>
              <AgentsDirectory />
            </Protected>
          }
        />
        <Route
          path="/earnings"
          element={
            <Protected>
              <FemaleEarnings />
            </Protected>
          }
        />
        <Route
          path="/notifications"
          element={
            <Protected>
              <Notifications />
            </Protected>
          }
        />
        <Route
          path="/frames"
          element={
            <Protected>
              <Frames />
            </Protected>
          }
        />
        <Route
          path="/ranks"
          element={
            <Protected>
              <Ranks />
            </Protected>
          }
        />
        <Route
          path="/rewards"
          element={
            <Protected>
              <Rewards />
            </Protected>
          }
        />
        <Route
          path="/invite"
          element={
            <Protected>
              <Invite />
            </Protected>
          }
        />
        <Route
          path="/profile"
          element={
            <Protected>
              <Profile />
            </Protected>
          }
        />
        <Route
          path="/u/:id"
          element={
            <Protected>
              <UserProfile />
            </Protected>
          }
        />
        <Route
          path="/settings"
          element={
            <Protected>
              <Settings />
            </Protected>
          }
        />
        <Route
          path="/levels"
          element={
            <Protected>
              <Levels />
            </Protected>
          }
        />
        <Route path="/activities" element={<Navigate to="/activities/recharge" replace />} />
        <Route
          path="/activities/recharge"
          element={
            <Protected>
              <RechargeActivity />
            </Protected>
          }
        />
        <Route
          path="/activities/consumption"
          element={
            <Protected>
              <ConsumptionActivity />
            </Protected>
          }
        />
        <Route
          path="/activities/leaderboards"
          element={
            <Protected>
              <LeaderboardsActivity />
            </Protected>
          }
        />
        <Route
          path="/royal"
          element={
            <Protected>
              <Royal />
            </Protected>
          }
        />
        <Route
          path="/leaderboards"
          element={
            <Protected>
              <Leaderboards />
            </Protected>
          }
        />
        <Route
          path="/youtube"
          element={
            <Protected>
              <YouTube />
            </Protected>
          }
        />
        <Route
          path="/families"
          element={
            <Protected>
              <Families />
            </Protected>
          }
        />
        <Route
          path="/families/:id"
          element={
            <Protected>
              <FamilyPage />
            </Protected>
          }
        />
        <Route
          path="/rooms"
          element={
            <Protected>
              <Rooms />
            </Protected>
          }
        />
        <Route
          path="/rooms/:id"
          element={
            <Protected>
              <Room />
            </Protected>
          }
        />
        <Route
          path="/ads"
          element={
            <Protected>
              <Ads />
            </Protected>
          }
        />
        <Route
          path="/ads/:id"
          element={
            <Protected>
              <AdDetails />
            </Protected>
          }
        />
        <Route
          path="/agent"
          element={
            <Protected>
              <AgentPanel />
            </Protected>
          }
        />
        <Route
          path="/agents"
          element={
            <Protected>
              <Agents />
            </Protected>
          }
        />
        <Route
          path="/staff"
          element={
            <Protected>
              <StaffPanel />
            </Protected>
          }
        />
        <Route
          path="/staff-center"
          element={
            <Protected>
              <StaffCenter />
            </Protected>
          }
        />
        <Route
          path="/badges"
          element={
            <Protected>
              <BadgeCenter />
            </Protected>
          }
        />
        <Route
          path="/games"
          element={
            <Protected>
              <Games />
            </Protected>
          }
        />
        <Route
          path="/tasks"
          element={
            <Protected>
              <TaskCenter />
            </Protected>
          }
        />
        <Route
          path="/bet-games"
          element={
            <Protected>
              <BetGames />
            </Protected>
          }
        />
        <Route
          path="/game"
          element={
            <Protected>
              <Game />
            </Protected>
          }
        />
        <Route
          path="/game/:id"
          element={
            <Protected>
              <GameMatch />
            </Protected>
          }
        />
        <Route
          path="/ludo"
          element={
            <Protected>
              <Ludo />
            </Protected>
          }
        />
        <Route
          path="/ludo/:id"
          element={
            <Protected>
              <LudoMatch />
            </Protected>
          }
        />
        <Route
          path="/jackaroo"
          element={
            <Protected>
              <Jackaroo />
            </Protected>
          }
        />
        <Route
          path="/jackaroo/:id"
          element={
            <Protected>
              <JackarooMatch />
            </Protected>
          }
        />
        <Route
          path="/ai-girls"
          element={
            <Protected>
              <AiGirls />
            </Protected>
          }
        />
        <Route
          path="/ai-call/:id"
          element={
            <Protected>
              <AiCall />
            </Protected>
          }
        />
        <Route
          path="/ai-chat/:id"
          element={
            <Protected>
              <AiChat />
            </Protected>
          }
        />
        <Route path="/admin" element={<Admin />} />
        <Route
          path="*"
          element={
            <div className="app-shell">
              <div className="page">
                <div className="card center">
                  <h2>404</h2>
                  <p className="muted">This page does not exist.</p>
                  <button
                    className="btn btn-primary btn-block"
                    style={{ marginTop: 12 }}
                    onClick={() => navigate(token ? '/' : '/welcome')}
                  >
                    Home
                  </button>
                </div>
                <BottomNav active="home" />
              </div>
            </div>
          }
        />
        </Routes>
        </AppErrorBoundary>
      </Suspense>
      <CallOverlay />
      <DailyBoxModal />
      <LoginRewardModal />
      <LevelUpOverlay />
      <RoyalTierCelebration />
    </>
  );
}
