/**
 * «الوظائف شائعة الاستخدام» — the tiles under the VIP card of the royal profile.
 *
 * The list itself is data: `GET /api/profile/functions` returns only the tiles
 * the signed-in member may use (the server filters by the permissions the
 * account really holds), so granting or revoking a permission shows or hides a
 * tile without any client change. Nothing here touches a wallet.
 */
import { useNavigate } from 'react-router-dom';
import { Icon } from '../../lib/ui';

export interface ProfileFunction {
  key: string;
  nameAr: string;
  nameEn: string;
  icon: string;
  url: string;
  permission: string | null;
  kind: string;
}

/**
 * One real icon per administrative tile. The admin sections were all rendered with
 * the same generic shield before, so the grid was unreadable; this map gives every
 * section its own shape while the row's stored `icon` stays the fallback for tiles
 * the admin creates later.
 */
const ADMIN_TILE_ICONS: Record<string, string> = {
  admin_rooms: 'mic',
  admin_users: 'users',
  admin_staff: 'userCheck',
  admin_agents: 'briefcase',
  admin_gifts: 'gift',
  admin_store: 'shoppingBag',
  admin_cards: 'frame',
  admin_vip: 'crown',
  admin_events: 'calendar',
  admin_recharge: 'wallet',
  admin_music: 'music',
  admin_games: 'game',
  admin_calls: 'phone',
  admin_chat: 'chat',
  admin_security: 'shieldCheck',
  admin_reports: 'chart',
  admin_catalogs: 'layers',
};

/** The built-in tiles that ship their own glossy artwork. */
const ART_KEYS = [
  'agency_center',
  'charm_level',
  'wealth_level',
  'backpack',
  'customer_service',
  'badge',
  'gift_gallery',
  'store',
  'events_center',
  'duo_space',
  'close_friends',
];

/** Glossy 3D-style artwork, one per built-in tile (pure inline SVG). */
function FunctionArt({ tileKey }: { tileKey: string }) {
  switch (tileKey) {
    case 'agency_center':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-house" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#c084fc" />
              <stop offset="1" stopColor="#5b21b6" />
            </linearGradient>
          </defs>
          <path d="M8 22 24 8l16 14v18a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2Z" fill="url(#fn-house)" />
          <path d="M8 22 24 8l16 14Z" fill="#e9d5ff" opacity=".55" />
          <rect x="19" y="28" width="10" height="14" rx="2" fill="#2e1065" />
          <circle cx="24" cy="24" r="2.4" fill="#fde68a" />
        </svg>
      );
    case 'charm_level':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-heart" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#86efac" />
              <stop offset="1" stopColor="#15803d" />
            </linearGradient>
          </defs>
          <path
            d="M24 40S8 30 8 19a8 8 0 0 1 16-3 8 8 0 0 1 16 3c0 11-16 21-16 21Z"
            fill="url(#fn-heart)"
          />
          <path d="M14 16a5 5 0 0 1 5-5" stroke="#dcfce7" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'wealth_level':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-cup" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff1b8" />
              <stop offset=".5" stopColor="#fbbf24" />
              <stop offset="1" stopColor="#b45309" />
            </linearGradient>
          </defs>
          <path d="M13 9h22v9a11 11 0 0 1-22 0Z" fill="url(#fn-cup)" />
          <path d="M13 12H8v4a7 7 0 0 0 7 7M35 12h5v4a7 7 0 0 1-7 7" stroke="#fbbf24" strokeWidth="2.6" fill="none" />
          <rect x="21" y="28" width="6" height="7" fill="#b45309" />
          <rect x="15" y="35" width="18" height="5" rx="2" fill="url(#fn-cup)" />
          <circle cx="24" cy="16" r="3" fill="#fff7d6" opacity=".7" />
        </svg>
      );
    case 'backpack':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-bag" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#7dd3fc" />
              <stop offset="1" stopColor="#1d4ed8" />
            </linearGradient>
          </defs>
          <path d="M16 16v-3a8 8 0 0 1 16 0v3" stroke="#1e3a8a" strokeWidth="3" fill="none" />
          <rect x="10" y="15" width="28" height="27" rx="9" fill="url(#fn-bag)" />
          <rect x="16" y="26" width="16" height="10" rx="4" fill="#0b2a6b" />
          <rect x="20" y="29" width="8" height="4" rx="2" fill="#bae6fd" />
        </svg>
      );
    case 'customer_service':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-case" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fde68a" />
              <stop offset="1" stopColor="#b45309" />
            </linearGradient>
          </defs>
          <rect x="7" y="17" width="34" height="21" rx="5" fill="url(#fn-case)" />
          <path d="M18 17v-4a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v4" stroke="#92400e" strokeWidth="2.6" fill="none" />
          <rect x="20" y="24" width="8" height="6" rx="2" fill="#fff7d6" />
        </svg>
      );
    case 'badge':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-medal" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff3c4" />
              <stop offset="1" stopColor="#d97706" />
            </linearGradient>
          </defs>
          <path d="M18 6h12l-3 12h-6Z" fill="#7c3aed" />
          <circle cx="24" cy="27" r="13" fill="url(#fn-medal)" />
          <circle cx="24" cy="27" r="8.5" fill="#8b5cf6" opacity=".85" />
          <path d="m24 21 2 4 4 .6-3 3 .7 4.4-3.7-2-3.7 2L21 28.6l-3-3 4-.6Z" fill="#fff7d6" />
        </svg>
      );
    case 'gift_gallery':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-gift" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#f9a8d4" />
              <stop offset="1" stopColor="#be185d" />
            </linearGradient>
          </defs>
          <rect x="9" y="18" width="30" height="22" rx="4" fill="url(#fn-gift)" />
          <rect x="6" y="13" width="36" height="7" rx="3" fill="#fbcfe8" />
          <rect x="21" y="13" width="6" height="27" fill="#fde68a" />
          <path d="M24 13c-6-8-13-4-9 0Zm0 0c6-8 13-4 9 0Z" fill="#fbbf24" />
        </svg>
      );
    case 'store':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-shop" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fca5a5" />
              <stop offset="1" stopColor="#b91c1c" />
            </linearGradient>
          </defs>
          <path d="M9 20h30v20a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2Z" fill="url(#fn-shop)" />
          <path d="M7 12h34l-3 8H10Z" fill="#fee2e2" />
          <rect x="19" y="28" width="10" height="14" rx="2" fill="#450a0a" />
          <circle cx="24" cy="22" r="2.2" fill="#fde68a" />
        </svg>
      );
    case 'events_center':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-flag" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#fef08a" />
              <stop offset="1" stopColor="#ca8a04" />
            </linearGradient>
          </defs>
          <rect x="12" y="6" width="3.4" height="36" rx="1.7" fill="#a16207" />
          <path d="M15 8h20l-4 7 4 7H15Z" fill="url(#fn-flag)" />
          <circle cx="15" cy="7" r="3" fill="#fde68a" />
        </svg>
      );
    case 'duo_space':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-duo" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fbcfe8" />
              <stop offset="1" stopColor="#db2777" />
            </linearGradient>
          </defs>
          <path d="M18 36S7 29 7 21a6 6 0 0 1 11-3 6 6 0 0 1 11 3c0 8-11 15-11 15Z" fill="url(#fn-duo)" opacity=".9" />
          <path d="M31 39S22 33.6 22 27a5 5 0 0 1 9-2.4A5 5 0 0 1 40 27c0 6.6-9 12-9 12Z" fill="#f472b6" />
        </svg>
      );
    case 'close_friends':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-sprout" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#bef264" />
              <stop offset="1" stopColor="#4d7c0f" />
            </linearGradient>
          </defs>
          <path d="M24 40V22" stroke="#4d7c0f" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M24 24c-10 0-14-6-14-12 8 0 14 4 14 12Z" fill="url(#fn-sprout)" />
          <path d="M24 28c10 0 14-6 14-12-8 0-14 4-14 12Z" fill="#65a30d" />
          <path d="M14 40h20" stroke="#a16207" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    default:
      return null;
  }
}

export function ProfileFunctions({
  items,
  onGifts,
}: {
  items: ProfileFunction[];
  /** The gift gallery is a section of this same page, not a route. */
  onGifts: () => void;
}) {
  const navigate = useNavigate();
  if (!items.length) return null;
  const open = (item: ProfileFunction) => {
    if (item.url === '#gifts') {
      onGifts();
      return;
    }
    navigate(item.url.startsWith('/') ? item.url : '/');
  };
  return (
    <div className="rpv2-functions">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          className={`rpv2-fn${item.kind === 'admin' ? ' is-admin' : ''}`}
          onClick={() => open(item)}
        >
          <span className="rpv2-fn-art">
            {ART_KEYS.includes(item.key) ? (
              <FunctionArt tileKey={item.key} />
            ) : (
              <Icon name={ADMIN_TILE_ICONS[item.key] ?? item.icon} size={22} />
            )}
          </span>
          <span className="rpv2-fn-label">{item.nameAr || item.nameEn}</span>
        </button>
      ))}
    </div>
  );
}
