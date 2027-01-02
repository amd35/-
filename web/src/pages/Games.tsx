import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/realtime';
import { visibleInterval } from '../lib/timers';
import { Icon, Sheet, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { GameCard } from '../components/games/GameCard';
import { GamesAchievements } from '../components/games/GamesAchievements';
import { GamesRooms, GamesSizePicker } from '../components/games/GamesLobby';
import { GamesTasks } from '../components/games/GamesTasks';
import { GamesTopBar } from '../components/games/GamesTopBar';
import { RoyalDiceShowcase } from '../components/games/RoyalDiceShowcase';
import { YallaPhoneLogo } from '../components/games/YallaPhoneLogo';
import { LudoMatchmaking } from '../components/ludo/LudoMatchmaking';
import SupportCenter from '../components/support/SupportCenter';
import {
  claimHubTask,
  claimLoginReward,
  loadGamesHub,
  loadGamesLive,
  type GamesHubOverview,
  type GamesLive,
  type HubRoom,
  type HubTask,
} from '../lib/gamesHub';

/**
 * «الألعاب» — the royal games stage of YALLA PHONE.
 *
 * Order: the member bar, the wordmark, «المهام والجوائز» (the reward center's tasks
 * and the three games' missions with their real progress and claim buttons), the
 * achievements, the seat-size picker, the game cards, the waiting rooms and the
 * published royal die.
 *
 * Every number and every button is real: the counters come from `GET /api/games`,
 * the cards and sections from the administration's published board
 * (`GET /api/games/hub`), a claim goes to the route that owns that reward, and a
 * game without an engine says «قريباً» instead of opening a dead screen. The page
 * only reads the account — no balance, price or result is ever written here.
 */
export default function Games() {
  const navigate = useNavigate();
  const { me } = useAuth();
  const toast = useToast();
  const { on } = useRealtime();

  const [hub, setHub] = useState<GamesHubOverview | null>(null);
  const [live, setLive] = useState<GamesLive | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [size, setSize] = useState(2);
  const [search, setSearch] = useState(false);
  const [allOpen, setAllOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);

  /** The whole board: cards, tasks, achievements, login ladder and counters. */
  const loadHub = useCallback(async () => {
    try {
      setHub(await loadGamesHub());
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  /** Only the live part: open tables, seated members and waiting rooms. */
  const loadLive = useCallback(async () => {
    try {
      setLive(await loadGamesLive());
    } catch {
      /* a dropped poll leaves the last real numbers on screen */
    }
  }, []);

  useEffect(() => {
    void loadHub();
    void loadLive();
  }, [loadHub, loadLive]);

  // The counters refresh while the member looks at the board, and never in the background.
  useEffect(() => visibleInterval(() => void loadLive(), 20000), [loadLive]);

  // A published change from the panel reaches every open screen.
  useEffect(() => on('games:hub', () => void loadHub()), [on, loadHub]);

  const fee = useMemo(() => hub?.games.find((game) => game.key === 'ludo')?.entryFee ?? 0, [hub]);
  const rooms = live?.rooms ?? hub?.rooms ?? [];
  const games = hub?.games ?? [];

  const go = useCallback(
    async (request: () => Promise<{ matchId: string }>, label: string) => {
      if (busy) return;
      setBusy(label);
      try {
        const result = await request();
        navigate(`/ludo/${result.matchId}`);
      } catch (error) {
        toast.push((error as Error).message, 'error');
      } finally {
        setBusy(null);
      }
    },
    [busy, navigate, toast]
  );

  const quickMatch = () => {
    if (busy) return;
    setBusy('quick');
    void api<{ matchId: string }>('/ludo/quick', {
      method: 'POST',
      body: { maxPlayers: size, fee },
    })
      .then((result) => navigate(`/ludo/${result.matchId}`))
      .catch((error: Error) => toast.push(error.message, 'error'))
      .finally(() => setBusy(null));
  };

  const createRoom = () => {
    void go(
      () => api('/ludo/rooms', { method: 'POST', body: { mode: 'public', maxPlayers: size, fee } }),
      'create'
    );
  };

  const joinRoom = async (room: HubRoom) => {
    if (busy) return;
    setBusy(`join-${room.id}`);
    try {
      await api(room.game === 'ludo' ? `/ludo/rooms/${room.id}/join` : `/jackaroo/rooms/${room.id}/join`, {
        method: 'POST',
      });
      navigate(room.game === 'ludo' ? `/ludo/${room.id}` : `/jackaroo/${room.id}`);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const claimTask = async (task: HubTask) => {
    if (busy) return;
    setBusy(task.id);
    try {
      await claimHubTask(task);
      toast.push(`تم استلام ${task.reward} ${task.currency === 'gold' ? 'ذهب' : 'ماس'}`, 'success');
      await loadHub();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const claimLogin = async () => {
    if (busy) return;
    setBusy('login');
    try {
      await claimLoginReward();
      toast.push('تم استلام مكافأة اليوم', 'success');
      await loadHub();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const name = me?.user.displayName ?? '';
  const verified = Boolean(me?.user.identityVerified || me?.user.verified);
  const royalLevel = me?.royalLevel ?? 0;
  const effects = hub?.config.effects ?? { snow: true, stars: true };

  return (
    <AppShell title="الألعاب" active="games" bare>
      <div
        className={`gh-page${effects.stars ? ' has-stars' : ''}${effects.snow ? ' has-snow' : ''}`}
        dir="rtl"
      >
        {effects.snow ? (
          <span className="gh-snow" aria-hidden="true">
            {Array.from({ length: 18 }, (_, index) => (
              <i key={index} style={{ ['--i' as string]: index }} />
            ))}
          </span>
        ) : null}

        <GamesTopBar onSupport={() => setSupportOpen(true)} />

        <button type="button" className="gh-welcome" onClick={() => navigate('/royal')}>
          <span className="gh-welcome-crown" aria-hidden="true">
            <Icon name="crown" size={16} />
          </span>
          <span className="gh-welcome-copy">
            <span className="gh-welcome-top" dir="ltr">
              Welcome back,
            </span>
            <span className="gh-welcome-name">
              {name}
              {verified ? <i aria-label="حساب موثّق">✓</i> : null}
            </span>
          </span>
          <span className="gh-vip-badge">
            VIP
            {royalLevel > 0 ? <small>{royalLevel}</small> : null}
          </span>
          <span className="gh-welcome-arrow" aria-hidden="true">
            <Icon name="arrowLeft" size={13} />
          </span>
        </button>

        <section className="gh-hero">
          <YallaPhoneLogo />
          <span className="gh-hero-tagline">PLAY · CHAT · CONNECT</span>
        </section>

        {loading && !hub ? (
          <div className="gh-glass gh-loading">
            <span className="gh-spin" aria-hidden="true" />
            جاري تحميل قسم الألعاب…
          </div>
        ) : null}

        {hub ? (
          <>
            <GamesTasks hub={hub} busy={busy} onClaim={(task) => void claimTask(task)} onLoginClaim={() => void claimLogin()} />

            {hub.config.achievements.enabled ? <GamesAchievements achievements={hub.achievements} /> : null}

            <GamesSizePicker
              hub={hub}
              size={size}
              onSize={setSize}
              onQuick={quickMatch}
              onCreateRoom={createRoom}
              onSearch={() => setSearch(true)}
              busy={Boolean(busy)}
            />

            <section className="gh-block" aria-label="أنواع الألعاب">
              <div className="gh-block-head">
                <span className="gh-block-title">
                  <span className="gh-sec-icon" aria-hidden="true">
                    <Icon name="game" size={15} />
                  </span>
                  أنواع الألعاب
                </span>
                <button type="button" className="gh-sec-all" onClick={() => setAllOpen(true)}>
                  كل الألعاب
                  <Icon name="arrowLeft" size={12} />
                </button>
              </div>

              <div className="gh-grid">
                {games
                  .filter((game) => game.enabled || game.to)
                  .map((game) => (
                    <GameCard key={game.key} game={game} />
                  ))}
              </div>
            </section>

            {hub.config.rooms.enabled ? (
              <GamesRooms rooms={rooms} busy={Boolean(busy)} onJoin={(room) => void joinRoom(room)} />
            ) : null}

            <RoyalDiceShowcase />
          </>
        ) : null}
      </div>

      <Sheet open={allOpen} onClose={() => setAllOpen(false)} title="كل الألعاب">
        <div className="gh-all" dir="rtl">
          {games.map((game) => {
            const ready = game.status === 'ready' && Boolean(game.to) && game.enabled;
            return (
              <button
                key={game.key}
                type="button"
                className="gh-all-row"
                disabled={!ready}
                onClick={() => {
                  setAllOpen(false);
                  if (ready && game.to) navigate(game.to);
                }}
              >
                <img className="gh-all-cover" src={game.cover} alt="" loading="lazy" decoding="async" />
                <span className="gh-all-copy">
                  <b>
                    {game.nameAr} · {game.nameEn}
                  </b>
                  <span>
                    {ready
                      ? game.players > 0
                        ? `${game.players} لاعب متصل · ${game.rooms} غرفة مفتوحة`
                        : 'لا لاعبين الآن — كن أول من يفتح طاولة'
                      : game.status === 'ready'
                        ? 'متوقفة مؤقتاً من الإدارة'
                        : 'قريباً — اللعبة قيد التطوير'}
                  </span>
                </span>
                <Icon name={ready ? 'arrowLeft' : 'lock'} size={15} />
              </button>
            );
          })}
        </div>
      </Sheet>

      <LudoMatchmaking
        open={search}
        maxPlayers={size}
        fee={fee}
        onClose={() => setSearch(false)}
        onMatched={(matchId) => {
          setSearch(false);
          navigate(`/ludo/${matchId}`);
        }}
      />

      <SupportCenter open={supportOpen} onClose={() => setSupportOpen(false)} />
    </AppShell>
  );
}
