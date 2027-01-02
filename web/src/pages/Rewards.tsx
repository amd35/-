import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { visibleInterval } from '../lib/timers';
import { EmptyState, Icon, Spinner, useToast } from '../lib/ui';
import { CurrencyIcon } from '../components/CurrencyIcon';
import '../rewards.css';

interface CheckinDay {
  day: number;
  coins: number;
  gifts: Array<{ slug: string; quantity: number }>;
  isToday: boolean;
  claimed: boolean;
  isGrand: boolean;
}

interface Checkin {
  weekName: string;
  claimedDays: number;
  todayClaimed: boolean;
  canClaim: boolean;
  nextDay: number;
  weekComplete: boolean;
  resetsAt: string;
  days: CheckinDay[];
}

interface Task {
  key: string;
  title: string;
  description: string;
  coins: number;
  metric: string;
  target: number;
  kind: 'daily' | 'weekly';
  icon: string;
  progress: number;
  completed: boolean;
  claimed: boolean;
  periodEndsAt: string;
}

interface Benefit {
  key: string;
  title: string;
  description: string;
  hours: number;
}

interface RewardPayload {
  coins: number;
  checkin: Checkin;
  tasks: Task[];
  benefits: { temporary: Benefit[]; daily: Benefit[]; weekly: Benefit[] };
  cards: { chat: number; audioMatch: number; videoMatch: number };
  history: Array<{ type: string; amount: number; createdAt: string; meta: Record<string, unknown> }>;
  serverNow: string;
}

type Tab = 'temporary' | 'daily' | 'weekly';

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'temporary', label: 'المزايا المؤقتة' },
  { key: 'daily', label: 'المزايا اليومية' },
  { key: 'weekly', label: 'المزايا الأسبوعية' },
];

const HISTORY_LABELS: Record<string, string> = {
  reward_task: 'مكافأة مهمة',
  login_reward: 'مكافأة حضور',
  referral_bonus: 'مكافأة دعوة',
  friend_invite: 'دعوة صديق',
  invite_recharge_bonus: 'مكافأة شحن صديق',
  admin_reward: 'مكافأة من الإدارة',
  welcome_gift: 'هدية ترحيب',
};

function clock(ms: number): string {
  if (ms <= 0) return '00 : 00 : 00';
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(' : ');
}

function taskDestination(task: Task): string {
  if (task.metric === 'album' || task.metric === 'avatar' || task.metric === 'profile') return '/profile';
  if (task.metric === 'messages') return '/chats';
  return '/invite';
}

/**
 * «مركز المزايا» — the pink reference screen.
 *
 * The 7-day calendar is the real login_rewards streak (one claim per Baghdad day),
 * the tasks are the server-verified ones from `/api/rewards`, and the countdown is
 * the real period end the API returns, so the screen can never promise a reward
 * the backend would refuse.
 */
export default function Rewards() {
  const navigate = useNavigate();
  const toast = useToast();
  const { t } = useI18n();
  const { refresh } = useAuth();

  const [data, setData] = useState<RewardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState<Tab>('temporary');
  const [now, setNow] = useState(Date.now());
  const [reminder, setReminder] = useState(() => localStorage.getItem('yalal.checkin-reminder') !== 'off');

  const load = useCallback(async () => {
    try {
      setData(await api<RewardPayload>('/rewards'));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => visibleInterval(() => setNow(Date.now()), 1000), []);

  const claimCheckin = async () => {
    setBusy('checkin');
    try {
      await api('/login-rewards/claim', { method: 'POST' });
      await load();
      await refresh();
      toast.push('تم تسجيل حضورك — مكافأتك في محفظتك', 'success');
    } catch (error) {
      const code = (error as { code?: string }).code;
      toast.push(
        code === 'login_reward_claimed' ? 'سجّلت حضورك اليوم بالفعل' : (error as Error).message,
        'error'
      );
    } finally {
      setBusy('');
    }
  };

  const claimTask = async (task: Task) => {
    setBusy(task.key);
    try {
      await api(`/rewards/tasks/${task.key}/claim`, { method: 'POST' });
      await load();
      await refresh();
      toast.push(`+${task.coins} ماسة`, 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const toggleReminder = () => {
    const next = !reminder;
    setReminder(next);
    localStorage.setItem('yalal.checkin-reminder', next ? 'on' : 'off');
  };

  const temporaryTasks = useMemo(() => data?.tasks.filter((task) => task.kind === 'daily') ?? [], [data]);
  const weeklyTasks = useMemo(() => data?.tasks.filter((task) => task.kind === 'weekly') ?? [], [data]);

  if (loading) {
    return (
      <div className="rw rw-loading">
        <Spinner label={t('loading')} />
      </div>
    );
  }

  const checkin = data?.checkin;
  const countdownTarget = tab === 'weekly' ? weeklyTasks[0]?.periodEndsAt : temporaryTasks[0]?.periodEndsAt;
  const remaining = countdownTarget ? new Date(countdownTarget).getTime() - now : 0;

  const renderTask = (task: Task) => (
    <div key={task.key} className={`rw-task ${task.claimed ? 'is-claimed' : ''}`}>
      <span className="rw-task-art">
        <Icon name={task.icon} size={18} />
      </span>
      <div className="rw-task-main">
        <b>{task.title}</b>
        <span>{task.description}</span>
        <em>
          <CurrencyIcon code="DIAMOND" size={11} /> +{task.coins}
          {task.target > 1 ? ` · ${task.progress}/${task.target}` : ''}
        </em>
      </div>
      {task.claimed ? (
        <span className="rw-task-done">
          <Icon name="check" size={14} />
        </span>
      ) : task.completed ? (
        <button
          type="button"
          className="rw-go is-ready"
          onClick={() => void claimTask(task)}
          disabled={busy === task.key}
        >
          استلم
        </button>
      ) : (
        <button type="button" className="rw-go" onClick={() => navigate(taskDestination(task))}>
          اذهب
        </button>
      )}
    </div>
  );

  const benefits =
    tab === 'weekly' ? data?.benefits.weekly : tab === 'daily' ? data?.benefits.daily : data?.benefits.temporary;

  return (
    <div className="rw">
      <header className="rw-head">
        <button type="button" className="rw-head-btn" onClick={() => navigate(-1)} aria-label="رجوع">
          <Icon name="arrowRight" size={18} />
        </button>
        <h1>مركز المزايا</h1>
        <button
          type="button"
          className="rw-head-btn"
          onClick={() => navigate('/settings')}
          aria-label="مساعدة"
        >
          <Icon name="shield" size={16} />
        </button>
      </header>

      <div className="rw-hero">
        <span className="rw-hero-glow" aria-hidden="true" />
        <div className="rw-hero-top">
          <div>
            <b>إجمالي العملات المستلمة</b>
            <span className="rw-hero-coins">
              <CurrencyIcon code="DIAMOND" size={16} /> {(data?.coins ?? 0).toLocaleString('en-US')}
            </span>
          </div>
          <span className="rw-hero-badge">💎</span>
        </div>
        <div className="rw-cards">
          <span>بطاقة دردشة {data?.cards.chat ?? 0}</span>
          <span>صوت {data?.cards.audioMatch ?? 0}</span>
          <span>فيديو {data?.cards.videoMatch ?? 0}</span>
        </div>
      </div>

      <section className="rw-attend">
        <div className="rw-attend-head">
          <b>
            <Icon name="calendar" size={15} /> تسجيل حضور المبتدئين
          </b>
          <button
            type="button"
            className={`rw-switch ${reminder ? 'is-on' : ''}`}
            onClick={toggleReminder}
            aria-label="تذكير"
          >
            <i />
          </button>
        </div>
        <p className="rw-attend-hint">🔥 سجّل حضورك 7 أيام للحصول على هدايا فاخرة</p>

        <div className="rw-days">
          {checkin?.days.map((day) => (
            <div
              key={day.day}
              className={`rw-day ${day.claimed ? 'is-claimed' : ''} ${day.isToday ? 'is-today' : ''} ${
                day.isGrand ? 'is-grand' : ''
              }`}
            >
              <span className="rw-day-label">{day.isToday ? 'ToDay' : `Day${day.day}`}</span>
              <span className="rw-day-gift">{day.isGrand ? '🎁' : '💎'}</span>
              <b>{day.coins > 0 ? day.coins : '🎀'}</b>
              <em>{day.claimed ? 'فانت' : day.isToday ? 'اليوم' : 'قادم'}</em>
            </div>
          ))}
        </div>

        <button
          type="button"
          className="rw-checkin"
          onClick={() => void claimCheckin()}
          disabled={!checkin?.canClaim || busy === 'checkin'}
        >
          {checkin?.todayClaimed
            ? 'تم تسجيل حضور اليوم ✓'
            : checkin?.weekComplete
              ? 'أكملت الأسبوع — عُد غداً'
              : busy === 'checkin'
                ? '...'
                : 'تسجيل حضور'}
        </button>
        <span className="rw-attend-reset">
          يتجدد بعد {clock(new Date(checkin?.resetsAt ?? Date.now()).getTime() - now)}
        </span>
      </section>

      <div className="rw-tabs" role="tablist">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={`rw-tab ${tab === item.key ? 'active' : ''}`}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="rw-timer">
        <Icon name="clock" size={14} />
        <b>{clock(remaining)}</b>
      </div>

      {benefits?.length ? (
        <div className="rw-benefits">
          {benefits.map((benefit) => (
            <div key={benefit.key} className="rw-benefit">
              <span className="rw-benefit-art">
                <Icon name="sparkle" size={16} />
              </span>
              <div>
                <b>{benefit.title}</b>
                <span>{benefit.description}</span>
              </div>
              <em>{benefit.hours >= 24 ? `${Math.round(benefit.hours / 24)} يوم` : `${benefit.hours} ساعة`}</em>
            </div>
          ))}
        </div>
      ) : null}

      <div className="rw-tasks">
        {tab === 'weekly'
          ? weeklyTasks.map(renderTask)
          : tab === 'temporary'
            ? temporaryTasks.map(renderTask)
            : null}
        {tab === 'daily' && !benefits?.length ? (
          <EmptyState icon="sparkle" title="لا توجد مزايا يومية الآن" />
        ) : null}
      </div>

      <section className="rw-history">
        <h2>
          <Icon name="chart" size={15} /> سجل المكافآت
        </h2>
        {data?.history.length ? (
          <div className="rw-history-list">
            {data.history.map((row, index) => (
              <div key={`${row.type}-${row.createdAt}-${index}`} className="rw-history-row">
                <span>{HISTORY_LABELS[row.type] ?? row.type}</span>
                <b>+{row.amount.toLocaleString('en-US')}</b>
                <em>{new Date(row.createdAt).toLocaleDateString('ar-IQ')}</em>
              </div>
            ))}
          </div>
        ) : (
          <p className="rw-empty">لا توجد مكافآت بعد — ابدأ بتسجيل الحضور</p>
        )}
      </section>

      <div className="rw-links">
        <button type="button" onClick={() => navigate('/invite')}>
          <Icon name="gift" size={16} /> دعوة الأصدقاء
        </button>
        <button type="button" onClick={() => navigate('/wallet')}>
          <Icon name="wallet" size={16} /> المحفظة
        </button>
        <button type="button" onClick={() => navigate('/leaderboards')}>
          <Icon name="trophy" size={16} /> الترتيب
        </button>
      </div>
    </div>
  );
}
