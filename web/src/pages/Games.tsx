import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { moneyEntryPath } from '../lib/moneyEntry';
import { visibleInterval } from '../lib/timers';
import { Avatar, formatCoinsCompact, Icon } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { CurrencyIcon } from '../components/CurrencyIcon';
import {
  ArtOfflineTable,
  ArtTeamUp,
  ArtTournament,
  ArtTwoPlayers,
  ArtVip,
} from '../components/games/GameArt';
import { YallaPhoneLogo } from '../components/games/YallaPhoneLogo';

/**
 * «الألعاب» — the games stage of Yalla Phone.
 *
 * The layout follows the reference board: the member bar, the contest bar, the app's
 * own wordmark with its green light, the game cards with real 3D depth, then the games
 * pager and its page dots. Every card opens the real screen of its game — nothing here
 * is a picture of a screen, and the login, accounts and wallets are untouched (the bar
 * only reads `me`).
 */

type CardDef = {
  to: string;
  tone: 'green' | 'yellow' | 'red' | 'blue' | 'purple';
  label: string;
  art?: ReactNode;
  glyph?: string;
};

type PageDef = { tab: number; big: CardDef[]; small: CardDef[] };

const PAGES: PageDef[] = [
  {
    tab: 0,
    big: [
      { to: '/activities/leaderboards', tone: 'green', label: 'مسابقات', art: <ArtTournament /> },
      { to: '/ludo', tone: 'yellow', label: '2 وجه لاعبين', art: <ArtTwoPlayers /> },
    ],
    small: [
      { to: '/ludo', tone: 'red', label: 'غرفة VIP', art: <ArtVip /> },
      { to: '/ludo', tone: 'blue', label: 'طاولة خاصة بدون إنترنت', art: <ArtOfflineTable /> },
      { to: '/jackaroo', tone: 'purple', label: 'تشكيل فريق', art: <ArtTeamUp /> },
    ],
  },
  {
    tab: 1,
    big: [
      { to: '/game', tone: 'green', label: 'كيرم CARROM', glyph: 'game' },
      { to: '/jackaroo', tone: 'purple', label: 'جاكارو JACKAROO', glyph: 'layers' },
    ],
    small: [
      { to: '/ludo', tone: 'yellow', label: 'لودو أونلاين', glyph: 'play' },
      { to: '/bet-games', tone: 'red', label: 'ألعاب الرهان', glyph: 'trophy' },
      { to: '/rooms', tone: 'blue', label: 'غرف صوتية', glyph: 'chat' },
    ],
  },
  {
    tab: 2,
    big: [
      { to: '/frames', tone: 'yellow', label: 'المتجر', glyph: 'shoppingBag' },
      { to: '/rewards', tone: 'green', label: 'المكافآت', glyph: 'sparkle' },
    ],
    small: [
      { to: '/ranks', tone: 'red', label: 'الرتب', glyph: 'crown' },
      { to: '/levels', tone: 'purple', label: 'المستويات', glyph: 'layers' },
      { to: '/families', tone: 'blue', label: 'العائلات', glyph: 'userCheck' },
    ],
  },
  {
    tab: 2,
    big: [
      { to: '/leaderboards', tone: 'blue', label: 'لوحة التصنيفات', glyph: 'trophy' },
      { to: '/activities/recharge', tone: 'green', label: 'بطولات النشاط', glyph: 'calendar' },
    ],
    small: [
      { to: '/invite', tone: 'purple', label: 'الدعوات', glyph: 'package' },
      { to: '/wallet', tone: 'red', label: 'المحفظة', glyph: 'card' },
      { to: '/profile', tone: 'yellow', label: 'ملفي', glyph: 'userCheck' },
    ],
  },
];

const TABS = [
  { label: 'لودو', icon: 'game' },
  { label: 'بلاعبين', icon: 'layers' },
  { label: 'ألعاب أخرى', icon: 'play' },
];

/** Time left in the Baghdad day, the board's own contest countdown. */
function dayLeft(): number {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Baghdad',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(now);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const elapsed = read('hour') * 3600 + read('minute') * 60 + read('second');
  return Math.max(0, 86400 - elapsed);
}

function clockText(seconds: number): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
}

function Card({ card, small }: { card: CardDef; small?: boolean }) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      className={`gh-card gh-card-${card.tone}${small ? ' gh-card-sm' : ''}`}
      onClick={() => navigate(card.to)}
      aria-label={card.label}
    >
      <span className="gh-card-art">
        {card.art ?? (
          <span className="gh-card-glyph">
            <Icon name={card.glyph ?? 'game'} size={small ? 20 : 28} />
          </span>
        )}
      </span>
      <span className="gh-card-label">{card.label}</span>
    </button>
  );
}

export default function Games() {
  const navigate = useNavigate();
  const { me } = useAuth();
  const [page, setPage] = useState(0);
  const [left, setLeft] = useState(dayLeft);
  const [ranks, setRanks] = useState<{ mine: number | null; total: number }>({ mine: null, total: 0 });

  useEffect(() => visibleInterval(() => setLeft(dayLeft()), 1000), []);

  const loadRanks = useCallback(async () => {
    const board = await api<{ supporters: { id: string; rank: number }[] }>(
      '/leaderboards/supporters?period=all'
    ).catch(() => null);
    if (!board) return;
    const mine = board.supporters.find((row) => row.id === me?.user.id);
    setRanks({ mine: mine?.rank ?? null, total: board.supporters.length });
  }, [me?.user.id]);

  useEffect(() => {
    void loadRanks();
  }, [loadRanks]);

  const diamonds = me?.wallet.balance ?? 0;
  const gold = me?.wallet.gold ?? 0;
  const level = me?.level.level ?? 1;
  const activeTab = PAGES[page].tab;
  const current = useMemo(() => PAGES[page], [page]);

  return (
    <AppShell title="الألعاب" active="games" bare>
      <div className="gh-page" dir="rtl">
        {/* member bar: picture, balances, add coins, store, settings */}
        <header className="gh-top">
          <button type="button" className="gh-user" onClick={() => navigate('/profile')} aria-label="ملفي">
            <Avatar user={me?.user ?? null} size={42} />
            <span className="gh-user-level">{level}</span>
          </button>
          <span className="gh-bal">
            <CurrencyIcon code="DIAMOND" size={19} />
            {formatCoinsCompact(diamonds)}
          </span>
          <span className="gh-bal">
            <CurrencyIcon code="GOLD" size={19} />
            {formatCoinsCompact(gold)}
          </span>
          <button
            type="button"
            className="gh-add"
            onClick={() => navigate(moneyEntryPath(me?.user.gender))}
            aria-label="إضافة العملات"
          >
            <Icon name="plus" size={13} />
          </button>
          <span className="gh-spacer" />
          <button type="button" className="gh-ico" onClick={() => navigate('/frames')} aria-label="المتجر">
            <Icon name="shoppingBag" size={18} />
          </button>
          <button type="button" className="gh-ico" onClick={() => navigate('/settings')} aria-label="الإعدادات">
            <Icon name="settings" size={18} />
          </button>
        </header>

        {/* contest bar */}
        <section className="gh-contest">
          <button type="button" className="gh-tile" onClick={() => navigate('/leaderboards')}>
            <span className="gh-tile-emblem">
              <Icon name="globe" size={17} />
            </span>
            <span className="gh-tile-copy">
              <span>لوحة التصنيفات</span>
            </span>
          </button>
          <button type="button" className="gh-tile" onClick={() => navigate('/activities/leaderboards')}>
            <span className="gh-tile-copy">
              <b>{ranks.total > 0 ? `No.${ranks.total}` : '—'}</b>
              <span>أفضل اللاعبين</span>
            </span>
          </button>
          <button type="button" className="gh-tile" onClick={() => navigate('/ranks')}>
            <span className="gh-tile-copy">
              <b>{ranks.mine ? `No.${ranks.mine}` : ranks.total > 0 ? `No.${ranks.total}+` : '—'}</b>
              <span>ترتيبك</span>
            </span>
          </button>
          <button type="button" className="gh-tile" onClick={() => navigate('/activities/leaderboards')}>
            <span className="gh-tile-emblem">
              <Icon name="trophy" size={17} />
            </span>
            <span className="gh-tile-copy">
              <span>بطولة الدوري</span>
            </span>
          </button>
        </section>

        {/* the app's own wordmark with its green light */}
        <section className="gh-hero">
          <button type="button" className="gh-timer" onClick={() => navigate('/activities/leaderboards')}>
            <span className="gh-timer-ring" aria-hidden="true">
              ⏱
            </span>
            <span className="gh-timer-label">{clockText(left)}</span>
          </button>
          <YallaPhoneLogo />
        </section>

        {/* game cards */}
        <section className="gh-grid gh-grid-2">
          {current.big.map((card) => (
            <Card key={card.label} card={card} />
          ))}
        </section>
        <section className="gh-grid gh-grid-3">
          {current.small.map((card) => (
            <Card key={card.label} card={card} small />
          ))}
        </section>

        {/* games pager */}
        <nav className="gh-pager">
          <div className="gh-tabs">
            {TABS.map((tab, index) => (
              <button
                key={tab.label}
                type="button"
                className={`gh-tab${activeTab === index ? ' on' : ''}`}
                onClick={() => setPage(PAGES.findIndex((entry) => entry.tab === index))}
              >
                <Icon name={tab.icon} size={18} />
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
          <div className="gh-dots">
            {PAGES.map((entry, index) => (
              <button
                key={entry.tab + '-' + index}
                type="button"
                className={`gh-dot${page === index ? ' on' : ''}`}
                onClick={() => setPage(index)}
                aria-label={`صفحة ${index + 1}`}
              />
            ))}
          </div>
        </nav>
      </div>
    </AppShell>
  );
}
