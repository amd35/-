/**
 * تاج الرويال وشارة مستواه — the member's ROYAL crown, worn **above** the photo,
 * and the tier badge beside the name (profile and voice rooms).
 *
 * The artwork is the member's own original file (`/royal/royal-N.webp`), used
 * as-is: nothing is redrawn, recoloured or rescaled out of proportion. The crown
 * is cut out of the file with a soft radial fade so it sits on the picture as a
 * transparent layer, and it is never placed over the face.
 *
 * The tier is the account's **real** royal tier: the caller's own one comes from
 * `GET /api/royal/tiers` (cached once per session), another member's one comes
 * from the API with their seat / profile payload. `0` means ROYAL 0 — no crown.
 */
import { crownUrlForTier, useRoyalTiers } from '../lib/royalTiers';

function useTierCrown(tier?: number) {
  const view = useRoyalTiers();
  const value = tier ?? view?.tier ?? 0;
  return { tier: value, item: view?.tiers.find((entry) => entry.tier === value) ?? null };
}

/** The crown itself, as a transparent layer above a photo. */
export function RoyalCrown({ tier, className }: { tier?: number; className?: string }) {
  const view = useRoyalTiers();
  const url = crownUrlForTier(view?.tiers ?? [], tier ?? view?.tier ?? 0);
  if (!url) return null;
  return (
    <span
      className={`royal-crown${className ? ` ${className}` : ''}`}
      style={{ backgroundImage: `url(${url})` }}
      aria-hidden="true"
    />
  );
}

/** The tier badge beside the member's name on the profile. */
export function RoyalTierTag({ tier, className }: { tier?: number; className?: string }) {
  const { item } = useTierCrown(tier);
  if (!item) return null;
  return (
    <span
      className={`royal-name-badge${className ? ` ${className}` : ''}`}
      title={`${item.nameAr} — المستوى الملكي ${item.minLevel}`}
    >
      <span
        className="rt-tag-crown"
        style={{ backgroundImage: `url(${item.crownUrl})` }}
        aria-hidden="true"
      />
      {item.nameAr}
    </span>
  );
}

/** The compact tier badge beside a member's name on a room seat. */
export function RoyalSeatBadge({ tier }: { tier?: number }) {
  const { tier: value, item } = useTierCrown(tier);
  if (!item) return null;
  return (
    <span className="seat-royal" title={`${item.nameAr} — المستوى الملكي ${item.minLevel}`}>
      <span
        className="rt-tag-crown"
        style={{ backgroundImage: `url(${item.crownUrl})` }}
        aria-hidden="true"
      />
      <b dir="ltr">{value}</b>
    </span>
  );
}
