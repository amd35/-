import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, assetUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useBackgrounds } from '../lib/backgrounds';
import { useI18n } from '../lib/i18n';
import { useRealtime } from '../lib/realtime';
import {
  Avatar,
  EmptyState,
  formatCoins,
  Icon,
  useDebounced,
  useToast,
} from '../lib/ui';
import { AppShell, BellButton, CoinPill } from '../components/AppShell';
import { UserCard, type UserCardData } from '../components/UserCard';

type Tab = 'all' | 'online' | 'favorites';

/** Members loaded per page; the grid keeps loading more while accounts remain. */
const PAGE = 60;

/** The admin-managed Yalla Phone cover banner; hidden when no cover is published. */
function HomeCover() {
  const { backgrounds } = useBackgrounds();
  const url = assetUrl(backgrounds.yalla_cover);
  if (!url) return null;
  return (
    <div className="home-cover">
      <img src={url} alt="" loading="lazy" />
    </div>
  );
}

export default function Home() {
  const { t, lang } = useI18n();
  const { me } = useAuth();
  const { online, on } = useRealtime();
  const navigate = useNavigate();
  const toast = useToast();

  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query);
  const [users, setUsers] = useState<UserCardData[]>([]);
  const [suggestions, setSuggestions] = useState<UserCardData[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const loadUsers = useCallback(async (quiet = false, offset = 0) => {
    if (!quiet) setLoading(true);
    try {
      const response = await api<{ users: UserCardData[]; total?: number }>(
        `/users?filter=${tab}&q=${encodeURIComponent(debouncedQuery)}&limit=${PAGE}&offset=${offset}`
      );
      setTotal(response.total ?? response.users.length);
      setUsers((current) => {
        if (offset > 0) {
          // Pages can overlap when presence reorders the feed — never show a member twice.
          const seen = new Set(current.map((user) => user.id));
          return [...current, ...response.users.filter((user) => !seen.has(user.id))];
        }
        if (!quiet) return response.users;
        // Background refresh: update the first page, keep whatever was already loaded.
        const fresh = new Set(response.users.map((user) => user.id));
        return [...response.users, ...current.filter((user) => !fresh.has(user.id))];
      });
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [tab, debouncedQuery, toast]);

  const loadMore = useCallback(async () => {
    setLoadingMore(true);
    await loadUsers(true, users.length);
    setLoadingMore(false);
  }, [loadUsers, users.length]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  // Keep the online counter and the people list live as users come online / go offline.
  useEffect(() => {
    const off = on('presence', () => void loadUsers(true));
    const onVisible = () => {
      if (document.visibilityState === 'visible') void loadUsers(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      off();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [on, loadUsers]);

  useEffect(() => {
    api<{ users: UserCardData[] }>('/users/suggestions')
      .then((response) => setSuggestions(response.users))
      .catch(() => undefined);
  }, []);

  const toggleFavorite = async (user: UserCardData) => {
    try {
      const response = await api<{ favorite: boolean }>(`/users/${user.id}/favorite`, {
        method: 'POST',
      });
      const patch = (list: UserCardData[]) =>
        list.map((item) => (item.id === user.id ? { ...item, isFavorite: response.favorite } : item));
      setUsers(patch);
      setSuggestions(patch);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? (lang === 'ar' ? 'صباح الخير' : 'Good morning') : hour < 18 ? (lang === 'ar' ? 'مساء الخير' : 'Good afternoon') : lang === 'ar' ? 'مساء الخير' : 'Good evening';

  return (
    <AppShell
      title={me?.config.appName || 'يلا فون'}
      subtitle={greeting}
      active="home"
      right={
        <div className="inline">
          <CoinPill balance={me?.wallet.balance ?? 0} />
          <BellButton />
        </div>
      }
    >
      <div className="page">
        <HomeCover />
        <button type="button" className="royal-home-card" onClick={() => navigate('/royal')}>
          <span className="royal-home-crown" aria-hidden="true">👑</span>
          <span className="royal-home-main">
            <b>التميّز الملكي</b>
            <span className="tiny muted">50 مستوى • امتيازات • هوية ملكية</span>
          </span>
          <Icon name="arrowLeft" size={18} />
        </button>
        <div className="home-hub-grid">
          <button
            type="button"
            className="home-hub-card gold"
            onClick={() => navigate('/activities?tab=recharge')}
          >
            <span className="home-hub-icon">
              <Icon name="card" size={20} />
            </span>
            <b>نشاط الشحن</b>
            <span className="tiny muted">اشحن .. وافتح الصناديق</span>
          </button>
          <button
            type="button"
            className="home-hub-card violet"
            onClick={() => navigate('/activities?tab=consumption')}
          >
            <span className="home-hub-icon">
              <Icon name="gift" size={20} />
            </span>
            <b>نشاط الاستهلاك</b>
            <span className="tiny muted">ادعم .. واكسب الجوائز</span>
          </button>
        </div>
        <button type="button" className="room-card" onClick={() => navigate('/rooms')}>
          <span className="room-cover">
            <Icon name="mic" size={24} />
          </span>
          <span className="room-main">
            <span className="room-name">{t('roomsTitle')}</span>
            <span className="tiny muted room-desc">{t('roomsHomeHint')}</span>
          </span>
          <Icon name="arrowLeft" size={18} />
        </button>

        <div className="home-hub-grid">
          <button type="button" className="home-hub-card gold" onClick={() => navigate('/leaderboards')}>
            <span className="home-hub-icon">
              <Icon name="chart" size={20} />
            </span>
            <b>التصنيفات والترتيب</b>
            <span className="tiny muted">أفضل الداعمين وأقوى الغرف</span>
          </button>
          <button type="button" className="home-hub-card violet" onClick={() => navigate('/families')}>
            <span className="home-hub-icon">
              <Icon name="shield" size={20} />
            </span>
            <b>العائلات</b>
            <span className="tiny muted">انضم لعائلة أو أنشئ عرشك</span>
          </button>
        </div>

        <button type="button" className="room-card" onClick={() => navigate('/ai-girls')}>
          <span className="room-cover">
            <Icon name="video" size={24} />
          </span>
          <span className="room-main">
            <span className="room-name">مكالمات الذكاء الاصطناعي</span>
            <span className="tiny muted room-desc">شخصيات افتراضية — صوت وفيديو تفاعلي</span>
          </span>
          <Icon name="arrowLeft" size={18} />
        </button>

        <div className="search">
          <Icon name="search" size={18} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('search')}
          />
          {query ? (
            <button className="icon-btn plain" onClick={() => setQuery('')} aria-label="clear">
              <Icon name="x" size={16} />
            </button>
          ) : null}
        </div>

        <div className="tabs">
          <button className={`tab ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>
            {t('allUsers')}
          </button>
          <button className={`tab ${tab === 'online' ? 'active' : ''}`} onClick={() => setTab('online')}>
            {t('online')}
          </button>
          <button
            className={`tab ${tab === 'favorites' ? 'active' : ''}`}
            onClick={() => setTab('favorites')}
          >
            {t('myFavorites')}
          </button>
        </div>

        {suggestions.length > 0 && tab === 'all' && !query ? (
          <section className="stack">
            <div className="section-head">
              <h2>{t('suggestions')}</h2>
              <span className="tiny muted">{suggestions.length}</span>
            </div>
            <div className="hscroll">
              {suggestions.map((user) => (
                <div
                  key={user.id}
                  className="suggest-card"
                  onClick={() => navigate(`/u/${user.id}`)}
                  role="button"
                >
                  <AvatarMini user={user} online={online.has(user.id) || user.online} />
                  <span className="tiny" style={{ fontWeight: 600 }}>
                    {user.displayName}
                  </span>
                  <button
                    className="btn btn-ghost btn-xs"
                    onClick={(event) => {
                      event.stopPropagation();
                      void api(`/users/${user.id}/friend`, { method: 'POST' })
                        .then(() => toast.push(t('friendRequested'), 'success'))
                        .catch((error: Error) => toast.push(error.message, 'error'));
                    }}
                  >
                    <Icon name="plus" size={12} /> {t('addFriend')}
                  </button>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <section className="stack">
          <div className="section-head">
            <h2>{tab === 'favorites' ? t('favorites') : t('users')}</h2>
            <span className="tiny muted">
              {users.filter((user) => online.has(user.id) || user.online).length} {t('online')}
              {tab === 'all' && total > 0 ? ` • ${total}` : ''}
            </span>
          </div>

          {loading ? (
            <div className="user-grid">
              {[0, 1, 2, 3].map((index) => (
                <div key={index} className="skeleton" style={{ height: 168 }} />
              ))}
            </div>
          ) : users.length === 0 ? (
            <EmptyState
              icon="users"
              title={query ? t('noResults') : t('noUsers')}
              hint={query ? undefined : t('freeCallsInfo')}
            />
          ) : (
            <>
              <div className="user-grid">
                {users.map((user) => (
                  <UserCard key={user.id} user={user} onToggleFavorite={(item) => void toggleFavorite(item)} />
                ))}
              </div>
              {tab === 'all' && users.length < total ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-block"
                  onClick={() => void loadMore()}
                  disabled={loadingMore}
                >
                  {loadingMore
                    ? '...'
                    : lang === 'ar'
                      ? `عرض المزيد (${users.length} من ${total})`
                      : `Show more (${users.length} of ${total})`}
                </button>
              ) : null}
            </>
          )}
        </section>

        <div className="tiny muted center" style={{ paddingBottom: 10 }}>
          {t('freeCallsInfo')}
        </div>
      </div>
    </AppShell>
  );
}

function AvatarMini({ user, online }: { user: UserCardData; online?: boolean }) {
  return <Avatar user={{ ...user, online }} size={52} />;
}
