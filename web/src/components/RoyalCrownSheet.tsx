/**
 * «خانه التاج» — the crown panel. Tapping a member's ROYAL crown inside a room
 * or a game opens this sheet: the original crown artwork, its name, the royal
 * level that opens it and its privileges. The tier is the member's real one,
 * passed in from the seat / player payload — nothing here is stored twice.
 */
import { Icon, Sheet } from '../lib/ui';
import { useRoyalTiers } from '../lib/royalTiers';

export function RoyalCrownSheet({ tier, onClose }: { tier: number | null; onClose: () => void }) {
  const view = useRoyalTiers();
  const item = tier ? view?.tiers.find((entry) => entry.tier === tier) ?? null : null;

  return (
    <Sheet open={Boolean(item)} onClose={onClose} title={item?.nameAr ?? 'تاج الرويال'}>
      {item ? (
        <div className="royal-sheet">
          <div className="royal-sheet-art">
            <img src={item.crownUrl} alt={item.nameAr} />
          </div>
          <div className="royal-sheet-pills">
            <span>{item.nameEn || `ROYAL ${item.tier}`}</span>
            <span>
              <Icon name="crown" size={11} /> يفتح عند المستوى الملكي {item.minLevel}
            </span>
          </div>
          {item.privileges.length ? (
            <>
              <h3 className="royal-sheet-title">الامتيازات</h3>
              <ul className="royal-sheet-list">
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
