/**
 * «خانة الرويال» — the ROYAL card of the profile's counters.
 *
 * ROYAL is earned by **recharge only**: every 1,000,000 diamonds of paid recharge
 * add 250 points, and every 7,000 points open the next tier (1 → 7,000 …
 * 5 → 35,000). An account that never recharged shows «لم يُفتح بعد», so the card
 * never pretends a rank nobody earned.
 *
 * Everything comes from the server (`GET /api/royal/tiers`, read fresh on mount)
 * and the crown artwork is the member's own file, used as-is. Tapping the card
 * opens «خانه التاج» — the rank, the level that opens it and its privileges.
 */
import { useEffect, useState } from 'react';
import { formatCoins } from '../../lib/ui';
import { crownArtForTier, loadRoyalTiers, type RoyalTierView } from '../../lib/royalTiers';
import { RoyalInfoCard } from '../RoyalCrownSheet';

export function RoyalPointsCard() {
  const [view, setView] = useState<RoyalTierView | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    loadRoyalTiers(true)
      .then((next) => {
        if (alive) setView(next);
      })
      .catch(() => {
        /* The card falls back to its locked state instead of an empty shell. */
      });
    return () => {
      alive = false;
    };
  }, []);

  const points = view?.points ?? null;
  const tier = view?.tier ?? 0;
  const locked = tier === 0;
  const art = tier ? crownArtForTier(view?.tiers ?? [], tier) ?? `/royal/crown-${tier}.webp` : null;
  const percent = points?.percent ?? 0;
  const target = points?.nextTier ? points.nextPoints : points?.points ?? 0;
  const nextName = view?.next?.nameAr ?? null;

  const hint = locked
    ? `اجمع ${formatCoins(points?.perTier ?? 7000)} نقطة لفتح رويال 1 · كل 1,000,000 ماسة شحن = ${points?.perMillion ?? 250} نقطة`
    : nextName
      ? `باقي ${formatCoins(points?.pointsToNext ?? 0)} نقطة لـ ${nextName} · مكافأتها ${formatCoins(points?.nextRewardDiamonds ?? 0)} ماسة`
      : `أعلى رتبة رويال · مكافأتها ${formatCoins(points?.rewardDiamonds ?? 0)} ماسة`;

  return (
    <>
      <button
        type="button"
        className={`royal-points${locked ? ' is-locked' : ''}`}
        disabled={locked}
        onClick={() => setOpen(true)}
        aria-label="رويال"
      >
        <span className="royal-points-emblem">
          {art ? <img src={art} alt="" loading="lazy" decoding="async" /> : <span aria-hidden="true">👑</span>}
        </span>
        <span className="royal-points-body">
          <span className="royal-points-head">
            <b>رويال</b>
            <em>{locked ? 'لم يُفتح بعد' : `ROYAL ${tier}`}</em>
          </span>
          <span className="royal-points-line">
            <span dir="ltr">
              {formatCoins(points?.points ?? 0)} / {formatCoins(target)}
            </span>
            <span>نقطة</span>
          </span>
          <span className="royal-points-bar" aria-hidden="true">
            <i style={{ width: `${percent}%` }} />
          </span>
          <span className="royal-points-hint">{hint}</span>
        </span>
      </button>

      <RoyalInfoCard tier={open && !locked ? tier : null} onClose={() => setOpen(false)} />
    </>
  );
}
