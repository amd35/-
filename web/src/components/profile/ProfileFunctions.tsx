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
              <stop offset="0" stopColor="#93c8ed" />
              <stop offset="1" stopColor="#2178b6" />
            </linearGradient>
          </defs>
          <path d="M8 22 24 8l16 14v18a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2Z" fill="url(#fn-house)" />
          <path d="M8 22 24 8l16 14Z" fill="#dbedf9" opacity=".55" />
          <rect x="19" y="28" width="10" height="14" rx="2" fill="#104265" />
          <circle cx="24" cy="24" r="2.4" fill="#aaccdd" />
        </svg>
      );
    case 'charm_level':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-heart" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#98c4dd" />
              <stop offset="1" stopColor="#27546e" />
            </linearGradient>
          </defs>
          <path
            d="M24 40S8 30 8 19a8 8 0 0 1 16-3 8 8 0 0 1 16 3c0 11-16 21-16 21Z"
            fill="url(#fn-heart)"
          />
          <path d="M14 16a5 5 0 0 1 5-5" stroke="#e2eff6" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'wealth_level':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-cup" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#cce1eb" />
              <stop offset=".5" stopColor="#5499cb" />
              <stop offset="1" stopColor="#2f668e" />
            </linearGradient>
          </defs>
          <path d="M13 9h22v9a11 11 0 0 1-22 0Z" fill="url(#fn-cup)" />
          <path d="M13 12H8v4a7 7 0 0 0 7 7M35 12h5v4a7 7 0 0 1-7 7" stroke="#5499cb" strokeWidth="2.6" fill="none" />
          <rect x="21" y="28" width="6" height="7" fill="#2f668e" />
          <rect x="15" y="35" width="18" height="5" rx="2" fill="url(#fn-cup)" />
          <circle cx="24" cy="16" r="3" fill="#e1eef4" opacity=".7" />
        </svg>
      );
    case 'backpack':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-bag" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#7dd3fc" />
              <stop offset="1" stopColor="#1d5bd8" />
            </linearGradient>
          </defs>
          <path d="M16 16v-3a8 8 0 0 1 16 0v3" stroke="#1e428a" strokeWidth="3" fill="none" />
          <rect x="10" y="15" width="28" height="27" rx="9" fill="url(#fn-bag)" />
          <rect x="16" y="26" width="16" height="10" rx="4" fill="#0b2b6b" />
          <rect x="20" y="29" width="8" height="4" rx="2" fill="#bae6fd" />
        </svg>
      );
    case 'customer_service':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-case" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#aaccdd" />
              <stop offset="1" stopColor="#2f668e" />
            </linearGradient>
          </defs>
          <rect x="7" y="17" width="34" height="21" rx="5" fill="url(#fn-case)" />
          <path d="M18 17v-4a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v4" stroke="#2c5674" strokeWidth="2.6" fill="none" />
          <rect x="20" y="24" width="8" height="6" rx="2" fill="#e1eef4" />
        </svg>
      );
    case 'badge':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-medal" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#d4e6ef" />
              <stop offset="1" stopColor="#3579aa" />
            </linearGradient>
          </defs>
          <path d="M18 6h12l-3 12h-6Z" fill="#46a0e1" />
          <circle cx="24" cy="27" r="13" fill="url(#fn-medal)" />
          <circle cx="24" cy="27" r="8.5" fill="#5c8ff6" opacity=".85" />
          <path d="m24 21 2 4 4 .6-3 3 .7 4.4-3.7-2-3.7 2L21 28.6l-3-3 4-.6Z" fill="#e1eef4" />
        </svg>
      );
    case 'gift_gallery':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-gift" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#afd6f2" />
              <stop offset="1" stopColor="#1e78b8" />
            </linearGradient>
          </defs>
          <rect x="9" y="18" width="30" height="22" rx="4" fill="url(#fn-gift)" />
          <rect x="6" y="13" width="36" height="7" rx="3" fill="#d2e8f8" />
          <rect x="21" y="13" width="6" height="27" fill="#aaccdd" />
          <path d="M24 13c-6-8-13-4-9 0Zm0 0c6-8 13-4 9 0Z" fill="#5499cb" />
        </svg>
      );
    case 'store':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-shop" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#edb4bc" />
              <stop offset="1" stopColor="#ad283a" />
            </linearGradient>
          </defs>
          <path d="M9 20h30v20a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2Z" fill="url(#fn-shop)" />
          <path d="M7 12h34l-3 8H10Z" fill="#f9e7e9" />
          <rect x="19" y="28" width="10" height="14" rx="2" fill="#400f16" />
          <circle cx="24" cy="22" r="2.2" fill="#aaccdd" />
        </svg>
      );
    case 'events_center':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-flag" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#aacdde" />
              <stop offset="1" stopColor="#31709d" />
            </linearGradient>
          </defs>
          <rect x="12" y="6" width="3.4" height="36" rx="1.7" fill="#2a5b7e" />
          <path d="M15 8h20l-4 7 4 7H15Z" fill="url(#fn-flag)" />
          <circle cx="15" cy="7" r="3" fill="#aaccdd" />
        </svg>
      );
    case 'duo_space':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-duo" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#d2e8f8" />
              <stop offset="1" stopColor="#2790db" />
            </linearGradient>
          </defs>
          <path d="M18 36S7 29 7 21a6 6 0 0 1 11-3 6 6 0 0 1 11 3c0 8-11 15-11 15Z" fill="url(#fn-duo)" opacity=".9" />
          <path d="M31 39S22 33.6 22 27a5 5 0 0 1 9-2.4A5 5 0 0 1 40 27c0 6.6-9 12-9 12Z" fill="#7cbcea" />
        </svg>
      );
    case 'close_friends':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="fn-sprout" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#7cb8db" />
              <stop offset="1" stopColor="#214f6a" />
            </linearGradient>
          </defs>
          <path d="M24 40V22" stroke="#214f6a" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M24 24c-10 0-14-6-14-12 8 0 14 4 14 12Z" fill="url(#fn-sprout)" />
          <path d="M24 28c10 0 14-6 14-12-8 0-14 4-14 12Z" fill="#276589" />
          <path d="M14 40h20" stroke="#2a5b7e" strokeWidth="3" strokeLinecap="round" />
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
