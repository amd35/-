import { Icon } from '../../lib/ui';

export type TaskState = 'locked' | 'claimable' | 'claimed';

/**
 * «بطاقة مهمة» — one task of the task center: its name, its description, the real
 * progress bar, the reward and the claim button. The state comes from the server
 * (`completed` + `claimed`), so a claimed task can never be claimed twice.
 */
export function TaskCard({
  title,
  hint,
  progress,
  target,
  reward,
  state,
  onClaim,
  busy,
}: {
  title: string;
  hint?: string;
  progress: number;
  target: number;
  reward: string;
  state: TaskState;
  onClaim?: () => void;
  busy?: boolean;
}) {
  const percent = target > 0 ? Math.min(100, Math.round((progress / target) * 100)) : 0;

  return (
    <article className={`tc-task is-${state}`}>
      <div className="tc-task-head">
        <b>{title}</b>
        <span className={`tc-chip is-${state}`}>
          {state === 'claimed' ? 'تم الاستلام' : state === 'claimable' ? 'جاهزة' : 'قيد التقدم'}
        </span>
      </div>
      {hint ? <p className="tc-task-hint">{hint}</p> : null}

      <div className="tc-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${percent}%` }} />
      </div>
      <div className="tc-task-foot">
        <span className="tc-task-count" dir="ltr">
          {Math.min(progress, target)} / {target}
        </span>
        <span className="tc-task-reward">
          <Icon name="gift" size={12} />
          {reward}
        </span>
        {state === 'claimed' ? (
          <span className="tc-task-done">
            <Icon name="check" size={12} /> مستلمة
          </span>
        ) : (
          <button
            type="button"
            className="tc-claim"
            disabled={state !== 'claimable' || busy}
            onClick={onClaim}
          >
            {state === 'claimable' ? 'Claim Reward' : 'أكمل المهمة'}
          </button>
        )}
      </div>
    </article>
  );
}
