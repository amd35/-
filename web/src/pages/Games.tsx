import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { visibleInterval } from '../lib/timers';
import { Icon, Sheet } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { GameCard } from '../components/games/GameCard';
import { GamesTopBar } from '../components/games/GamesTopBar';
import { HUB_GAMES, type GameCounts } from '../components/games/hubGames';
import { YallaPhoneLogo } from '../components/games/YallaPhoneLogo';
import SupportCenter from '../components/support/SupportCenter';

/**
 * «الألعاب» — the premium games stage of YALLA PHONE, built on the reference board:
 * the member bar, the VIP welcome strip, the wordmark, the GAMES header with «All Games»,
 * the six game cards with their own photographs, then the task center strip.
 *
 * Every card opens the real screen of its game and the counters are the live numbers the
 * server reports (`GET /api/games`); a game whose engine does not exist yet says «قريباً»
 * instead of offering a button that goes nowhere. The page only reads the account.
 */

const TASK_TILES = [
  { tab: 'daily', label: 'Daily Tasks', icon: 'check' },
  { tab: 'achievements', label: 'Achievements', icon: 'trophy' },
  { tab: 'rewards', label: 'Rewards', icon: 'gift' },
  { tab: 'events', label: 'Events', icon: 'calendar' },
] as const;

export default function Games() {
  const navigate = useNavigate();
  const { me } = useAuth();
  const [counts, setCounts] = useState<GameCounts>({});
  const [claimable, setClaimable] = useState(0);
  const [allOpen, setAllOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);

  /** Live tables and seated members per game — the hub never invents a number. */
  const loadCounts = useCallback(async () => {
    const live = await api<GameCounts>('/games').catch(() => null);
    if (live) setCounts(live);
  }, []);

  /** How many tasks are finished and still unclaimed (drives the strip's badge). */
  const loadTasks = useCallback(async () => {
    const rewards = await api<{ tasks: { completed: boolean; claimed: boolean }[] }>('/rewards').catch(
      () => null
    );
    if (rewards) setClaimable(rewards.tasks.filter((task) => task.completed && !task.claimed).length);
  }, []);

  useEffect(() => {
    void loadCounts();
    void loadTasks();
  }, [loadCounts, loadTasks]);

  useEffect(() => visibleInterval(() => void loadCounts(), 30000), [loadCounts]);

  const name = me?.user.displayName ?? '';
  const verified = Boolean(me?.user.identityVerified || me?.user.verified);
  const royalLevel = me?.royalLevel ?? 0;

  return (
    <AppShell title="الألعاب" active="games" bare>
      <div className="gh-page" dir="rtl">
        <GamesTopBar onSupport={() => setSupportOpen(true)} />

        {/* the VIP welcome strip: real name, real royal level */}
        <button type="button" className="gh-welcome" onClick={() => navigate('/royal')}>
          <span className="gh-welcome-crown" aria-hidden="true">
            <Icon name="crown" size={17} />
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

        <div className="gh-sec">
          <span className="gh-sec-title">
            <span className="gh-sec-icon" aria-hidden="true">
              <Icon name="game" size={15} />
            </span>
            Games
          </span>
          <button type="button" className="gh-sec-all" onClick={() => setAllOpen(true)}>
            All Games
            <Icon name="arrowLeft" size={12} />
          </button>
        </div>

        <div className="gh-grid">
          {HUB_GAMES.map((game) => (
            <GameCard key={game.key} game={game} count={game.countKey ? counts[game.countKey] : undefined} />
          ))}
        </div>

        <nav className="gh-tasks" aria-label="مركز المهام">
          {TASK_TILES.map((tile) => (
            <button
              key={tile.tab}
              type="button"
              className="gh-task"
              onClick={() => navigate(`/tasks?tab=${tile.tab}`)}
            >
              <span className="gh-task-icon" aria-hidden="true">
                <Icon name={tile.icon} size={16} />
              </span>
              {tile.label}
              {tile.tab === 'daily' && claimable > 0 ? (
                <span className="gh-task-badge">{claimable > 9 ? '9+' : claimable}</span>
              ) : null}
            </button>
          ))}
        </nav>
      </div>

      <Sheet open={allOpen} onClose={() => setAllOpen(false)} title="كل الألعاب">
        <div className="gh-all" dir="rtl">
          {HUB_GAMES.map((game) => {
            const count = game.countKey ? counts[game.countKey] : undefined;
            return (
              <button
                key={game.key}
                type="button"
                className="gh-all-row"
                disabled={!game.to}
                onClick={() => {
                  setAllOpen(false);
                  if (game.to) navigate(game.to);
                }}
              >
                <img className="gh-all-cover" src={game.cover} alt="" loading="lazy" decoding="async" />
                <span className="gh-all-copy">
                  <b>
                    {game.name} · {game.ar}
                  </b>
                  <span>
                    {game.to
                      ? count && count.players > 0
                        ? `${count.players} لاعب متصل · ${count.rooms} غرفة مفتوحة`
                        : 'لا لاعبين الآن — كن أول من يفتح طاولة'
                      : 'قريباً — اللعبة قيد التطوير'}
                  </span>
                </span>
                <Icon name={game.to ? 'arrowLeft' : 'lock'} size={15} />
              </button>
            );
          })}
        </div>
      </Sheet>

      <SupportCenter open={supportOpen} onClose={() => setSupportOpen(false)} />
    </AppShell>
  );
}
