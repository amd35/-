import { Icon } from '../../lib/ui';
import { CurrencyIcon } from '../CurrencyIcon';
import type { GamesHubOverview, HubTask } from '../../lib/gamesHub';

/**
 * «المهام والجوائز» — the strip at the top of the games section.
 *
 * Every row is a real task with the member's own progress: the reward center's
 * daily/weekly tasks and the three games' missions (the dice re-roll and the win
 * missions included). The claim button posts to the route that owns that reward,
 * and the server re-reads the progress before paying, so a row can never be
 * claimed twice and nothing here is a placeholder.
 */
function TaskRow({
  task,
  busy,
  onClaim,
}: {
  task: HubTask;
  busy: string | null;
  onClaim: (task: HubTask) => void;
}) {
  const percent = task.target > 0 ? Math.min(100, Math.round((task.progress / task.target) * 100)) : 0;
  const done = task.completed;
  const state = task.claimed ? 'claimed' : done ? 'ready' : 'progress';

  return (
    <li className={`gh-task-row is-${state}`}>
      <span className="gh-task-ico" aria-hidden="true">
        <Icon name={task.period === 'weekly' ? 'calendar' : task.game === 'ludo' ? 'game' : 'trophy'} size={15} />
      </span>

      <span className="gh-task-body">
        <span className="gh-task-top">
          <b>{task.title}</b>
          <span className="gh-task-reward">
            <CurrencyIcon code={task.currency === 'gold' ? 'GOLD' : 'DIAMOND'} size={12} />
            {task.reward}
          </span>
        </span>
        <span className="gh-task-hint">{task.hint}</span>
        <span className="gh-task-bar">
          <i style={{ width: `${percent}%` }} />
        </span>
        <span className="gh-task-count" dir="ltr">
          {task.progress} / {task.target}
        </span>
      </span>

      <button
        type="button"
        className={`gh-task-claim${done && !task.claimed ? ' is-ready' : ''}`}
        disabled={!done || task.claimed || busy === task.id}
        onClick={() => onClaim(task)}
      >
        {task.claimed ? 'مستلمة' : busy === task.id ? '…' : done ? 'استلام' : `${percent}%`}
      </button>
    </li>
  );
}

function TaskGroup({
  title,
  hint,
  icon,
  tasks,
  busy,
  onClaim,
}: {
  title: string;
  hint: string;
  icon: string;
  tasks: HubTask[];
  busy: string | null;
  onClaim: (task: HubTask) => void;
}) {
  if (!tasks.length) return null;
  const ready = tasks.filter((task) => task.completed && !task.claimed).length;

  return (
    <div className="gh-glass gh-group">
      <div className="gh-group-head">
        <span className="gh-group-ico" aria-hidden="true">
          <Icon name={icon} size={15} />
        </span>
        <span className="gh-group-copy">
          <b>{title}</b>
          <span>{hint}</span>
        </span>
        {ready > 0 ? <span className="gh-group-badge">{ready} جاهزة</span> : null}
      </div>
      <ul className="gh-task-list">
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} busy={busy} onClaim={onClaim} />
        ))}
      </ul>
    </div>
  );
}

export function GamesTasks({
  hub,
  busy,
  onClaim,
  onLoginClaim,
}: {
  hub: GamesHubOverview;
  busy: string | null;
  onClaim: (task: HubTask) => void;
  onLoginClaim: () => void;
}) {
  const { tasks, login, config } = hub;
  const nothing =
    !tasks.daily.length && !tasks.weekly.length && !tasks.dice.length && !tasks.wins.length;

  return (
    <section className="gh-block" aria-label="المهام والجوائز">
      <div className="gh-block-head">
        <span className="gh-block-title">
          <span className="gh-sec-icon" aria-hidden="true">
            <Icon name="checkCheck" size={15} />
          </span>
          المهام والجوائز
        </span>
        {hub.claimable > 0 ? <span className="gh-block-tag">{hub.claimable} مكافأة جاهزة</span> : null}
      </div>

      {config.tasks.login ? (
        <div className="gh-glass gh-login">
          <div className="gh-group-head">
            <span className="gh-group-ico" aria-hidden="true">
              <Icon name="calendar" size={15} />
            </span>
            <span className="gh-group-copy">
              <b>مكافآت تسجيل الدخول</b>
              <span>
                {login.weekName} · اليوم {login.day} من 7
              </span>
            </span>
            <button
              type="button"
              className={`gh-task-claim${login.canClaim ? ' is-ready' : ''}`}
              disabled={!login.canClaim || busy === 'login'}
              onClick={onLoginClaim}
            >
              {login.todayClaimed ? 'استلمت اليوم' : busy === 'login' ? '…' : 'استلام'}
            </button>
          </div>
          <ol className="gh-login-days">
            {login.days.map((day) => (
              <li
                key={day.day}
                className={`${day.claimed ? 'is-claimed' : ''}${day.isToday ? ' is-today' : ''}`}
                title={day.label}
              >
                <b>{day.day}</b>
                <span>{day.coins > 0 ? day.coins : '🎁'}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {config.tasks.daily ? (
        <TaskGroup
          title="المهام اليومية"
          hint="تتجدد كل يوم بمنتصف الليل بتوقيت بغداد"
          icon="check"
          tasks={tasks.daily}
          busy={busy}
          onClaim={onClaim}
        />
      ) : null}

      {config.tasks.dice ? (
        <TaskGroup
          title="مكافآت لعب النرد"
          hint="إعادة رمي النرد على طاولة اللودو"
          icon="game"
          tasks={tasks.dice}
          busy={busy}
          onClaim={onClaim}
        />
      ) : null}

      {config.tasks.wins ? (
        <TaskGroup
          title="مكافآت الفوز بالمباريات"
          hint="كل فوز في أي لعبة يقرّبك من المكافأة"
          icon="trophy"
          tasks={tasks.wins}
          busy={busy}
          onClaim={onClaim}
        />
      ) : null}

      {config.tasks.weekly ? (
        <TaskGroup
          title="المهام الأسبوعية"
          hint="تتجدد كل يوم اثنين — مكافآتها أكبر"
          icon="calendar"
          tasks={tasks.weekly}
          busy={busy}
          onClaim={onClaim}
        />
      ) : null}

      {nothing && !config.tasks.login ? (
        <p className="gh-empty">لا توجد مهام متاحة الآن — الإدارة تعيد ضبطها قريباً.</p>
      ) : null}
    </section>
  );
}
