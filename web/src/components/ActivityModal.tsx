import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { assetUrl } from '../lib/api';
import {
  activityText,
  fetchRanking,
  PERIODS,
  type ActivityItem,
  type ActivityPeriod,
  type ActivityRanking,
  type RankingEntry,
} from '../lib/activities';
import { useI18n } from '../lib/i18n';
import { Avatar, formatCoins, Icon } from '../lib/ui';

const REFRESH_MS = 30_000;

function periodKey(period: ActivityPeriod): string {
  if (period === 'weekly') return 'actWeekly';
  if (period === 'monthly') return 'actMonthly';
  return 'actDaily';
}

function EntryRow({
  entry,
  prize,
  kind,
}: {
  entry: RankingEntry;
  prize?: { title: string; coins: number };
  kind: ActivityItem['kind'];
}) {
  const { t } = useI18n();
  const subtitle =
    kind === 'room' && entry.subtitle ? `${t('actRoomOwner')}: ${entry.subtitle}` : null;

  return (
    <div className={`activity-row ${entry.rank <= 3 ? `top-${entry.rank}` : ''} ${entry.isMe ? 'is-me' : ''}`}>
      <span className="activity-row-rank">{entry.rank}</span>
      {entry.coverUrl ? (
        <img className="activity-row-cover" src={assetUrl(entry.coverUrl)} alt="" loading="lazy" />
      ) : (
        <Avatar user={{ displayName: entry.name, avatarUrl: entry.avatarUrl }} size={40} />
      )}
      <span className="activity-row-main">
        <span className="activity-row-name">
          {entry.name}
          {entry.isMe ? <em className="activity-row-me">{t('actMe')}</em> : null}
        </span>
        <span className="tiny muted">
          ID: {entry.code}
          {subtitle ? ` · ${subtitle}` : ''}
        </span>
      </span>
      <span className="activity-row-side">
        <span className="activity-row-value">
          <strong>{formatCoins(entry.value)}</strong>
          <span className="tiny muted">{t('coins')}</span>
        </span>
        {prize ? (
          <span className="activity-row-prize" title={prize.title}>
            🏆 {formatCoins(prize.coins)}
          </span>
        ) : null}
      </span>
    </div>
  );
}

/**
 * The activity window opened from a home banner: live daily / weekly / monthly
 * ranking straight from the database, the prizes of every rank, and the caller's
 * own row even when it is outside the top 100.
 */
export default function ActivityModal({
  activity,
  onClose,
}: {
  activity: ActivityItem;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const [period, setPeriod] = useState<ActivityPeriod>('daily');
  const [ranking, setRanking] = useState<ActivityRanking | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    const load = async (quiet: boolean) => {
      if (!quiet) setLoading(true);
      try {
        const data = await fetchRanking(activity.kind, period);
        if (cancelled) return;
        setRanking(data);
        setError(null);
      } catch (err) {
        if (!cancelled) setError((err as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load(false);
    // Rankings move with real payments and gifts, so the open window keeps itself current.
    const timer = window.setInterval(() => {
      if (!document.hidden) void load(true);
    }, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activity.kind, period]);

  const title = activityText(lang, activity.titleAr, activity.titleEn);
  const body = activityText(lang, activity.bodyAr, activity.bodyEn);
  const hero = activity.media[0];
  const prizes = ranking?.prizes ?? [];
  const prizeFor = (rank: number) => {
    const prize = prizes.find((item) => item.rank === rank);
    if (!prize) return undefined;
    return { title: activityText(lang, prize.titleAr, prize.titleEn), coins: prize.coins };
  };
  const top = (ranking?.entries ?? []).filter((entry) => entry.rank <= 100);
  const me = ranking?.me ?? null;

  return createPortal(
    <div className="overlay center" onClick={onClose} role="presentation">
      <div
        className="dialog activity-dialog"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="activity-modal-hero">
          {hero ? (
            hero.mediaType === 'video' ? (
              <video src={assetUrl(hero.mediaUrl)} autoPlay muted loop playsInline preload="metadata" />
            ) : (
              <img src={assetUrl(hero.mediaUrl)} alt="" />
            )
          ) : null}
          <span className="activity-modal-hero-scrim" aria-hidden />
          <button
            type="button"
            className="icon-btn plain activity-modal-close"
            onClick={onClose}
            aria-label={t('close')}
          >
            <Icon name="x" size={18} />
          </button>
          <div className="activity-modal-head">
            <span className="activity-banner-kicker">
              <span className="activity-banner-pulse" aria-hidden /> {t('actRankingTitle')}
            </span>
            <h2>{title}</h2>
            {body ? <p className="tiny">{body}</p> : null}
          </div>
        </div>

        <div className="activity-modal-body">
          <div className="activity-periods" role="tablist">
            {PERIODS.map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={period === item}
                className={`activity-period ${period === item ? 'active' : ''}`}
                onClick={() => setPeriod(item)}
              >
                {t(periodKey(item))}
              </button>
            ))}
            <span className="activity-auto tiny muted">
              <Icon name="refresh" size={12} /> {t('actAutoRefresh')}
            </span>
          </div>

          <div className="activity-stats">
            <div>
              <strong>{formatCoins(ranking?.stats.participants ?? 0)}</strong>
              <span>{t('actParticipants')}</span>
            </div>
            <div>
              <strong>{formatCoins(ranking?.stats.total ?? 0)}</strong>
              <span>{t('actTotalCoins')}</span>
            </div>
            <div>
              <strong>{formatCoins(top.length)}</strong>
              <span>{t('actTop100')}</span>
            </div>
          </div>

          {loading ? (
            <div className="activity-list">
              {[0, 1, 2, 3, 4].map((index) => (
                <div key={index} className="skeleton" style={{ height: 58 }} />
              ))}
            </div>
          ) : error ? (
            <div className="activity-empty tiny muted">{error}</div>
          ) : top.length === 0 ? (
            <div className="activity-empty">
              <Icon name="sparkle" size={22} />
              <span>{t('actEmpty')}</span>
            </div>
          ) : (
            <div className="activity-list">
              {top.map((entry) => (
                <EntryRow key={entry.id} entry={entry} prize={prizeFor(entry.rank)} kind={activity.kind} />
              ))}
            </div>
          )}
        </div>

        <div className="activity-modal-foot">
          <div className={`activity-me ${me ? '' : 'is-empty'}`}>
            {me ? (
              <>
                <span className="activity-me-rank">#{me.rank}</span>
                <Avatar user={{ displayName: me.name, avatarUrl: me.avatarUrl }} size={36} />
                <span className="activity-me-main">
                  <strong>{me.name}</strong>
                  <span className="tiny muted">
                    ID: {me.code} · {t('actYourRank')}
                  </span>
                </span>
                <span className="activity-me-value">
                  <strong>{formatCoins(me.value)}</strong>
                  <span className="tiny muted">{t('coins')}</span>
                </span>
                {prizeFor(me.rank) ? (
                  <span className="activity-row-prize" title={prizeFor(me.rank)!.title}>
                    🏆 {formatCoins(prizeFor(me.rank)!.coins)}
                  </span>
                ) : null}
              </>
            ) : (
              <span className="tiny muted">
                <strong style={{ display: 'block', color: 'var(--text)', fontSize: 13 }}>
                  {t('actNotRanked')}
                </strong>
                {t('actNotRankedHint')}
              </span>
            )}
          </div>
          <button type="button" className="btn btn-primary btn-block" onClick={onClose}>
            <Icon name="x" size={15} /> {t('close')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
