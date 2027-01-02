import { useMemo, useState } from 'react';
import { Icon } from '../../lib/ui';
import type { HubAchievement } from '../../lib/gamesHub';

/**
 * «الإنجازات» — one card per real achievement of the three games.
 *
 * The state comes from the server: `progress`/`target` are the member's own finished
 * matches and wins, `unlocked` means the points were already paid, and a locked card
 * keeps its progress so the member sees how close it is. Nothing is claimable here —
 * `gameProgress` pays an achievement the moment it is earned.
 */
const FILTERS = [
  { key: 'all', label: 'الكل' },
  { key: 'open', label: 'مفتوحة' },
  { key: 'locked', label: 'مقفلة' },
  { key: 'rare', label: 'نادرة' },
] as const;

type FilterKey = (typeof FILTERS)[number]['key'];

const isRare = (achievement: HubAchievement) => achievement.target >= 25;

export function GamesAchievements({ achievements }: { achievements: HubAchievement[] }) {
  const [filter, setFilter] = useState<FilterKey>('all');

  const shown = useMemo(() => {
    if (filter === 'open') return achievements.filter((item) => item.unlocked);
    if (filter === 'locked') return achievements.filter((item) => !item.unlocked);
    if (filter === 'rare') return achievements.filter(isRare);
    return achievements;
  }, [achievements, filter]);

  const unlocked = achievements.filter((item) => item.unlocked).length;

  return (
    <section className="gh-block" aria-label="الإنجازات">
      <div className="gh-block-head">
        <span className="gh-block-title">
          <span className="gh-sec-icon" aria-hidden="true">
            <Icon name="trophy" size={15} />
          </span>
          الإنجازات
        </span>
        <span className="gh-block-tag">
          {unlocked} / {achievements.length}
        </span>
      </div>

      <div className="gh-chips" role="group" aria-label="تصفية الإنجازات">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={filter === item.key ? 'on' : ''}
            onClick={() => setFilter(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {shown.length ? (
        <div className="gh-ach-grid">
          {shown.map((achievement) => (
            <article
              key={achievement.id}
              className={`gh-glass gh-ach${achievement.unlocked ? ' is-open' : ''}${
                isRare(achievement) ? ' is-rare' : ''
              }`}
            >
              <div className="gh-ach-head">
                <span className="gh-ach-medal" aria-hidden="true">
                  <Icon name={achievement.unlocked ? 'trophy' : 'lock'} size={16} />
                </span>
                <span className="gh-ach-copy">
                  <b>{achievement.title}</b>
                  <span>{achievement.gameName}</span>
                </span>
                {isRare(achievement) ? <span className="gh-ach-rare">نادرة</span> : null}
              </div>

              <p className="gh-ach-hint">{achievement.hint}</p>

              <div className="gh-ach-bar">
                <i style={{ width: `${achievement.percent}%` }} />
              </div>
              <div className="gh-ach-foot">
                <span dir="ltr">
                  {achievement.progress} / {achievement.target}
                </span>
                <span className="gh-ach-reward">
                  <Icon name="star" size={11} />
                  {achievement.points}
                </span>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="gh-empty">لا يوجد إنجاز في هذا التصنيف بعد.</p>
      )}
    </section>
  );
}
