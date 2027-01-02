import { assetUrl } from '../../lib/api';
import { formatCoins, Icon } from '../../lib/ui';
import type { ActivityChest, ActivitySectionInfo, ActivityState } from './types';

const REWARD_ICONS: Record<string, string> = {
  frame: 'frame',
  badge: 'shield',
  title: 'star',
  effect: 'sparkle',
};

/** The 3D chest: artwork uploaded by the admin, or the built-in gold chest. */
function ChestArt({ chest }: { chest: ActivityChest }) {
  return (
    <div className="act-chest-art" style={{ ['--accent' as string]: chest.accent }}>
      <span className="act-chest-glow" aria-hidden="true" />
      {chest.imageUrl ? (
        <img className="act-chest-img" src={assetUrl(chest.imageUrl)} alt={chest.name} />
      ) : (
        <span className="act-chest-3d" aria-hidden="true">
          <span className="act-chest-lid" />
          <span className="act-chest-body" />
          <span className="act-chest-lock" />
          <span className="act-chest-gems" />
        </span>
      )}
      <span className="act-spark s1" aria-hidden="true" />
      <span className="act-spark s2" aria-hidden="true" />
      <span className="act-spark s3" aria-hidden="true" />
    </div>
  );
}

/**
 * One activity's own ladder: its total, the next chest, every chest with its real
 * progress and the rewards this member already earned from this activity only.
 */
export function ActivityLadder({
  section,
  activity,
  busyChest,
  onClaim,
}: {
  section: ActivitySectionInfo;
  activity: ActivityState;
  busyChest: string | null;
  onClaim: (chest: ActivityChest) => void;
}) {
  const nextChest = activity.chests.find((chest) => !chest.claimed) ?? null;

  return (
    <>
      <section className={`act-hero${section.imageUrl ? ' with-image' : ''}`}>
        {section.imageUrl ? <img className="act-hero-img" src={assetUrl(section.imageUrl)} alt="" /> : null}
        <div className="act-hero-content">
          {section.imageUrl ? null : (
            <span className="act-hero-crown" aria-hidden="true">
              👑
            </span>
          )}
          <h2>{section.title}</h2>
          <p className="tiny">{section.subtitle}</p>
          <div className="act-total">
            <span className="tiny muted">إجمالي {activity.unit}</span>
            <b>{formatCoins(activity.progress)}</b>
          </div>
          {nextChest ? (
            <div className="act-next">
              <span className="tiny muted">
                الصندوق القادم: {nextChest.name} • يتبقى {formatCoins(nextChest.remaining)} ماسة
              </span>
              <div className="xp-track">
                <div className="xp-fill" style={{ width: `${Math.round(nextChest.percent * 100)}%` }} />
              </div>
            </div>
          ) : (
            <span className="act-complete">أكملت كل صناديق هذا النشاط 🎉</span>
          )}
        </div>
      </section>

      <section className="act-chests">
        {activity.chests.map((chest) => (
          <article
            key={chest.id}
            className={`act-chest-card${chest.claimed ? ' claimed' : ''}${chest.claimable ? ' claimable' : ''}`}
            style={{ ['--accent' as string]: chest.accent }}
          >
            <ChestArt chest={chest} />
            <div className="act-chest-info">
              <h3>{chest.name}</h3>
              <span className="tiny muted">{chest.subtitle || `${formatCoins(chest.threshold)} ماسة`}</span>
              <div className="act-bar">
                <div className="act-bar-fill" style={{ width: `${Math.round(chest.percent * 100)}%` }} />
              </div>
              <span className="act-bar-meta tiny muted">
                {Math.round(chest.percent * 100)}% • {formatCoins(chest.progress)} / {formatCoins(chest.threshold)}
              </span>
              <div className="act-rewards">
                {chest.rewards.map((reward) => (
                  <span key={reward.id} className={`act-reward kind-${reward.kind}`}>
                    {reward.imageUrl ? (
                      <img src={assetUrl(reward.imageUrl)} alt="" />
                    ) : (
                      <Icon name={REWARD_ICONS[reward.kind] ?? 'gift'} size={12} />
                    )}
                    {reward.name}
                  </span>
                ))}
              </div>
              <button
                type="button"
                className={`act-claim-btn${chest.claimable ? ' is-ready' : ''}`}
                disabled={!chest.claimable || busyChest === chest.id}
                onClick={() => onClaim(chest)}
              >
                {chest.claimed
                  ? 'تم الاستلام'
                  : chest.claimable
                    ? busyChest === chest.id
                      ? 'جارٍ الفتح…'
                      : 'افتح الصندوق'
                    : `يتبقى ${formatCoins(chest.remaining)}`}
              </button>
            </div>
          </article>
        ))}
        {!activity.chests.length ? (
          <span className="tiny muted">لا توجد صناديق في هذا النشاط حالياً.</span>
        ) : null}
      </section>

      {activity.myRewards.length ? (
        <section className="card">
          <h2 style={{ fontSize: 15, marginBottom: 8 }}>مكافآتي من هذا النشاط</h2>
          <div className="act-my-rewards">
            {activity.myRewards.map((reward) => (
              <span key={reward.id} className={`act-reward kind-${reward.kind}`}>
                {reward.imageUrl ? (
                  <img src={assetUrl(reward.imageUrl)} alt="" />
                ) : (
                  <Icon name={REWARD_ICONS[reward.kind] ?? 'gift'} size={13} />
                )}
                {reward.name}
              </span>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
