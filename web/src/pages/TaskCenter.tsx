import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Avatar, formatCoins, formatCoinsCompact, Icon, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { CurrencyIcon } from '../components/CurrencyIcon';
import { TaskCard } from '../components/taskcenter/TaskCard';

/**
 * «مركز المهام» (TASK CENTER) — every task and reward of the app in one place, fed by
 * the systems that already own them:
 *
 * - Daily / Weekly tasks  → `GET /api/rewards` (the reward center) and `POST /rewards/tasks/:key/claim`
 * - Challenge Tasks        → `GET /api/game-progress/:game` missions, claimed per game
 * - Achievements           → the same per-game progress (unlocked automatically by the server)
 * - Login Rewards          → the 7-day streak of `GET /api/rewards` (`POST /login-rewards/claim`)
 * - Events                 → the real activity sections with their windows and their ranking
 * - Rewards                → the caller's own reward history from the ledger
 *
 * Nothing is stored twice: the server recomputes each progress from the real rows and its
 * claim row is the duplicate guard, so a claimed reward can never be paid again.
 */

type Tab = 'daily' | 'weekly' | 'challenges' | 'achievements' | 'login' | 'events' | 'rewards';

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'daily', label: 'Daily Tasks' },
  { key: 'weekly', label: 'Weekly Tasks' },
  { key: 'challenges', label: 'Challenges' },
  { key: 'achievements', label: 'Achievements' },
  { key: 'login', label: 'Login Rewards' },
  { key: 'events', label: 'Events' },
  { key: 'rewards', label: 'Rewards' },
];

interface RewardTask {
  key: string;
  title: string;
  description: string;
  coins: number;
  kind: 'daily' | 'weekly';
  target: number;
  progress: number;
  completed: boolean;
  claimed: boolean;
}

interface CheckinItem {
  kind: 'coins' | 'gift' | 'entry';
  amount?: number;
  quantity?: number;
  name?: string;
}

interface CheckinDay {
  day: number;
  items: CheckinItem[];
  claimed: boolean;
  isToday: boolean;
  isGrand: boolean;
}

interface Checkin {
  weekName: string;
  claimedDays: number;
  todayClaimed: boolean;
  canClaim: boolean;
  nextDay: number;
  weekComplete: boolean;
  days: CheckinDay[];
}

interface RewardsPayload {
  coins: number;
  checkin: Checkin;
  tasks: RewardTask[];
  history: Array<{ type: string; amount: number; createdAt: string; meta: Record<string, unknown> }>;
}

interface Mission {
  key: string;
  title: string;
  hint: string;
  period: 'day' | 'week';
  target: number;
  progress: number;
  reward: number;
  claimed: boolean;
}

interface Achievement {
  key: string;
  title: string;
  hint: string;
  target: number;
  progress: number;
  points: number;
  unlocked: boolean;
}

interface GameProgress {
  game: string;
  name: string;
  level: number;
  points: number;
  missions: Mission[];
  achievements: Achievement[];
}

interface ActivitySection {
  key: string;
  title: string;
  subtitle: string;
  enabled: boolean;
  active: boolean;
  startsAt: string | null;
  endsAt: string | null;
  rules: { period: string; limit: number };
}

interface LeaderRow {
  rank: number;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  total: number;
}

interface ActivitiesPayload {
  sections: ActivitySection[];
  topRecharge: LeaderRow[];
  topConsumption: LeaderRow[];
}

type GameKey = 'ludo' | 'jackaroo' | 'carrom';

const GAME_KEYS: GameKey[] = ['ludo', 'jackaroo', 'carrom'];

const HISTORY_LABELS: Record<string, string> = {
  reward_task: 'مكافأة مهمة',
  login_reward: 'مكافأة حضور',
  referral_bonus: 'مكافأة دعوة',
  friend_invite: 'دعوة صديق',
  invite_recharge_bonus: 'مكافأة شحن صديق',
  admin_reward: 'مكافأة من الإدارة',
  welcome_gift: 'هدية ترحيب',
  game_mission: 'مهمة لعبة',
};

const PERIOD_LABELS: Record<string, string> = {
  day: 'يومي',
  week: 'أسبوعي',
  month: 'شهري',
  all: 'كل الوقت',
};

function when(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('ar-IQ', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function TaskCenter() {
  const navigate = useNavigate();
  const toast = useToast();
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'daily';

  const [rewards, setRewards] = useState<RewardsPayload | null>(null);
  const [progress, setProgress] = useState<Partial<Record<GameKey, GameProgress>>>({});
  const [activities, setActivities] = useState<ActivitiesPayload | null>(null);
  const [busy, setBusy] = useState('');

  const loadRewards = useCallback(async () => {
    const payload = await api<RewardsPayload>('/rewards').catch(() => null);
    if (payload) setRewards(payload);
  }, []);

  const loadProgress = useCallback(async () => {
    const rows = await Promise.all(
      GAME_KEYS.map((game) => api<GameProgress>(`/game-progress/${game}`).catch(() => null))
    );
    const next: Partial<Record<GameKey, GameProgress>> = {};
    GAME_KEYS.forEach((game, index) => {
      const row = rows[index];
      if (row) next[game] = row;
    });
    setProgress(next);
  }, []);

  const loadActivities = useCallback(async () => {
    const payload = await api<ActivitiesPayload>('/activities').catch(() => null);
    if (payload) setActivities(payload);
  }, []);

  useEffect(() => {
    void loadRewards();
    void loadProgress();
    void loadActivities();
  }, [loadRewards, loadProgress, loadActivities]);

  const claimTask = async (key: string) => {
    setBusy(`task:${key}`);
    try {
      await api(`/rewards/tasks/${key}/claim`, { method: 'POST' });
      await loadRewards();
      toast.push('تم استلام المكافأة', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const claimMission = async (game: GameKey, key: string) => {
    setBusy(`mission:${game}:${key}`);
    try {
      await api(`/game-progress/${game}/missions/${key}/claim`, { method: 'POST' });
      await loadProgress();
      toast.push('تم استلام مكافأة المهمة', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const claimLogin = async () => {
    setBusy('login');
    try {
      await api('/login-rewards/claim', { method: 'POST' });
      await loadRewards();
      toast.push('تم استلام مكافأة اليوم', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const tasks = useMemo(() => rewards?.tasks ?? [], [rewards]);
  const daily = tasks.filter((task) => task.kind === 'daily');
  const weekly = tasks.filter((task) => task.kind === 'weekly');

  const missionCards = (game: GameKey) => {
    const data = progress[game];
    if (!data) return null;
    return (
      <section className="tc-block" key={game}>
        <h3 className="tc-block-title">
          {data.name}
          <span className="tc-block-chip">المستوى {data.level}</span>
        </h3>
        {data.missions.map((mission) => {
          const state = mission.claimed ? 'claimed' : mission.progress >= mission.target ? 'claimable' : 'locked';
          return (
            <TaskCard
              key={`${game}-${mission.key}`}
              title={mission.title}
              hint={`${mission.hint} · ${mission.period === 'day' ? 'مهمة يومية' : 'مهمة أسبوعية'}`}
              progress={mission.progress}
              target={mission.target}
              reward={`${formatCoins(mission.reward)} ذهب`}
              state={state}
              busy={busy === `mission:${game}:${mission.key}`}
              onClaim={() => void claimMission(game, mission.key)}
            />
          );
        })}
      </section>
    );
  };

  const achievementCards = () => {
    const rows = GAME_KEYS.map((game) => progress[game]).filter(Boolean) as GameProgress[];
    if (!rows.length) return <p className="tc-empty">جاري تحميل الإنجازات…</p>;
    return rows.map((data) => (
      <section className="tc-block" key={data.game}>
        <h3 className="tc-block-title">
          {data.name}
          <span className="tc-block-chip">{data.points} نقطة</span>
        </h3>
        {data.achievements.map((achievement) => (
          <TaskCard
            key={`${data.game}-${achievement.key}`}
            title={achievement.title}
            hint={achievement.hint}
            progress={achievement.progress}
            target={achievement.target}
            reward={`${achievement.points} نقطة`}
            state={achievement.unlocked ? 'claimed' : 'locked'}
          />
        ))}
      </section>
    ));
  };

  const taskList = (list: RewardTask[]) => {
    if (!rewards) return <p className="tc-empty">جاري تحميل المهام…</p>;
    if (!list.length) return <p className="tc-empty">لا توجد مهام في هذه الفترة الآن.</p>;
    return list.map((task) => {
      const state = task.claimed ? 'claimed' : task.completed ? 'claimable' : 'locked';
      return (
        <TaskCard
          key={task.key}
          title={task.title}
          hint={task.description}
          progress={task.progress}
          target={task.target}
          reward={`${formatCoins(task.coins)} جوهرة`}
          state={state}
          busy={busy === `task:${task.key}`}
          onClaim={() => void claimTask(task.key)}
        />
      );
    });
  };

  const loginTab = () => {
    const checkin = rewards?.checkin;
    if (!checkin) return <p className="tc-empty">جاري تحميل مكافآت الدخول…</p>;
    return (
      <section className="tc-block">
        <h3 className="tc-block-title">
          {checkin.weekName}
          <span className="tc-block-chip">
            {checkin.claimedDays} / 7 أيام
          </span>
        </h3>
        <div className="tc-days">
          {checkin.days.map((day) => (
            <div
              key={day.day}
              className={`tc-day${day.claimed ? ' is-claimed' : ''}${day.isToday ? ' is-today' : ''}${
                day.isGrand ? ' is-grand' : ''
              }`}
            >
              <span className="tc-day-no">يوم {day.day}</span>
              {day.items.map((item, index) =>
                item.kind === 'coins' ? (
                  <span className="tc-day-coin" key={index}>
                    <CurrencyIcon code="DIAMOND" size={12} />
                    {formatCoinsCompact(item.amount ?? 0)}
                  </span>
                ) : (
                  <span className="tc-day-gift" key={index}>
                    <Icon name="gift" size={11} />
                    {item.name ?? item.kind}
                    {item.quantity && item.quantity > 1 ? ` ×${item.quantity}` : ''}
                  </span>
                )
              )}
              {day.claimed ? (
                <span className="tc-day-check">
                  <Icon name="check" size={12} />
                </span>
              ) : day.isToday ? (
                <span className="tc-day-today">اليوم</span>
              ) : null}
            </div>
          ))}
        </div>
        <button
          type="button"
          className="tc-claim is-wide"
          disabled={!checkin.canClaim || busy === 'login'}
          onClick={() => void claimLogin()}
        >
          {checkin.weekComplete ? 'أكملت الأسبوع — عُد غداً' : checkin.canClaim ? 'استلم مكافأة اليوم' : 'استلمت مكافأة اليوم'}
        </button>
      </section>
    );
  };

  const eventsTab = () => {
    if (!activities) return <p className="tc-empty">جاري تحميل الفعاليات…</p>;
    const board = (rows: LeaderRow[] | undefined) =>
      rows && rows.length ? (
        <ul className="tc-board">
          {rows.slice(0, 3).map((row) => (
            <li key={row.userId}>
              <span className="tc-board-rank">{row.rank}</span>
              <Avatar user={{ displayName: row.displayName, avatarUrl: row.avatarUrl }} size={24} />
              <span className="tc-board-name">{row.displayName}</span>
              <span className="tc-board-total">{formatCoinsCompact(row.total)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="tc-board-empty">لا مشاركين بعد.</p>
      );

    return activities.sections.map((section) => (
      <section className="tc-block" key={section.key}>
        <h3 className="tc-block-title">
          {section.title}
          <span className={`tc-block-chip${section.active ? ' is-live' : ''}`}>
            {section.active ? 'نشطة الآن' : section.enabled ? 'خارج وقتها' : 'متوقفة'}
          </span>
        </h3>
        <p className="tc-task-hint">{section.subtitle}</p>
        <div className="tc-window">
          <span>
            <Icon name="clock" size={12} /> تبدأ {when(section.startsAt)}
          </span>
          <span>
            <Icon name="clock" size={12} /> تنتهي {when(section.endsAt)}
          </span>
          <span>
            <Icon name="trophy" size={12} /> {PERIOD_LABELS[section.rules.period] ?? section.rules.period} · أفضل{' '}
            {section.rules.limit}
          </span>
        </div>
        {section.key === 'recharge' ? board(activities.topRecharge) : null}
        {section.key === 'consumption' ? board(activities.topConsumption) : null}
        <button
          type="button"
          className="tc-open"
          onClick={() =>
            navigate(section.key === 'leaderboards' ? '/activities/leaderboards' : `/activities/${section.key}`)
          }
        >
          افتح الفعالية
          <Icon name="arrowLeft" size={13} />
        </button>
      </section>
    ));
  };

  const rewardsTab = () => (
    <>
      <section className="tc-balance">
        <span className="tc-balance-label">رصيد الجواهر</span>
        <span className="tc-balance-value">
          <CurrencyIcon code="DIAMOND" size={18} />
          {formatCoins(rewards?.coins ?? me?.wallet.balance ?? 0)}
        </span>
      </section>
      <section className="tc-block">
        <h3 className="tc-block-title">سجل مكافآتي</h3>
        {rewards?.history.length ? (
          <ul className="tc-history">
            {rewards.history.map((row, index) => (
              <li key={`${row.type}-${row.createdAt}-${index}`}>
                <span className="tc-history-type">{HISTORY_LABELS[row.type] ?? row.type}</span>
                <span className="tc-history-date">{new Date(row.createdAt).toLocaleDateString('ar-IQ')}</span>
                <span className="tc-history-amount">+{formatCoins(row.amount)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="tc-empty">لا مكافآت مستلمة بعد — ابدأ بمهام اليوم.</p>
        )}
      </section>
    </>
  );

  return (
    <AppShell title="مركز المهام" active="games" bare>
      <div className="tc-page" dir="rtl">
        <header className="tc-top">
          <button type="button" className="tc-back" onClick={() => navigate('/games')} aria-label="رجوع">
            <Icon name="arrowRight" size={18} />
          </button>
          <div className="tc-title">
            <b>TASK CENTER</b>
            <span>كل المهام والمكافآت في مكان واحد</span>
          </div>
          <span className="tc-coins">
            <CurrencyIcon code="DIAMOND" size={14} />
            {formatCoinsCompact(rewards?.coins ?? me?.wallet.balance ?? 0)}
          </span>
        </header>

        <nav className="tc-tabs">
          {TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`tc-tab${tab === item.key ? ' on' : ''}`}
              onClick={() => setParams({ tab: item.key })}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="tc-body">
          {tab === 'daily' ? taskList(daily) : null}
          {tab === 'weekly' ? taskList(weekly) : null}
          {tab === 'challenges' ? GAME_KEYS.map((game) => missionCards(game)) : null}
          {tab === 'achievements' ? achievementCards() : null}
          {tab === 'login' ? loginTab() : null}
          {tab === 'events' ? eventsTab() : null}
          {tab === 'rewards' ? rewardsTab() : null}
        </div>
      </div>
    </AppShell>
  );
}
