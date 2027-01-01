import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { BadgeChip } from './BadgeArt';
import type { BadgeDesign } from '../../lib/badges';

/**
 * الوسام بجانب الاسم — the badge a member wears, shown beside the name.
 *
 * It reads the public badge payload of that account (`GET /api/badges/users/:id`)
 * so the same component works on the member's own profile and on another
 * member's page. Nothing is trusted from the client: the worn badge is the one
 * the server resolved from `users.primary_badge_key`.
 */

interface Primary {
  key: string;
  nameAr: string;
  rarity: string;
  design: BadgeDesign;
}

export function PrimaryBadgeChip({
  userId,
  size = 20,
  link = true,
}: {
  userId: string;
  size?: number;
  link?: boolean;
}) {
  const [primary, setPrimary] = useState<Primary | null>(null);

  useEffect(() => {
    let alive = true;
    if (!userId) return () => undefined;
    api<{ primary: Primary | null }>(`/badges/users/${userId}`)
      .then((data) => {
        if (alive) setPrimary(data.primary ?? null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [userId]);

  if (!primary) return null;

  const chip = <BadgeChip badge={primary} size={size} />;
  if (!link) return chip;
  return (
    <Link to="/badges" className="badge-name-link" title={`${primary.nameAr} — مركز الأوسمة`}>
      {chip}
    </Link>
  );
}
