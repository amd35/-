/**
 * «بطاقة رتبة ROYAL» — the royal information card, the counterpart of the VIP
 * card: the tier's name, the royal level that opens it, the member's own level
 * and progress towards the next tier, and the tier's privileges.
 *
 * It never shows the raw artwork in an image window: the tier is represented by
 * the crown emblem in the header (a badge), and everything else is text.
 * The tier is the member's real one, passed in from the seat / profile payload.
 */
import { Icon, Sheet, formatCoins } from '../lib/ui';
import { crownArtForTier, useRoyalTiers } from '../lib/royalTiers';

export function RoyalInfoCard({ tier, onClose }: { tier: number | null; onClose: () => void }) {
  const view = useRoyalTiers();
  const item = tier ? view?.tiers.find((entry) => entry.tier === tier) ?? null : null;
  /* The progress belongs to the caller's own tier only — for another member we
     show the tier itself and the level that opens it. */
  const own = Boolean(item && view?.tier === item.tier);
  const percent = own ? view?.percent ?? 0 : 0;
  const next = own ? view?.next ?? null : null;
  const points = view?.points ?? null;
  const art = item ? crownArtForTier(view?.tiers ?? [], item.tier) ?? item.crownUrl : null;

  return (
    <Sheet open={Boolean(item)} onClose={onClose} title={item?.nameAr ?? 'رتبة ROYAL'}>
      {item ? (
        <div className="royal-card">
          <header className="royal-card-head">
            <span className="royal-card-emblem">
              {art ? <img src={art} alt="" /> : <Icon name="crown" size={22} />}
            </span>
            <span className="royal-card-id">
              <b>{item.nameAr}</b>
              <em dir="ltr">ROYAL {item.tier}</em>
            </span>
            <span className="royal-card-tag">رتبة ملكية</span>
          </header>

          <div className="royal-card-facts">
            <span>
              <Icon name="crown" size={12} /> تفتح عند {formatCoins(item.points)} نقطة رويال
            </span>
            {own && points ? (
              <span>
                <Icon name="star" size={12} /> نقاطك {formatCoins(points.points)}
              </span>
            ) : null}
            <span>
              <Icon name="wallet" size={12} /> مكافأتها {formatCoins(item.rewardDiamonds)} ماسة
            </span>
          </div>

          {own && next ? (
            <div className="royal-card-progress">
              <div className="royal-card-bar">
                <i style={{ width: `${percent}%` }} />
              </div>
              <span>
                باقي {formatCoins(points?.pointsToNext ?? 0)} نقطة لـ {next.nameAr}
              </span>
            </div>
          ) : null}

          {item.privileges.length ? (
            <>
              <h3 className="royal-card-title">الامتيازات</h3>
              <ul className="royal-card-list">
                {item.privileges.map((line) => (
                  <li key={line}>
                    <Icon name="check" size={12} />
                    {line}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}
    </Sheet>
  );
}

/** Kept for the existing callers (a mic seat / the profile crown). */
export function RoyalCrownSheet({ tier, onClose }: { tier: number | null; onClose: () => void }) {
  return <RoyalInfoCard tier={tier} onClose={onClose} />;
}
