import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { Icon, Sheet, Spinner, formatCoinsCompact, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import {
  CrownMark,
  FamilyLogo,
  type FamilyMembership,
  type FamilySummary,
} from '../components/families/FamilyBits';

type Period = 'day' | 'week' | 'month' | 'all';
type Sort = 'power' | 'activity' | 'interaction' | 'members';

const PERIODS: { key: Period; label: string }[] = [
  { key: 'day', label: 'يومي' },
  { key: 'week', label: 'أسبوعي' },
  { key: 'month', label: 'شهري' },
  { key: 'all', label: 'إجمالي' },
];

const SORTS: { key: Sort; label: string }[] = [
  { key: 'power', label: 'أقوى العائلات' },
  { key: 'activity', label: 'الأكثر نشاطاً' },
  { key: 'interaction', label: 'الأكثر تفاعلاً' },
  { key: 'members', label: 'الأكثر أعضاءً' },
];

/**
 * «العائلات» — the families hub: my family, creating one, and the public
 * ranking of every family by real activity (diamonds spent by its members and
 * the XP they earned in voice rooms).
 */
export default function Families() {
  const navigate = useNavigate();
  const toast = useToast();
  const [period, setPeriod] = useState<Period>('all');
  const [sort, setSort] = useState<Sort>('power');
  const [query, setQuery] = useState('');
  const [families, setFamilies] = useState<FamilySummary[]>([]);
  const [myFamily, setMyFamily] = useState<FamilySummary | null>(null);
  const [membership, setMembership] = useState<FamilyMembership | null>(null);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [logo, setLogo] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const [list, mine] = await Promise.all([
        sort === 'power'
          ? api<{ families: FamilySummary[] }>(`/families?period=${period}`)
          : api<{ families: FamilySummary[] }>(`/families/leaderboard?period=${period}&sort=${sort}`),
        api<{ family: FamilySummary | null; membership: FamilyMembership | null }>('/families/mine'),
      ]);
      if (request !== requestRef.current) return;
      setFamilies(list.families);
      setMyFamily(mine.family);
      setMembership(mine.membership);
    } catch (error) {
      if (request === requestRef.current) toast.push((error as Error).message, 'error');
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [period, sort, toast]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const shown = useMemo(() => {
    const search = query.trim();
    if (!search) return families;
    return families.filter((family) => family.name.includes(search));
  }, [families, query]);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await api<{ url: string }>('/uploads', { method: 'POST', form });
      setLogo(uploaded.url);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const create = async () => {
    if (saving) return;
    if (name.trim().length < 3) {
      toast.push('اسم العائلة 3 أحرف على الأقل', 'error');
      return;
    }
    setSaving(true);
    try {
      const detail = await api<{ family: FamilySummary }>('/families', {
        method: 'POST',
        body: { name: name.trim(), description: description.trim(), logoUrl: logo || null },
      });
      toast.push('تم إنشاء العائلة 👑', 'success');
      setCreateOpen(false);
      navigate(`/families/${detail.family.id}`);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell title="العائلات" subtitle="عائلة واحدة.. وعرش واحد 👑" active="home">
      <div className="page family-page">
        <section className="family-hero">
          <div className="family-hero-mark">
            <CrownMark size={38} />
          </div>
          <div className="family-hero-text">
            <h2>عائلات يلا فون</h2>
            <p>انضم لعائلة، ارتقِ بمستواها، ودردش مع أهلك في غرفة خاصة</p>
          </div>
        </section>

        {myFamily ? (
          <button
            type="button"
            className="family-mine"
            onClick={() => navigate(`/families/${myFamily.id}`)}
          >
            <FamilyLogo url={myFamily.logoUrl} name={myFamily.name} size={58} />
            <div className="family-mine-main">
              <span className="family-mine-name">
                {myFamily.name}
                <span className="family-role-pill">{membership ? roleLabel(membership.role) : ''}</span>
              </span>
              <span className="family-mine-sub">
                المستوى {myFamily.level} • {myFamily.members} عضو
                {myFamily.rank ? ` • المركز ${myFamily.rank}` : ''}
              </span>
              <span className="family-mine-points">
                <Icon name="star" size={11} /> {formatCoinsCompact(myFamily.points)} نقطة
              </span>
            </div>
            <Icon name="arrowLeft" size={18} />
          </button>
        ) : (
          <button type="button" className="family-create-cta" onClick={() => setCreateOpen(true)}>
            <span className="family-create-icon">
              <CrownMark size={22} />
            </span>
            <span>
              <b>أنشئ عائلتك</b>
              <small>اسم وشعار ووصف.. وأنت القائد</small>
            </span>
            <Icon name="plus" size={18} />
          </button>
        )}

        <div className="lb-tabs lb-tabs-sort">
          {SORTS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={sort === item.key ? 'active' : ''}
              onClick={() => setSort(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="lb-tabs">
          {PERIODS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={period === item.key ? 'active' : ''}
              onClick={() => setPeriod(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="search">
          <Icon name="search" size={17} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="ابحث عن عائلة"
          />
          {query ? (
            <button type="button" className="icon-btn plain" onClick={() => setQuery('')} aria-label="مسح">
              <Icon name="x" size={15} />
            </button>
          ) : null}
        </div>

        {loading && !shown.length ? (
          <Spinner label="جارٍ تحميل العائلات" />
        ) : !shown.length ? (
          <div className="lb-empty">
            <CrownMark size={26} />
            <span>{query ? 'لا توجد عائلة بهذا الاسم' : 'لا توجد عائلات بعد — كن أول قائد'}</span>
          </div>
        ) : (
          <div className="family-list">
            {shown.map((family, index) => (
              <button
                key={family.id}
                type="button"
                className="family-row"
                onClick={() => navigate(`/families/${family.id}`)}
              >
                <span className={`lb-rank${family.rank && family.rank <= 3 ? ' top' : ''}`}>
                  {family.rank ?? index + 1}
                </span>
                <FamilyLogo url={family.logoUrl} name={family.name} size={46} />
                <span className="family-row-main">
                  <span className="family-row-name">{family.name}</span>
                  <span className="family-row-sub">
                    <Icon name="users" size={11} /> {family.members} عضو • المستوى {family.level}
                  </span>
                  {family.leaderName ? (
                    <span className="family-row-leader">
                      <Icon name="star" size={10} /> القائد {family.leaderName}
                    </span>
                  ) : null}
                </span>
                <span className="family-row-value">
                  <b>{formatCoinsCompact(family.points)}</b>
                  <small>نقطة</small>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <Sheet open={createOpen} onClose={() => setCreateOpen(false)} title="إنشاء عائلة جديدة">
        <div className="stack">
          <div className="family-logo-upload">
            <FamilyLogo url={logo || null} name={name || 'عائلة'} size={76} />
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
            >
              <Icon name="image" size={14} /> {uploading ? 'جارٍ الرفع' : 'شعار العائلة'}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload(file);
                event.target.value = '';
              }}
            />
          </div>
          <div className="field">
            <label>اسم العائلة</label>
            <input
              className="input"
              value={name}
              maxLength={24}
              onChange={(event) => setName(event.target.value)}
              placeholder="مثال: عائلة الملوك"
            />
          </div>
          <div className="field">
            <label>وصف العائلة</label>
            <textarea
              className="input"
              rows={3}
              value={description}
              maxLength={300}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="عرّف بعائلتك وشروط الانضمام"
            />
          </div>
          {logo ? (
            <button type="button" className="tiny muted" onClick={() => setLogo('')}>
              إزالة الشعار
            </button>
          ) : null}
          <button className="btn btn-primary btn-block" onClick={() => void create()} disabled={saving || uploading}>
            {saving ? 'جارٍ الإنشاء' : 'إنشاء العائلة'}
          </button>
          <p className="tiny muted center">
            أنت تصبح قائد العائلة، ويمكنك تعيين نائب ومشرفين بعد الإنشاء.
          </p>
        </div>
      </Sheet>
    </AppShell>
  );
}

function roleLabel(role: string): string {
  return role === 'leader'
    ? 'قائد'
    : role === 'deputy'
      ? 'نائب'
      : role === 'supervisor'
        ? 'مشرف'
        : 'عضو';
}
