import { assetUrl } from '../../lib/api';

/** Shared types for the «العائلات» pages. */

export interface FamilySummary {
  id: string;
  name: string;
  description: string;
  logoUrl: string | null;
  badgeUrl: string | null;
  leaderId: string;
  leaderName: string;
  leaderAvatarUrl: string | null;
  members: number;
  diamonds: number;
  xp: number;
  points: number;
  level: number;
  nextLevelPoints: number;
  isActive: boolean;
  createdAt: string;
  rank: number | null;
}

export interface FamilyMemberItem {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  level: number;
  vip: import('../ProgressionBadges').VipInfo | null;
  role: FamilyRole;
  permissions: string[];
  contributions: number;
  spent: number;
  joinedAt: string;
}

export interface FamilyRequestItem {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  level: number;
  message: string;
  createdAt: string;
}

export interface FamilyMembership {
  role: FamilyRole;
  permissions: string[];
  canManageMembers: boolean;
  canApprove: boolean;
  canEdit: boolean;
  canChat: boolean;
}

export interface FamilyDetailResponse {
  family: FamilySummary;
  period: string;
  members: FamilyMemberItem[];
  me: FamilyMembership | null;
  requests: FamilyRequestItem[];
  myRequest: string | null;
  banned: boolean;
  events: { id: string; kind: string; userId: string | null; meta: Record<string, unknown>; createdAt: string }[];
}

export interface FamilyMessage {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  role: FamilyRole;
  body: string;
  createdAt: string;
}

export type FamilyRole = 'leader' | 'deputy' | 'supervisor' | 'member';

export const FAMILY_ROLE_LABEL: Record<FamilyRole, string> = {
  leader: 'قائد العائلة',
  deputy: 'نائب القائد',
  supervisor: 'مشرف',
  member: 'عضو',
};

export const FAMILY_ROLE_ICON: Record<FamilyRole, string> = {
  leader: '👑',
  deputy: '🛡️',
  supervisor: '⭐',
  member: '👤',
};

export function CrownMark({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 20" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id="family-crown" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#dcebf2" />
          <stop offset="45%" stopColor="#7cb2cd" />
          <stop offset="100%" stopColor="#244e6c" />
        </linearGradient>
      </defs>
      <path
        d="M2 5.5 7 9l5-6 5 6 5-3.5-2 11H4z"
        fill="url(#family-crown)"
        stroke="#1c3d54"
        strokeWidth="0.6"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="15.2" r="1.5" fill="#dcebf2" opacity="0.9" />
    </svg>
  );
}

export function FamilyLogo({
  url,
  name,
  size = 48,
  ring = 'rgba(138, 187, 211, 0.55)',
}: {
  url: string | null;
  name: string;
  size?: number;
  ring?: string;
}) {
  return (
    <span
      className="family-logo"
      style={{ width: size, height: size, boxShadow: `0 0 0 2px ${ring}, 0 10px 22px -14px ${ring}` }}
    >
      {url ? (
        <img src={assetUrl(url)} alt={name} loading="lazy" />
      ) : (
        <span className="family-logo-fallback">
          <CrownMark size={Math.round(size * 0.42)} />
        </span>
      )}
    </span>
  );
}
