/**
 * تاج الرويال — the member's ROYAL crown, worn **below** the photo (its upper
 * half resting on the bottom edge of the picture), only inside the rooms and
 * the games. Tapping it opens the crown panel (`RoyalCrownSheet`).
 *
 * The artwork is the member's own original file, used as-is: nothing is redrawn
 * or recoloured. The worn crown is `crown-N.webp` — the same artwork with the
 * card's background removed — so it sits on the picture as a transparent layer
 * with no cover behind it, and it is never placed over the face.
 *
 * The tier is the account's **real** royal tier: the caller's own one comes from
 * `GET /api/royal/tiers` (cached once per session), another member's one comes
 * from the API with their seat / profile payload. `0` means ROYAL 0 — no crown.
 */
import { crownArtForTier, useRoyalTiers } from '../lib/royalTiers';

/** The crown itself, as a transparent layer on the bottom edge of a photo. */
export function RoyalCrown({
  tier,
  className,
  onClick,
  label,
}: {
  tier?: number;
  className?: string;
  /** Opens the crown panel; without it the crown is a plain decorative layer. */
  onClick?: () => void;
  label?: string;
}) {
  const view = useRoyalTiers();
  const url = crownArtForTier(view?.tiers ?? [], tier ?? view?.tier ?? 0);
  if (!url) return null;
  const classes = `royal-crown${onClick ? ' is-tappable' : ''}${className ? ` ${className}` : ''}`;
  const style = { backgroundImage: `url(${url})` };

  if (!onClick) return <span className={classes} style={style} aria-hidden="true" />;

  return (
    <span
      className={classes}
      style={style}
      role="button"
      tabIndex={0}
      aria-label={label ?? 'تاج الرويال'}
      onClick={(event) => {
        // The crown sits inside a seat / avatar button: never open the profile too.
        event.stopPropagation();
        event.preventDefault();
        onClick();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.stopPropagation();
        event.preventDefault();
        onClick();
      }}
    />
  );
}
