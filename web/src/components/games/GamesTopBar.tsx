import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { moneyEntryPath } from '../../lib/moneyEntry';
import { Avatar, formatCoinsCompact, Icon } from '../../lib/ui';
import { CurrencyIcon } from '../CurrencyIcon';
import { SupportHeadset } from '../support/SupportArt';

/**
 * «شريط الألعاب العلوي» — the reference member bar, right to left:
 * picture + level (+ VIP) · add balance · gems · coins · Support Center · settings.
 * It only reads the account; no balance is ever written from here.
 */
export function GamesTopBar({ onSupport }: { onSupport: () => void }) {
  const navigate = useNavigate();
  const { me } = useAuth();

  const diamonds = me?.wallet.balance ?? 0;
  const gold = me?.wallet.gold ?? 0;
  const level = me?.level.level ?? 1;
  const vip = Boolean(me?.vip);

  return (
    <header className="gh-top">
      <button type="button" className="gh-user" onClick={() => navigate('/profile')} aria-label="ملفي">
        <Avatar user={me?.user ?? null} size={40} />
        <span className="gh-user-level">{level}</span>
        {vip ? <span className="gh-user-vip">VIP</span> : null}
      </button>

      <button
        type="button"
        className="gh-plus"
        onClick={() => navigate(moneyEntryPath(me?.user.gender))}
        aria-label="إضافة الرصيد"
      >
        <Icon name="plus" size={14} />
      </button>

      <button
        type="button"
        className="gh-bal gh-bal-gem"
        onClick={() => navigate(moneyEntryPath(me?.user.gender))}
        aria-label="رصيد الجواهر"
      >
        <CurrencyIcon code="DIAMOND" size={15} />
        {formatCoinsCompact(diamonds)}
        <Icon name="plus" size={10} />
      </button>

      <button
        type="button"
        className="gh-bal gh-bal-gold"
        onClick={() => navigate('/wallet')}
        aria-label="رصيد العملات الذهبية"
      >
        <CurrencyIcon code="GOLD" size={15} />
        {formatCoinsCompact(gold)}
        <Icon name="plus" size={10} />
      </button>

      <button type="button" className="gh-support" onClick={onSupport} aria-label="مركز الدعم">
        <SupportHeadset size={19} />
        <span>
          Support
          <br />
          Center
        </span>
      </button>

      <button type="button" className="gh-ico" onClick={() => navigate('/settings')} aria-label="الإعدادات">
        <Icon name="settings" size={16} />
      </button>
    </header>
  );
}
