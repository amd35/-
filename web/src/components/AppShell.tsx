import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { moneyEntryPath } from '../lib/moneyEntry';
import { formatCoinsCompact, Icon } from '../lib/ui';
import { CurrencyIcon } from './CurrencyIcon';
import { SavedRoomBubble } from './SavedRoomBubble';

// Reference order, right to left: الرئيسية · اللعبة · المحادثات · الاتصالات · أنا
const NAV = [
  { key: 'home', path: '/', icon: 'home', label: 'الرئيسية' },
  { key: 'games', path: '/games', icon: 'game', label: 'اللعبة' },
  { key: 'chats', path: '/chats', icon: 'chat', label: 'المحادثات' },
  { key: 'calls', path: '/calls', icon: 'phone', label: 'الاتصالات' },
  { key: 'profile', path: '/profile', icon: 'user', label: 'أنا' },
] as const;

export function BottomNav({ active }: { active: string }) {
  const navigate = useNavigate();
  const { me } = useAuth();
  const unread = me?.unreadMessages ?? 0;

  return (
    <nav className="bottom-nav">
      <div className="bottom-nav-inner">
        {NAV.map((item) => (
          <button
            key={item.key}
            className={`nav-item ${active === item.key ? 'active' : ''}`}
            onClick={() => navigate(item.path)}
          >
            <Icon name={item.icon} size={21} />
            <span>{item.label}</span>
            {item.key === 'chats' && unread > 0 ? (
              <span
                className="badge-dot"
                style={{ insetBlockStart: 2, insetInlineEnd: '50%', marginInlineEnd: -22 }}
              >
                {unread > 9 ? '9+' : unread}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </nav>
  );
}

export function AppShell({
  title,
  subtitle,
  right,
  children,
  active,
  bare,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  children: ReactNode;
  active: string;
  /** Skip the app top bar: the page draws its own header (royal profile). */
  bare?: boolean;
}) {
  return (
    <div className="app-shell">
      {bare ? null : (
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <Icon name="heart" size={19} fill="currentColor" />
          </div>
          <div>
            <h1>{title}</h1>
            {subtitle ? <div className="sub">{subtitle}</div> : null}
          </div>
        </div>
        <div className="spacer" />
        {right}
      </header>
      )}
      {children}
      <SavedRoomBubble />
      <BottomNav active={active} />
    </div>
  );
}

export function CoinPill({ balance }: { balance: number }) {
  const navigate = useNavigate();
  const { me } = useAuth();
  return (
    <button
      className="pill pill-gold coin-chip"
      onClick={() => navigate(moneyEntryPath(me?.user.gender))}
      style={{ border: 'none' }}
    >
      <CurrencyIcon code="DIAMOND" size={16} />
      <span>{formatCoinsCompact(balance)}</span>
      <span className="coin-plus" aria-hidden="true">
        <Icon name="plus" size={11} />
      </span>
    </button>
  );
}

export function BellButton() {
  const navigate = useNavigate();
  const { me } = useAuth();
  const unread = me?.unreadNotifications ?? 0;
  return (
    <button className="icon-btn" onClick={() => navigate('/notifications')} aria-label="notifications">
      <Icon name="bell" size={19} />
      {unread > 0 ? <span className="badge-dot">{unread > 9 ? '9+' : unread}</span> : null}
    </button>
  );
}
