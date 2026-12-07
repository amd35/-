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
  enabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
  rules: { period: 'day' | 'week' | 'month' | 'all'; limit: number };
  active: boolean;
}

interface Overview {
  chests: Chest[];
  frames: FrameOption[];
  progress: { recharge: ProgressRow[]; consumption: ProgressRow[] };
  leaders: { rank: number; userId: string; displayName: string; total: number }[];
  sections: Section[];
  boards: {
    supporters: { rank: number; id: string; displayName: string; username: string; diamonds: number }[];
    rooms: { rank: number; id: string; name: string; members: number; diamonds: number }[];
  };
}

const SECTION_LABELS: Record<SectionKey, string> = {
  recharge: 'نشاط الشحن',
  leaderboards: 'التصنيفات والترتيب',
  consumption: 'نشاط الاستهلاك',
};

const PERIOD_LABELS: Record<Section['rules']['period'], string> = {
  day: 'يومي',
  week: 'أسبوعي',
  month: 'شهري',
  all: 'إجمالي (كل الوقت)',
};

const KIND_LABELS: Record<string, string> = {
  frame: 'إطار دخول',
  badge: 'شارة',
  title: 'لقب',
  effect: 'تأثير دخول',
};

/** ISO → the value a `datetime-local` input expects. */
function toLocalInput(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * One admin section per activity. Each of the three has its own switch, its own
 * activity window, its own ranking rules and its own data review; the two ladders
 * also own their chests. Nothing here is shared between the sections.
 */
export default function ActivitiesTab({ section }: { section: SectionKey }) {
  const toast = useToast();
  const { data, loading, reload } = useAdminData<Overview>('/admin/activities');
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Partial<Chest>>>({});
  const [creating, setCreating] = useState({ name: '', subtitle: '', threshold: '1000000', accent: '#ff4fa3' });
  const [rewardForm, setRewardForm] = useState({ chestId: '', kind: 'frame', name: '', imageUrl: '', frameId: '' });
  const [config, setConfig] = useState<{
    title: string;
    subtitle: string;
    imageUrl: string | null;
    enabled: boolean;
    startsAt: string;
    endsAt: string;
    period: Section['rules']['period'];
    limit: number;
  } | null>(null);

  const current = data?.sections.find((item) => item.key === section) ?? null;

  useEffect(() => {
    if (!current) return;
    setConfig({
      title: current.title,
      subtitle: current.subtitle,
      imageUrl: current.imageUrl,
      enabled: current.enabled,
      startsAt: toLocalInput(current.startsAt),
      endsAt: toLocalInput(current.endsAt),
      period: current.rules.period,
      limit: current.rules.limit,
    });
  }, [current?.key, current?.title, current?.subtitle, current?.imageUrl, current?.enabled, current?.startsAt, current?.endsAt, current?.rules.period, current?.rules.limit]);

  useEffect(() => {
    if (!data) return;
    const next: Record<string, Partial<Chest>> = {};
    for (const chest of data.chests) next[chest.id] = { ...chest };
    setDrafts(next);
  }, [data]);

  if (loading && !data) return <Empty text="جارٍ تحميل الأنشطة…" />;
  if (!data || !current || !config) return <Empty text="لا توجد بيانات" />;

  const isLadder = section !== 'leaderboards';
  const chests = data.chests.filter((chest) => chest.activity === section);
  const progress = section === 'consumption' ? data.progress.consumption : data.progress.recharge;

  const patch = (id: string, changes: Partial<Chest>) =>
    setDrafts((existing) => ({ ...existing, [id]: { ...existing[id], ...changes } }));

  const upload = async (file: File): Promise<string> => {
    const form = new FormData();
    form.append('file', file);
    const response = await api<{ url: string }>('/admin/frames/upload', { admin: true, method: 'POST', form });
    return response.url;
  };

  const saveConfig = async () => {
    setBusy(true);
    try {
      await api(`/admin/activities/sections/${section}`, {
        admin: true,
        method: 'PATCH',
        body: { title: config.title, subtitle: config.subtitle, imageUrl: config.imageUrl ?? null },
      });
      await api(`/admin/activities/sections/${section}/settings`, {
        admin: true,
        method: 'PATCH',
        body: {
          isEnabled: config.enabled,
          startsAt: config.startsAt ? new Date(config.startsAt).toISOString() : null,
          endsAt: config.endsAt ? new Date(config.endsAt).toISOString() : null,
          rules: { period: config.period, limit: Number(config.limit) || 3 },
        },
      });
      toast.push(`تم حفظ إعدادات ${SECTION_LABELS[section]}`, 'success');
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
          activity: section,
          name: creating.name,
          subtitle: creating.subtitle,
          threshold: Number(creating.threshold || 0),
          accent: creating.accent,
          sortOrder: (chests.length + 1) * 10,
        },
      });
      setCreating({ name: '', subtitle: '', threshold: '1000000', accent: '#ff4fa3' });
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
        title={`إعدادات ${SECTION_LABELS[section]}`}
        subtitle={
          current.active
            ? 'القسم مفعّل ويظهر للمستخدمين الآن'
            : current.enabled
              ? 'القسم مفعّل لكنه خارج مدته الحالية'
              : 'القسم متوقف — لا يظهر كمفعّل للمستخدمين'
        }
      >
        <div className="grid-2">
          <Field label="عنوان القسم">
            <input value={config.title} onChange={(event) => setConfig({ ...config, title: event.target.value })} />
          </Field>
          <Field label="العنوان الفرعي">
            <input value={config.subtitle} onChange={(event) => setConfig({ ...config, subtitle: event.target.value })} />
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
                      setConfig({ ...config, imageUrl: await upload(file) });
                      toast.push('تم رفع الصورة — اضغط حفظ', 'success');
                    } catch (error) {
                      toast.push(adminError(error), 'error');
                    }
                  }}
                />
              </label>
              {config.imageUrl ? (
                <>
                  <img src={assetUrl(config.imageUrl)} alt="" style={{ height: 34, borderRadius: 8 }} />
                  <button
                    type="button"
                    className="btn btn-outline btn-xs"
                    onClick={() => setConfig({ ...config, imageUrl: null })}
                  >
                    إزالة
                  </button>
                </>
              ) : null}
            </div>
          </Field>
          <Field label="حالة القسم">
            <Toggle
              checked={config.enabled}
              label={config.enabled ? 'مفعّل' : 'متوقف'}
              onChange={(value) => setConfig({ ...config, enabled: value })}
            />
          </Field>
          <Field label="بداية النشاط">
            <input
              type="datetime-local"
              value={config.startsAt}
              onChange={(event) => setConfig({ ...config, startsAt: event.target.value })}
            />
          </Field>
          <Field label="نهاية النشاط">
            <input
              type="datetime-local"
              value={config.endsAt}
              onChange={(event) => setConfig({ ...config, endsAt: event.target.value })}
            />
          </Field>
          <Field label="قواعد الترتيب — الفترة">
            <select
              value={config.period}
              onChange={(event) => setConfig({ ...config, period: event.target.value as Section['rules']['period'] })}
            >
              {Object.entries(PERIOD_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="عدد المراكز المعروضة">
            <input
              type="number"
              min={1}
              max={50}
              value={config.limit}
              onChange={(event) => setConfig({ ...config, limit: Number(event.target.value) })}
            />
          </Field>
        </div>
        <div className="inline" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void saveConfig()}>
            حفظ إعدادات القسم
          </button>
        </div>
      </AdminCard>

      {isLadder ? (
        <>
          <div className="stat-grid">
            <Stat label="صناديق النشاط" value={chests.length} />
            <Stat label="مكافآت مسجلة" value={chests.reduce((sum, chest) => sum + chest.rewards.length, 0)} />
            <Stat label="مستخدمون لديهم تقدم" value={progress.length} />
            <Stat
              label="أعلى تقدم"
              value={progress[0] ? formatCoins(progress[0].total) : 0}
              hint={progress[0]?.displayName}
            />
          </div>

          <AdminCard title="إضافة صندوق" subtitle="صندوق جديد لهذا النشاط فقط">
            <div className="grid-2">
              <Field label="اسم الصندوق">
                <input value={creating.name} onChange={(event) => setCreating({ ...creating, name: event.target.value })} />
              </Field>
              <Field label="العنوان الفرعي">
                <input
                  value={creating.subtitle}
                  onChange={(event) => setCreating({ ...creating, subtitle: event.target.value })}
                />
              </Field>
              <Field label="الشرط (ماسة)">
                <input
                  type="number"
                  min={1}
                  value={creating.threshold}
                  onChange={(event) => setCreating({ ...creating, threshold: event.target.value })}
                />
              </Field>
              <Field label="اللون">
                <input
                  value={creating.accent}
                  onChange={(event) => setCreating({ ...creating, accent: event.target.value })}
                />
              </Field>
            </div>
            <div className="inline" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
              <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void createChest()}>
                <Icon name="plus" size={13} /> إضافة الصندوق
              </button>
            </div>
          </AdminCard>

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
                  <Field label="الشرط المطلوب (ماسة)">
                    <input
                      type="number"
                      min={1}
                      value={draft.threshold ?? chest.threshold}
                      onChange={(event) => patch(chest.id, { threshold: Number(event.target.value) })}
                    />
                  </Field>
                  <Field label="لون الصندوق">
                    <input value={draft.accent ?? '#ff4fa3'} onChange={(event) => patch(chest.id, { accent: event.target.value })} />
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
                      {draft.imageUrl ? (
                        <img src={assetUrl(draft.imageUrl)} alt="" style={{ height: 34, borderRadius: 8 }} />
                      ) : null}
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
                      <button type="button" className="icon-btn" aria-label="حذف" onClick={() => void removeReward(reward)}>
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
                      setRewardForm((existing) =>
                        existing.chestId === chest.id
                          ? { ...existing, chestId: '' }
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
                        onChange={(event) => setRewardForm({ ...rewardForm, kind: event.target.value })}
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
                        onChange={(event) => setRewardForm({ ...rewardForm, name: event.target.value })}
                      />
                    </Field>
                    {rewardForm.kind === 'frame' ? (
                      <Field label="الإطار الذي يُمنح">
                        <select
                          value={rewardForm.frameId}
                          onChange={(event) => setRewardForm({ ...rewardForm, frameId: event.target.value })}
                        >
                          <option value="">— بدون إطار محدد —</option>
                          {data.frames.map((frame) => (
                            <option key={frame.id} value={frame.id}>
                              {frame.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    ) : null}
                    <Field label="صورة المكافأة (اختياري)">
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
                                setRewardForm({ ...rewardForm, imageUrl: await upload(file) });
                              } catch (error) {
                                toast.push(adminError(error), 'error');
                              }
                            }}
                          />
                        </label>
                        {rewardForm.imageUrl ? (
                          <img src={assetUrl(rewardForm.imageUrl)} alt="" style={{ height: 30, borderRadius: 6 }} />
                        ) : null}
                      </div>
                    </Field>
                    <div className="inline" style={{ alignItems: 'flex-end' }}>
                      <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void addReward()}>
                        إضافة المكافأة
                      </button>
                    </div>
                  </div>
                ) : null}
              </AdminCard>
            );
          })}

          <AdminCard title="مراجعة بيانات النشاط" subtitle="تقدّم حقيقي من سجل الشحن/الاستهلاك المؤكد فقط">
            <Table head={['المستخدم', 'ID', 'الإجمالي', 'صناديق مستلمة']}>
              {progress.slice(0, 50).map((row) => (
                <tr key={row.userId}>
                  <td>{row.displayName}</td>
                  <td className="tiny muted">{row.username}</td>
                  <td>{formatCoins(row.total)}</td>
                  <td>{row.claims}</td>
                </tr>
              ))}
            </Table>
            {!progress.length ? <span className="tiny muted">لا يوجد تقدّم مسجّل بعد</span> : null}
          </AdminCard>
        </>
      ) : (
        <>
          <AdminCard title="مراجعة بيانات التصنيفات" subtitle="تُحسب لحظياً من السجلات الحقيقية — لا تُخزَّن">
            <h4 style={{ marginBottom: 6 }}>أفضل الداعمين</h4>
            <Table head={['#', 'المستخدم', 'ID', 'الماس الداعم']}>
              {data.boards.supporters.slice(0, 20).map((row) => (
                <tr key={row.id}>
                  <td>{row.rank}</td>
                  <td>{row.displayName}</td>
                  <td className="tiny muted">{row.username}</td>
                  <td>{formatCoins(row.diamonds)}</td>
                </tr>
              ))}
            </Table>
            <h4 style={{ margin: '12px 0 6px' }}>أقوى الغرف</h4>
            <Table head={['#', 'الغرفة', 'الأعضاء', 'الماس']}>
              {data.boards.rooms.slice(0, 20).map((row) => (
                <tr key={row.id}>
                  <td>{row.rank}</td>
                  <td>{row.name}</td>
                  <td>{row.members}</td>
                  <td>{formatCoins(row.diamonds)}</td>
                </tr>
              ))}
            </Table>
          </AdminCard>
        </>
      )}
    </div>
  );
}
