/**
 * شارة ROYAL — the member's royal tier drawn **next to the name**, exactly like
 * the VIP badge: the crown artwork of the tier + «ROYAL n» in one luxurious pill.
 *
 * The tier is the account's **real** royal tier: the caller's own one comes from
 * `GET /api/royal/tiers` (cached once per session), another member's one comes
 * from the API with their seat / profile / message payload. `0` means ROYAL 0 —
 * nothing is drawn.
 *
 * Tapping it opens the royal information card (`RoyalInfoCard`): rank, level and
 * privileges — never the raw artwork in an image window.
 */
import { useState, type CSSProperties } from 'react';
import { crownArtForTier, useRoyalTiers } from '../lib/royalTiers';
import { RoyalInfoCard } from './RoyalCrownSheet';

export function RoyalBadge({
  tier,
  size = 15,
  className,
  label,
}: {
  /** The worn tier (0 / undefined = ROYAL 0, no badge). */
  tier?: number | null;
  /** Base size in px: the pill grows from it (name rows, seats, lists). */
  size?: number;
  className?: string;
  label?: string;
}) {
  const view = useRoyalTiers();
  const [open, setOpen] = useState(false);
  const n = Number(tier ?? view?.tier ?? 0);
  if (!n) return null;
  const item = view?.tiers.find((entry) => entry.tier === n) ?? null;
  const art = crownArtForTier(view?.tiers ?? [], n) ?? `/royal/crown-${n}.webp`;

  return (
    <>
      <button
        type="button"
        className={`royal-badge${className ? ` ${className}` : ''}`}
        style={{ '--royal-size': `${size}px` } as CSSProperties}
        onClick={(event) => {
          // The badge sits inside a seat / avatar / message button: it must
          // never open the profile behind it.
          event.stopPropagation();
          event.preventDefault();
          setOpen(true);
        }}
        aria-label={label ?? item?.nameAr ?? `ROYAL ${n}`}
        title={`${item?.nameAr ?? `ROYAL ${n}`} — اضغط لعرض الرتبة والامتيازات`}
      >
        <img className="royal-badge-art" src={art} alt="" loading="lazy" decoding="async" />
        <b>ROYAL {n}</b>
      </button>
      <RoyalInfoCard tier={open ? n : null} onClose={() => setOpen(false)} />
    </>
  );
}
