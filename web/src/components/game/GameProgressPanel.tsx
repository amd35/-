import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { api } from '../../lib/api';
import { formatCoins, Icon, useToast } from '../../lib/ui';
import { CurrencyIcon } from '../CurrencyIcon';

/** The games that carry their own progression ladder. */
export type GameProgressKey = 'ludo' | 'jackaroo' | 'carrom';

export interface GameMission {
  key: string;
  title: string;
  hint: string;
  period: 'day' | 'week';
  target: number;
  progress: number;
  reward: number;
  currency: 'gold';
  claimed: boolean;
}

export interface GameAchievement {
  key: string;
  title: string;
  hint: string;
  target: number;
  progress: number;
  points: number;
  unlocked: boolean;
}

export interface GameProgress {
  game: GameProgressKey;
  name: string;
  accent: string;
  level: number;
  xp: number;
  levelStartXp: number;
  nextLevelXp: number | null;
  points: number;
  played: number;
  won: number;
  missions: GameMission[];
  achievements: GameAchievement[];
}

/** Percentage of a bar, clamped to 0..100 (a target of 0 counts as reached). */
function percent(value: number, target: number): number {
  if (!Number.isFinite(target) || target <= 0) return 100;
  const safe = Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.min(100, Math.round((safe / target) * 100)));
}

const PERIOD_LABEL: Record<GameMission['period'], string> = { day: 'يومية', week: 'أسبوعية' };

/**
 * «مستوى اللعبة ومهامها» — the per-game progression card (level + XP, achievement
 * points, the day/week missions with their gold reward, and the achievements strip).
 *
 * It reads one endpoint (`GET /api/game-progress/:game`) and renders **nothing at all**
 * while that data is missing — an unmounted route, a signed-out visitor or a failed
 * request must never leave an empty or broken card in the lobby.
 */
export function GameProgressPanel({ game }: { game: GameProgressKey }) {
  const toast = useToast();
  const [data, setData] = useState<GameProgress | null>(null);
  const [claiming, setClaiming] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    setClaiming(null);
    api<GameProgress>(`/game-progress/${encodeURIComponent(game)}`)
      .then((payload) => {
        // A route that is not mounted yet answers 404 (or a proxy HTML page): only a
        // real payload with a level and a missions list may draw the card.
        if (!alive) return;
        if (payload && typeof payload.level === 'number' && Array.isArray(payload.missions)) setData(payload);
      })
      .catch(() => {
        // Progression is a bonus panel: a failure simply keeps it off the screen.
      });
    return () => {
      alive = false;
    };
  }, [game]);

  const claim = useCallback(
    async (mission: GameMission) => {
      if (claiming) return;
      setClaiming(mission.key);
      try {
        const payload = await api<GameProgress & { goldBalance?: number }>(
          `/game-progress/${encodeURIComponent(game)}/missions/${encodeURIComponent(mission.key)}/claim`,
          { method: 'POST' }
        );
        if (payload && typeof payload.level === 'number' && Array.isArray(payload.missions)) setData(payload);
        toast.push(`تم استلام ${formatCoins(mission.reward)} ذهب`, 'success');
      } catch (error) {
        toast.push((error as Error).message, 'error');
      } finally {
        setClaiming(null);
      }
    },
    [claiming, game, toast]
  );

  // The server sends the game's own colour; every rule falls back to the app's gold token.
  const accentStyle = useMemo<CSSProperties | undefined>(() => {
    if (!data?.accent) return undefined;
    return { '--gp-accent': data.accent } as CSSProperties;
  }, [data?.accent]);

  if (!data) return null;

  const missions = data.missions ?? [];
  const achievements = data.achievements ?? [];
  const unlocked = achievements.filter((item) => item.unlocked).length;
  const level = Math.max(1, Math.min(50, Math.round(data.level || 1)));
  const maxed = data.nextLevelXp === null;
  const earnedInLevel = Math.max(0, data.xp - data.levelStartXp);
  const levelSpan = maxed ? 0 : Math.max(0, (data.nextLevelXp ?? 0) - data.levelStartXp);
  const levelPercent = maxed ? 100 : percent(earnedInLevel, levelSpan);

  return (
    <section
      className="gp-card"
      dir="rtl"
      style={accentStyle}
      aria-label="مستوى اللعبة ومهامها"
      data-game={game}
    >
      <header className="gp-head">
        <div className="gp-medal" aria-hidden="true">
          <b>{level}</b>
          <span>من 50</span>
        </div>

        <div className="gp-head-copy">
          <h3>مستوى اللعبة ومهامها</h3>
          <p>
            <span className="gp-game-name">{data.name || 'اللعبة'}</span>
            <span className="gp-dot" aria-hidden="true">
              •
            </span>
            {formatCoins(data.won)} فوز من {formatCoins(data.played)}
          </p>
        </div>

        <div className="gp-points">
          <Icon name="trophy" size={14} />
          <b>{formatCoins(data.points)}</b>
          <i>نقاط الإنجازات</i>
        </div>
      </header>

      <div className="gp-xp">
        <div className="gp-xp-row">
          <span>XP الحالي / المطلوب</span>
          <b dir="ltr">
            {formatCoins(data.xp)} / {maxed ? '—' : formatCoins(data.nextLevelXp ?? 0)}
          </b>
        </div>
        <div
          className="gp-bar"
          role="progressbar"
          aria-label="تقدّم المستوى"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={levelPercent}
        >
          <i style={{ width: `${levelPercent}%` }} />
        </div>
        {maxed ? <span className="gp-max">أعلى مستوى في اللعبة 👑</span> : null}
      </div>

      {missions.length ? (
        <div className="gp-block">
          <h4 className="gp-section-head">
            <Icon name="sparkle" size={13} /> مهام اللعبة
          </h4>
          <ul className="gp-missions">
            {missions.map((mission) => {
              const done = mission.claimed || mission.progress >= mission.target;
              const ready = !mission.claimed && mission.progress >= mission.target;
              const busy = claiming === mission.key;
              return (
                <li
                  key={mission.key}
                  className={`gp-mission ${mission.claimed ? 'gp-claimed' : ready ? 'gp-ready' : ''}`}
                >
                  <div className="gp-mission-top">
                    <div className="gp-mission-copy">
                      <b>{mission.title}</b>
                      {mission.hint ? <span>{mission.hint}</span> : null}
                    </div>
                    <em className="gp-period">{PERIOD_LABEL[mission.period] ?? 'يومية'}</em>
                  </div>

                  <div className="gp-mission-progress">
                    <div
                      className="gp-bar"
                      role="progressbar"
                      aria-label={mission.title}
                      aria-valuemin={0}
                      aria-valuemax={mission.target}
                      aria-valuenow={Math.min(mission.progress, mission.target)}
                    >
                      <i style={{ width: `${percent(mission.progress, mission.target)}%` }} />
                    </div>
                    <span className="gp-progress-text" dir="ltr">
                      {formatCoins(mission.progress)} / {formatCoins(mission.target)}
                    </span>
                  </div>

                  <div className="gp-mission-foot">
                    <span className="gp-reward">
                      <CurrencyIcon code={mission.currency === 'gold' ? 'GOLD' : 'DIAMOND'} size={14} />
                      <b>{formatCoins(mission.reward)}</b>
                      <em>ذهب</em>
                    </span>
                    <button
                      type="button"
                      className={`gp-claim ${mission.claimed ? 'gp-claimed' : ''}`}
                      disabled={mission.claimed || !done || busy}
                      onClick={() => void claim(mission)}
                    >
                      {mission.claimed ? 'تم الاستلام' : busy ? 'جارٍ الاستلام…' : 'استلام'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {achievements.length ? (
        <div className="gp-block">
          <h4 className="gp-section-head">
            <Icon name="star" size={13} /> الإنجازات
            <span className="gp-section-count" dir="ltr">
              {formatCoins(unlocked)} / {formatCoins(achievements.length)}
            </span>
          </h4>
          <ul className="gp-achievements">
            {achievements.map((achievement) => (
              <li
                key={achievement.key}
                className={`gp-achievement ${achievement.unlocked ? 'gp-unlocked' : ''}`}
                title={achievement.hint}
              >
                <span className="gp-achievement-glyph" aria-hidden="true">
                  <Icon name={achievement.unlocked ? 'trophy' : 'lock'} size={13} />
                </span>
                <b>{achievement.title}</b>
                {achievement.unlocked ? (
                  <em className="gp-achievement-points">
                    <Icon name="star" size={11} /> +{formatCoins(achievement.points)}
                  </em>
                ) : (
                  <em className="gp-achievement-progress" dir="ltr">
                    {formatCoins(achievement.progress)} / {formatCoins(achievement.target)}
                  </em>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

export default GameProgressPanel;
