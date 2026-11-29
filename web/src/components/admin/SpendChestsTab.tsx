import { useEffect, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { formatCoins, Icon, useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Stat, Table, Toggle, adminError, useAdminData } from './shared';

interface FrameOption {
  id: string;
  name: string;
  category: string;
  kind: string;
  design: string | null;
  imageUrl: string | null;
}

interface AdminReward {
  id: string;
  kind: 'frame' | 'entry' | 'badge' | 'title';
  title: string;
  imageUrl: string | null;
  frame: { design: string | null; kind: string; imageUrl: string | null } | null;
}

interface AdminChest {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  subtitleAr: string;
  thresholdDiamonds: number;
  chestImageUrl: string | null;
  color: string;
  sortOrder: number;
  isActive: boolean;
  unlockedCount: number;
  rewards: AdminReward[];
}

interface ProgressUser {
  id: string;
  username: string;
  displayName: string;
  total: number;
  unlocked: number;
  lastUnlock: string | null;
}

const KIND_LABELS: Record<AdminReward['kind'], string> = {
  frame: 'إطار دخول',
  entry: 'تأثير دخول',
  badge: 'شارة',
  title: 'لقب',
};

async function uploadImage(path: string, file: File, fields: Record<string, string> = {}) {
  const form = new FormData();
  form.append('file', file);
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return api<{ url?: string; item?: FrameOption }>(path, { method: 'POST', admin: true, form });
}

function ChestEditor({
  chest,
  frames,
  onChanged,
}: {
  chest: AdminChest;
  frames: FrameOption[];
  onChanged: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState({
    nameAr: chest.nameAr,
    subtitleAr: chest.subtitleAr,
    thresholdDiamonds: String(chest.thresholdDiamonds),
    sortOrder: String(chest.sortOrder),
    color: chest.color,
  });
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<AdminReward['kind']>('title');
  const [title, setTitle] = useState('');
  const [itemId, setItemId] = useState('');
  const [badgeUrl, setBadgeUrl] = useState('');
  const [frameName, setFrameName] = useState('');
  const [frameCategory, setFrameCategory] = useState<'frame' | 'entry'>('frame');

  useEffect(() => {
    setDraft({
      nameAr: chest.nameAr,
      subtitleAr: chest.subtitleAr,
      thresholdDiamonds: String(chest.thresholdDiamonds),
      sortOrder: String(chest.sortOrder),
      color: chest.color,
    });
  }, [chest]);

  const save = async (patch: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api(`/admin/spend-chests/${chest.id}`, { admin: true, method: 'PATCH', body: patch });
      toast.push('تم حفظ الصندوق', 'success');
      onChanged();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = () =>
    save({
      nameAr: draft.nameAr,
      subtitleAr: draft.subtitleAr,
      thresholdDiamonds: Number(draft.thresholdDiamonds),
      sortOrder: Number(draft.sortOrder),
      color: draft.color,
    });

  const uploadChestArt = async (file: File | null) => {
    if (!file) return;
    try {
      const response = await uploadImage('/admin/spend-chests/upload', file);
      if (response.url) await save({ chestImageUrl: response.url });
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  const addReward = async () => {
    setBusy(true);
    try {
      await api(`/admin/spend-chests/${chest.id}/rewards`, {
        admin: true,
        method: 'POST',
        body: {
          kind,
          titleAr: title,
          itemId: kind === 'frame' || kind === 'entry' ? itemId : null,
          imageUrl: kind === 'badge' ? badgeUrl : null,
        },
      });
      setTitle('');
      setItemId('');
      setBadgeUrl('');
      toast.push('تمت إضافة المكافأة', 'success');
      onChanged();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const removeReward = async (reward: AdminReward) => {
    try {
      await api(`/admin/spend-chests/${chest.id}/rewards/${reward.id}`, {
        admin: true,
        method: 'DELETE',
      });
      toast.push('تم حذف المكافأة', 'success');
      onChanged();
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  const uploadFrame = async (file: File | null) => {
    if (!file) return;
    try {
      const response = await uploadImage('/admin/spend-chests/frames', file, {
        category: frameCategory,
        name: frameName,
      });
      setFrameName('');
      toast.push('تم رفع الإطار وأصبح جاهزاً للاختيار', 'success');
      onChanged();
      if (response.item) setItemId(response.item.id);
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  const options = frames.filter((frame) => frame.category === kind);

  return (
    <AdminCard
      title={`${chest.nameAr} — ${formatCoins(chest.thresholdDiamonds)} ماسة`}
      subtitle={`استلمها ${formatCoins(chest.unlockedCount)} مستخدم · تعديل الحد لا يمسح الصناديق المستلمة سابقاً`}
      actions={
        <Toggle
          checked={chest.isActive}
          onChange={(value) => void save({ isActive: value })}
          label={chest.isActive ? 'مفعّل' : 'معطّل'}
        />
      }
    >
      <div className="stack" style={{ gap: 10 }}>
        <div className="row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Field label="اسم الصندوق">
            <input
              className="input"
              value={draft.nameAr}
              onChange={(event) => setDraft({ ...draft, nameAr: event.target.value })}
            />
          </Field>
          <Field label="الوصف">
            <input
              className="input"
              value={draft.subtitleAr}
              onChange={(event) => setDraft({ ...draft, subtitleAr: event.target.value })}
            />
          </Field>
          <Field label="حد الاستهلاك (ماسة)" hint="الهدايا المدفوعة داخل الغرف فقط">
            <input
              className="input"
              type="number"
              min={1}
              value={draft.thresholdDiamonds}
              onChange={(event) => setDraft({ ...draft, thresholdDiamonds: event.target.value })}
              dir="ltr"
            />
          </Field>
          <Field label="الترتيب">
            <input
              className="input"
              type="number"
              value={draft.sortOrder}
              onChange={(event) => setDraft({ ...draft, sortOrder: event.target.value })}
              dir="ltr"
            />
          </Field>
          <Field label="اللون">
            <input
              className="input"
              type="color"
              value={draft.color}
              onChange={(event) => setDraft({ ...draft, color: event.target.value })}
            />
          </Field>
          <button className="btn btn-primary btn-sm" onClick={() => void saveDraft()} disabled={busy}>
            حفظ التعديلات
          </button>
        </div>

        <div className="row" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {chest.chestImageUrl ? (
            <img
              src={assetUrl(chest.chestImageUrl)}
              alt=""
              style={{ width: 64, height: 64, objectFit: 'contain' }}
            />
          ) : (
            <span className="tiny muted">صورة الصندوق: الرسم الافتراضي</span>
          )}
          <label className="btn btn-ghost btn-sm">
            رفع صورة الصندوق
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => void uploadChestArt(event.target.files?.[0] ?? null)}
            />
          </label>
        </div>

        <div className="section-head">
          <h3 style={{ fontSize: 14 }}>المكافآت</h3>
          <span className="tiny muted">تُمنح مرة واحدة عند استلام الصندوق</span>
        </div>
        {chest.rewards.length === 0 ? (
          <Empty text="لا توجد مكافآت — أضف واحدة" />
        ) : (
          <Table head={['النوع', 'المكافأة', '']}>
            {chest.rewards.map((reward) => (
              <tr key={reward.id}>
                <td>{KIND_LABELS[reward.kind]}</td>
                <td>
                  <span className="inline" style={{ gap: 6 }}>
                    {reward.imageUrl ? (
                      <img src={assetUrl(reward.imageUrl)} alt="" style={{ width: 20, height: 20 }} />
                    ) : null}
                    {reward.title}
                  </span>
                </td>
                <td>
                  <button className="btn btn-ghost btn-xs" onClick={() => void removeReward(reward)}>
                    حذف
                  </button>
                </td>
              </tr>
            ))}
          </Table>
        )}

        <div className="row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <Field label="نوع المكافأة">
            <select
              className="input"
              value={kind}
              onChange={(event) => {
                setKind(event.target.value as AdminReward['kind']);
                setItemId('');
              }}
            >
              {Object.entries(KIND_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="نص المكافأة">
            <input className="input" value={title} onChange={(event) => setTitle(event.target.value)} />
          </Field>
          {kind === 'frame' || kind === 'entry' ? (
            <Field label={kind === 'frame' ? 'الإطار' : 'التأثير'}>
              <select className="input" value={itemId} onChange={(event) => setItemId(event.target.value)}>
                <option value="">— اختر —</option>
                {options.map((frame) => (
                  <option key={frame.id} value={frame.id}>
                    {frame.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          {kind === 'badge' ? (
            <Field label="صورة الشارة">
              <input
                type="file"
                accept="image/*"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  try {
                    const response = await uploadImage('/admin/spend-chests/upload', file);
                    if (response.url) setBadgeUrl(response.url);
                  } catch (error) {
                    toast.push(adminError(error), 'error');
                  }
                }}
              />
            </Field>
          ) : null}
          <button className="btn btn-gold btn-sm" onClick={() => void addReward()} disabled={busy}>
            + إضافة مكافأة
          </button>
        </div>

        <div className="row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <Field label="رفع إطار/تأثير دخول جديد (صورة شفافة)">
            <input
              className="input"
              placeholder="اسم الإطار"
              value={frameName}
              onChange={(event) => setFrameName(event.target.value)}
            />
          </Field>
          <Field label="النوع">
            <select
              className="input"
              value={frameCategory}
              onChange={(event) => setFrameCategory(event.target.value === 'entry' ? 'entry' : 'frame')}
            >
              <option value="frame">إطار دخول</option>
              <option value="entry">تأثير دخول</option>
            </select>
          </Field>
          <label className="btn btn-ghost btn-sm">
            اختيار صورة ورفعها
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => void uploadFrame(event.target.files?.[0] ?? null)}
            />
          </label>
        </div>
      </div>
    </AdminCard>
  );
}

export default function SpendChestsTab() {
  const toast = useToast();
  const { data, loading, reload } = useAdminData<{ chests: AdminChest[]; frames: FrameOption[] }>(
    '/admin/spend-chests'
  );
  const [search, setSearch] = useState('');
  const { data: progress, reload: reloadProgress } = useAdminData<{ users: ProgressUser[] }>(
    `/admin/spend-chests/progress?q=${encodeURIComponent(search)}`
  );
  const [form, setForm] = useState({
    nameAr: '',
    subtitleAr: '',
    thresholdDiamonds: '1000000',
    color: '#d4af37',
    sortOrder: '0',
  });
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      await api('/admin/spend-chests', {
        admin: true,
        method: 'POST',
        body: {
          nameAr: form.nameAr,
          subtitleAr: form.subtitleAr,
          thresholdDiamonds: Number(form.thresholdDiamonds),
          color: form.color,
          sortOrder: Number(form.sortOrder),
        },
      });
      setForm({ nameAr: '', subtitleAr: '', thresholdDiamonds: '1000000', color: '#d4af37', sortOrder: '0' });
      toast.push('تمت إضافة الصندوق', 'success');
      void reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const totalUnlocked = (data?.chests ?? []).reduce((sum, chest) => sum + chest.unlockedCount, 0);

  return (
    <div className="stack">
      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))' }}>
        <Stat label="الصناديق" value={formatCoins(data?.chests.length ?? 0)} />
        <Stat label="صناديق مستلمة" value={formatCoins(totalUnlocked)} />
        <Stat
          label="أعلى حد استهلاك"
          value={formatCoins(Math.max(0, ...(data?.chests ?? []).map((c) => c.thresholdDiamonds)))}
        />
      </div>

      <AdminCard
        title="إضافة صندوق جديد"
        subtitle="يظهر في صفحة «نشاط دعم الاستهلاك» فوراً — تُحتسب الهدايا المدفوعة داخل الغرف فقط"
        actions={
          <button className="btn btn-primary btn-sm" onClick={() => void create()} disabled={busy || !form.nameAr}>
            + إضافة
          </button>
        }
      >
        <div className="row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Field label="اسم الصندوق">
            <input
              className="input"
              value={form.nameAr}
              onChange={(event) => setForm({ ...form, nameAr: event.target.value })}
            />
          </Field>
          <Field label="الوصف">
            <input
              className="input"
              value={form.subtitleAr}
              onChange={(event) => setForm({ ...form, subtitleAr: event.target.value })}
            />
          </Field>
          <Field label="حد الاستهلاك (ماسة)">
            <input
              className="input"
              type="number"
              min={1}
              value={form.thresholdDiamonds}
              onChange={(event) => setForm({ ...form, thresholdDiamonds: event.target.value })}
              dir="ltr"
            />
          </Field>
          <Field label="اللون">
            <input
              className="input"
              type="color"
              value={form.color}
              onChange={(event) => setForm({ ...form, color: event.target.value })}
            />
          </Field>
        </div>
      </AdminCard>

      {loading && !data ? (
        <div className="skeleton" style={{ height: 280 }} />
      ) : (
        (data?.chests ?? []).map((chest) => (
          <ChestEditor
            key={chest.id}
            chest={chest}
            frames={data?.frames ?? []}
            onChanged={() => {
              void reload();
              void reloadProgress();
            }}
          />
        ))
      )}

      <AdminCard
        title="استهلاك المستخدمين"
        subtitle="مجموع الهدايا المدفوعة داخل الغرف لكل مستخدم وعدد الصناديق المستلمة"
        actions={
          <button className="btn btn-ghost btn-sm" onClick={() => void reloadProgress()}>
            تحديث
          </button>
        }
      >
        <div className="search" style={{ marginBottom: 10 }}>
          <Icon name="search" size={16} />
          <input
            placeholder="ابحث بالاسم أو رقم الحساب"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {!progress || progress.users.length === 0 ? (
          <Empty text="لا يوجد مستخدمون مطابقون" />
        ) : (
          <Table head={['المستخدم', 'رقم الحساب', 'الاستهلاك المؤكد', 'صناديق مستلمة', 'آخر استلام']}>
            {progress.users.map((user) => (
              <tr key={user.id}>
                <td>{user.displayName}</td>
                <td dir="ltr">{user.username}</td>
                <td dir="ltr">{formatCoins(user.total)}</td>
                <td dir="ltr">{formatCoins(user.unlocked)}</td>
                <td className="tiny muted">
                  {user.lastUnlock
                    ? new Date(user.lastUnlock).toLocaleString('ar-IQ', { timeZone: 'Asia/Baghdad' })
                    : '—'}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </AdminCard>
    </div>
  );
}
