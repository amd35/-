import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { EmptyState, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { rarityOf, type BadgeCatalogResponse, type BadgeItem } from '../lib/badges';
import { BadgeArt } from '../components/badges/BadgeArt';
import { AppShell } from '../components/AppShell';
import '../badges.css';

/**
 * «مركز الأوسمة» (BADGE CENTER) — `/badges`.
 *
 * The catalog is the server's (1060 badges · 17 categories · 9 rarities · 30
 * official position badges); this screen only reads it and lets the member
 * choose which of their **own** badges is worn:
 *
 * - `GET  /api/badges?page=&pageSize=48&category=&rarity=&q=&only=` — catalog + the caller's own badges
 * - `POST /api/badges/sync`                                        — grants every badge whose condition is really met
 * - `POST /api/badges/primary { badgeKey | null }`                 — wear one own badge (or none)
 * - `GET  /api/badges/:key`                                        — one badge + how many members hold it
 * - `GET  /api/badges/meta/positions`                              — the 30 read-only position badges
 *
 * Nothing is invented here: every card, count and holder number comes from the
 * API, and the artwork is always the shared `BadgeArt` renderer (never a
 * hand-written SVG).
 */

const PAGE_SIZE = 48;

type OnlyFilter = 'all' | 'owned' | 'locked';

interface BadgeFilters {
  category: string;
  rarity: string;
  only: OnlyFilter;
  q: string;
  page: number;
}

interface BadgeDetailResponse {
  badge: BadgeItem;
  holders: number;
}

interface PositionRow {
  key: string;
  nameAr: string;
  nameEn: string;
  level: number;
  tier: string;
  badgeKey: string;
}

interface PositionsResponse {
  positions: PositionRow[];
}

interface PrimaryResponse {
  primary: BadgeCatalogResponse['primary'];
}

interface SyncResponse {
  granted: string[];
  mine: BadgeCatalogResponse['mine'];
  primary: BadgeCatalogResponse['primary'];
}

interface RarityInfo {
  label: string;
  metal: string;
  glow: string;
}

/** `--bc-rarity` / `--bc-rarity-glow` are the only custom properties this page sets inline. */
type RarityStyle = CSSProperties & {
  '--bc-rarity'?: string;
  '--bc-rarity-glow'?: string;
};

/** The official rank tiers (labels mirror `server/src/staffCatalog.ts`). */
const TIER_LABELS: Record<string, string> = {
  owner: 'المالك',
  executive: 'الإدارة العليا',
  manager: 'مدراء الأقسام',
  moderator: 'الإشراف',
  staff: 'الموظفون',
  technical: 'الأقسام التقنية',
};

const ONLY_TABS: Array<{ key: OnlyFilter; label: string }> = [
  { key: 'all', label: 'الكل' },
  { key: 'owned', label: 'أملكها' },
  { key: 'locked', label: 'المقفلة' },
];

/** Small debounce for the search field (the API is called once the typing settles). */
function useDebouncedValue(value: string, delay = 320): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export default function BadgeCenter() {
  const navigate = useNavigate();
  const toast = useToast();

  const [filters, setFilters] = useState<BadgeFilters>({
    category: '',
    rarity: '',
    only: 'all',
    q: '',
    page: 1,
  });
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search.trim(), 320);

  // The search lands in the same state update as the page reset, so one keystroke
  // never fires two requests (page 1 + the previous page).
  useEffect(() => {
    setFilters((current) =>
      current.q === debouncedSearch ? current : { ...current, q: debouncedSearch, page: 1 }
    );
  }, [debouncedSearch]);

  const [data, setData] = useState<BadgeCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const requestPath = useMemo(() => {
    const params = new URLSearchParams({
      page: String(filters.page),
      pageSize: String(PAGE_SIZE),
    });
    if (filters.category) params.set('category', filters.category);
    if (filters.rarity) params.set('rarity', filters.rarity);
    if (filters.only !== 'all') params.set('only', filters.only);
    if (filters.q) params.set('q', filters.q);
    return `/badges?${params.toString()}`;
  }, [filters]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<BadgeCatalogResponse>(requestPath)
      .then((response) => {
        if (!alive) return;
        setData(response);
        setError(null);
      })
      .catch((cause: Error) => {
        if (!alive) return;
        setError(cause.message || 'تعذّر تحميل الأوسمة');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [requestPath, reloadToken]);

  /* ------------------------------------------------ official position badges */
  const [positions, setPositions] = useState<PositionRow[] | null>(null);
  const [positionArt, setPositionArt] = useState<Record<string, BadgeItem>>({});
  const [positionsError, setPositionsError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    // The 30 position badges are the first rows of the `staff` category, so one
    // catalog read gives every one of them its real design (no invented artwork).
    Promise.all([
      api<PositionsResponse>('/badges/meta/positions'),
      api<BadgeCatalogResponse>('/badges?category=staff&pageSize=120'),
    ])
      .then(([positionsResponse, staffCatalog]) => {
        if (!alive) return;
        const art: Record<string, BadgeItem> = {};
        staffCatalog.badges.forEach((badge) => {
          art[badge.key] = badge;
        });
        setPositions(positionsResponse.positions);
        setPositionArt(art);
        setPositionsError(null);
      })
      .catch((cause: Error) => {
        if (!alive) return;
        setPositionsError(cause.message || 'تعذّر تحميل أوسمة المناصب');
      });
    return () => {
      alive = false;
    };
  }, []);

  /* ------------------------------------------------------------ rarity meta */
  const rarityMap = useMemo(() => {
    const map = new Map<string, RarityInfo>();
    (data?.rarities ?? []).forEach((item) => {
      map.set(item.key, { label: item.label, metal: item.metal, glow: item.glow });
    });
    return map;
  }, [data]);

  const rarityInfo = useCallback(
    (key: string): RarityInfo => {
      const known = rarityMap.get(key);
      if (known) return known;
      const fallback = rarityOf(key);
      return { label: fallback.label, metal: fallback.metal, glow: fallback.glow };
    },
    [rarityMap]
  );

  const rarityStyle = useCallback(
    (key: string): RarityStyle => {
      const info = rarityInfo(key);
      return { '--bc-rarity': info.metal, '--bc-rarity-glow': info.glow };
    },
    [rarityInfo]
  );

  /* ------------------------------------------------------------ badge sheet */
  const [detail, setDetail] = useState<BadgeItem | null>(null);
  const [detailHolders, setDetailHolders] = useState<number | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const detailToken = useRef(0);

  const openDetail = (badge: BadgeItem) => {
    detailToken.current += 1;
    const token = detailToken.current;
    setDetail(badge);
    setDetailHolders(null);
    setDetailLoading(true);
    api<BadgeDetailResponse>(`/badges/${encodeURIComponent(badge.key)}`)
      .then((response) => {
        if (detailToken.current !== token) return;
        setDetail({ ...response.badge, owned: response.badge.owned ?? badge.owned });
        setDetailHolders(response.holders);
      })
      .catch(() => {
        if (detailToken.current === token) setDetailHolders(null);
      })
      .finally(() => {
        if (detailToken.current === token) setDetailLoading(false);
      });
  };

  /* ------------------------------------------------- primary badge picker */
  const [pickerOpen, setPickerOpen] = useState(false);
  const [ownedBadges, setOwnedBadges] = useState<BadgeItem[] | null>(null);
  const [ownedLoading, setOwnedLoading] = useState(false);
  const [ownedError, setOwnedError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const loadOwned = useCallback(async () => {
    setOwnedLoading(true);
    setOwnedError(null);
    try {
      // `only=owned` returns the catalog rows themselves (design included), so the
      // picker draws real artwork instead of a key list.
      const collected: BadgeItem[] = [];
      let page = 1;
      for (;;) {
        const response = await api<BadgeCatalogResponse>(
          `/badges?only=owned&pageSize=120&page=${page}`
        );
        collected.push(...response.badges);
        if (
          response.badges.length === 0 ||
          collected.length >= response.catalogTotal ||
          page >= 20
        ) {
          break;
        }
        page += 1;
      }
      setOwnedBadges(collected);
    } catch (cause) {
      setOwnedError((cause as Error).message || 'تعذّر تحميل أوسمتك');
    } finally {
      setOwnedLoading(false);
    }
  }, []);

  const openPicker = () => {
    setPickerOpen(true);
    // Reload when the list is unknown or was empty: a sync may have added badges since.
    if (!ownedBadges?.length && !ownedLoading) void loadOwned();
  };

  const setPrimary = async (badgeKey: string | null) => {
    setSaving(badgeKey ?? 'none');
    try {
      const response = await api<PrimaryResponse>('/badges/primary', {
        method: 'POST',
        body: { badgeKey },
      });
      setData((current) => (current ? { ...current, primary: response.primary } : current));
      setPickerOpen(false);
      setDetail(null);
      setReloadToken((value) => value + 1);
      toast.push(badgeKey ? 'تم تعيين الوسام الرئيسي' : 'تمت إزالة الوسام الرئيسي', 'success');
    } catch (cause) {
      toast.push((cause as Error).message || 'تعذّر حفظ الوسام', 'error');
    } finally {
      setSaving(null);
    }
  };

  const syncBadges = async () => {
    setSyncing(true);
    try {
      const response = await api<SyncResponse>('/badges/sync', { method: 'POST' });
      const granted = response.granted.length;
      setReloadToken((value) => value + 1);
      if (ownedBadges) void loadOwned();
      toast.push(
        granted > 0
          ? `تمت إضافة ${granted} وسام جديد إلى حسابك`
          : 'لا توجد أوسمة جديدة — أكمل شروط الأوسمة المتبقية',
        granted > 0 ? 'success' : 'info'
      );
    } catch (cause) {
      toast.push((cause as Error).message || 'تعذّر تحديث الأوسمة', 'error');
    } finally {
      setSyncing(false);
    }
  };

  /* ------------------------------------------------------------------ view */
  const primary = data?.primary ?? null;
  const badges = data?.badges ?? [];
  const page = data?.page ?? filters.page;
  const pageSize = data?.pageSize ?? PAGE_SIZE;
  const catalogTotal = data?.catalogTotal ?? 0;
  const totalPages = Math.max(1, Math.ceil(catalogTotal / pageSize));
  const myPositionKey = data?.positionBadge?.badgeKey ?? null;
  const headerCount = data ? `${data.ownedCount} من ${data.total} وسام` : 'جارٍ التحميل…';
  const emptyFilters = !filters.category && !filters.rarity && filters.only === 'all' && !filters.q;

  return (
    <AppShell title="مركز الأوسمة" active="profile" bare>
      <div className="bc-page">
        <div className="bc-top">
          <button className="bc-back" onClick={() => navigate(-1)} aria-label="رجوع">
            <Icon name="arrowRight" size={18} />
          </button>
          <div className="bc-title">
            <b>مركز الأوسمة</b>
            <span>{headerCount}</span>
          </div>
          <button
            className="bc-refresh"
            onClick={() => void syncBadges()}
            disabled={syncing}
            aria-label="تحديث الأوسمة"
          >
            <Icon name="refresh" size={15} />
            <span>{syncing ? 'جارٍ التحديث' : 'تحديث الأوسمة'}</span>
          </button>
        </div>

        {/* ---------------------------------------------- primary badge card */}
        <section className="bc-hero">
          <div className="bc-hero-art">
            {primary ? (
              <BadgeArt
                design={primary.design}
                rarity={primary.rarity}
                size={84}
                title={primary.nameAr}
              />
            ) : (
              <Icon name="crown" size={34} />
            )}
          </div>
          <div className="bc-hero-copy">
            <span className="bc-hero-label">وسامي الرئيسي</span>
            {primary ? (
              <>
                <b className="bc-hero-name">{primary.nameAr}</b>
                <span className="bc-rarity" style={rarityStyle(primary.rarity)}>
                  {rarityInfo(primary.rarity).label}
                </span>
              </>
            ) : (
              <>
                <b className="bc-hero-name">لا وسام رئيسي بعد</b>
                <span className="bc-hero-note">اختر وساماً من أوسمتك ليظهر بجانب اسمك</span>
              </>
            )}
          </div>
          <button className="bc-hero-btn" onClick={openPicker}>
            تغيير
          </button>
        </section>

        {/* ------------------------------------------------------ filters */}
        <section className="bc-filters">
          <span className="bc-filters-label">التصنيفات</span>
          <div className="bc-chips">
            <button
              className={`bc-chip${filters.category === '' ? ' is-on' : ''}`}
              onClick={() => setFilters((current) => ({ ...current, category: '', page: 1 }))}
            >
              <Icon name="layers" size={13} />
              الكل
              {data ? (
                <span className="bc-chip-count">
                  {data.ownedCount}/{data.total}
                </span>
              ) : null}
            </button>
            {(data?.categories ?? []).map((category) => (
              <button
                key={category.key}
                className={`bc-chip${filters.category === category.key ? ' is-on' : ''}`}
                onClick={() =>
                  setFilters((current) => ({
                    ...current,
                    category: current.category === category.key ? '' : category.key,
                    page: 1,
                  }))
                }
              >
                <Icon name={category.icon} size={13} />
                {category.nameAr}
                <span className="bc-chip-count">
                  {category.owned}/{category.total}
                </span>
              </button>
            ))}
          </div>

          <span className="bc-filters-label">الندرة</span>
          <div className="bc-chips">
            {(data?.rarities ?? []).map((rarity) => (
              <button
                key={rarity.key}
                className={`bc-chip bc-chip-rarity${filters.rarity === rarity.key ? ' is-on' : ''}`}
                style={rarityStyle(rarity.key)}
                onClick={() =>
                  setFilters((current) => ({
                    ...current,
                    rarity: current.rarity === rarity.key ? '' : rarity.key,
                    page: 1,
                  }))
                }
              >
                {rarity.label}
              </button>
            ))}
          </div>

          <div className="bc-search">
            <Icon name="search" size={15} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="ابحث باسم الوسام"
              aria-label="ابحث باسم الوسام"
              inputMode="search"
            />
            {search ? (
              <button
                className="bc-search-clear"
                onClick={() => setSearch('')}
                aria-label="مسح البحث"
                type="button"
              >
                <Icon name="x" size={12} />
              </button>
            ) : null}
          </div>

          <div className="bc-segment">
            {ONLY_TABS.map((tab) => (
              <button
                key={tab.key}
                className={`bc-seg${filters.only === tab.key ? ' is-on' : ''}`}
                onClick={() =>
                  setFilters((current) => ({ ...current, only: tab.key, page: 1 }))
                }
              >
                {tab.label}
              </button>
            ))}
          </div>
        </section>

        {/* --------------------------------------------------- catalog grid */}
        {error && !data ? (
          <div className="bc-state">
            <span className="bc-state-icon">
              <Icon name="alert" size={22} />
            </span>
            <b>تعذّر تحميل الأوسمة</b>
            <p>{error}</p>
            <div className="bc-state-actions">
              <button className="bc-pager-btn" onClick={() => setReloadToken((value) => value + 1)}>
                إعادة المحاولة
              </button>
            </div>
          </div>
        ) : !data ? (
          <div className="bc-loading">
            <Spinner label="جارٍ تحميل الأوسمة" />
          </div>
        ) : badges.length === 0 ? (
          <EmptyState
            icon="sparkle"
            title="لا توجد أوسمة مطابقة"
            hint="جرّب تصنيفاً آخر أو امسح البحث"
            action={
              emptyFilters ? undefined : (
                <button
                  className="bc-pager-btn"
                  onClick={() => {
                    setSearch('');
                    setFilters({ category: '', rarity: '', only: 'all', q: '', page: 1 });
                  }}
                >
                  إزالة الفلاتر
                </button>
              )
            }
          />
        ) : (
          <>
            <div className={`bc-grid${loading ? ' is-busy' : ''}`}>
              {badges.map((badge) => (
                <button
                  key={badge.key}
                  type="button"
                  className={`bc-card${badge.owned ? ' is-owned' : ' is-locked'}`}
                  onClick={() => openDetail(badge)}
                  aria-label={`${badge.nameAr} — ${rarityInfo(badge.rarity).label} — ${
                    badge.owned ? 'أملكه' : 'مقفل'
                  }`}
                >
                  <span className="bc-card-art">
                    <BadgeArt
                      design={badge.design}
                      rarity={badge.rarity}
                      imageUrl={badge.imageUrl}
                      size={72}
                      title={badge.nameAr}
                    />
                  </span>
                  <span className="bc-card-name">{badge.nameAr}</span>
                  <span className="bc-rarity" style={rarityStyle(badge.rarity)}>
                    {rarityInfo(badge.rarity).label}
                  </span>
                  <span className={`bc-card-state${badge.owned ? ' is-owned' : ''}`}>
                    <Icon name={badge.owned ? 'check' : 'lock'} size={10} />
                    {badge.owned ? 'أملكه' : 'مقفل'}
                  </span>
                </button>
              ))}
            </div>

            <div className="bc-pager">
              <button
                className="bc-pager-btn"
                onClick={() => setFilters((current) => ({ ...current, page: Math.max(1, current.page - 1) }))}
                disabled={page <= 1 || loading}
              >
                السابق
              </button>
              <span className="bc-pager-info">
                {page} / {totalPages} · {catalogTotal} وسام
              </span>
              <button
                className="bc-pager-btn"
                onClick={() =>
                  setFilters((current) => ({ ...current, page: Math.min(totalPages, current.page + 1) }))
                }
                disabled={page >= totalPages || loading}
              >
                التالي
              </button>
            </div>
          </>
        )}

        {/* ------------------------------------- official position badges */}
        <section className="bc-section">
          <div className="bc-section-head">
            <h2>أوسمة المناصب الرسمية</h2>
            <span className="bc-section-hint">
              {positions ? `${positions.length} منصب` : 'للقراءة فقط'}
            </span>
          </div>
          <p className="bc-section-note">
            أوسمة تُمنح من إدارة يلا فون لأصحاب المناصب الرسمية — لا يمكن الحصول عليها أو تغييرها من هنا.
          </p>
          {positionsError ? (
            <div className="bc-state">
              <span className="bc-state-icon">
                <Icon name="alert" size={20} />
              </span>
              <b>تعذّر تحميل أوسمة المناصب</b>
              <p>{positionsError}</p>
            </div>
          ) : !positions ? (
            <div className="bc-loading">
              <Spinner label="جارٍ تحميل أوسمة المناصب" />
            </div>
          ) : positions.length === 0 ? (
            <div className="bc-state">
              <b>لا توجد مناصب رسمية</b>
            </div>
          ) : (
            <div className="bc-pos-grid">
              {positions.map((position) => {
                const art = positionArt[position.badgeKey];
                return (
                  <div
                    key={position.key}
                    className={`bc-pos-item${myPositionKey === position.badgeKey ? ' is-mine' : ''}`}
                  >
                    {art ? (
                      <BadgeArt
                        design={art.design}
                        rarity="imperial"
                        imageUrl={art.imageUrl}
                        size={44}
                        title={position.nameAr}
                      />
                    ) : (
                      <Icon name="shield" size={30} />
                    )}
                    <span className="bc-pos-name">{position.nameAr}</span>
                    <span className="bc-pos-tier">{TIER_LABELS[position.tier] ?? position.tier}</span>
                    {myPositionKey === position.badgeKey ? (
                      <span className="bc-pos-mine">منصبك</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ------------------------------------------------ badge details */}
        <Sheet open={Boolean(detail)} onClose={() => setDetail(null)} title="تفاصيل الوسام">
          {detail ? (
            <div className="bc-page bc-sheet-wrap">
              <div className="bc-detail">
                <div className="bc-detail-art">
                  <BadgeArt
                    design={detail.design}
                    rarity={detail.rarity}
                    imageUrl={detail.imageUrl}
                    size={140}
                    title={detail.nameAr}
                  />
                </div>
                <h3 className="bc-detail-name">{detail.nameAr}</h3>
                <span className="bc-rarity" style={rarityStyle(detail.rarity)}>
                  {rarityInfo(detail.rarity).label}
                </span>
                {detail.conditionText ? (
                  <p className="bc-detail-cond">{detail.conditionText}</p>
                ) : null}
                <div className="bc-detail-meta">
                  <span>
                    <Icon name="users" size={14} />
                    {detailLoading
                      ? 'جارٍ العد…'
                      : detailHolders === null
                        ? 'عدد الحاصلين غير متاح'
                        : `${detailHolders} عضو حاصل عليه`}
                  </span>
                  {detail.isStaff ? (
                    <span>
                      <Icon name="shield" size={14} />
                      وسام منصب رسمي
                    </span>
                  ) : null}
                </div>
                {detail.owned ? (
                  <button
                    className="bc-btn"
                    onClick={() => void setPrimary(detail.key)}
                    disabled={saving !== null}
                  >
                    <Icon name="crown" size={16} />
                    {saving === detail.key ? 'جارٍ التعيين…' : 'تعيين كوسام رئيسي'}
                  </button>
                ) : (
                  <div className="bc-locked-note">
                    <Icon name="lock" size={16} />
                    لم تحصل عليه بعد
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </Sheet>

        {/* --------------------------------------------- primary picker */}
        <Sheet open={pickerOpen} onClose={() => setPickerOpen(false)} title="وسامي الرئيسي">
          <div className="bc-page bc-sheet-wrap">
            {ownedLoading ? (
              <div className="bc-loading">
                <Spinner label="جارٍ تحميل أوسمتك" />
              </div>
            ) : ownedError ? (
              <div className="bc-state">
                <span className="bc-state-icon">
                  <Icon name="alert" size={20} />
                </span>
                <b>تعذّر تحميل أوسمتك</b>
                <p>{ownedError}</p>
                <div className="bc-state-actions">
                  <button className="bc-pager-btn" onClick={() => void loadOwned()}>
                    إعادة المحاولة
                  </button>
                </div>
              </div>
            ) : !ownedBadges || ownedBadges.length === 0 ? (
              <EmptyState
                icon="sparkle"
                title="لا تملك أوسمة بعد"
                hint="اضغط «تحديث الأوسمة» لتكتشف ما يمكنك الحصول عليه"
              />
            ) : (
              <>
                <div className="bc-pick-list">
                  {ownedBadges.map((badge) => {
                    const current = primary?.key === badge.key;
                    return (
                      <div key={badge.key} className={`bc-pick-row${current ? ' is-current' : ''}`}>
                        <span className="bc-pick-art">
                          <BadgeArt
                            design={badge.design}
                            rarity={badge.rarity}
                            imageUrl={badge.imageUrl}
                            size={40}
                            title={badge.nameAr}
                          />
                        </span>
                        <div className="bc-pick-copy">
                          <span className="bc-pick-name">{badge.nameAr}</span>
                          <span className="bc-rarity" style={rarityStyle(badge.rarity)}>
                            {rarityInfo(badge.rarity).label}
                          </span>
                        </div>
                        {current ? (
                          <span className="bc-pick-current">الحالي</span>
                        ) : (
                          <button
                            className="bc-pick-btn"
                            onClick={() => void setPrimary(badge.key)}
                            disabled={saving !== null}
                          >
                            {saving === badge.key ? '…' : 'تعيين'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                <button
                  className="bc-btn-ghost"
                  onClick={() => void setPrimary(null)}
                  disabled={saving !== null || !primary}
                >
                  <Icon name="x" size={15} />
                  إزالة الوسام
                </button>
              </>
            )}
          </div>
        </Sheet>
      </div>
    </AppShell>
  );
}
