/**
 * شارة ROYAL — the member's royal tier drawn **next to the name**, exactly like
 * the VIP badge.
 *
 * The five tiers are five separate badges in `web/public/royal/badges/`: one
 * metallic royal badge per tier, all with the same crown silhouette, the same
 * ROYAL lettering and the same size, and each with its own metal and jewels
 * (ROYAL 1 rose gold → ROYAL 5 imperial red). They are transparent vector
 * artwork — no card, no frame, no background — so the badge sits on any colour
 * and stays sharp at every size.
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
import { useRoyalTiers } from '../lib/royalTiers';
import { RoyalInfoCard } from './RoyalCrownSheet';

/** The badge artwork of a tier (0 → none). */
export function royalBadgeArt(tier: number): string | null {
  const n = Math.floor(Number(tier) || 0);
  if (n < 1 || n > 5) return null;
  return `/royal/badges/royal-${n}.svg`;
}

export function RoyalBadge({
  tier,
  size = 18,
  className,
  label,
}: {
  /** The worn tier (0 / undefined = ROYAL 0, no badge). */
  tier?: number | null;
  /** The badge's height in px; its width follows the artwork's own ratio. */
  size?: number;
  className?: string;
  label?: string;
}) {
  const view = useRoyalTiers();
  const [open, setOpen] = useState(false);
  const n = Math.floor(Number(tier ?? view?.tier ?? 0)) || 0;
  const art = royalBadgeArt(n);
  if (!n || !art) return null;
  const item = view?.tiers.find((entry) => entry.tier === n) ?? null;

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
      </button>
      <RoyalInfoCard tier={open ? n : null} onClose={() => setOpen(false)} />
    </>
  );
}
