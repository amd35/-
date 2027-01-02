import { BrowserRouter } from 'react-router-dom';
import { createRoot } from 'react-dom/client';
import App from './App';
import { I18nProvider } from './lib/i18n';
import { ToastProvider } from './lib/ui';
import { AuthProvider } from './lib/auth';
import { RealtimeProvider } from './lib/realtime';
import { NotifyProvider } from './lib/notifyCenter';
import { BackgroundsProvider } from './lib/backgrounds';
import { ThemeProvider } from './lib/theme';
import { ChatBubblesProvider } from './lib/chatBubbles';
import { CallProvider } from './lib/call';
import { setupNativeShell } from './lib/native';
import { captureStatusRef } from './lib/statusLink';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import './styles.css';
import './game.css';
import './carrom.css';
import './ludo.css';
import './ludo-fx.css';
import './ludo-gold.css';
import './ludo-dice-lux.css';
import './ludo-table.css';
import './lucky.css';
import './country.css';
import './giftBoutique.css';
import './loginRewards.css';
import './notifications.css';
import './music.css';
import './youtube.css';
import './vipEntry.css';
import './love.css';
import './micLayoutEditor.css';
import './snow.css';
import './femaleEarnings.css';
import './roomStageV2.css';
import './betGames.css';
import './interactive.css';
import './loginGate.css';
import './jackaroo.css';
import './gamesHome.css';
import './taskcenter.css';
import './gameProgress.css';
import './autoPlay.css';
import './supportCenter.css';
// الأوسمة والموظفون — CRIMSON RED LUXURY CRYSTAL.
import './badges.css';
import './staffCenter.css';
// «YALLA PREMIUM ROOM» — the room's professional control centre.
import './roomPro.css';
// «غرفة الصوت» — the reference purple space-city stage.
import './roomPurple.css';
// «قياسات الغرفة» — one sizing system for phone, tablet and desktop.
import './roomGlass.css';
// «فقاعات الدردشة» — the room chat's luxury bubbles.
import './chatBubbles.css';
import './royalTiers.css';
// «النرد الملكي» — the flat die, the 6 celebration and ROYAL DICE CONTROL.
import './royalDice.css';

// Opening the app always lands on the main screen. The browser (and the Android
// WebView) restores the last URL of the previous session, which could be a bottom-nav
// tab such as «ملفي الشخصي»; reset those tab roots before the router mounts.
// Deep links (/chats/:id, /u/:id, /rooms/:id …) are left untouched.
const TAB_ROOTS = ['/profile', '/chats', '/calls', '/games'];
if (TAB_ROOTS.includes(window.location.pathname)) {
  window.history.replaceState(null, '', '/');
}

// A visitor arriving through a shared «رابط الحالة» keeps the code until signup.
captureStatusRef();

void setupNativeShell();

// The boot shell from index.html stays on screen until React paints, so the page
// is never blank while the bundle loads; the watchdog in index.html shows a retry
// card if this file never runs at all.
(window as unknown as { __yalalBooted?: boolean }).__yalalBooted = true;
document.getElementById('boot-shell')?.remove();

const root = createRoot(document.getElementById('root') as HTMLElement);

root.render(
  <AppErrorBoundary>
  <BrowserRouter>
    <I18nProvider>
      <ToastProvider>
        <AuthProvider>
          <RealtimeProvider>
            <NotifyProvider>
              <BackgroundsProvider>
                <ThemeProvider>
                  <ChatBubblesProvider>
                    <CallProvider>
                      <App />
                    </CallProvider>
                  </ChatBubblesProvider>
                </ThemeProvider>
              </BackgroundsProvider>
            </NotifyProvider>
          </RealtimeProvider>
        </AuthProvider>
      </ToastProvider>
    </I18nProvider>
  </BrowserRouter>
  </AppErrorBoundary>
);
