import { assetUrl } from '../../lib/api';

/**
 * The companion's picture. A companion only shows a photograph after an admin
 * attached a licensed one; until then the app draws a neutral monogram marked
 * «صورة مؤقتة» — never a generated or cartoon face, because the product requires
 * real, licensed photographs.
 */
export default function CompanionAvatar({
  name,
  avatarUrl,
  size = 56,
  className = '',
}: {
  name: string;
  avatarUrl: string | null;
  size?: number;
  className?: string;
}) {
  const style = { width: size, height: size };
  if (avatarUrl) {
    return (
      <img
        className={`ac-avatar ${className}`}
        style={style}
        src={assetUrl(avatarUrl)}
        alt={name}
        loading="lazy"
        decoding="async"
      />
    );
  }
  return (
    <span
      className={`ac-avatar ac-avatar-pending ${className}`}
      style={style}
      title="صورة مؤقتة — بانتظار رفع صورة مرخّصة"
      aria-label={`${name} — صورة مؤقتة`}
    >
      <span style={{ fontSize: Math.round(size * 0.4) }}>{name.trim().charAt(0)}</span>
    </span>
  );
}
