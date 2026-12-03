import { useEffect, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { formatCoins, Icon, useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Stat, Table, Toggle, adminError, useAdminData } from './shared';

interface Reward {
  id: string;
  kind: 'frame' | 'badge' | 'title' | 'effect';
  name: string;
  imageUrl: string | null;
  frameId?: string | null;
}

interface Chest {
  id: string;
  activity: 'recharge' | 'consumption';
  slug: string;
  name: string;
  nameEn: string;
  subtitle: string;
  threshold: number;
  imageUrl: string | null;
  accent: string;
  isActive: boolean;
  sortOrder: number;
  rewards: Reward[];
}

interface ProgressRow {
  userId: string;
  displayName: string;
  username: string;
  total: number;
  claims: number;
}

interface FrameOption {
  id: string;
  name: string;
  imageUrl: string | null;
  kind: string;
}

type SectionKey = 'recharge' | 'leaderboards' | 'consumption';

interface Section {
  key: SectionKey;
  title: string;
  subtitle: string;
  imageUrl: string | null;
}

interface Overview {
  chests: Chest[];
  frames: FrameOption[];
  progress: { recharge: ProgressRow[]; consumption: ProgressRow[] };
  leaders: { rank: number; userId: string; displayName: string; total: number }[];
  sections: Section[];
}

const SECTION_LABELS: Record<SectionKey, string> = {
  recharge: 'نشاط الشحن',
  leaderboards: 'التصنيفات والترتيب',
  consumption: 'نشاط دعم الاستهلاك',
};

const KIND_LABELS: Record<string, string> = {
  frame: 'إطار دخول',
  badge: 'شارة',
  title: 'لقب',
  effect: 'تأثير دخول',
};

/**
 * «نشاط الشحن» و«نشاط دعم الاستهلاك»: the two chest ladders. The admin edits the
 * price of each chest, adds/removes its rewards, uploads the chest artwork and the
 * reward images, enables or disables a chest, and watches every user's real
 * progress. Claims already made are never touched by an edit.
 */
export default function ActivitiesTab() {
  const toast = useToast();
  const { data, loading, reload } = useAdminData<Overview>('/admin/activities');
  const [tab, setTab] = useState<'recharge' | 'consumption'>('recharge');
  const [drafts, setDrafts] = useState<Record<string, Partial<Chest>>>({});
  const [creating, setCreating] = useState({ name: '', subtitle: '', threshold: '1000000', accent: '#ffd75e' });
  const [rewardForm, setRewardForm] = useState<{ chestId: string; kind: string; name: string; imageUrl: string; frameId: string }>({
    chestId: '',
    kind: 'frame',
    name: '',
    imageUrl: '',
    frameId: '',
  });
  const [busy, setBusy] = useState(false);
  const [sectionDrafts, setSectionDrafts] = useState<Record<string, Section>>({});

  useEffect(() => {
    if (!data) return;
    const next: Record<string, Partial<Chest>> = {};
    for (const chest of data.chests) next[chest.id] = { ...chest };
    setDrafts(next);
    const nextSections: Record<string, Section> = {};
    for (const section of data.sections ?? []) nextSections[section.key] = { ...section };
    setSectionDrafts(nextSections);
  }, [data]);

  if (loading && !data) return <Empty text="جارٍ تحميل الأنشطة…" />;
  if (!data) return <Empty text="لا توجد بيانات" />;

  const chests = data.chests.filter((chest) => chest.activity === tab);
  const progress = data.progress[tab];

  const patch = (id: string, changes: Partial<Chest>) =>
    setDrafts((current) => ({ ...current, [id]: { ...current[id], ...changes } }));

  const upload = async (file: File): Promise<string> => {
    const form = new FormData();
    form.append('file', file);
    const response = await api<{ url: string }>('/admin/frames/upload', { admin: true, method: 'POST', form });
    return response.url;
  };

  const patchSection = (key: SectionKey, changes: Partial<Section>) =>
    setSectionDrafts((current) => ({ ...current, [key]: { ...current[key], ...changes } }));

  const saveSection = async (section: Section) => {
    const draft = sectionDrafts[section.key] ?? section;
    setBusy(true);
    try {
      await api(`/admin/activities/sections/${section.key}`, {
        admin: true,
        method: 'PATCH',
        body: { title: draft.title, subtitle: draft.subtitle, imageUrl: draft.imageUrl ?? null },
      });
      toast.push(`تم حفظ ${SECTION_LABELS[section.key]}`, 'success');
      void reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveChest = async (chest: Chest) => {
    const draft = drafts[chest.id] ?? chest;
    setBusy(true);
    try {
      await api(`/admin/activities/chests/${chest.id}`, {
        admin: true,
        method: 'PATCH',
        body: {
          name: draft.name,
          subtitle: draft.subtitle,
          threshold: Number(draft.threshold ?? chest.threshold),
          imageUrl: draft.imageUrl ?? null,
          accent: draft.accent,
          isActive: draft.isActive,
          sortOrder: Number(draft.sortOrder ?? chest.sortOrder),
        },
      });
      toast.push('تم حفظ الصندوق', 'success');
      void reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const createChest = async () => {
    if (!creating.name.trim()) {
      toast.push('اسم الصندوق مطلوب', 'error');
      return;
    }
    setBusy(true);
    try {
      await api('/admin/activities/chests', {
        admin: true,
        method: 'POST',
        body: {
          activity: tab,
          name: creating.name,
          subtitle: creating.subtitle,
          threshold: Number(creating.threshold || 0),
          accent: creating.accent,
          sortOrder: (chests.length + 1) * 10,
        },
      });
      setCreating({ name: '', subtitle: '', threshold: '1000000', accent: '#ffd75e' });
      toast.push('تمت إضافة الصندوق', 'success');
      void reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const addReward = async () => {
    if (!rewardForm.chestId || !rewardForm.name.trim()) {
      toast.push('اختر الصندوق واكتب اسم المكافأة', 'error');
      return;
    }
    setBusy(true);
    try {
      await api(`/admin/activities/chests/${rewardForm.chestId}/rewards`, {
        admin: true,
        method: 'POST',
        body: {
          kind: rewardForm.kind,
          name: rewardForm.name,
          imageUrl: rewardForm.imageUrl || null,
          frameId: rewardForm.kind === 'frame' ? rewardForm.frameId || null : null,
        },
      });
      setRewardForm({ chestId: '', kind: 'frame', name: '', imageUrl: '', frameId: '' });
      toast.push('تمت إضافة المكافأة', 'success');
      void reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const removeReward = async (reward: Reward) => {
    if (!window.confirm(`حذف مكافأة «${reward.name}»؟ المكافآت المستلمة سابقاً تبقى في حسابات المستخدمين.`)) return;
    try {
      await api(`/admin/activities/rewards/${reward.id}`, { admin: true, method: 'DELETE' });
      toast.push('تم حذف المكافأة', 'success');
      void reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  return (
    <div className="stack">
      <AdminCard
        title="صور وعناوين الأقسام الثلاثة"
        subtitle="نشاط الشحن • التصنيفات والترتيب • نشاط دعم الاستهلاك — الصورة تظهر أعلى قسمها في صفحة الأنشطة"
      >
        <div className="stack">
          {(data.sections ?? []).map((section) => {
            const draft = { ...section, ...(sectionDrafts[section.key] ?? {}) };
            return (
              <div key={section.key} className="grid-2" style={{ alignItems: 'end' }}>
                <Field label={`عنوان ${SECTION_LABELS[section.key]}`}>
                  <input
                    value={draft.title ?? ''}
                    onChange={(event) => patchSection(section.key, { title: event.target.value })}
                  />
                </Field>
                <Field label="العنوان الفرعي">
                  <input
                    value={draft.subtitle ?? ''}
                    onChange={(event) => patchSection(section.key, { subtitle: event.target.value })}
                  />
                </Field>
                <Field label="صورة القسم (PNG/WebP)">
                  <div className="inline" style={{ gap: 8 }}>
                    <label className="btn btn-outline btn-xs">
                      <Icon name="image" size={13} /> رفع صورة
                      <input
                        type="file"
                        accept="image/png,image/webp,image/gif"
                        hidden
                        onChange={async (event) => {
                          const file = event.target.files?.[0];
                          if (!file) return;
                          try {
                            patchSection(section.key, { imageUrl: await upload(file) });
                            toast.push('تم رفع الصورة — اضغط حفظ', 'success');
                          } catch (error) {
                            toast.push(adminError(error), 'error');
                          }
                        }}
                      />
                    </label>
                    {draft.imageUrl ? (
                      <>
                        <img src={assetUrl(draft.imageUrl)} alt="" style={{ height: 34, borderRadius: 8 }} />
                        <button
                          type="button"
                          className="btn btn-outline btn-xs"
                          onClick={() => patchSection(section.key, { imageUrl: null })}
                        >
                          إزالة
                        </button>
                      </>
                    ) : null}
                  </div>
                </Field>
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void saveSection(section)}>
                  حفظ القسم
                </button>
              </div>
            );
          })}
        </div>
      </AdminCard>

      <div className="inline" style={{ gap: 8 }}>
        <button
          type="button"
          className={`btn btn-sm ${tab === 'recharge' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setTab('recharge')}
        >
          نشاط الشحن
        </button>
        <button
          type="button"
          className={`btn btn-sm ${tab === 'consumption' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setTab('consumption')}
        >
          نشاط دعم الاستهلاك
        </button>
      </div>

      <div className="stat-grid">
        <Stat label="صناديق النشاط" value={chests.length} />
        <Stat label="مكافآت مسجلة" value={chests.reduce((sum, chest) => sum + chest.rewards.length, 0)} />
        <Stat label="مستخدمون لديهم تقدم" value={progress.length} />
        <Stat label="أعلى تقدم" value={progress[0] ? formatCoins(progress[0].total) : 0} hint={progress[0]?.displayName} />
      </div>

      {chests.map((chest) => {
        const draft = { ...chest, ...(drafts[chest.id] ?? {}) };
        return (
          <AdminCard
            key={chest.id}
            title={`${chest.name} • ${formatCoins(chest.threshold)} ماسة`}
            subtitle={chest.isActive ? 'مفعّل' : 'معطّل — لا يظهر للمستخدمين'}
          >
            <div className="grid-2">
              <Field label="اسم الصندوق">
                <input value={draft.name ?? ''} onChange={(event) => patch(chest.id, { name: event.target.value })} />
              </Field>
              <Field label="العنوان الفرعي">
                <input
                  value={draft.subtitle ?? ''}
                  onChange={(event) => patch(chest.id, { subtitle: event.target.value })}
                />
              </Field>
              <Field label="سعر الشحن المطلوب (ماسة)">
                <input
                  type="number"
                  min={1}
                  value={draft.threshold ?? chest.threshold}
                  onChange={(event) => patch(chest.id, { threshold: Number(event.target.value) })}
                />
              </Field>
              <Field label="لون الصندوق">
                <input value={draft.accent ?? '#ffd75e'} onChange={(event) => patch(chest.id, { accent: event.target.value })} />
              </Field>
              <Field label="الترتيب">
                <input
                  type="number"
                  value={draft.sortOrder ?? chest.sortOrder}
                  onChange={(event) => patch(chest.id, { sortOrder: Number(event.target.value) })}
                />
              </Field>
              <Field label="صورة الصندوق (PNG/WebP)">
                <div className="inline" style={{ gap: 8 }}>
                  <label className="btn btn-outline btn-xs">
                    <Icon name="image" size={13} /> رفع صورة
                    <input
                      type="file"
                      accept="image/png,image/webp,image/gif"
                      hidden
                      onChange={async (event) => {
                        const file = event.target.files?.[0];
                        if (!file) return;
                        try {
                          patch(chest.id, { imageUrl: await upload(file) });
                          toast.push('تم رفع الصورة — اضغط حفظ', 'success');
                        } catch (error) {
                          toast.push(adminError(error), 'error');
                        }
                      }}
                    />
                  </label>
                  {draft.imageUrl ? <img src={assetUrl(draft.imageUrl)} alt="" style={{ height: 34, borderRadius: 8 }} /> : null}
                </div>
              </Field>
            </div>
            <div className="inline" style={{ justifyContent: 'space-between', gap: 12, marginTop: 8 }}>
              <Toggle
                checked={Boolean(draft.isActive)}
                label="مفعّل"
                onChange={(value) => patch(chest.id, { isActive: value })}
              />
              <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void saveChest(chest)}>
                حفظ الصندوق
              </button>
            </div>

            <h4 style={{ margin: '12px 0 6px' }}>المكافآت</h4>
            <div className="inline" style={{ flexWrap: 'wrap', gap: 8 }}>
              {chest.rewards.map((reward) => (
                <span key={reward.id} className="chip">
                  {reward.imageUrl ? <img src={assetUrl(reward.imageUrl)} alt="" style={{ height: 16 }} /> : null}
                  {KIND_LABELS[reward.kind] ?? reward.kind}: {reward.name}
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="حذف"
                    onClick={() => void removeReward(reward)}
                  >
                    <Icon name="trash" size={12} />
                  </button>
                </span>
              ))}
              {!chest.rewards.length ? <span className="tiny muted">لا توجد مكافآت بعد</span> : null}
            </div>
            <div className="inline" style={{ flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-outline btn-xs"
                onClick={() =>
                  setRewardForm((current) =>
                    current.chestId === chest.id
                      ? { ...current, chestId: '' }
                      : { chestId: chest.id, kind: 'frame', name: '', imageUrl: '', frameId: '' }
                  )
                }
              >
                <Icon name="plus" size={12} /> إضافة مكافأة
              </button>
            </div>
            {rewardForm.chestId === chest.id ? (
              <div className="grid-2" style={{ marginTop: 8 }}>
                <Field label="نوع المكافأة">
                  <select
                    value={rewardForm.kind}
                    onChange={(event) => setRewardForm((current) => ({ ...current, kind: event.target.value }))}
                  >
                    {Object.entries(KIND_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="اسم المكافأة">
                  <input
                    value={rewardForm.name}
                    onChange={(event) => setRewardForm((current) => ({ ...current, name: event.target.value }))}
                  />
                </Field>
                {rewardForm.kind === 'frame' ? (
                  <Field label="الإطار الذي يُمنح" hint="يُضاف الإطار لحساب المستخدم عند الاستلام">
                    <select
                      value={rewardForm.frameId}
                      onChange={(event) => setRewardForm((current) => ({ ...current, frameId: event.target.value }))}
                    >
                      <option value="">بدون إطار محدد</option>
                      {data.frames.map((frame) => (
                        <option key={frame.id} value={frame.id}>
                          {frame.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : null}
                <Field label="صورة الشارة / المكافأة">
                  <div className="inline" style={{ gap: 8 }}>
                    <label className="btn btn-outline btn-xs">
                      <Icon name="image" size={13} /> رفع
                      <input
                        type="file"
                        accept="image/png,image/webp,image/gif"
                        hidden
                        onChange={async (event) => {
                          const file = event.target.files?.[0];
                          if (!file) return;
                          try {
                            const url = await upload(file);
                            setRewardForm((current) => ({ ...current, imageUrl: url }));
                          } catch (error) {
                            toast.push(adminError(error), 'error');
                          }
                        }}
                      />
                    </label>
                    {rewardForm.imageUrl ? (
                      <img src={assetUrl(rewardForm.imageUrl)} alt="" style={{ height: 24 }} />
                    ) : null}
                  </div>
                </Field>
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void addReward()}>
                  إضافة
                </button>
              </div>
            ) : null}
          </AdminCard>
        );
      })}

      <AdminCard title="إضافة صندوق جديد" subtitle={`يُضاف إلى ${tab === 'recharge' ? 'نشاط الشحن' : 'نشاط دعم الاستهلاك'}`}>
        <div className="grid-2">
          <Field label="اسم الصندوق">
            <input value={creating.name} onChange={(event) => setCreating((c) => ({ ...c, name: event.target.value }))} />
          </Field>
          <Field label="العنوان الفرعي">
            <input
              value={creating.subtitle}
              onChange={(event) => setCreating((c) => ({ ...c, subtitle: event.target.value }))}
            />
          </Field>
          <Field label="المبلغ المطلوب (ماسة)">
            <input
              type="number"
              min={1}
              value={creating.threshold}
              onChange={(event) => setCreating((c) => ({ ...c, threshold: event.target.value }))}
            />
          </Field>
          <Field label="اللون">
            <input value={creating.accent} onChange={(event) => setCreating((c) => ({ ...c, accent: event.target.value }))} />
          </Field>
        </div>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void createChest()}>
          إضافة الصندوق
        </button>
      </AdminCard>

      <AdminCard title="تقدم المستخدمين" subtitle="محسوب من الشحن المؤكد أو الهدايا المدفوعة فعلياً داخل الغرف">
        <Table head={['المستخدم', 'المجموع (ماسة)', 'صناديق مستلمة']}>
          {progress.map((row) => (
            <tr key={row.userId}>
              <td>
                {row.displayName} <span className="tiny muted">#{row.username}</span>
              </td>
              <td>{formatCoins(row.total)}</td>
              <td>{row.claims}</td>
            </tr>
          ))}
        </Table>
        {!progress.length ? <Empty text="لا يوجد تقدم مسجل بعد" /> : null}
      </AdminCard>
    </div>
  );
}
