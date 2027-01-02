import { useCallback, useEffect, useMemo, useState, type ComponentProps } from 'react';
import { api } from '../../lib/api';
import { Avatar, EmptyState, Icon, Sheet, Spinner, useToast } from '../../lib/ui';
import { BadgeArt } from '../badges/BadgeArt';
import { AdminCard, Field, Stat, Table, adminError, useAdminData } from './shared';

/* ------------------------------------------------------------------- types */

interface StaffRow {
  id: string;
  userId: string;
  displayName: string;
  accountId: string;
  avatarUrl: string | null;
  roleKey: string;
  roleName: string;
  level: number;
  tier: string;
  color: string;
  badgeKey: string | null;
  status: string;
  department: string | null;
  notes: string | null;
  hiredAt: string;
  lastLoginAt: string | null;
  endedAt: string | null;
}

interface RoleRow {
  key: string;
  nameAr: string;
  nameEn: string;
  level: number;
  tier: string;
  color: string;
  badgeKey: string | null;
  summary: string;
  isActive: boolean;
  permissions: string[];
  permissionCount: number;
}

interface TierRow {
  key: string;
  label: string;
}

interface SectionRow {
  key: string;
  label: string;
  icon: string;
  hint: string;
}

interface ActionRow {
  key: string;
  label: string;
}

interface PermissionRow {
  key: string;
  section: string;
  action: string;
  label: string;
}

interface TaskRow {
  id: string;
  title: string;
  status: string;
  priority: string;
  department: string | null;
  created_at: string;
  assignee_name: string | null;
}

interface LogRow {
  id: string;
  action: string;
  actor_name: string | null;
  target_label: string | null;
  result: string;
  created_at: string;
}

interface Overview {
  staff: StaffRow[];
  roles: RoleRow[];
  tiers: TierRow[];
  sections: SectionRow[];
  actions: ActionRow[];
  permissions: PermissionRow[];
  tasks: TaskRow[];
  logs: LogRow[];
  counters: {
    activeStaff: number;
    suspendedStaff: number;
    completedTasks: number;
    openTasks: number;
    badgesGranted: number;
    badgeEvents: number;
  };
}

interface LogsResponse {
  logs: LogRow[];
  appendOnly: boolean;
}

interface MemberPermissionsResponse {
  permissions: string[];
  granted: string[];
  revoked: string[];
}

interface BadgeDesignRow {
  key: string;
  nameAr: string;
  rarity?: string;
  imageUrl?: string | null;
  design: Record<string, unknown>;
}

type BadgeArtDesign = ComponentProps<typeof BadgeArt>['design'];

interface BadgeArtEntry {
  design: BadgeArtDesign;
  rarity?: string;
  nameAr: string;
  imageUrl: string | null;
}

/* ---------------------------------------------------------------- constants */

const STATUS_LABEL: Record<string, string> = {
  active: 'نشط',
  suspended: 'موقوف',
  ended: 'منتهي التكليف',
};

const STATUS_PILL: Record<string, string> = {
  active: 'pill pill-green',
  suspended: 'pill pill-red',
  ended: 'pill',
};

const TASK_STATUS_LABEL: Record<string, string> = {
  new: 'جديدة',
  in_progress: 'قيد التنفيذ',
  waiting_review: 'بانتظار المراجعة',
  completed: 'مكتملة',
  rejected: 'مرفوضة',
  cancelled: 'ملغاة',
};

const TASK_STATUSES = ['new', 'in_progress', 'waiting_review', 'completed', 'rejected', 'cancelled'];

const PRIORITY_LABEL: Record<string, string> = {
  low: 'منخفضة',
  normal: 'عادية',
  high: 'عالية',
  urgent: 'عاجلة',
};

const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

/** Section icons that exist in the shared icon set; anything else falls back. */
const SECTION_ICONS = new Set([
  'users',
  'user',
  'mic',
  'plus',
  'crown',
  'chat',
  'phone',
  'gift',
  'wallet',
  'calendar',
  'trophy',
  'bell',
  'shield',
  'image',
  'chart',
  'settings',
  'lock',
  'star',
]);

function sectionIcon(icon: string): string {
  return SECTION_ICONS.has(icon) ? icon : 'shield';
}

function when(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-IQ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/* ------------------------------------------------------------------ screen */

/**
 * «إدارة الموظفين» — the administration's screen over the staff/RBAC system.
 *
 * It appoints an existing real account to one of the 30 positions, suspends or
 * ends it, grants/revokes single permissions on top of the position, edits the
 * 30×12 position permissions, opens tasks and reads the append-only action log.
 * Every number and every row comes from the server; the screen invents nothing.
 */
export default function StaffTab() {
  const toast = useToast();
  const { data, loading, error, reload } = useAdminData<Overview>('/admin/staff/overview');

  const [busy, setBusy] = useState<string | null>(null);
  const [badgeArt, setBadgeArt] = useState<Record<string, BadgeArtEntry>>({});

  // إضافة موظف
  const [form, setForm] = useState({ userId: '', roleKey: '', department: '', notes: '' });

  // تعديل موظف
  const [editTarget, setEditTarget] = useState<StaffRow | null>(null);
  const [editForm, setEditForm] = useState({
    roleKey: '',
    status: 'active',
    department: '',
    notes: '',
    reason: '',
  });

  // صلاحيات حساب واحد
  const [permTarget, setPermTarget] = useState<StaffRow | null>(null);
  const [permReason, setPermReason] = useState('');
  const [permOverride, setPermOverride] = useState<{
    permissions: string[] | null;
    granted: string[];
    revoked: string[];
  } | null>(null);

  // صلاحيات المناصب
  const [roleKey, setRoleKey] = useState('');
  const [roleDraft, setRoleDraft] = useState<string[]>([]);

  // المهام
  const [taskForm, setTaskForm] = useState({
    title: '',
    details: '',
    department: '',
    priority: 'normal',
    assignedTo: '',
    dueAt: '',
  });

  // سجل الإجراءات
  const [logState, setLogState] = useState<LogsResponse | null>(null);
  const [logAction, setLogAction] = useState('');
  const [logStaff, setLogStaff] = useState('');

  const staff = data?.staff ?? [];
  const roles = data?.roles ?? [];
  const tiers = data?.tiers ?? [];
  const sections = data?.sections ?? [];
  const actions = data?.actions ?? [];
  const permissions = data?.permissions ?? [];
  const tasks = data?.tasks ?? [];

  const permissionKeys = useMemo(() => new Set(permissions.map((item) => item.key)), [permissions]);
  const allPermissionKeys = useMemo(() => permissions.map((item) => item.key), [permissions]);

  const sectionLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const section of sections) map.set(section.key, section.label);
    return map;
  }, [sections]);

  const roleOf = useCallback(
    (key: string) => roles.find((role) => role.key === key) ?? null,
    [roles]
  );

  /** Staff badge artwork from the real badge catalog (staff category). */
  useEffect(() => {
    let alive = true;
    api<{ badges: BadgeDesignRow[] }>('/admin/badges?category=staff&pageSize=120', { admin: true })
      .then((response) => {
        if (!alive) return;
        const next: Record<string, BadgeArtEntry> = {};
        for (const badge of response.badges) {
          next[badge.key] = {
            design: badge.design as unknown as BadgeArtDesign,
            rarity: badge.rarity,
            nameAr: badge.nameAr,
            imageUrl: badge.imageUrl ?? null,
          };
        }
        setBadgeArt(next);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const fetchLogs = useCallback(
    async (action: string, staffId: string) => {
      const query = new URLSearchParams();
      if (action) query.set('action', action);
      if (staffId) query.set('staffId', staffId);
      const suffix = query.toString() ? `?${query.toString()}` : '';
      try {
        const response = await api<LogsResponse>(`/admin/staff/logs${suffix}`, { admin: true });
        setLogState(response);
      } catch (err) {
        toast.push(adminError(err), 'error');
      }
    },
    [toast]
  );

  useEffect(() => {
    void fetchLogs('', '');
  }, [fetchLogs]);

  /* ---------------------------------------------------------- appointments */

  const addMember = async () => {
    const target = form.userId.trim();
    if (!target) {
      toast.push('اكتب رقم الحساب أو المعرّف', 'error');
      return;
    }
    if (!form.roleKey) {
      toast.push('اختر المنصب', 'error');
      return;
    }
    setBusy('add');
    try {
      await api('/admin/staff/members', {
        admin: true,
        method: 'POST',
        body: {
          userId: target,
          roleKey: form.roleKey,
          department: form.department || null,
          notes: form.notes.trim() || null,
        },
      });
      toast.push('تم تعيين الموظف', 'success');
      setForm({ userId: '', roleKey: '', department: '', notes: '' });
      await reload();
      await fetchLogs(logAction, logStaff);
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const openEdit = (member: StaffRow) => {
    setEditTarget(member);
    setEditForm({
      roleKey: member.roleKey,
      status: member.status,
      department: member.department ?? '',
      notes: member.notes ?? '',
      reason: '',
    });
  };

  const saveEdit = async () => {
    if (!editTarget) return;
    setBusy('edit');
    try {
      await api(`/admin/staff/members/${editTarget.id}`, {
        admin: true,
        method: 'PATCH',
        body: {
          roleKey: editForm.roleKey,
          status: editForm.status,
          department: editForm.department,
          notes: editForm.notes,
          reason: editForm.reason.trim() || null,
        },
      });
      toast.push('تم حفظ تعديلات الموظف', 'success');
      setEditTarget(null);
      await reload();
      await fetchLogs(logAction, logStaff);
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const endMember = async (member: StaffRow) => {
    if (!window.confirm(`إنهاء تكليف «${member.displayName}»؟ ستنتهي جلساته فوراً ويبقى السجل.`)) return;
    setBusy(`end:${member.id}`);
    try {
      await api(`/admin/staff/members/${member.id}`, {
        admin: true,
        method: 'PATCH',
        body: { status: 'ended', reason: 'إنهاء التكليف من إدارة الموظفين' },
      });
      toast.push('تم إنهاء التكليف', 'success');
      await reload();
      await fetchLogs(logAction, logStaff);
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  /* ------------------------------------------------------ account permissions */

  const permBase = useMemo(() => {
    if (!permTarget) return [] as string[];
    const role = roleOf(permTarget.roleKey);
    if (!role) return [] as string[];
    return role.permissions.includes('*') ? allPermissionKeys : role.permissions;
  }, [permTarget, roleOf, allPermissionKeys]);

  const permEffective = useMemo(
    () => new Set(permOverride?.permissions ?? permBase),
    [permOverride, permBase]
  );

  const openPermissions = (member: StaffRow) => {
    setPermTarget(member);
    setPermReason('');
    setPermOverride({ permissions: null, granted: [], revoked: [] });
  };

  const applyPermissions = (response: MemberPermissionsResponse) => {
    setPermOverride({
      permissions: response.permissions,
      granted: response.granted,
      revoked: response.revoked,
    });
  };

  const togglePermission = async (permissionKey: string, next: boolean) => {
    if (!permTarget) return;
    if (!next && !permReason.trim()) {
      toast.push('اكتب سبب سحب الصلاحية أولاً', 'error');
      return;
    }
    setBusy(`perm:${permissionKey}`);
    try {
      const response = await api<MemberPermissionsResponse>(
        `/admin/staff/members/${permTarget.id}/permissions`,
        {
          admin: true,
          method: 'POST',
          body: {
            permissionKey,
            effect: next ? 'grant' : 'revoke',
            reason: permReason.trim() || null,
          },
        }
      );
      applyPermissions(response);
      toast.push(next ? 'تم منح الصلاحية' : 'تم سحب الصلاحية — أُنهيت جلسات الحساب', 'success');
      await reload();
      await fetchLogs(logAction, logStaff);
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const clearOverride = async (permissionKey: string) => {
    if (!permTarget) return;
    setBusy(`perm:${permissionKey}`);
    try {
      const response = await api<MemberPermissionsResponse>(
        `/admin/staff/members/${permTarget.id}/permissions/${encodeURIComponent(permissionKey)}`,
        { admin: true, method: 'DELETE' }
      );
      applyPermissions(response);
      toast.push('تم حذف التخصيص — عادت صلاحية المنصب', 'success');
      await reload();
      await fetchLogs(logAction, logStaff);
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  /* -------------------------------------------------------- position rights */

  useEffect(() => {
    if (roleKey) return;
    const first = roles.find((role) => role.key !== 'founder') ?? roles[0];
    if (first) setRoleKey(first.key);
  }, [roles, roleKey]);

  useEffect(() => {
    const role = roleOf(roleKey);
    if (!role) {
      setRoleDraft([]);
      return;
    }
    setRoleDraft(role.permissions.includes('*') ? allPermissionKeys : role.permissions);
  }, [roleKey, roleOf, allPermissionKeys]);

  const selectedRole = roleOf(roleKey);
  const roleIsWildcard = Boolean(selectedRole?.permissions.includes('*'));
  const roleIsFounder = roleKey === 'founder';

  const toggleRolePermission = (key: string) => {
    setRoleDraft((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key]
    );
  };

  const saveRolePermissions = async () => {
    if (!roleKey || roleIsFounder) return;
    setBusy('role');
    try {
      const response = await api<{ roleKey: string; permissions: string[]; affectedStaff: number }>(
        `/admin/staff/roles/${encodeURIComponent(roleKey)}/permissions`,
        { admin: true, method: 'POST', body: { permissions: roleDraft } }
      );
      toast.push(
        `تم حفظ ${response.permissions.length} صلاحية — تأثر ${response.affectedStaff} موظفاً`,
        'success'
      );
      await reload();
      await fetchLogs(logAction, logStaff);
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  /* ------------------------------------------------------------------ tasks */

  const createTask = async () => {
    if (!taskForm.title.trim()) {
      toast.push('اكتب عنوان المهمة', 'error');
      return;
    }
    setBusy('task');
    try {
      await api('/admin/staff/tasks', {
        admin: true,
        method: 'POST',
        body: {
          title: taskForm.title.trim(),
          details: taskForm.details.trim() || null,
          department: taskForm.department || null,
          priority: taskForm.priority,
          assignedTo: taskForm.assignedTo || null,
          dueAt: taskForm.dueAt ? new Date(taskForm.dueAt).toISOString() : null,
        },
      });
      toast.push('تمت إضافة المهمة', 'success');
      setTaskForm({
        title: '',
        details: '',
        department: '',
        priority: 'normal',
        assignedTo: '',
        dueAt: '',
      });
      await reload();
      await fetchLogs(logAction, logStaff);
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const setTaskStatus = async (task: TaskRow, status: string) => {
    if (status === task.status) return;
    setBusy(`task:${task.id}`);
    try {
      await api(`/admin/staff/tasks/${task.id}`, { admin: true, method: 'PATCH', body: { status } });
      toast.push('تم تحديث حالة المهمة', 'success');
      await reload();
      await fetchLogs(logAction, logStaff);
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  /* ------------------------------------------------------------------- view */

  if (loading && !data) return <Spinner label="جارٍ تحميل إدارة الموظفين…" />;

  if (error && !data) {
    return (
      <EmptyState
        icon="shield"
        title="تعذّر تحميل إدارة الموظفين"
        hint={adminError(error)}
        action={
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void reload()}>
            <Icon name="refresh" size={14} /> إعادة المحاولة
          </button>
        }
      />
    );
  }

  const counters = data?.counters;

  return (
    <div className="stack">
      <div className="stat-grid">
        <Stat label="الموظفون النشطون" value={counters?.activeStaff ?? 0} />
        <Stat label="الموقوفون" value={counters?.suspendedStaff ?? 0} accent="#e17f8c" />
        <Stat label="المهام المكتملة" value={counters?.completedTasks ?? 0} accent="#70abd6" />
        <Stat label="المهام المفتوحة" value={counters?.openTasks ?? 0} />
        <Stat label="الأوسمة الممنوحة" value={counters?.badgesGranted ?? 0} />
        <Stat label="حركات الأوسمة" value={counters?.badgeEvents ?? 0} />
      </div>

      <AdminCard
        title="إضافة موظف"
        subtitle="يُربط حساب حقيقي موجود بمنصب — اكتب رقم الحساب (ID) أو المعرّف، ومنصب المالك محمي"
      >
        <div className="grid-2">
          <Field label="رقم الحساب أو المعرّف" hint="مثال: 100234 أو معرّف الحساب الكامل">
            <input
              className="input"
              dir="ltr"
              placeholder="ID"
              value={form.userId}
              onChange={(event) => setForm({ ...form, userId: event.target.value })}
            />
          </Field>
          <Field label="المنصب">
            <select
              className="select"
              value={form.roleKey}
              onChange={(event) => setForm({ ...form, roleKey: event.target.value })}
            >
              <option value="">اختر المنصب</option>
              {tiers.map((tier) => {
                const list = roles.filter((role) => role.tier === tier.key && role.key !== 'founder');
                if (!list.length) return null;
                return (
                  <optgroup key={tier.key} label={tier.label}>
                    {list.map((role) => (
                      <option key={role.key} value={role.key}>
                        {role.nameAr}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </Field>
          <Field label="القسم">
            <select
              className="select"
              value={form.department}
              onChange={(event) => setForm({ ...form, department: event.target.value })}
            >
              <option value="">بدون قسم</option>
              {sections.map((section) => (
                <option key={section.key} value={section.key}>
                  {section.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="ملاحظات">
            <input
              className="input"
              placeholder="اختياري"
              value={form.notes}
              onChange={(event) => setForm({ ...form, notes: event.target.value })}
            />
          </Field>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={busy === 'add'}
          onClick={() => void addMember()}
        >
          <Icon name="plus" size={15} /> تعيين الموظف
        </button>
      </AdminCard>

      <AdminCard
        title="الموظفون"
        subtitle={`${staff.length} موظف — المنصب والوسام والحالة وآخر دخول`}
        actions={
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void reload()}>
            <Icon name="refresh" size={15} /> تحديث
          </button>
        }
      >
        {!staff.length ? (
          <EmptyState icon="users" title="لا يوجد موظفون بعد" hint="أضف أول موظف من النموذج أعلاه" />
        ) : (
          <div className="list">
            {staff.map((member) => {
              const art = member.badgeKey ? badgeArt[member.badgeKey] : undefined;
              return (
                <div
                  key={member.id}
                  className="row static"
                  style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}
                >
                  <Avatar
                    user={{ displayName: member.displayName, avatarUrl: member.avatarUrl }}
                    size={44}
                  />
                  <div className="row-main">
                    <div
                      className="row-title"
                      style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
                    >
                      <span>{member.displayName}</span>
                      {art ? (
                        <BadgeArt
                          design={art.design}
                          rarity={art.rarity}
                          imageUrl={art.imageUrl}
                          size={22}
                          title={art.nameAr}
                        />
                      ) : null}
                      <span className="pill" style={{ color: member.color, borderColor: member.color }}>
                        {member.roleName}
                      </span>
                      <span className={STATUS_PILL[member.status] ?? 'pill'}>
                        {STATUS_LABEL[member.status] ?? member.status}
                      </span>
                    </div>
                    <div className="row-sub">
                      <span dir="ltr">ID {member.accountId}</span>
                      {' • '}
                      {member.department
                        ? sectionLabels.get(member.department) ?? member.department
                        : 'بدون قسم'}
                      {' • آخر دخول '}
                      {when(member.lastLoginAt)}
                    </div>
                    {member.notes ? <div className="tiny muted">{member.notes}</div> : null}
                    {member.status === 'ended' && member.endedAt ? (
                      <div className="tiny muted">انتهى التكليف {when(member.endedAt)}</div>
                    ) : null}
                  </div>
                  <div className="inline" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-xs"
                      onClick={() => openEdit(member)}
                    >
                      <Icon name="settings" size={12} /> تعديل
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-xs"
                      onClick={() => openPermissions(member)}
                    >
                      <Icon name="shield" size={12} /> الصلاحيات
                    </button>
                    {member.status !== 'ended' ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={busy === `end:${member.id}`}
                        onClick={() => void endMember(member)}
                      >
                        <Icon name="x" size={12} /> إنهاء التكليف
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </AdminCard>

      <AdminCard
        title="صلاحيات المناصب"
        subtitle="30 قسماً × 12 إجراءً — التعديل يسري فوراً على حاملي المنصب وتُنهى جلساتهم"
      >
        <div className="inline" style={{ gap: 6, flexWrap: 'wrap' }}>
          {roles.map((role) => (
            <button
              key={role.key}
              type="button"
              className={`chip ${roleKey === role.key ? 'chip-on' : ''}`}
              style={roleKey === role.key ? undefined : { color: role.color, borderColor: role.color }}
              onClick={() => setRoleKey(role.key)}
            >
              {role.nameAr} ({role.permissionCount})
            </button>
          ))}
        </div>

        {!roles.length ? (
          <EmptyState icon="shield" title="لا توجد مناصب" hint="لم يُرجع الخادم أي منصب" />
        ) : !selectedRole ? (
          <EmptyState icon="shield" title="اختر منصباً" hint="اختر منصباً لعرض صلاحياته" />
        ) : (
          <>
            <div className="tiny muted">
              {selectedRole.summary} — {roleDraft.length} صلاحية محددة
              {roleIsWildcard ? ' • هذا المنصب يملك كل الصلاحيات (*)' : ''}
            </div>
            {roleIsFounder ? (
              <div className="tiny muted">
                منصب المالك محمي على الخادم — لا يمكن تعديل صلاحياته من هنا.
              </div>
            ) : null}
            <div className="list">
              {sections.map((section) => (
                <div
                  key={section.key}
                  className="row static"
                  style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}
                >
                  <div className="row-main" style={{ minWidth: 140 }}>
                    <div className="row-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Icon name={sectionIcon(section.icon)} size={14} />
                      <span>{section.label}</span>
                    </div>
                    <div className="row-sub">{section.hint}</div>
                  </div>
                  <div className="inline" style={{ gap: 4, flexWrap: 'wrap', flex: '1 1 220px' }}>
                    {actions.map((action) => {
                      const key = `${section.key}.${action.key}`;
                      if (!permissionKeys.has(key)) return null;
                      const on = roleDraft.includes(key);
                      return (
                        <button
                          key={key}
                          type="button"
                          className={`chip ${on ? 'chip-on' : ''}`}
                          disabled={roleIsFounder}
                          onClick={() => toggleRolePermission(key)}
                        >
                          {action.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={roleIsFounder || busy === 'role'}
              onClick={() => void saveRolePermissions()}
            >
              <Icon name="check" size={15} /> حفظ صلاحيات المنصب
            </button>
          </>
        )}
      </AdminCard>

      <AdminCard title="المهام" subtitle="مهمة جديدة تُسند لموظف وتُتابع حالتها من نفس القائمة">
        <div className="grid-2">
          <Field label="العنوان">
            <input
              className="input"
              value={taskForm.title}
              onChange={(event) => setTaskForm({ ...taskForm, title: event.target.value })}
            />
          </Field>
          <Field label="الأولوية">
            <select
              className="select"
              value={taskForm.priority}
              onChange={(event) => setTaskForm({ ...taskForm, priority: event.target.value })}
            >
              {PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {PRIORITY_LABEL[priority] ?? priority}
                </option>
              ))}
            </select>
          </Field>
          <Field label="القسم">
            <select
              className="select"
              value={taskForm.department}
              onChange={(event) => setTaskForm({ ...taskForm, department: event.target.value })}
            >
              <option value="">بدون قسم</option>
              {sections.map((section) => (
                <option key={section.key} value={section.key}>
                  {section.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="الموظف المسند إليه">
            <select
              className="select"
              value={taskForm.assignedTo}
              onChange={(event) => setTaskForm({ ...taskForm, assignedTo: event.target.value })}
            >
              <option value="">بدون إسناد</option>
              {staff
                .filter((member) => member.status === 'active')
                .map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.displayName} — {member.roleName}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="الموعد النهائي">
            <input
              className="input"
              type="date"
              dir="ltr"
              value={taskForm.dueAt}
              onChange={(event) => setTaskForm({ ...taskForm, dueAt: event.target.value })}
            />
          </Field>
          <Field label="التفاصيل">
            <input
              className="input"
              placeholder="اختياري"
              value={taskForm.details}
              onChange={(event) => setTaskForm({ ...taskForm, details: event.target.value })}
            />
          </Field>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={busy === 'task'}
          onClick={() => void createTask()}
        >
          <Icon name="plus" size={15} /> إضافة المهمة
        </button>

        {!tasks.length ? (
          <EmptyState icon="check" title="لا توجد مهام" hint="أنشئ أول مهمة من النموذج أعلاه" />
        ) : (
          <Table head={['المهمة', 'القسم', 'الأولوية', 'المسند إليه', 'أُنشئت', 'الحالة']}>
            {tasks.map((task) => (
              <tr key={task.id}>
                <td>
                  <div style={{ fontSize: 12.5, fontWeight: 700 }}>{task.title}</div>
                </td>
                <td>
                  <span className="tiny muted">
                    {task.department ? sectionLabels.get(task.department) ?? task.department : '—'}
                  </span>
                </td>
                <td>
                  <span className="tiny muted">{PRIORITY_LABEL[task.priority] ?? task.priority}</span>
                </td>
                <td>
                  <span className="tiny muted">{task.assignee_name ?? '—'}</span>
                </td>
                <td>
                  <span className="tiny muted">{when(task.created_at)}</span>
                </td>
                <td>
                  <select
                    className="select"
                    style={{ minWidth: 130 }}
                    value={task.status}
                    disabled={busy === `task:${task.id}`}
                    onChange={(event) => void setTaskStatus(task, event.target.value)}
                  >
                    {TASK_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {TASK_STATUS_LABEL[status] ?? status}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </AdminCard>

      <AdminCard
        title="سجل الإجراءات"
        subtitle="السجل غير قابل للتعديل أو الحذف — كل تعيين وتعديل ومنح وسحب يُسجَّل باسم منفّذه"
        actions={
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void fetchLogs(logAction, logStaff)}
          >
            <Icon name="refresh" size={15} /> تحديث
          </button>
        }
      >
        <div className="inline" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input
            className="input"
            style={{ flex: '1 1 160px', minWidth: 140 }}
            placeholder="نوع الإجراء، مثال: staff"
            dir="ltr"
            value={logAction}
            onChange={(event) => setLogAction(event.target.value)}
          />
          <select
            className="select"
            style={{ flex: '1 1 160px', minWidth: 140 }}
            value={logStaff}
            onChange={(event) => setLogStaff(event.target.value)}
          >
            <option value="">كل الموظفين</option>
            {staff.map((member) => (
              <option key={member.id} value={member.id}>
                {member.displayName}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void fetchLogs(logAction, logStaff)}
          >
            <Icon name="search" size={14} /> تصفية
          </button>
        </div>

        {!logState ? (
          <Spinner label="جارٍ تحميل السجل…" />
        ) : !logState.logs.length ? (
          <EmptyState icon="shield" title="لا توجد إجراءات" hint="لم يُسجَّل أي إجراء بعد" />
        ) : (
          <Table head={['الوقت', 'المنفذ', 'الإجراء', 'الهدف', 'النتيجة']}>
            {logState.logs.map((log) => (
              <tr key={log.id}>
                <td>
                  <span className="tiny muted">{when(log.created_at)}</span>
                </td>
                <td>
                  <span className="tiny">{log.actor_name ?? '—'}</span>
                </td>
                <td>
                  <span className="tiny" dir="ltr">
                    {log.action}
                  </span>
                </td>
                <td>
                  <span className="tiny muted">{log.target_label ?? '—'}</span>
                </td>
                <td>
                  <span className="tiny muted">{log.result}</span>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </AdminCard>

      <Sheet open={Boolean(editTarget)} onClose={() => setEditTarget(null)} title="تعديل الموظف">
        {editTarget ? (
          <div className="stack">
            <div className="tiny muted">
              {editTarget.displayName} — <span dir="ltr">ID {editTarget.accountId}</span>
            </div>
            <Field label="المنصب">
              <select
                className="select"
                value={editForm.roleKey}
                onChange={(event) => setEditForm({ ...editForm, roleKey: event.target.value })}
              >
                {tiers.map((tier) => {
                  const list = roles.filter((role) => role.tier === tier.key && role.key !== 'founder');
                  if (!list.length) return null;
                  return (
                    <optgroup key={tier.key} label={tier.label}>
                      {list.map((role) => (
                        <option key={role.key} value={role.key}>
                          {role.nameAr}
                        </option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
            </Field>
            <Field label="الحالة">
              <select
                className="select"
                value={editForm.status}
                onChange={(event) => setEditForm({ ...editForm, status: event.target.value })}
              >
                <option value="active">نشط</option>
                <option value="suspended">موقوف</option>
                <option value="ended">منتهي التكليف</option>
              </select>
            </Field>
            <Field label="القسم">
              <select
                className="select"
                value={editForm.department}
                onChange={(event) => setEditForm({ ...editForm, department: event.target.value })}
              >
                <option value="">بدون قسم</option>
                {sections.map((section) => (
                  <option key={section.key} value={section.key}>
                    {section.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="ملاحظات">
              <input
                className="input"
                value={editForm.notes}
                onChange={(event) => setEditForm({ ...editForm, notes: event.target.value })}
              />
            </Field>
            <Field label="سبب التعديل" hint="يُسجَّل في سجل الإجراءات">
              <input
                className="input"
                value={editForm.reason}
                onChange={(event) => setEditForm({ ...editForm, reason: event.target.value })}
              />
            </Field>
            <div className="inline" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary grow"
                disabled={busy === 'edit'}
                onClick={() => void saveEdit()}
              >
                <Icon name="check" size={15} /> حفظ
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setEditTarget(null)}>
                إلغاء
              </button>
            </div>
          </div>
        ) : null}
      </Sheet>

      <Sheet open={Boolean(permTarget)} onClose={() => setPermTarget(null)} title="صلاحيات الحساب">
        {permTarget ? (
          <div className="stack">
            <div className="tiny muted">
              {permTarget.displayName} — <span dir="ltr">ID {permTarget.accountId}</span> •{' '}
              {permTarget.roleName} • {permEffective.size} صلاحية فعّالة
            </div>
            <div className="tiny muted">
              الصلاحيات المعروضة من المنصب. المنح والسحب يُطبّقان فوراً، وسحب أي صلاحية يُنهي جلسات
              الحساب.
            </div>
            <Field label="سبب التعديل" hint="مطلوب عند سحب صلاحية">
              <input
                className="input"
                value={permReason}
                onChange={(event) => setPermReason(event.target.value)}
              />
            </Field>
            {sections.map((section) => {
              const rows = permissions.filter((item) => item.section === section.key);
              if (!rows.length) return null;
              return (
                <div key={section.key}>
                  <div className="row-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Icon name={sectionIcon(section.icon)} size={14} />
                    <span>{section.label}</span>
                  </div>
                  <div className="inline" style={{ gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                    {rows.map((item) => {
                      const on = permEffective.has(item.key);
                      const overridden =
                        permOverride?.granted.includes(item.key) ||
                        permOverride?.revoked.includes(item.key);
                      return (
                        <span key={item.key} className="inline" style={{ gap: 2 }}>
                          <button
                            type="button"
                            className={`chip ${on ? 'chip-on' : ''}`}
                            title={item.label}
                            disabled={busy === `perm:${item.key}`}
                            onClick={() => void togglePermission(item.key, !on)}
                          >
                            {actions.find((action) => action.key === item.action)?.label ?? item.action}
                          </button>
                          {overridden ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              title="إزالة التخصيص"
                              disabled={busy === `perm:${item.key}`}
                              onClick={() => void clearOverride(item.key)}
                            >
                              <Icon name="x" size={11} />
                            </button>
                          ) : null}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {permOverride?.revoked.length ? (
              <div className="tiny muted">مسحوبة على هذا الحساب: {permOverride.revoked.length}</div>
            ) : null}
            {permOverride?.granted.length ? (
              <div className="tiny muted">ممنوحة لهذا الحساب: {permOverride.granted.length}</div>
            ) : null}
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
