import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Icon, useToast } from '../../lib/ui';

interface Task {
  key: string;
  title: string;
  description: string;
  coins: number;
  metric: string;
  target: number;
  kind: 'daily' | 'weekly';
  icon: string;
  active: boolean;
}

interface Settings {
  tasks: Task[];
  benefits: { temporary: unknown[]; daily: unknown[]; weekly: unknown[] };
  invite: { firstRechargeCoins: number; rechargePercent: number; rechargeCap: number };
  welcomeGift: { title: string; subtitle: string; lines: string[]; items: Array<Record<string, unknown>> };
  checkin: number[];
}

interface Stats {
  checkinsToday: number;
  taskClaimsToday: number;
  taskCoinsToday: number;
  welcomeClaims: number;
  inviteRewards: number;
  inviteCoins: number;
  adminRewards30d: number;
  adminCoins30d: number;
}

interface Logs {
  tasks: Array<{ task_key: string; coins: number; created_at: string; display_name: string; username: string }>;
  welcomes: Array<{ created_at: string; display_name: string; username: string }>;
  invites: Array<{ kind: string; coins: number; created_at: string; inviter: string; invitee: string }>;
  grants: Array<{ amount: number; created_at: string; display_name: string; username: string; meta: { note?: string } }>;
}

/**
 * «مركز المزايا والدعوات» — the admin controls of the new reward screens:
 * attendance coins, the task list, the invite rewards, the welcome gift, a direct
 * coin grant (always through the wallet ledger) and the logs.
 */
export default function RewardsTab() {
  const toast = useToast();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [logs, setLogs] = useState<Logs | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [checkin, setCheckin] = useState<string[]>(['', '', '', '', '', '', '']);
  const [grant, setGrant] = useState({ userId: '', coins: '', note: '' });

  const load = useCallback(async () => {
    try {
      const [overview, logData] = await Promise.all([
        api<{ settings: Settings; stats: Stats }>('/admin/rewards', { admin: true }),
        api<Logs>('/admin/rewards/logs', { admin: true }),
      ]);
      setSettings(overview.settings);
      setStats(overview.stats);
      setLogs(logData);
      setCheckin(
        Array.from({ length: 7 }, (_, index) =>
          overview.settings.checkin?.[index] != null ? String(overview.settings.checkin[index]) : ''
        )
      );
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (patch: Partial<Settings>) => {
    setSaving(true);
    try {
      const response = await api<{ settings: Settings }>('/admin/rewards/settings', {
        method: 'PUT',
        admin: true,
        body: patch,
      });
      setSettings(response.settings);
      toast.push('تم الحفظ', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const updateTask = (index: number, patch: Partial<Task>) => {
    if (!settings) return;
    const tasks = settings.tasks.map((task, position) =>
      position === index ? { ...task, ...patch } : task
    );
    setSettings({ ...settings, tasks });
  };

  const saveGrant = async () => {
    if (!grant.userId.trim() || !grant.coins) {
      toast.push('اكتب معرّف المستخدم وعدد الماسات', 'error');
      return;
    }
    setSaving(true);
    try {
      await api('/admin/rewards/grant', {
        method: 'POST',
        admin: true,
        body: { userId: grant.userId.trim(), coins: Number(grant.coins), note: grant.note },
      });
      setGrant({ userId: '', coins: '', note: '' });
      toast.push('تم تحويل المكافأة', 'success');
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) return <div className="skeleton" style={{ height: 240 }} />;

  return (
    <div className="stack">
      <div className="card">
        <h3 className="admin-section-title">
          <Icon name="crown" size={16} /> مركز المزايا والدعوات
        </h3>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {[
            ['حضور اليوم', stats?.checkinsToday ?? 0],
            ['مهام اليوم', stats?.taskClaimsToday ?? 0],
            ['ماسات المهام', stats?.taskCoinsToday ?? 0],
            ['هدايا الترحيب', stats?.welcomeClaims ?? 0],
            ['مكافآت الدعوات', stats?.inviteCoins ?? 0],
            ['مكافآت الإدارة (30 يوم)', stats?.adminCoins30d ?? 0],
          ].map(([label, value]) => (
            <div key={String(label)} className="pill">
              <span className="tiny muted">{label}</span>
              <b>{Number(value).toLocaleString('en-US')}</b>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 className="admin-section-title">
          <Icon name="calendar" size={16} /> جوائز تسجيل الحضور (7 أيام)
        </h3>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {checkin.map((value, index) => (
            <div key={index} className="field" style={{ width: 78 }}>
              <label>اليوم {index + 1}</label>
              <input
                className="input"
                type="number"
                min={0}
                value={value}
                placeholder="—"
                onChange={(event) =>
                  setCheckin((current) =>
                    current.map((item, position) => (position === index ? event.target.value : item))
                  )
                }
                dir="ltr"
              />
            </div>
          ))}
        </div>
        <span className="tiny muted">اتركها فارغة ليبقى جدول المكافآت الأصلي. القيمة تُمنح مرة واحدة كل يوم.</span>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={saving}
          onClick={() =>
            void save({ checkin: checkin.map((value) => (value === '' ? 0 : Number(value))) })
          }
        >
          حفظ جوائز الحضور
        </button>
      </div>

      <div className="card">
        <h3 className="admin-section-title">
          <Icon name="sparkle" size={16} /> المهام اليومية والأسبوعية
        </h3>
        <div className="stack">
          {settings.tasks.map((task, index) => (
            <div key={task.key} className="card" style={{ background: 'var(--card-2)' }}>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <div className="field grow">
                  <label>العنوان</label>
                  <input
                    className="input"
                    value={task.title}
                    onChange={(event) => updateTask(index, { title: event.target.value })}
                  />
                </div>
                <div className="field" style={{ width: 90 }}>
                  <label>المكافأة</label>
                  <input
                    className="input"
                    type="number"
                    value={task.coins}
                    onChange={(event) => updateTask(index, { coins: Number(event.target.value) })}
                    dir="ltr"
                  />
                </div>
                <div className="field" style={{ width: 90 }}>
                  <label>الهدف</label>
                  <input
                    className="input"
                    type="number"
                    value={task.target}
                    onChange={(event) => updateTask(index, { target: Number(event.target.value) })}
                    dir="ltr"
                  />
                </div>
                <div className="field" style={{ width: 110 }}>
                  <label>النوع</label>
                  <select
                    className="input"
                    value={task.kind}
                    onChange={(event) => updateTask(index, { kind: event.target.value as Task['kind'] })}
                  >
                    <option value="daily">يومية</option>
                    <option value="weekly">أسبوعية</option>
                  </select>
                </div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <div className="field grow">
                  <label>الوصف</label>
                  <input
                    className="input"
                    value={task.description}
                    onChange={(event) => updateTask(index, { description: event.target.value })}
                  />
                </div>
                <label className="row" style={{ gap: 6, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={task.active}
                    onChange={(event) => updateTask(index, { active: event.target.checked })}
                  />
                  <span className="tiny">مفعّلة</span>
                </label>
              </div>
            </div>
          ))}
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={() => void save({ tasks: settings.tasks })}>
            حفظ المهام
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() =>
              setSettings({
                ...settings,
                tasks: [
                  ...settings.tasks,
                  {
                    key: `custom_${Date.now()}`,
                    title: 'مهمة جديدة',
                    description: '',
                    coins: 10,
                    metric: 'profile',
                    target: 1,
                    kind: 'daily',
                    icon: 'sparkle',
                    active: true,
                  },
                ],
              })
            }
          >
            <Icon name="plus" size={13} /> مهمة
          </button>
        </div>
      </div>

      <div className="card">
        <h3 className="admin-section-title">
          <Icon name="gift" size={16} /> مكافآت الدعوات
        </h3>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <div className="field grow">
            <label>مكافأة أول شحن</label>
            <input
              className="input"
              type="number"
              value={settings.invite.firstRechargeCoins}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  invite: { ...settings.invite, firstRechargeCoins: Number(event.target.value) },
                })
              }
              dir="ltr"
            />
          </div>
          <div className="field grow">
            <label>النسبة من الشحن %</label>
            <input
              className="input"
              type="number"
              value={settings.invite.rechargePercent}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  invite: { ...settings.invite, rechargePercent: Number(event.target.value) },
                })
              }
              dir="ltr"
            />
          </div>
          <div className="field grow">
            <label>الحد الأقصى</label>
            <input
              className="input"
              type="number"
              value={settings.invite.rechargeCap}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  invite: { ...settings.invite, rechargeCap: Number(event.target.value) },
                })
              }
              dir="ltr"
            />
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={() => void save({ invite: settings.invite })}>
          حفظ مكافآت الدعوات
        </button>
      </div>

      <div className="card">
        <h3 className="admin-section-title">
          <Icon name="wallet" size={16} /> إدارة الكوينز (منح مكافأة)
        </h3>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <div className="field grow">
            <label>معرّف المستخدم (UUID)</label>
            <input
              className="input"
              value={grant.userId}
              onChange={(event) => setGrant({ ...grant, userId: event.target.value })}
              dir="ltr"
            />
          </div>
          <div className="field" style={{ width: 110 }}>
            <label>الماسات</label>
            <input
              className="input"
              type="number"
              value={grant.coins}
              onChange={(event) => setGrant({ ...grant, coins: event.target.value })}
              dir="ltr"
            />
          </div>
        </div>
        <div className="field">
          <label>ملاحظة</label>
          <input
            className="input"
            value={grant.note}
            onChange={(event) => setGrant({ ...grant, note: event.target.value })}
          />
        </div>
        <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={() => void saveGrant()}>
          تحويل المكافأة
        </button>
      </div>

      <div className="card">
        <h3 className="admin-section-title">
          <Icon name="chart" size={16} /> السجلات
        </h3>
        <div className="stack">
          {(logs?.tasks ?? []).slice(0, 10).map((row, index) => (
            <div key={`task-${index}`} className="row tiny">
              <span className="grow">{row.display_name} · {row.task_key}</span>
              <b>+{row.coins}</b>
            </div>
          ))}
          {(logs?.invites ?? []).slice(0, 10).map((row, index) => (
            <div key={`invite-${index}`} className="row tiny">
              <span className="grow">
                {row.inviter} ← {row.invitee} · {row.kind === 'first_recharge' ? 'أول شحن' : 'نسبة شحن'}
              </span>
              <b>+{row.coins}</b>
            </div>
          ))}
          {(logs?.grants ?? []).slice(0, 10).map((row, index) => (
            <div key={`grant-${index}`} className="row tiny">
              <span className="grow">{row.display_name} · مكافأة إدارة</span>
              <b>{row.amount > 0 ? '+' : ''}{row.amount}</b>
            </div>
          ))}
          {!logs?.tasks.length && !logs?.invites.length && !logs?.grants.length ? (
            <span className="tiny muted">لا توجد سجلات بعد.</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
