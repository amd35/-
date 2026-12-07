import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useRealtime } from '../../lib/realtime';
import { EmptyState, Icon, Sheet, useDebounced, useToast } from '../../lib/ui';
import { UserCard, type UserCardData } from '../UserCard';
import { GenderFilter, type Gender } from '../GenderPicker';

type Tab = 'all' | 'online' | 'favorites';

/** Members loaded per page; the grid keeps loading more while accounts remain. */
const PAGE = 60;

/**
 * «أيقونة المستخدمين»: the member directory. It used to sit in the middle of the
 * home page; it now opens from the rooms bar so the home screen keeps the
 * reference order while every account stays reachable.
 */
export function HomeMembersSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { online, onCoalesced } = useRealtime();
  const toast = useToast();

  const [tab, setTab] = useState<Tab>('all');
  const [gender, setGender] = useState<'' | Gender>('');
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query);
  const [users, setUsers] = useState<UserCardData[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const loadUsers = useCallback(
    async (quiet = false, offset = 0) => {
      if (!quiet) setLoading(true);
      try {
        const response = await api<{ users: UserCardData[]; total?: number }>(
          `/users?filter=${tab}&q=${encodeURIComponent(debouncedQuery)}&gender=${gender}&limit=${PAGE}&offset=${offset}`
        );
        setTotal(response.total ?? response.users.length);
        setUsers((current) => {
          if (offset > 0) {
            // Pages can overlap when presence reorders the feed — never show a member twice.
            const seen = new Set(current.map((user) => user.id));
            return [...current, ...response.users.filter((user) => !seen.has(user.id))];
          }
          if (!quiet) return response.users;
          const fresh = new Set(response.users.map((user) => user.id));
          return [...response.users, ...current.filter((user) => !fresh.has(user.id))];
        });
      } catch (error) {
        toast.push((error as Error).message, 'error');
      } finally {
        setLoading(false);
      }
    },
    [tab, debouncedQuery, gender, toast]
  );

  useEffect(() => {
    if (!open) return;
    void loadUsers();
  }, [open, loadUsers]);

  // Presence arrives in bursts, so the list refreshes through the coalescer.
  useEffect(() => {
    if (!open) return;
    const off = onCoalesced(
      'presence',
      () => {
        if (!document.hidden) void loadUsers(true);
      },
      2500
    );
    return off;
  }, [open, onCoalesced, loadUsers]);

  const loadMore = async () => {
    setLoadingMore(true);
    await loadUsers(true, users.length);
    setLoadingMore(false);
  };

  const toggleFavorite = async (user: UserCardData) => {
    try {
      const response = await api<{ favorite: boolean }>(`/users/${user.id}/favorite`, { method: 'POST' });
      setUsers((list) =>
        list.map((item) => (item.id === user.id ? { ...item, isFavorite: response.favorite } : item))
      );
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={t('users')}>
      <div className="stack">
        <div className="hp-sheet-search">
          <Icon name="search" size={17} />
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

        <GenderFilter value={gender} onChange={setGender} />

        {loading ? (
          <div className="user-grid">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="skeleton" style={{ height: 168 }} />
            ))}
          </div>
        ) : users.length === 0 ? (
          <EmptyState icon="users" title={query ? t('noResults') : t('noUsers')} />
        ) : (
          <>
            <div className="user-grid">
              {users.map((user) => (
                <UserCard
                  key={user.id}
                  user={{ ...user, online: online.has(user.id) || user.online }}
                  onToggleFavorite={(item) => void toggleFavorite(item)}
                />
              ))}
            </div>
            {tab === 'all' && users.length < total ? (
              <button
                type="button"
                className="btn btn-ghost btn-block"
                onClick={() => void loadMore()}
                disabled={loadingMore}
              >
                {loadingMore ? '...' : `عرض المزيد (${users.length} من ${total})`}
              </button>
            ) : null}
          </>
        )}
      </div>
    </Sheet>
  );
}
