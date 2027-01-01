import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { BADGE_RARITIES, rarityOf, type BadgeDesign, type BadgeItem } from '../../lib/badges';
import { Avatar, EmptyState, Icon, Sheet, Spinner, formatCoins, useToast } from '../../lib/ui';
import { BadgeArt } from '../badges/BadgeArt';
import { AdminCard, Field, Stat, Toggle, adminError, useAdminData } from './shared';

/**
 * «إدارة الأوسمة» — the administration screen over the whole badge catalog
 * (`GET /api/admin/badges`, 1060 seeded badges).
 *
 * A badge is display only: granting or revoking one never changes a permission,
 * a wallet or a balance. Every number on this screen comes from the API — the
 * catalog total, the granted count, the grant/revoke log size, the per-category
 * counts and the real holders of a badge. Nothing is invented.
 */

const PAGE_SIZE = 40;

const CONDITION_LABELS: Record<string, string> = {
  manual: 'يدوي',
  messages: 'الرسائل',
  calls: 'المكالمات',
  gifts_sent: 'الهدايا المرسلة',
  rooms_created: 'الغرف المنشأة',
  ludo_wins: 'فوز لودو',
  jackaroo_wins: 'فوز جاكارو',
  carrom_wins: 'فوز كيرم',
  royal_level: 'المستوى الملكي',
  staff_role: 'المنصب الإداري',
  account_days: 'عمر الحساب',
};

/** Arabic names for the real design keys the server sends in `designOptions`. */
const SHAPE_LABELS: Record<string, string> = {
  shield: 'درع',
  crown: 'تاج',
  star: 'نجمة',
  hex: 'مسدّس',
  round: 'دائرة',
  diamond: 'معيّن',
  laurel: 'غار',
  wing: 'جناح',
  gem: 'جوهرة',
  banner: 'راية',
  octagon: 'مثمّن',
  crest: 'شعار',
};

const ORNAMENT_LABELS: Record<string, string> = {
  none: 'بلا إطار',
  ring: 'حلقة',
  double: 'حلقتان',
  spikes: 'أشواك',
  dots: 'نقاط',
  laurel: 'غار',
  rays: 'أشعة',
  chevron: 'زخرفة سفلية',
  studs: 'مسامير',
};

const PATTERN_LABELS: Record<string, string> = {
  rays: 'أشعة',
  radial: 'دوائر متحدة المركز',
  grid: 'شبكة',
  swirl: 'التواءات',
  crystal: 'بلور',
  mesh: 'نسيج متقاطع',
  plain: 'بسيط',
};

const SOURCE_LABELS: Record<string, string> = {
  auto: 'تلقائي (شرط)',
  admin: 'الإدارة',
  staff: 'الطاقم',
  event: 'حدث',
  position: 'منصب',
};

interface CategoryRow {
  key: string;
  nameAr: string;
  icon: string;
  accent: string;
  total: number;
}

interface RarityRow {
  key: string;
  label: string;
}

interface DesignOptions {
  shapes: string[];
  ornaments: string[];
  patterns: string[];
}

interface BadgesResponse {
  total: number;
  page: number;
  pageSize: number;
  badges: BadgeItem[];
  categories: CategoryRow[];
  rarities: RarityRow[];
  designOptions: DesignOptions;
  conditionKinds: string[];
  counters: { granted: number; events: number };
  topBadges: { badge_key: string; n: number }[];
}

interface HolderRow {
  userId: string;
  displayName: string;
  accountId: string;
  avatarUrl: string | null;
  source: string;
  reason: string | null;
  grantedAt: string;
}

interface HoldersResponse {
  badge: BadgeItem;
  holders: HolderRow[];
}

interface BadgeForm {
  key: string;
  nameAr: string;
  category: string;
  rarity: string;
  shape: string;
  ornament: string;
  pattern: string;
  emblem: string;
  gems: number;
  animated: boolean;
  imageUrl: string;
  conditionKind: string;
  conditionTarget: string;
  conditionText: string;
  isTemporary: boolean;
  isActive: boolean;
}

type Panel =
  | { kind: 'detail'; badge: BadgeItem }
  | { kind: 'form'; badge: BadgeItem | null }
  | { kind: 'grant'; badge: BadgeItem }
  | { kind: 'revoke'; badge: BadgeItem }
  | { kind: 'holders'; badge: BadgeItem }
  | null;

const EMPTY_DESIGN: DesignOptions = { shapes: [], ornaments: [], patterns: [] };

function when(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-IQ', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** The badge's own condition, in Arabic (its custom text wins over the kind label). */
function conditionLabel(badge: BadgeItem): string {
  const custom = badge.conditionText?.trim();
  if (custom) return custom;
  const base = CONDITION_LABELS[badge.condition] ?? badge.condition;
  return badge.condition !== 'manual' && badge.conditionTarget > 0 ? `${base} · ${badge.conditionTarget}` : base;
}

/** Only the design keys the admin actually set are sent, so a cleared field is not stored as ''. */
function designOf(form: BadgeForm): BadgeDesign {
  const emblem = form.emblem.trim();
  return {
    ...(form.shape ? { shape: form.shape } : {}),
    ...(form.ornament ? { ornament: form.ornament } : {}),
    ...(form.pattern ? { pattern: form.pattern } : {}),
    ...(emblem ? { emblem } : {}),
    gems: form.gems,
    animated: form.animated,
  };
}

export default function BadgesTab() {
  const toast = useToast();

  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [rarity, setRarity] = useState('');
  const [page, setPage] = useState(1);

  const path = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (category) params.set('category', category);
    if (rarity) params.set('rarity', rarity);
    if (query) params.set('q', query);
    return `/admin/badges?${params.toString()}`;
  }, [page, category, rarity, query]);

  const { data, loading, error, reload } = useAdminData<BadgesResponse>(path);

  const [panel, setPanel] = useState<Panel>(null);
  const [form, setForm] = useState<BadgeForm>({
    key: '',
    nameAr: '',
    category: '',
    rarity: 'common',
    shape: '',
    ornament: '',
    pattern: '',
    emblem: '',
    gems: 0,
    animated: false,
    imageUrl: '',
    conditionKind: 'manual',
    conditionTarget: '0',
    conditionText: '',
    isTemporary: false,
    isActive: true,
  });
  const [grant, setGrant] = useState({ target: '', reason: '', expiresAt: '' });
  const [revoke, setRevoke] = useState({ target: '', reason: '' });
  const [syncTarget, setSyncTarget] = useState('');
  const [holders, setHolders] = useState<HoldersResponse | null>(null);
  const [holdersError, setHoldersError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'grant' | 'revoke' | 'sync' | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const designOptions = data?.designOptions ?? EMPTY_DESIGN;
  const rarityOptions: RarityRow[] = data?.rarities?.length ? data.rarities : BADGE_RARITIES;
  const categories = data?.categories ?? [];
  const badges = data?.badges ?? [];
  const total = data?.total ?? 0;
  // The server clamps pageSize (10…120), so the page count follows the answer, not the request.
  const pageSize = data?.pageSize ?? PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  const categoryName = useCallback(
    (key: string) => categories.find((item) => item.key === key)?.nameAr ?? key,
    [categories]
  );

  const loadHolders = useCallback(async (key: string) => {
    setHoldersError(null);
    try {
      const response = await api<HoldersResponse>(`/admin/badges/${encodeURIComponent(key)}/holders`, {
        admin: true,
      });
      setHolders(response);
    } catch (err) {
      setHolders(null);
      setHoldersError(adminError(err));
    }
  }, []);

  const closePanel = () => setPanel(null);

  const openDetail = (badge: BadgeItem) => {
    setPanel({ kind: 'detail', badge });
    setHolders(null);
    void loadHolders(badge.key);
  };

  const openCreate = () => {
    setForm({
      key: '',
      nameAr: '',
      category: categories[0]?.key ?? '',
      rarity: 'common',
      shape: designOptions.shapes[0] ?? '',
      ornament: designOptions.ornaments[0] ?? '',
      pattern: designOptions.patterns[0] ?? '',
      emblem: '',
      gems: 0,
      animated: false,
      imageUrl: '',
      conditionKind: 'manual',
      conditionTarget: '0',
      conditionText: '',
      isTemporary: false,
      isActive: true,
    });
    setPanel({ kind: 'form', badge: null });
  };

  const openEdit = (badge: BadgeItem) => {
    const design = badge.design ?? {};
    setForm({
      key: badge.key,
      nameAr: badge.nameAr,
      category: badge.category,
      rarity: badge.rarity,
      shape: design.shape ?? '',
      ornament: design.ornament ?? '',
      pattern: design.pattern ?? '',
      emblem: design.emblem ?? '',
      gems: typeof design.gems === 'number' ? design.gems : 0,
      animated: Boolean(design.animated),
      imageUrl: badge.imageUrl ?? '',
      conditionKind: badge.condition,
      conditionTarget: String(badge.conditionTarget ?? 0),
      conditionText: badge.conditionText ?? '',
      isTemporary: Boolean(badge.isTemporary),
      isActive: badge.isActive !== false,
    });
    setPanel({ kind: 'form', badge });
  };

  const openGrant = (badge: BadgeItem) => {
    setGrant({ target: '', reason: '', expiresAt: '' });
    setPanel({ kind: 'grant', badge });
  };

  const openRevoke = (badge: BadgeItem) => {
    setRevoke({ target: '', reason: '' });
    setPanel({ kind: 'revoke', badge });
  };

  const openHolders = (badge: BadgeItem) => {
    setPanel({ kind: 'holders', badge });
    if (holders?.badge.key !== badge.key) {
      setHolders(null);
      void loadHolders(badge.key);
    }
  };

  const saveForm = async (editing: BadgeItem | null) => {
    const nameAr = form.nameAr.trim();
    if (!nameAr) {
      toast.push('اكتب اسم الوسام بالعربية', 'error');
      return;
    }
    if (!form.category) {
      toast.push('اختر التصنيف', 'error');
      return;
    }
    if (!form.rarity) {
      toast.push('اختر درجة الندرة', 'error');
      return;
    }
    setBusy('save');
    try {
      const conditionTarget = Number(form.conditionTarget) || 0;
      if (editing) {
        await api(`/admin/badges/${encodeURIComponent(editing.key)}`, {
          admin: true,
          method: 'PATCH',
          body: {
            nameAr,
            rarity: form.rarity,
            imageUrl: form.imageUrl.trim(),
            conditionText: form.conditionText.trim(),
            conditionTarget,
            isActive: form.isActive,
            isTemporary: form.isTemporary,
            design: designOf(form),
          },
        });
        toast.push('تم حفظ الوسام', 'success');
      } else {
        await api('/admin/badges', {
          admin: true,
          method: 'POST',
          body: {
            nameAr,
            category: form.category,
            rarity: form.rarity,
            design: designOf(form),
            ...(form.imageUrl.trim() ? { imageUrl: form.imageUrl.trim() } : {}),
            conditionKind: form.conditionKind,
            conditionTarget,
            ...(form.conditionText.trim() ? { conditionText: form.conditionText.trim() } : {}),
            isTemporary: form.isTemporary,
            ...(form.key.trim() ? { key: form.key.trim() } : {}),
          },
        });
        toast.push('تم إنشاء الوسام', 'success');
      }
      setPanel(null);
      await reload();
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const sendGrant = async (badge: BadgeItem) => {
    if (!grant.target.trim()) {
      toast.push('اكتب رقم الحساب أو UUID', 'error');
      return;
    }
    setBusy('grant');
    try {
      const expires = grant.expiresAt ? new Date(grant.expiresAt) : null;
      const response = await api<{ granted: boolean }>('/admin/badges/grant', {
        admin: true,
        method: 'POST',
        body: {
          userId: grant.target.trim(),
          badgeKey: badge.key,
          ...(grant.reason.trim() ? { reason: grant.reason.trim() } : {}),
          ...(expires && !Number.isNaN(expires.getTime()) ? { expiresAt: expires.toISOString() } : {}),
        },
      });
      toast.push(
        response.granted ? 'تم منح الوسام' : 'هذا الحساب يملك الوسام مسبقاً',
        response.granted ? 'success' : 'info'
      );
      setPanel(null);
      await reload();
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const sendRevoke = async (badge: BadgeItem) => {
    if (!revoke.target.trim()) {
      toast.push('اكتب رقم الحساب أو UUID', 'error');
      return;
    }
    if (!revoke.reason.trim()) {
      toast.push('سبب السحب مطلوب', 'error');
      return;
    }
    setBusy('revoke');
    try {
      const response = await api<{ revoked: boolean }>('/admin/badges/revoke', {
        admin: true,
        method: 'POST',
        body: {
          userId: revoke.target.trim(),
          badgeKey: badge.key,
          reason: revoke.reason.trim(),
        },
      });
      toast.push(
        response.revoked ? 'تم سحب الوسام' : 'هذا الحساب لا يحمل الوسام',
        response.revoked ? 'success' : 'info'
      );
      setPanel(null);
      await reload();
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const syncBadges = async (badgeKey: string) => {
    const target = syncTarget.trim();
    if (!target) {
      toast.push('اكتب رقم الحساب أو UUID', 'error');
      return;
    }
    setBusy('sync');
    try {
      const response = await api<{ granted: string[] }>(
        `/admin/badges/sync/${encodeURIComponent(target)}`,
        { admin: true, method: 'POST' }
      );
      toast.push(`تم منح ${formatCoins(response.granted.length)} وساماً بالشروط`, 'success');
      await reload();
      await loadHolders(badgeKey);
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const formBadge = panel?.kind === 'form' ? panel.badge : null;
  const previewDesign = designOf(form);
  const shapeOptions =
    form.shape && !designOptions.shapes.includes(form.shape)
      ? [form.shape, ...designOptions.shapes]
      : designOptions.shapes;
  const ornamentOptions =
    form.ornament && !designOptions.ornaments.includes(form.ornament)
      ? [form.ornament, ...designOptions.ornaments]
      : designOptions.ornaments;
  const patternOptions =
    form.pattern && !designOptions.patterns.includes(form.pattern)
      ? [form.pattern, ...designOptions.patterns]
      : designOptions.patterns;
  const conditionKinds = data?.conditionKinds?.length
    ? data.conditionKinds
    : Object.keys(CONDITION_LABELS);

  return (
    <div className="admin-stack">
      <div className="stat-grid">
        <Stat label="عدد الأوسمة في الكتالوج" value={data ? formatCoins(total) : '—'} hint="حسب الفلاتر الحالية" />
        <Stat label="الأوسمة الممنوحة" value={data ? formatCoins(data.counters.granted) : '—'} hint="أوسمة نشطة على الحسابات" />
        <Stat label="حركات المنح/السحب" value={data ? formatCoins(data.counters.events) : '—'} hint="سجل المنح الكامل" />
      </div>

      <AdminCard
        title="إدارة الأوسمة"
        subtitle="الوسام للعرض فقط — لا يمنح صلاحية ولا يحرّك رصيداً"
        actions={
          <button type="button" className="btn btn-primary btn-sm" disabled={!data} onClick={openCreate}>
            <Icon name="plus" size={13} /> وسام جديد
          </button>
        }
      >
        <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input
            style={{ flex: '1 1 180px', minWidth: 150 }}
            placeholder="ابحث باسم الوسام أو مفتاحه"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <select
            className="input"
            style={{ flex: '1 1 150px' }}
            value={category}
            onChange={(event) => {
              setCategory(event.target.value);
              setPage(1);
            }}
          >
            <option value="">كل التصنيفات</option>
            {categories.map((item) => (
              <option key={item.key} value={item.key}>
                {item.nameAr} ({formatCoins(item.total)})
              </option>
            ))}
          </select>
          <select
            className="input"
            style={{ flex: '1 1 130px' }}
            value={rarity}
            onChange={(event) => {
              setRarity(event.target.value);
              setPage(1);
            }}
          >
            <option value="">كل درجات الندرة</option>
            {rarityOptions.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
        <span className="tiny muted">
          التصنيف والندرة والبحث تُطبَّق على الخادم، والأعداد في القائمة هي أعداد الكتالوج الحقيقية.
        </span>
      </AdminCard>

      {error && !data ? (
        <AdminCard title="تعذّر تحميل الأوسمة">
          <span className="error-text">{error}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void reload()}>
            <Icon name="alert" size={13} /> إعادة المحاولة
          </button>
        </AdminCard>
      ) : null}

      <AdminCard
        title={`الأوسمة (${formatCoins(total)})`}
        subtitle="اضغط أي وسام لعرض تفاصيله ومنحه أو سحبه"
      >
        {loading && !data ? (
          <Spinner label="جارٍ تحميل الأوسمة…" />
        ) : badges.length === 0 ? (
          <EmptyState
            icon="star"
            title="لا توجد أوسمة مطابقة"
            hint="غيّر التصنيف أو درجة الندرة أو كلمة البحث"
          />
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 8,
            }}
          >
            {badges.map((badge) => (
              <button
                type="button"
                key={badge.key}
                className="card"
                onClick={() => openDetail(badge)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 5,
                  padding: '10px 6px',
                  textAlign: 'center',
                  minWidth: 0,
                  cursor: 'pointer',
                  color: 'inherit',
                  fontFamily: 'inherit',
                }}
              >
                <BadgeArt
                  design={badge.design}
                  rarity={badge.rarity}
                  imageUrl={badge.imageUrl}
                  size={64}
                  title={badge.nameAr}
                />
                <span style={{ fontSize: 11.5, fontWeight: 700, lineHeight: 1.35, wordBreak: 'break-word' }}>
                  {badge.nameAr}
                </span>
                <span className="tiny muted" style={{ fontSize: 10 }}>
                  {rarityOf(badge.rarity).label}
                </span>
                <span className="tiny muted" style={{ fontSize: 9.5, lineHeight: 1.3 }}>
                  {conditionLabel(badge)}
                </span>
                <span
                  className={`pill ${badge.isActive === false ? 'pill-red' : 'pill-green'}`}
                  style={{ fontSize: 9, padding: '2px 7px', gap: 3 }}
                >
                  {badge.isActive === false ? 'موقوف' : 'نشط'}
                </span>
              </button>
            ))}
          </div>
        )}

        {error && data ? (
          <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="error-text">{error}</span>
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => void reload()}>
              إعادة المحاولة
            </button>
          </div>
        ) : null}

        <div className="inline" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <span className="tiny muted">
            صفحة {formatCoins(data?.page ?? page)} من {formatCoins(pages)} · {formatCoins(total)} وسام
          </span>
          <div className="inline" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={loading || page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              السابق
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={loading || page >= pages}
              onClick={() => setPage((current) => Math.min(pages, current + 1))}
            >
              التالي
            </button>
          </div>
        </div>
      </AdminCard>

      {/* ------------------------------------------------------------- detail */}
      {panel?.kind === 'detail' ? (
        <Sheet open onClose={closePanel} title="تفاصيل الوسام">
          <div className="stack">
            <div className="inline" style={{ gap: 12, alignItems: 'center' }}>
              <BadgeArt
                design={panel.badge.design}
                rarity={panel.badge.rarity}
                imageUrl={panel.badge.imageUrl}
                size={140}
                title={panel.badge.nameAr}
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
                <b style={{ fontSize: 16 }}>{panel.badge.nameAr}</b>
                {panel.badge.nameEn ? (
                  <span className="tiny muted" dir="ltr">
                    {panel.badge.nameEn}
                  </span>
                ) : null}
                <span className="tiny muted" dir="ltr" style={{ wordBreak: 'break-all' }}>
                  {panel.badge.key}
                </span>
                <span className="tiny muted">{categoryName(panel.badge.category)}</span>
                <div className="inline" style={{ gap: 5, flexWrap: 'wrap' }}>
                  <span className="pill" style={{ fontSize: 10, padding: '3px 9px' }}>
                    {rarityOf(panel.badge.rarity).label}
                  </span>
                  <span
                    className={`pill ${panel.badge.isActive === false ? 'pill-red' : 'pill-green'}`}
                    style={{ fontSize: 10, padding: '3px 9px' }}
                  >
                    {panel.badge.isActive === false ? 'موقوف' : 'نشط'}
                  </span>
                  {panel.badge.isTemporary ? (
                    <span className="pill pill-pink" style={{ fontSize: 10, padding: '3px 9px' }}>
                      مؤقت
                    </span>
                  ) : null}
                  {panel.badge.isStaff ? (
                    <span className="pill pill-gold" style={{ fontSize: 10, padding: '3px 9px' }}>
                      طاقم
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="stack" style={{ gap: 4 }}>
              <span className="tiny muted">الشرط: {conditionLabel(panel.badge)}</span>
              {panel.badge.condition !== 'manual' && panel.badge.conditionTarget > 0 ? (
                <span className="tiny muted">الهدف: {formatCoins(panel.badge.conditionTarget)}</span>
              ) : null}
              <span className="tiny muted">
                الحاصلون:{' '}
                {holders && holders.badge.key === panel.badge.key
                  ? formatCoins(holders.holders.length)
                  : holdersError
                    ? 'تعذّر التحميل'
                    : '…'}
              </span>
            </div>

            <div className="admin-grid-2">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => openEdit(panel.badge)}>
                <Icon name="sparkle" size={13} /> تعديل
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => openGrant(panel.badge)}>
                <Icon name="plus" size={13} /> منح لحساب
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => openRevoke(panel.badge)}>
                <Icon name="x" size={13} /> سحب من حساب
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => openHolders(panel.badge)}>
                <Icon name="user" size={13} /> قائمة الحاصلين
              </button>
            </div>
          </div>
        </Sheet>
      ) : null}

      {/* --------------------------------------------------------------- form */}
      {panel?.kind === 'form' ? (
        <Sheet open onClose={closePanel} title={formBadge ? 'تعديل الوسام' : 'وسام جديد'}>
          <div className="stack">
            <div className="inline" style={{ gap: 12, alignItems: 'center' }}>
              <BadgeArt
                design={previewDesign}
                rarity={form.rarity}
                imageUrl={form.imageUrl.trim() || null}
                size={96}
                title={form.nameAr || 'معاينة'}
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                <b style={{ fontSize: 14 }}>{form.nameAr.trim() || 'وسام بلا اسم'}</b>
                <span className="tiny muted">{rarityOf(form.rarity).label}</span>
                <span className="tiny muted">
                  {CONDITION_LABELS[form.conditionKind] ?? form.conditionKind}
                  {form.conditionKind !== 'manual' && Number(form.conditionTarget) > 0
                    ? ` · ${formatCoins(Number(form.conditionTarget))}`
                    : ''}
                </span>
                <span className="tiny muted">معاينة مباشرة</span>
              </div>
            </div>

            <div className="admin-grid-2">
              <Field label="الاسم بالعربية">
                <input
                  className="input"
                  value={form.nameAr}
                  maxLength={120}
                  onChange={(event) => setForm((current) => ({ ...current, nameAr: event.target.value }))}
                />
              </Field>
              <Field label="التصنيف" hint={formBadge ? 'لا يمكن تغيير التصنيف بعد الإنشاء' : undefined}>
                <select
                  className="input"
                  value={form.category}
                  disabled={Boolean(formBadge)}
                  onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                >
                  {categories.length === 0 ? <option value="">—</option> : null}
                  {categories.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.nameAr} ({formatCoins(item.total)})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="درجة الندرة">
                <select
                  className="input"
                  value={form.rarity}
                  onChange={(event) => setForm((current) => ({ ...current, rarity: event.target.value }))}
                >
                  {rarityOptions.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </Field>
              {!formBadge ? (
                <Field label="المفتاح (اختياري)" hint="اتركه فارغاً ليُولّد تلقائياً">
                  <input
                    className="input"
                    dir="ltr"
                    value={form.key}
                    placeholder="badge-custom-…"
                    onChange={(event) => setForm((current) => ({ ...current, key: event.target.value }))}
                  />
                </Field>
              ) : null}
            </div>

            <div className="admin-grid-2">
              <Field label="الشكل">
                <select
                  className="input"
                  value={form.shape}
                  onChange={(event) => setForm((current) => ({ ...current, shape: event.target.value }))}
                >
                  {form.shape ? null : <option value="">—</option>}
                  {shapeOptions.map((item) => (
                    <option key={item} value={item}>
                      {SHAPE_LABELS[item] ?? item}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="الإطار / الزخرفة">
                <select
                  className="input"
                  value={form.ornament}
                  onChange={(event) => setForm((current) => ({ ...current, ornament: event.target.value }))}
                >
                  {form.ornament ? null : <option value="">—</option>}
                  {ornamentOptions.map((item) => (
                    <option key={item} value={item}>
                      {ORNAMENT_LABELS[item] ?? item}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="النقش">
                <select
                  className="input"
                  value={form.pattern}
                  onChange={(event) => setForm((current) => ({ ...current, pattern: event.target.value }))}
                >
                  {form.pattern ? null : <option value="">—</option>}
                  {patternOptions.map((item) => (
                    <option key={item} value={item}>
                      {PATTERN_LABELS[item] ?? item}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="الشعار داخل الوسام" hint="مثل star أو crown أو heart">
                <input
                  className="input"
                  dir="ltr"
                  value={form.emblem}
                  placeholder="star"
                  onChange={(event) => setForm((current) => ({ ...current, emblem: event.target.value }))}
                />
              </Field>
              <Field label="الأحجار الكريمة">
                <select
                  className="input"
                  value={String(form.gems)}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, gems: Number(event.target.value) || 0 }))
                  }
                >
                  {[0, 1, 2, 3, 4, 5, 6].map((count) => (
                    <option key={count} value={String(count)}>
                      {count}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="صورة اختيارية" hint="رابط صورة يغطي الرسم — اتركه فارغاً للرسم">
                <input
                  className="input"
                  dir="ltr"
                  value={form.imageUrl}
                  placeholder="/uploads/…"
                  onChange={(event) => setForm((current) => ({ ...current, imageUrl: event.target.value }))}
                />
              </Field>
            </div>

            <Toggle
              checked={form.animated}
              onChange={(value) => setForm((current) => ({ ...current, animated: value }))}
              label="وسام متحرك"
            />

            <div className="admin-grid-2">
              <Field label="نوع الشرط" hint={formBadge ? 'لا يمكن تغيير نوع الشرط بعد الإنشاء' : undefined}>
                <select
                  className="input"
                  value={form.conditionKind}
                  disabled={Boolean(formBadge)}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, conditionKind: event.target.value }))
                  }
                >
                  {conditionKinds.map((kind) => (
                    <option key={kind} value={kind}>
                      {CONDITION_LABELS[kind] ?? kind}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="قيمة الشرط" hint="0 = بلا شرط رقمي">
                <input
                  className="input"
                  type="number"
                  min={0}
                  dir="ltr"
                  value={form.conditionTarget}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, conditionTarget: event.target.value }))
                  }
                />
              </Field>
            </div>
            <Field label="نص الشرط" hint="يظهر للمستخدم مكان الشرط — اتركه فارغاً ليُستخدم اسم النوع">
              <input
                className="input"
                maxLength={300}
                value={form.conditionText}
                onChange={(event) => setForm((current) => ({ ...current, conditionText: event.target.value }))}
              />
            </Field>

            <Toggle
              checked={form.isTemporary}
              onChange={(value) => setForm((current) => ({ ...current, isTemporary: value }))}
              label="وسام مؤقت"
            />
            {formBadge ? (
              <Toggle
                checked={form.isActive}
                onChange={(value) => setForm((current) => ({ ...current, isActive: value }))}
                label="الوسام نشط (غير موقوف)"
              />
            ) : null}

            <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy === 'save'}
                onClick={() => void saveForm(formBadge)}
              >
                <Icon name="check" size={14} /> {busy === 'save' ? 'جارٍ الحفظ…' : 'حفظ الوسام'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={closePanel}>
                إلغاء
              </button>
            </div>
          </div>
        </Sheet>
      ) : null}

      {/* -------------------------------------------------------------- grant */}
      {panel?.kind === 'grant' ? (
        <Sheet open onClose={closePanel} title="منح الوسام لحساب">
          <div className="stack">
            <div className="inline" style={{ gap: 10, alignItems: 'center' }}>
              <BadgeArt
                design={panel.badge.design}
                rarity={panel.badge.rarity}
                imageUrl={panel.badge.imageUrl}
                size={52}
                title={panel.badge.nameAr}
              />
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <b style={{ fontSize: 13.5 }}>{panel.badge.nameAr}</b>
                <span className="tiny muted" dir="ltr">
                  {panel.badge.key}
                </span>
              </div>
            </div>
            <Field label="الحساب" hint="UUID أو رقم الحساب (ID)">
              <input
                className="input"
                dir="ltr"
                value={grant.target}
                placeholder="1"
                onChange={(event) => setGrant((current) => ({ ...current, target: event.target.value }))}
              />
            </Field>
            <Field label="السبب (اختياري)" hint="يُسجَّل في سجل المنح">
              <input
                className="input"
                maxLength={500}
                value={grant.reason}
                onChange={(event) => setGrant((current) => ({ ...current, reason: event.target.value }))}
              />
            </Field>
            <Field label="ينتهي في (اختياري)" hint="اتركه فارغاً لوسام دائم">
              <input
                className="input"
                type="datetime-local"
                dir="ltr"
                value={grant.expiresAt}
                onChange={(event) => setGrant((current) => ({ ...current, expiresAt: event.target.value }))}
              />
            </Field>
            <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy === 'grant'}
                onClick={() => void sendGrant(panel.badge)}
              >
                <Icon name="plus" size={14} /> {busy === 'grant' ? 'جارٍ المنح…' : 'منح الوسام'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={closePanel}>
                إلغاء
              </button>
            </div>
          </div>
        </Sheet>
      ) : null}

      {/* ------------------------------------------------------------- revoke */}
      {panel?.kind === 'revoke' ? (
        <Sheet open onClose={closePanel} title="سحب الوسام من حساب">
          <div className="stack">
            <div className="inline" style={{ gap: 10, alignItems: 'center' }}>
              <BadgeArt
                design={panel.badge.design}
                rarity={panel.badge.rarity}
                imageUrl={panel.badge.imageUrl}
                size={52}
                title={panel.badge.nameAr}
              />
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <b style={{ fontSize: 13.5 }}>{panel.badge.nameAr}</b>
                <span className="tiny muted" dir="ltr">
                  {panel.badge.key}
                </span>
              </div>
            </div>
            <Field label="الحساب" hint="UUID أو رقم الحساب (ID)">
              <input
                className="input"
                dir="ltr"
                value={revoke.target}
                placeholder="1"
                onChange={(event) => setRevoke((current) => ({ ...current, target: event.target.value }))}
              />
            </Field>
            <Field label="سبب السحب (مطلوب)" hint="الخادم يرفض السحب بلا سبب">
              <input
                className="input"
                maxLength={500}
                value={revoke.reason}
                onChange={(event) => setRevoke((current) => ({ ...current, reason: event.target.value }))}
              />
            </Field>
            <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-danger"
                disabled={busy === 'revoke' || !revoke.reason.trim()}
                onClick={() => void sendRevoke(panel.badge)}
              >
                <Icon name="x" size={14} /> {busy === 'revoke' ? 'جارٍ السحب…' : 'سحب الوسام'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={closePanel}>
                إلغاء
              </button>
            </div>
          </div>
        </Sheet>
      ) : null}

      {/* ------------------------------------------------------------ holders */}
      {panel?.kind === 'holders' ? (
        <Sheet open onClose={closePanel} title="الحاصلون على الوسام">
          <div className="stack">
            <div className="inline" style={{ gap: 10, alignItems: 'center' }}>
              <BadgeArt
                design={panel.badge.design}
                rarity={panel.badge.rarity}
                imageUrl={panel.badge.imageUrl}
                size={52}
                title={panel.badge.nameAr}
              />
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <b style={{ fontSize: 13.5 }}>{panel.badge.nameAr}</b>
                <span className="tiny muted">
                  {holders && holders.badge.key === panel.badge.key
                    ? `${formatCoins(holders.holders.length)} حساب`
                    : 'جارٍ التحميل…'}
                </span>
              </div>
            </div>

            {holdersError ? (
              <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
                <span className="error-text">{holdersError}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => void loadHolders(panel.badge.key)}
                >
                  إعادة المحاولة
                </button>
              </div>
            ) : !holders || holders.badge.key !== panel.badge.key ? (
              <Spinner label="جارٍ تحميل الحاصلين…" />
            ) : holders.holders.length === 0 ? (
              <EmptyState
                icon="star"
                title="لا أحد يحمل هذا الوسام بعد"
                hint="استخدم «منح لحساب» أو دع الشروط تمنحه تلقائياً"
              />
            ) : (
              <div className="list">
                {holders.holders.map((holder) => (
                  <div className="row static" key={holder.userId}>
                    <Avatar
                      user={{ displayName: holder.displayName, avatarUrl: holder.avatarUrl }}
                      size={30}
                    />
                    <div className="row-main">
                      <div className="row-title">{holder.displayName}</div>
                      <div className="row-sub">
                        <span dir="ltr">ID {holder.accountId}</span>
                        {' · '}
                        {SOURCE_LABELS[holder.source] ?? holder.source}
                      </div>
                      {holder.reason ? <div className="row-sub">{holder.reason}</div> : null}
                    </div>
                    <div className="row-meta">
                      <span className="tiny muted">{when(holder.grantedAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <Field label="منح أوسمة الشروط" hint="يمنح الحساب كل وسام يحققه شرطه فعلاً">
              <input
                className="input"
                dir="ltr"
                value={syncTarget}
                placeholder="UUID أو رقم الحساب"
                onChange={(event) => setSyncTarget(event.target.value)}
              />
            </Field>
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy === 'sync' || !syncTarget.trim()}
              onClick={() => void syncBadges(panel.badge.key)}
            >
              <Icon name="shield" size={14} /> {busy === 'sync' ? 'جارٍ المزامنة…' : 'منح أوسمة الشروط'}
            </button>
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}
