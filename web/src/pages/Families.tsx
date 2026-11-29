import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, assetUrl } from '../lib/api';
import { AppShell } from '../components/AppShell';
import { Avatar, formatCoins, Icon, Spinner, useToast } from '../lib/ui';

interface FamilySummary {
  id: string;
  name: string;
  description: string;
  avatarUrl: string | null;
  points: number;
  level: number;
  members: number;
  pending: number;
  status: 'active' | 'suspended';
}

interface Overview {
  myFamily: (FamilySummary & { myRole: string }) | null;
  families: FamilySummary[];
  pendingRequests: number;
}

interface RankingEntry extends FamilySummary {
  rank: number;
}

const TABS = [
  { id: 'mine', label: 'عائلتي' },
  { id: 'all', label: 'العائلات' },
  { id: 'ranking', label: 'الترتيب' },
] as const;

type TabId = (typeof TABS)[number]['id'];

const ROLE_LABEL: Record<string, string> = {
  leader: 'القائد',
  deputy: 'نائب القائد',
  moderator: 'مشرف',
  member: 'عضو',
};

function FamilyCard({
  family,
  onOpen,
  action,
}: {
  family: FamilySummary;
  onOpen: () => void;
  action?: { label: string; onClick: () => void; disabled?: boolean };
}) {
  return (
    <article className="family-card">
      <button type="button" className="family-card-main" onClick={onOpen}>
        <Avatar
          user={{ displayName: family.name, avatarUrl: assetUrl(family.avatarUrl) }}
          size={46}
        />
        <span className="family-card-body">
          <strong>{family.name}</strong>
          <em>{family.description || 'عائلة في يلا فون'}</em>
          <span className="family-card-stats">
            <span>
              <Icon name="star" size={13} /> مستوى {family.level}
            </span>
            <span>
              <Icon name="users" size={13} /> {family.members}
            </span>
            <span dir="ltr">{formatCoins(family.points)}</span>
          </span>
        </span>
      </button>
      {action ? (
        <button type="button" className="family-card-action" onClick={action.onClick} disabled={action.disabled}>
          {action.label}
        </button>
      ) : null}
    </article>
  );
}

/** «العائلات»: my family, the families board and the ranking. */
export default function Families() {
  const navigate = useNavigate();
  const toast = useToast();
  const [tab, setTab] = useState<TabId>('mine');
  const [data, setData] = useState<Overview | null>(null);
  const [ranking, setRanking] = useState<RankingEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', description: '' });
  const [avatar, setAvatar] = useState<{ url: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    api<Overview>('/families')
      .then(setData)
      .catch((error: Error) => toast.push(error.message, 'error'))
      .finally(() => setLoading(false));
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (tab !== 'ranking') return;
    api<{ families: RankingEntry[] }>('/families/ranking')
      .then((response) => setRanking(response.families))
      .catch((error: Error) => toast.push(error.message, 'error'));
  }, [tab, toast]);

  const uploadAvatar = async (file: File) => {
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const response = await api<{ url: string; name: string }>('/uploads', { form: body });
      setAvatar(response);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const create = async () => {
    if (!form.name.trim()) {
      toast.push('اكتب اسم العائلة أولاً', 'error');
      return;
    }
    setBusy('create');
    try {
      const family = await api<FamilySummary>('/families', {
        method: 'POST',
        body: { name: form.name, description: form.description, avatarUrl: avatar?.url ?? null },
      });
      toast.push('تم إنشاء العائلة', 'success');
      setForm({ name: '', description: '' });
      setAvatar(null);
      navigate(`/families/${family.id}`);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const join = async (family: FamilySummary) => {
    setBusy(family.id);
    try {
      await api(`/families/${family.id}/join`, { method: 'POST' });
      toast.push('أُرسل طلب الانضمام', 'success');
      load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <AppShell
      title="العائلات"
      subtitle="انضم لعائلتك وارتقِ في الترتيب"
      active="home"
      right={
        <button type="button" className="icon-btn" onClick={() => navigate(-1)} aria-label="رجوع">
          <Icon name="arrowLeft" size={19} />
        </button>
      }
    >
      <div className="family-page">
        <div className="family-tabbar">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={tab === item.id ? 'active' : ''}
              onClick={() => setTab(item.id)}
            >
              {item.label}
              {item.id === 'mine' && data?.pendingRequests ? (
                <span className="family-tab-badge">{data.pendingRequests}</span>
              ) : null}
            </button>
          ))}
        </div>

        {loading && !data ? (
          <Spinner label="جارٍ تحميل العائلات" />
        ) : tab === 'mine' ? (
          data?.myFamily ? (
            <section className="family-hero">
              <Avatar
                user={{ displayName: data.myFamily.name, avatarUrl: assetUrl(data.myFamily.avatarUrl) }}
                size={64}
              />
              <h2>{data.myFamily.name}</h2>
              <p>{data.myFamily.description || 'عائلة في يلا فون'}</p>
              <div className="family-hero-stats">
                <span>
                  <b>{data.myFamily.level}</b>
                  المستوى
                </span>
                <span>
                  <b>{data.myFamily.members}</b>
                  الأعضاء
                </span>
                <span>
                  <b dir="ltr">{formatCoins(data.myFamily.points)}</b>
                  النقاط
                </span>
              </div>
              <span className="family-hero-role">رتبتك: {ROLE_LABEL[data.myFamily.myRole] ?? 'عضو'}</span>
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={() => navigate(`/families/${data.myFamily!.id}`)}
              >
                فتح صفحة العائلة
              </button>
            </section>
          ) : (
            <section className="family-create">
              <h2>أنشئ عائلتك</h2>
              <p>اختر اسماً وشعاراً، وستكون أنت القائد</p>
              <label className="family-field">
                <span>اسم العائلة</span>
                <input
                  value={form.name}
                  onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                  placeholder="مثال: عائلة الأبطال"
                  maxLength={24}
                />
              </label>
              <label className="family-field">
                <span>وصف العائلة</span>
                <textarea
                  value={form.description}
                  onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                  placeholder="عرّف بعائلتك في سطرين"
                  maxLength={200}
                  rows={3}
                />
              </label>
              <label className="family-upload">
                <Icon name="image" size={17} />
                <span>{avatar ? avatar.name : 'رفع شعار العائلة'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadAvatar(file);
                  }}
                />
              </label>
              <button
                type="button"
                className="btn btn-primary btn-block"
                disabled={busy === 'create' || uploading}
                onClick={() => void create()}
              >
                {busy === 'create' ? 'جارٍ الإنشاء…' : 'إنشاء العائلة'}
              </button>
            </section>
          )
        ) : tab === 'all' ? (
          <section className="family-list">
            {!data || data.families.length === 0 ? (
              <p className="family-empty">لا توجد عائلات بعد — أنشئ أول عائلة!</p>
            ) : (
              data.families.map((family) => (
                <FamilyCard
                  key={family.id}
                  family={family}
                  onOpen={() => navigate(`/families/${family.id}`)}
                  action={
                    data.myFamily
                      ? undefined
                      : {
                          label: busy === family.id ? 'جارٍ الإرسال…' : 'طلب انضمام',
                          disabled: busy === family.id,
                          onClick: () => void join(family),
                        }
                  }
                />
              ))
            )}
          </section>
        ) : (
          <section className="family-list">
            {ranking.length === 0 ? (
              <p className="family-empty">لا يوجد ترتيب بعد</p>
            ) : (
              ranking.map((family) => (
                <article key={family.id} className="family-rank-row">
                  <span className="family-rank-num">{family.rank}</span>
                  <Avatar
                    user={{ displayName: family.name, avatarUrl: assetUrl(family.avatarUrl) }}
                    size={38}
                  />
                  <span className="family-rank-body">
                    <strong>{family.name}</strong>
                    <em>
                      مستوى {family.level} · {family.members} عضو
                    </em>
                  </span>
                  <b dir="ltr">{formatCoins(family.points)}</b>
                </article>
              ))
            )}
          </section>
        )}
      </div>
    </AppShell>
  );
}
