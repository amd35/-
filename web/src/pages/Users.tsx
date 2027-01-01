import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useRealtime } from '../lib/realtime';
import { EmptyState, Icon, useDebounced, useToast } from '../lib/ui';
import { AppShell, BellButton } from '../components/AppShell';
import { UserCard, type UserCardData } from '../components/UserCard';
import { GenderFilter, type Gender } from '../components/GenderPicker';
import { SectionSearch, SectionShortcuts, SectionTabs } from '../components/SectionTabs';
import '../sections.css';

type Tab = 'all' | 'online' | 'new' | 'popular' | 'favorites' | 'friends';

/**
 * قسم المستخدمين — صفحة مستقلة بتبويباتها وبحثها، بدل أن يكون دليل الأعضاء
 * مخفياً داخل ورقة في الصفحة الرئيسية. كل تبويب يقرأ مرشّحاً حقيقياً من `/api/users`.
 */
const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'all', label: 'كل الأعضاء' },
  { key: 'online', label: 'متصلون الآن' },
  { key: 'new', label: 'أعضاء جدد' },
  { key: 'popular', label: 'الأكثر شعبية' },
  { key: 'friends', label: 'الأصدقاء' },
  { key: 'favorites', label: 'المفضلة' },
];

/** الأعضاء في كل صفحة؛ «عرض المزيد» يقرأ الصفحة التالية من نفس المرشّح. */
const PAGE = 60;

export default function Users() {
  const toast = useToast();
  const { online } = useRealtime();
  const [tab, setTab] = useState<Tab>('all');
  const [gender, setGender] = useState<'' | Gender>('');
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query);
  const [users, setUsers] = useState<UserCardData[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(
    async (offset = 0) => {
      if (offset === 0) setLoading(true);
      else setLoadingMore(true);
      try {
        const response = await api<{ users: UserCardData[]; total?: number }>(
          `/users?filter=${tab}&q=${encodeURIComponent(debouncedQuery)}&gender=${gender}&limit=${PAGE}&offset=${offset}`
        );
        setTotal(response.total ?? response.users.length);
        setUsers((current) => {
          if (offset === 0) return response.users;
          // الصفحات قد تتداخل عند تغيّر الحضور — لا نعرض العضو مرتين.
          const seen = new Set(current.map((user) => user.id));
          return [...current, ...response.users.filter((user) => !seen.has(user.id))];
        });
      } catch (error) {
        toast.push((error as Error).message, 'error');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [tab, debouncedQuery, gender, toast]
  );

  useEffect(() => {
    void load(0);
  }, [load]);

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
    <AppShell
      title="المستخدمون"
      subtitle="بحث · أصدقاء · متصلون الآن"
      active="home"
      right={<BellButton />}
    >
      <div className="page page-tight">
        <SectionSearch value={query} onChange={setQuery} placeholder="ابحث بالاسم أو رقم الحساب" />
        <SectionTabs tabs={TABS} value={tab} onChange={(key) => setTab(key as Tab)} />
        <GenderFilter value={gender} onChange={setGender} />

        <SectionShortcuts
          items={[
            { label: 'البحث الشامل', hint: 'أعضاء · غرف · ألعاب', icon: 'search', path: '/search' },
            { label: 'الدردشة', hint: 'محادثاتك الخاصة', icon: 'chat', path: '/chats' },
            { label: 'الغرف الصوتية', hint: 'غرف مباشرة الآن', icon: 'mic', path: '/rooms' },
          ]}
        />

        {loading ? (
          <div className="user-grid" style={{ marginBlockStart: 12 }}>
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="skeleton" style={{ height: 168 }} />
            ))}
          </div>
        ) : users.length === 0 ? (
          <EmptyState
            icon="users"
            title={query ? 'لا نتائج لهذا البحث' : 'لا يوجد أعضاء في هذا التبويب'}
            hint={
              tab === 'friends'
                ? 'تابع عضواً أو أضفه صديقاً ليظهر هنا'
                : tab === 'favorites'
                  ? 'اضغط النجمة على أي بطاقة لإضافتها إلى المفضلة'
                  : undefined
            }
          />
        ) : (
          <>
            <div className="user-grid" style={{ marginBlockStart: 12 }}>
              {users.map((user) => (
                <UserCard
                  key={user.id}
                  user={{ ...user, online: online.has(user.id) || user.online }}
                  onToggleFavorite={(item) => void toggleFavorite(item)}
                />
              ))}
            </div>
            {['all', 'new', 'popular'].includes(tab) && users.length < total ? (
              <button
                type="button"
                className="btn btn-ghost btn-block"
                onClick={() => void load(users.length)}
                disabled={loadingMore}
              >
                {loadingMore ? '...' : `عرض المزيد (${users.length} من ${total})`}
              </button>
            ) : null}
            <p className="tiny muted" style={{ textAlign: 'center' }}>
              <Icon name="shield" size={12} /> الحسابات المزيفة والإعلانات تُرفض تلقائياً
            </p>
          </>
        )}
      </div>
    </AppShell>
  );
}
