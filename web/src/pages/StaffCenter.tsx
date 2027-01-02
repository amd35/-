import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import '../staffCenter.css';
import { api, ApiError } from '../lib/api';
import { Avatar, EmptyState, Icon, Sheet, Spinner, formatTimeAgo, useAsyncData, useToast } from '../lib/ui';
import { BadgeArt } from '../components/badges/BadgeArt';
import type { BadgeDesign } from '../lib/badges';
import { AppShell } from '../components/AppShell';

/**
 * «YALLA STAFF CONTROL CENTER» — the personal dashboard of a real staff account.
 *
 * Every card reads the signed-in member's **own** record only
 * (`GET /api/staff-center/me`): its position, the sections its permissions open,
 * its own tasks and its own action log. The page never asks for another member's
 * data, never invents a number and never hides a server refusal: a refused report
 * request removes the card, and a refused task change shows the server's own
 * Arabic message. The server re-checks every permission, so this screen is a
 * view — never the security boundary.
 */

/* ------------------------------------------------------------------- types */

type StaffStatus = 'active' | 'suspended' | 'ended';
type TaskStatus = 'new' | 'in_progress' | 'waiting_review' | 'completed' | 'rejected' | 'cancelled';
type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';
type RefusalReason = 'not_staff' | 'suspended' | 'ended';
type LoadState = 'idle' | 'loading' | 'ready' | 'error';
type StatsState = LoadState | 'hidden';

interface StaffProfile {
  id: string;
  accountId: string;
  displayName: string;
  avatarUrl: string | null;
  status: StaffStatus;
  department: string | null;
  hiredAt: string | null;
  lastLoginAt: string | null;
  notes: string | null;
}

interface StaffRole {
  key: string;
  nameAr: string;
  nameEn: string;
  level: number;
  tier: string;
  color: string;
  badgeKey: string | null;
  summary: string | null;
}

interface StaffSection {
  key: string;
  label: string;
  icon: string;
  hint: string;
  actions: string[];
}

interface StaffTask {
  id: string;
  title: string;
  details: string | null;
  department: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  assignedTo: string | null;
  assigneeName: string | null;
  creatorName: string | null;
  reviewNote: string | null;
  dueAt: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

interface ActivityRow {
  action: string;
  entity: string | null;
  target_label: string | null;
  result: string;
  created_at: string;
  reason: string | null;
}

interface OwnedBadge {
  badge_key: string;
  source: string;
  is_primary: boolean;
  reason: string | null;
  expires_at: string | null;
  created_at: string;
}

interface PrimaryBadge {
  key: string;
  nameAr: string;
  rarity: string;
  design: BadgeDesign;
}

interface OwnCounters {
  openTasks: number;
  doneTasks: number;
  badges: number;
}

interface StaffMeRefused {
  staff: false;
  reason: RefusalReason;
  full: boolean;
  permissions: string[];
}

interface StaffMeActive {
  staff: true;
  profile: StaffProfile;
  role: StaffRole | null;
  full: boolean;
  permissions: string[];
  sections: StaffSection[];
  granted: string[];
  revoked: string[];
  tasks: StaffTask[];
  activity: ActivityRow[];
  counters: OwnCounters;
  badges: OwnedBadge[];
  primaryBadge: PrimaryBadge | null;
}

type StaffMe = StaffMeRefused | StaffMeActive;

interface TasksPayload {
  tasks: StaffTask[];
  canAssign: boolean;
}

interface DirectoryRow {
  id: string;
  userId: string;
  displayName: string;
  accountId: string;
  avatarUrl: string | null;
  roleKey: string;
  roleName: string;
  tier: string;
  color: string;
  level: number;
  badgeKey: string | null;
  status: StaffStatus;
  department: string | null;
  hiredAt: string;
}

interface DirectoryPayload {
  staff: DirectoryRow[];
}

interface StatsCounters {
  activeStaff: number;
  suspendedStaff: number;
  endedStaff: number;
  moderators: number;
  completedTasks: number;
  openTasks: number;
  badgesGranted: number;
  badgeEvents: number;
  auditRows: number;
  members: number;
  activeRooms: number;
}

interface StatsPayload {
  full: boolean;
  counters: StatsCounters;
  badgesByCategory: { category_key: string; n: number }[];
  staffByDepartment: { department: string | null; n: number }[];
}

/* --------------------------------------------------------------- word maps */

/** The twelve catalog actions, in Arabic (server keys never reach the screen). */
const ACTION_LABELS: Record<string, string> = {
  view: 'عرض',
  create: 'إنشاء',
  edit: 'تعديل',
  delete: 'حذف',
  approve: 'اعتماد',
  reject: 'رفض',
  export: 'تصدير',
  manage: 'إدارة',
  assign: 'تعيين مهام',
  suspend: 'إيقاف',
  restore: 'استعادة',
  review: 'مراجعة',
};

const STATUS_LABELS: Record<TaskStatus, string> = {
  new: 'جديدة',
  in_progress: 'قيد التنفيذ',
  waiting_review: 'بانتظار المراجعة',
  completed: 'مكتملة',
  rejected: 'مرفوضة',
  cancelled: 'ملغاة',
};

const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'أولوية منخفضة',
  normal: 'أولوية عادية',
  high: 'أولوية عالية',
  urgent: 'أولوية عاجلة',
};

const STAFF_STATUS_LABELS: Record<StaffStatus, string> = {
  active: 'نشط',
  suspended: 'موقوف',
  ended: 'منتهي',
};

const TIER_LABELS: Record<string, string> = {
  owner: 'مالك',
  executive: 'تنفيذي',
  manager: 'مدير',
  moderator: 'مشرف',
  staff: 'موظف',
  technical: 'تقني',
};

/** Department keys are the catalog's section keys (`staff_departments.key`). */
const DEPARTMENT_LABELS: Record<string, string> = {
  users: 'المستخدمون والحسابات',
  profiles: 'الملفات الشخصية',
  rooms: 'الغرف الصوتية',
  room_create: 'إنشاء الغرف',
  room_owners: 'إدارة أصحاب الغرف',
  chat: 'الدردشة والرسائل',
  calls: 'الاتصالات والمكالمات',
  ludo: 'لودو',
  jackaroo: 'جاكارو',
  kerm: 'كيرم',
  games: 'جميع الألعاب الأخرى',
  gifts: 'الهدايا',
  diamonds: 'الجواهر',
  wallets: 'المحافظ',
  agents: 'الوكلاء والشحن',
  badges: 'الأوسمة',
  events: 'الفعاليات',
  competitions: 'المسابقات',
  ads: 'الإعلانات',
  notifications: 'الإشعارات',
  reports: 'البلاغات والشكاوى',
  support: 'الدعم الفني',
  content: 'المحتوى',
  stats: 'الإحصائيات',
  analytics: 'التقارير',
  settings: 'إعدادات التطبيق',
  security: 'الأمان',
  staff: 'الموظفون',
  permissions: 'الصلاحيات',
  logs: 'سجلات النظام',
};

/** Badge category keys come from the badge catalog. */
const BADGE_CATEGORY_LABELS: Record<string, string> = {
  users: 'المستخدمون والملفات الشخصية',
  youth: 'الشباب والبنات',
  staff: 'الموظفون والإدارة والرتب العليا',
  agents: 'الوكلاء والمشرفون',
  rooms: 'الغرف الصوتية',
  'room-owners': 'إنشاء وإدارة الغرف',
  ludo: 'لودو',
  jackaroo: 'جاكارو',
  kerm: 'كيرم',
  'team-games': 'الألعاب الجماعية',
  chat: 'الدردشة والرسائل',
  calls: 'الاتصالات والمكالمات',
  gifts: 'الهدايا والتفاعلات',
  creators: 'المبدعون وصناع المحتوى',
  events: 'الفعاليات والمناسبات',
  activity: 'الإنجازات والنشاط',
  legendary: 'الأوسمة النادرة والأسطورية والحصرية',
};

const REFUSAL_TEXT: Record<RefusalReason, { reason: string; hint: string }> = {
  not_staff: {
    reason: 'هذا الحساب غير مسجّل في كادر الموظفين الرسمي.',
    hint: 'إذا وصلك تعيين رسمي، سجّل الدخول بالحساب نفسه الذي تم تعيينه عليه ثم أعد فتح اللوحة.',
  },
  suspended: {
    reason: 'حسابك الوظيفي موقوف مؤقتاً.',
    hint: 'الوصول إلى اللوحة يُغلق أثناء الإيقاف. راجع الإدارة لرفع الإيقاف ثم أعد المحاولة.',
  },
  ended: {
    reason: 'انتهت خدمتك في الكادر.',
    hint: 'تنتهي صلاحية الوصول إلى اللوحة بانتهاء الخدمة. شكراً لعطائك في يلا فون.',
  },
};

const REPORT_ROWS: { key: keyof StatsCounters; label: string }[] = [
  { key: 'activeStaff', label: 'موظفون نشطون' },
  { key: 'suspendedStaff', label: 'موظفون موقوفون' },
  { key: 'endedStaff', label: 'منتهية خدمتهم' },
  { key: 'moderators', label: 'مشرفون' },
  { key: 'openTasks', label: 'مهام مفتوحة' },
  { key: 'completedTasks', label: 'مهام مكتملة' },
  { key: 'badgesGranted', label: 'أوسمة ممنوحة' },
  { key: 'badgeEvents', label: 'حركات أوسمة' },
  { key: 'auditRows', label: 'سجلات تدقيق' },
  { key: 'members', label: 'أعضاء' },
  { key: 'activeRooms', label: 'غرف نشطة' },
];

/* ----------------------------------------------------------------- helpers */

const numberFormat = new Intl.NumberFormat('en-US');

function num(value: number | null | undefined): string {
  return numberFormat.format(Math.max(0, Math.round(Number(value) || 0)));
}

function dateLabel(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('ar-IQ', { year: 'numeric', month: 'long', day: 'numeric' });
}

function agoLabel(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return formatTimeAgo(date, 'ar') || dateLabel(value);
}

function departmentLabel(key: string | null | undefined): string {
  if (!key) return 'بلا قسم';
  return DEPARTMENT_LABELS[key] ?? key;
}

/** `rooms.edit` → «الغرف الصوتية — تعديل» (a bare key is shown as it is). */
function permissionLabel(key: string, sections: StaffSection[]): string {
  const [section, action] = key.split('.');
  const known = sections.find((row) => row.key === section);
  const sectionLabel = known?.label ?? DEPARTMENT_LABELS[section] ?? section;
  const actionLabel = ACTION_LABELS[action] ?? action;
  return `${sectionLabel} — ${actionLabel}`;
}

function logLabel(action: string): string {
  const known: Record<string, string> = {
    'task.new': 'مهمة جديدة',
    'task.in_progress': 'بدء تنفيذ مهمة',
    'task.waiting_review': 'إرسال مهمة للمراجعة',
    'task.completed': 'اعتماد مهمة',
    'task.rejected': 'رفض مهمة',
    'task.cancelled': 'إلغاء مهمة',
    'badge.grant': 'منح وسام',
    'badge.grant.duplicate': 'محاولة منح وسام مكرّرة',
    'badge.revoke': 'سحب وسام',
    'badge.revoke.missing': 'محاولة سحب وسام غير موجود',
  };
  return known[action] ?? action;
}

/* ------------------------------------------------------------- small parts */

function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <div className="sc2-bars">
      {rows.map((row) => (
        <div className="sc2-bar" key={row.label}>
          <span className="sc2-bar-label">{row.label}</span>
          <span className="sc2-bar-track">
            <span
              className="sc2-bar-fill"
              style={{ width: `${Math.round((Math.max(0, row.value) / max) * 100)}%` }}
            />
          </span>
          <span className="sc2-bar-value">{num(row.value)}</span>
        </div>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------- page */

export default function StaffCenter() {
  const navigate = useNavigate();
  const toast = useToast();
  const me = useAsyncData<StaffMe>(() => api<StaffMe>('/staff-center/me', { fresh: true }), []);
  const data = me.data;

  const [tasks, setTasks] = useState<StaffTask[]>([]);
  const [canAssign, setCanAssign] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [openSection, setOpenSection] = useState<StaffSection | null>(null);

  const [directory, setDirectory] = useState<DirectoryRow[]>([]);
  const [directoryState, setDirectoryState] = useState<LoadState>('idle');

  const [stats, setStats] = useState<StatsPayload | null>(null);
  const [statsState, setStatsState] = useState<StatsState>('idle');

  const isStaff = data?.staff === true;
  const permissions = data?.permissions ?? [];
  const canSeeStats = Boolean(
    data && (data.full || permissions.includes('*') || permissions.includes('stats.view'))
  );

  /** My own tasks — the /me list is the source, the tasks route only refreshes it. */
  useEffect(() => {
    if (!data || data.staff !== true) return undefined;
    setTasks(data.tasks);
    let alive = true;
    const mine = new Set(
      data.tasks.map((task) => task.assignedTo).filter((id): id is string => Boolean(id))
    );
    api<TasksPayload>('/staff-center/tasks', { fresh: true })
      .then((payload) => {
        if (!alive) return;
        setCanAssign(payload.canAssign);
        // A reviewer's list carries the whole team: keep only my own seats.
        if (mine.size > 0) setTasks(payload.tasks.filter((task) => task.assignedTo && mine.has(task.assignedTo)));
        else if (!payload.canAssign) setTasks(payload.tasks);
      })
      .catch(() => {
        // The /me payload already carries my tasks — a failed refresh changes nothing.
      });
    return () => {
      alive = false;
    };
  }, [data]);

  /** The read-only staff directory. */
  useEffect(() => {
    if (!isStaff) return undefined;
    let alive = true;
    setDirectoryState('loading');
    api<DirectoryPayload>('/staff-center/directory')
      .then((payload) => {
        if (!alive) return;
        setDirectory(payload.staff);
        setDirectoryState('ready');
      })
      .catch(() => {
        if (alive) setDirectoryState('error');
      });
    return () => {
      alive = false;
    };
  }, [isStaff]);

  /** Reports — a refused request hides the card instead of showing an error. */
  useEffect(() => {
    if (!isStaff) return undefined;
    if (!canSeeStats) {
      setStatsState('hidden');
      return undefined;
    }
    let alive = true;
    setStatsState('loading');
    api<StatsPayload>('/staff-center/stats')
      .then((payload) => {
        if (!alive) return;
        setStats(payload);
        setStatsState('ready');
      })
      .catch((error: unknown) => {
        if (!alive) return;
        const denied = error instanceof ApiError && (error.status === 403 || error.status === 401);
        setStatsState(denied ? 'hidden' : 'error');
      });
    return () => {
      alive = false;
    };
  }, [isStaff, canSeeStats]);

  const moveTask = async (task: StaffTask, status: TaskStatus) => {
    setBusyTaskId(task.id);
    try {
      const payload = await api<{ task: StaffTask }>(`/staff-center/tasks/${task.id}`, {
        method: 'PATCH',
        body: { status },
      });
      setTasks((current) =>
        current.map((row) => (row.id === payload.task.id ? { ...row, ...payload.task } : row))
      );
      toast.push(`تم تحديث «${task.title}» إلى ${STATUS_LABELS[status]}`, 'success');
      // The counters and the action log change with the task: re-read my own record.
      me.reload();
    } catch (error) {
      // The server's own Arabic message is shown (e.g. «اعتماد المهمة يحتاج صلاحية مراجعة»).
      toast.push(error instanceof Error ? error.message : 'تعذّر تحديث المهمة', 'error');
    } finally {
      setBusyTaskId(null);
    }
  };

  const wrap = (children: ReactNode) => (
    <AppShell title="مركز تحكم الطاقم" subtitle="YALLA STAFF CONTROL CENTER" active="profile">
      <div className="sc2-page">{children}</div>
    </AppShell>
  );

  /* ------------------------------------------------------------ loading */
  if (!data) {
    return wrap(
      me.error ? (
        <div className="sc2-card sc2-center">
          <span className="sc2-crystal-ico">
            <Icon name="alert" size={22} />
          </span>
          <b>تعذّر تحميل لوحة الطاقم</b>
          <p className="sc2-muted">{me.error}</p>
          <button type="button" className="sc2-btn" onClick={me.reload}>
            <Icon name="refresh" size={15} /> إعادة المحاولة
          </button>
          <button type="button" className="sc2-btn sc2-btn-ghost" onClick={() => navigate('/')}>
            <Icon name="home" size={15} /> العودة إلى الرئيسية
          </button>
        </div>
      ) : (
        <div className="sc2-card sc2-center">
          <Spinner label="جارٍ تحميل لوحة الطاقم…" />
        </div>
      )
    );
  }

  /* ------------------------------------------------------------ refusal */
  if (data.staff === false) {
    const refusal = REFUSAL_TEXT[data.reason] ?? REFUSAL_TEXT.not_staff;
    return wrap(
      <div className="sc2-card sc2-hero sc2-refusal">
        <div className="sc2-crystal-ico is-lg">
          <Icon name="lock" size={30} />
        </div>
        <h2 className="sc2-refusal-title">هذه اللوحة للموظفين الرسميين فقط</h2>
        <p className="sc2-refusal-reason">{refusal.reason}</p>
        <p className="sc2-muted">{refusal.hint}</p>
        {data.full ? (
          <span className="sc2-chip is-gold">
            <Icon name="crown" size={12} /> حسابك يحمل صلاحية الإدارة العامة لكن لا سجل وظيفي نشط
          </span>
        ) : null}
        <button type="button" className="sc2-btn" onClick={() => navigate('/')}>
          <Icon name="home" size={16} /> العودة إلى الرئيسية
        </button>
      </div>
    );
  }

  /* ---------------------------------------------------------- dashboard */
  const { profile, role, sections, activity, counters, primaryBadge, full, granted, revoked } = data;
  const roleColor = role?.color || '#ff8fa3';
  const tierLabel = role ? TIER_LABELS[role.tier] ?? role.tier : null;

  return wrap(
    <>
      {/* ---------------------------------------------------------- header */}
      <section className="sc2-card sc2-hero">
        <div className="sc2-hero-top">
          <div className="sc2-avatar">
            <Avatar user={{ displayName: profile.displayName, avatarUrl: profile.avatarUrl }} size={64} />
            <span className={`sc2-orb is-${profile.status}`} aria-hidden="true" />
          </div>
          <div className="sc2-hero-id">
            <span className="sc2-role" style={{ color: roleColor }}>
              <Icon name="briefcase" size={12} /> {role?.nameAr ?? 'موظف'}
            </span>
            <b className="sc2-name">{profile.displayName || 'موظف'}</b>
            <span className="sc2-account">رقم الحساب: {profile.accountId || '—'}</span>
          </div>
          <div className="sc2-badge-box">
            {primaryBadge ? (
              <BadgeArt
                design={primaryBadge.design}
                rarity={primaryBadge.rarity}
                size={58}
                title={primaryBadge.nameAr}
              />
            ) : (
              <span className="sc2-badge-empty">
                <Icon name="star" size={22} />
              </span>
            )}
            <span className="sc2-badge-cap">{primaryBadge ? primaryBadge.nameAr : 'بلا وسام رسمي'}</span>
          </div>
        </div>

        <div className="sc2-chrome" />

        <div className="sc2-meta">
          <div className="sc2-meta-row">
            <span className="sc2-meta-key">
              <Icon name="shieldCheck" size={13} /> الحالة
            </span>
            <span className={`sc2-pill is-${profile.status}`}>{STAFF_STATUS_LABELS[profile.status]}</span>
          </div>
          <div className="sc2-meta-row">
            <span className="sc2-meta-key">
              <Icon name="layers" size={13} /> القسم
            </span>
            <span className="sc2-meta-val">{departmentLabel(profile.department)}</span>
          </div>
          <div className="sc2-meta-row">
            <span className="sc2-meta-key">
              <Icon name="clock" size={13} /> آخر دخول
            </span>
            <span className="sc2-meta-val">{agoLabel(profile.lastLoginAt)}</span>
          </div>
          <div className="sc2-meta-row">
            <span className="sc2-meta-key">
              <Icon name="calendar" size={13} /> تاريخ التعيين
            </span>
            <span className="sc2-meta-val">{dateLabel(profile.hiredAt)}</span>
          </div>
        </div>

        {role?.summary ? <p className="sc2-hero-summary">{role.summary}</p> : null}

        <div className="sc2-hero-foot">
          <span className="sc2-chip">
            <Icon name="star" size={12} /> {tierLabel ? `${tierLabel} · المستوى ${role?.level ?? '—'}` : 'بلا منصب'}
          </span>
          {full ? (
            <span className="sc2-chip is-gold">
              <Icon name="crown" size={12} /> إدارة عامة
            </span>
          ) : null}
          {profile.notes ? <span className="sc2-chip">{profile.notes}</span> : null}
        </div>

        <div className="sc2-stats">
          <div className="sc2-stat">
            <b>{num(counters.openTasks)}</b>
            <span>مهام مفتوحة</span>
          </div>
          <div className="sc2-stat">
            <b>{num(counters.doneTasks)}</b>
            <span>مهام مكتملة</span>
          </div>
          <div className="sc2-stat">
            <b>{num(counters.badges)}</b>
            <span>أوسمة</span>
          </div>
        </div>

        <div className="sc2-hero-actions">
          <button type="button" className="sc2-btn sc2-btn-ghost" onClick={me.reload}>
            <Icon name="refresh" size={15} /> تحديث بياناتي
          </button>
        </div>
      </section>

      {/* --------------------------------------------------------- sections */}
      <section className="sc2-card">
        <div className="sc2-head">
          <span className="sc2-dot" />
          <h2>الأقسام المسموحة</h2>
          <span className="sc2-head-count">{num(sections.length)} قسم</span>
        </div>
        {sections.length === 0 ? (
          <EmptyState
            icon="lock"
            title="لا توجد أقسام مفتوحة"
            hint="لم يُمنح حسابك أي صلاحية قسم حتى الآن — راجع الإدارة."
          />
        ) : (
          <div className="sc2-grid">
            {sections.map((section) => (
              <button
                key={section.key}
                type="button"
                className="sc2-tile"
                onClick={() => setOpenSection(section)}
              >
                <span className="sc2-tile-ico">
                  <Icon name={section.icon} size={18} />
                </span>
                <span className="sc2-tile-label">{section.label}</span>
                <span className="sc2-tile-hint">{section.hint}</span>
                <span className="sc2-tile-count">{num(section.actions.length)} إجراء</span>
              </button>
            ))}
          </div>
        )}
        {granted.length > 0 || revoked.length > 0 ? (
          <div className="sc2-overrides">
            {granted.length > 0 ? (
              <div className="sc2-override">
                <span>منح فردي</span>
                <div className="sc2-chips">
                  {granted.map((key) => (
                    <span key={key} className="sc2-chip is-ok">
                      {permissionLabel(key, sections)}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
            {revoked.length > 0 ? (
              <div className="sc2-override">
                <span>سحب فردي</span>
                <div className="sc2-chips">
                  {revoked.map((key) => (
                    <span key={key} className="sc2-chip is-bad">
                      {permissionLabel(key, sections)}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* ------------------------------------------------------------ tasks */}
      <section className="sc2-card">
        <div className="sc2-head">
          <span className="sc2-dot" />
          <h2>مهامي</h2>
          <span className="sc2-head-count">{num(tasks.length)} مهمة</span>
        </div>
        {tasks.length === 0 ? (
          <EmptyState icon="check" title="لا توجد مهام مسندة إليك" hint="كل ما تُسنده إليك الإدارة يظهر هنا." />
        ) : (
          <div className="sc2-tasks">
            {tasks.map((task) => {
              const busy = busyTaskId === task.id;
              const canStart = task.status === 'new';
              const canSendReview = task.status === 'in_progress';
              const canCancel =
                task.status === 'new' || task.status === 'in_progress' || task.status === 'waiting_review';
              return (
                <article key={task.id} className={`sc2-task is-${task.status}`}>
                  <div className="sc2-task-top">
                    <b className="sc2-task-title">{task.title}</b>
                    <span className={`sc2-pill is-status-${task.status}`}>{STATUS_LABELS[task.status]}</span>
                  </div>
                  {task.details ? <p className="sc2-task-details">{task.details}</p> : null}
                  <div className="sc2-chips">
                    <span className={`sc2-chip is-prio-${task.priority}`}>{PRIORITY_LABELS[task.priority]}</span>
                    {task.department ? <span className="sc2-chip">{departmentLabel(task.department)}</span> : null}
                    {task.dueAt ? (
                      <span className="sc2-chip">
                        <Icon name="clock" size={11} /> تسليم {dateLabel(task.dueAt)}
                      </span>
                    ) : null}
                    {task.creatorName ? (
                      <span className="sc2-chip">
                        <Icon name="user" size={11} /> {task.creatorName}
                      </span>
                    ) : null}
                  </div>
                  {task.reviewNote ? (
                    <p className="sc2-task-note">
                      <Icon name="scroll" size={12} /> {task.reviewNote}
                    </p>
                  ) : null}
                  <div className="sc2-task-actions">
                    {canStart ? (
                      <button
                        type="button"
                        className="sc2-btn is-sm"
                        disabled={busy}
                        onClick={() => void moveTask(task, 'in_progress')}
                      >
                        <Icon name="play" size={13} /> ابدأ
                      </button>
                    ) : null}
                    {canSendReview ? (
                      <button
                        type="button"
                        className="sc2-btn is-sm"
                        disabled={busy}
                        onClick={() => void moveTask(task, 'waiting_review')}
                      >
                        <Icon name="send" size={13} /> إرسال للمراجعة
                      </button>
                    ) : null}
                    {canCancel ? (
                      <button
                        type="button"
                        className="sc2-btn sc2-btn-ghost is-sm"
                        disabled={busy}
                        onClick={() => void moveTask(task, 'cancelled')}
                      >
                        <Icon name="x" size={13} /> إلغاء
                      </button>
                    ) : null}
                    {!canStart && !canSendReview && !canCancel ? (
                      <span className="sc2-task-done">
                        {task.status === 'completed'
                          ? `اكتملت · ${dateLabel(task.completedAt)}`
                          : 'مغلقة — لا إجراء متاح'}
                      </span>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {canAssign ? (
          <p className="sc2-foot-note">تملك صلاحية تعيين ومتابعة مهام الطاقم — وتظهر هنا مهامك أنت فقط.</p>
        ) : null}
      </section>

      {/* ---------------------------------------------------------- reports */}
      {statsState === 'ready' && stats ? (
        <section className="sc2-card">
          <div className="sc2-head">
            <span className="sc2-dot" />
            <h2>التقارير</h2>
            <span className="sc2-head-count">أرقام حقيقية</span>
          </div>
          <div className="sc2-stat-grid">
            {REPORT_ROWS.map((row) => (
              <div key={row.key} className="sc2-stat is-box">
                <b>{num(stats.counters[row.key])}</b>
                <span>{row.label}</span>
              </div>
            ))}
          </div>

          <h3 className="sc2-sub">الأوسمة حسب الفئة</h3>
          {stats.badgesByCategory.length > 0 ? (
            <Bars
              rows={stats.badgesByCategory.map((row) => ({
                label: BADGE_CATEGORY_LABELS[row.category_key] ?? row.category_key,
                value: row.n,
              }))}
            />
          ) : (
            <p className="sc2-muted">لا توجد أوسمة ممنوحة بعد.</p>
          )}

          <h3 className="sc2-sub">الموظفون حسب القسم</h3>
          {stats.staffByDepartment.length > 0 ? (
            <Bars
              rows={stats.staffByDepartment.map((row) => ({
                label: departmentLabel(row.department),
                value: row.n,
              }))}
            />
          ) : (
            <p className="sc2-muted">لا يوجد موظفون نشطون بعد.</p>
          )}
        </section>
      ) : statsState === 'loading' ? (
        <section className="sc2-card">
          <div className="sc2-head">
            <span className="sc2-dot" />
            <h2>التقارير</h2>
          </div>
          <Spinner label="جارٍ حساب الأرقام…" />
        </section>
      ) : statsState === 'error' ? (
        <section className="sc2-card">
          <div className="sc2-head">
            <span className="sc2-dot" />
            <h2>التقارير</h2>
          </div>
          <p className="sc2-muted">تعذّر تحميل الأرقام الآن. أعد المحاولة بعد قليل.</p>
        </section>
      ) : null}

      {/* --------------------------------------------------------- activity */}
      <section className="sc2-card">
        <div className="sc2-head">
          <span className="sc2-dot" />
          <h2>سجل إجراءاتي</h2>
          <span className="sc2-head-count">{num(activity.length)} سجل</span>
        </div>
        {activity.length === 0 ? (
          <EmptyState icon="scroll" title="سجلك فارغ" hint="كل إجراء تنفّذه يُسجَّل هنا بالتاريخ والسبب." />
        ) : (
          <ol className="sc2-log">
            {activity.map((row, index) => (
              <li
                key={`${row.created_at}-${index}`}
                className={`sc2-log-row is-${row.result === 'ok' ? 'ok' : 'fail'}`}
              >
                <span className="sc2-log-dot" aria-hidden="true" />
                <div className="sc2-log-main">
                  <b>{logLabel(row.action)}</b>
                  <span className="sc2-log-target">{row.target_label || row.entity || '—'}</span>
                  {row.reason ? <span className="sc2-log-reason">{row.reason}</span> : null}
                </div>
                <span className="sc2-log-time">{agoLabel(row.created_at)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* -------------------------------------------------------- directory */}
      <section className="sc2-card">
        <div className="sc2-head">
          <span className="sc2-dot" />
          <h2>الطاقم</h2>
          <span className="sc2-head-count">
            {directoryState === 'ready' ? `${num(directory.length)} موظف` : 'قراءة فقط'}
          </span>
        </div>
        {directoryState === 'loading' ? (
          <Spinner label="جارٍ تحميل الطاقم…" />
        ) : directoryState === 'error' ? (
          <p className="sc2-muted">تعذّر تحميل قائمة الطاقم.</p>
        ) : directory.length === 0 ? (
          <EmptyState icon="users" title="لا يوجد موظفون بعد" hint="الطاقم الرسمي يظهر هنا بعد التعيين." />
        ) : (
          <ul className="sc2-staff">
            {directory.map((row) => (
              <li key={row.id} className="sc2-staff-row">
                <Avatar user={{ displayName: row.displayName, avatarUrl: row.avatarUrl }} size={38} />
                <div className="sc2-staff-main">
                  <b>{row.displayName || 'موظف'}</b>
                  <span className="sc2-staff-sub">
                    #{row.accountId || '—'} · {departmentLabel(row.department)}
                  </span>
                </div>
                <div className="sc2-staff-meta">
                  <span className="sc2-role is-sm" style={{ color: row.color || '#ff8fa3' }}>
                    {row.roleName}
                  </span>
                  <span className={`sc2-pill is-sm is-${row.status}`}>{STAFF_STATUS_LABELS[row.status]}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ------------------------------------------------- section actions */}
      <Sheet open={openSection !== null} onClose={() => setOpenSection(null)} title={openSection?.label}>
        {openSection ? (
          <div className="sc2-sheet">
            <p className="sc2-sheet-hint">{openSection.hint}</p>
            <div className="sc2-sheet-actions">
              {openSection.actions.map((action) => (
                <span key={action} className="sc2-sheet-action">
                  <Icon name="check" size={14} /> {ACTION_LABELS[action] ?? action}
                </span>
              ))}
            </div>
            <p className="sc2-foot-note">
              هذه الإجراءات يسمح بها منصبك داخل هذا القسم، ويتم التحقق من كل طلب على الخادم.
            </p>
          </div>
        ) : null}
      </Sheet>
    </>
  );
}
