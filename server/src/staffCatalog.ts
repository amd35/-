/**
 * كتالوج الموظفين والصلاحيات — the single source of truth for the staff system.
 *
 * Pure data on purpose (no imports): the boot seeder (`staffSystem.ts`), the
 * staff control center, the admin staff tab and the RBAC guard all read from
 * here, so a position or a permission can never exist in one screen and be
 * missing from another.
 *
 * 30 منصباً · 30 قسماً · 12 إجراءً = 360 صلاحية.
 *
 * The badge a position wears is catalog/display only. **الوسام لا يمنح صلاحية**:
 * every permission comes from `role_permissions` + `staff_custom_permissions`
 * and is re-checked on the server for each request.
 */

export type StaffAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'approve'
  | 'reject'
  | 'export'
  | 'manage'
  | 'assign'
  | 'suspend'
  | 'restore'
  | 'review';

export interface StaffActionDef {
  key: StaffAction;
  label: string;
}

export const STAFF_ACTIONS: StaffActionDef[] = [
  { key: 'view', label: 'عرض' },
  { key: 'create', label: 'إنشاء' },
  { key: 'edit', label: 'تعديل' },
  { key: 'delete', label: 'حذف' },
  { key: 'approve', label: 'اعتماد' },
  { key: 'reject', label: 'رفض' },
  { key: 'export', label: 'تصدير' },
  { key: 'manage', label: 'إدارة' },
  { key: 'assign', label: 'تعيين مهام' },
  { key: 'suspend', label: 'إيقاف' },
  { key: 'restore', label: 'استعادة' },
  { key: 'review', label: 'مراجعة' },
];

export interface StaffSectionDef {
  key: string;
  label: string;
  icon: string;
  hint: string;
}

/** الأقسام الثلاثون التي تُضبط صلاحياتها. */
export const STAFF_SECTIONS: StaffSectionDef[] = [
  { key: 'users', label: 'المستخدمون والحسابات', icon: 'users', hint: 'بحث • تعديل • حظر وفك حظر' },
  { key: 'profiles', label: 'الملفات الشخصية', icon: 'user', hint: 'الأسماء والصور والسير' },
  { key: 'rooms', label: 'الغرف الصوتية', icon: 'mic', hint: 'الغرف والمايكات والإشراف' },
  { key: 'room_create', label: 'إنشاء الغرف', icon: 'plus', hint: 'فتح غرف وإعداداتها' },
  { key: 'room_owners', label: 'إدارة أصحاب الغرف', icon: 'crown', hint: 'صلاحيات المالكين والحدود' },
  { key: 'chat', label: 'الدردشة والرسائل', icon: 'chat', hint: 'الرسائل والحذف والإشراف' },
  { key: 'calls', label: 'الاتصالات والمكالمات', icon: 'phone', hint: 'المكالمات والسجلات' },
  { key: 'ludo', label: 'لودو', icon: 'dice', hint: 'الطاولات والجوائز والإعدادات' },
  { key: 'jackaroo', label: 'جاكارو', icon: 'cards', hint: 'الطاولات والجوائز والإعدادات' },
  { key: 'kerm', label: 'كيرم', icon: 'target', hint: 'الطاولات والجوائز والإعدادات' },
  { key: 'games', label: 'جميع الألعاب الأخرى', icon: 'gamepad', hint: 'رهانات • بليارد • جماعية' },
  { key: 'gifts', label: 'الهدايا', icon: 'gift', hint: 'المتجر والأكواد والحظ' },
  { key: 'diamonds', label: 'الجواهر', icon: 'gem', hint: 'الأرصدة والحركة' },
  { key: 'wallets', label: 'المحافظ', icon: 'wallet', hint: 'الرصيد والتحويل والسحوبات' },
  { key: 'agents', label: 'الوكلاء والشحن', icon: 'briefcase', hint: 'الوكلاء و ICE TOPUP' },
  { key: 'badges', label: 'الأوسمة', icon: 'medal', hint: 'الكتالوج والمنح والسحب' },
  { key: 'events', label: 'الفعاليات', icon: 'calendar', hint: 'الأحداث والدخوليات' },
  { key: 'competitions', label: 'المسابقات', icon: 'trophy', hint: 'الكؤوس والجوائز' },
  { key: 'ads', label: 'الإعلانات', icon: 'megaphone', hint: 'البانرات وإعلانات الغرف' },
  { key: 'notifications', label: 'الإشعارات', icon: 'bell', hint: 'الإرسال والبث' },
  { key: 'reports', label: 'البلاغات والشكاوى', icon: 'flag', hint: 'المراجعة والبتّ' },
  { key: 'support', label: 'الدعم الفني', icon: 'shield', hint: 'التذاكر والمحادثات' },
  { key: 'content', label: 'المحتوى', icon: 'image', hint: 'المراجعة والنشر' },
  { key: 'stats', label: 'الإحصائيات', icon: 'chart', hint: 'المؤشرات الحيّة' },
  { key: 'analytics', label: 'التقارير', icon: 'file', hint: 'التقارير والتصدير' },
  { key: 'settings', label: 'إعدادات التطبيق', icon: 'settings', hint: 'الإعدادات العامة' },
  { key: 'security', label: 'الأمان', icon: 'lock', hint: 'التنبيهات والحوادث' },
  { key: 'staff', label: 'الموظفون', icon: 'users', hint: 'التعيين والمناصب والمهام' },
  { key: 'permissions', label: 'الصلاحيات', icon: 'key', hint: 'المنح والسحب' },
  { key: 'logs', label: 'سجلات النظام', icon: 'scroll', hint: 'سجل الإجراءات' },
];

export const STAFF_SECTION_KEYS = STAFF_SECTIONS.map((item) => item.key);

export function staffPermissionKey(section: string, action: StaffAction): string {
  return `${section}.${action}`;
}

export function staffPermissionLabel(key: string): string {
  const [section, action] = key.split('.');
  const s = STAFF_SECTIONS.find((item) => item.key === section);
  const a = STAFF_ACTIONS.find((item) => item.key === action);
  return `${s?.label ?? section} — ${a?.label ?? action}`;
}

/** Every permission key the catalog defines (360). */
export const ALL_STAFF_PERMISSIONS: { key: string; section: string; action: StaffAction }[] =
  STAFF_SECTIONS.flatMap((section) =>
    STAFF_ACTIONS.map((action) => ({
      key: staffPermissionKey(section.key, action.key),
      section: section.key,
      action: action.key,
    }))
  );

export const ALL_STAFF_PERMISSION_KEYS = ALL_STAFF_PERMISSIONS.map((item) => item.key);

/* ------------------------------------------------------------------ roles */

export type StaffTier = 'owner' | 'executive' | 'manager' | 'moderator' | 'staff' | 'technical';

export interface StaffRoleDef {
  key: string;
  nameAr: string;
  nameEn: string;
  /** 1 = أعلى سلطة. A role can only manage a role with a higher number. */
  level: number;
  tier: StaffTier;
  color: string;
  summary: string;
  /** Permission keys granted by the position. `['*']` = everything. */
  grants: string[];
}

/** `P('rooms', 'view', 'manage')` → `['rooms.view', 'rooms.manage']`. */
function P(section: string, ...actions: StaffAction[]): string[] {
  return actions.map((action) => staffPermissionKey(section, action));
}

function bundle(sections: string[], actions: StaffAction[]): string[] {
  return sections.flatMap((section) => P(section, ...actions));
}

const OPERATIONS = ['rooms', 'room_create', 'room_owners', 'chat', 'calls', 'games', 'ludo', 'jackaroo', 'kerm'];

export const STAFF_ROLES: StaffRoleDef[] = [
  {
    key: 'founder',
    nameAr: 'المالك',
    nameEn: 'Founder',
    level: 1,
    tier: 'owner',
    color: '#c2183b',
    summary: 'التحكم النهائي بجميع أقسام النظام وإدارة المناصب العليا.',
    grants: ['*'],
  },
  {
    key: 'general_admin',
    nameAr: 'الأدمن العام',
    nameEn: 'General Admin',
    level: 2,
    tier: 'executive',
    color: '#a3122f',
    summary: 'الإدارة العامة وتوزيع الصلاحيات ضمن حدود التفويض.',
    grants: bundle(
      STAFF_SECTION_KEYS.filter((key) => key !== 'permissions'),
      ['view', 'manage', 'approve', 'reject', 'assign', 'review', 'export']
    ).concat(P('permissions', 'view', 'edit')),
  },
  {
    key: 'super_admin',
    nameAr: 'السوبر أدمن',
    nameEn: 'Super Admin',
    level: 3,
    tier: 'executive',
    color: '#8f0f2a',
    summary: 'إدارة واسعة للأقسام والموظفين والنظام وفق صلاحيات ممنوحة من المالك.',
    grants: bundle(
      STAFF_SECTION_KEYS.filter((key) => !['security', 'settings'].includes(key)),
      ['view', 'manage', 'approve', 'reject', 'assign', 'review']
    ).concat(P('security', 'view', 'review'), P('settings', 'view')),
  },
  {
    key: 'executive_manager',
    nameAr: 'المدير التنفيذي',
    nameEn: 'Executive Manager',
    level: 4,
    tier: 'executive',
    color: '#b3173a',
    summary: 'الإشراف على الأداء العام والتقارير التنفيذية.',
    grants: bundle(STAFF_SECTION_KEYS, ['view']).concat(
      P('analytics', 'export', 'review'),
      P('stats', 'review'),
      P('staff', 'review', 'assign'),
      P('reports', 'approve', 'reject')
    ),
  },
  {
    key: 'general_manager',
    nameAr: 'المدير العام',
    nameEn: 'General Manager',
    level: 5,
    tier: 'executive',
    color: '#c2183b',
    summary: 'إدارة الأقسام والموظفين والعمليات وفق التفويض.',
    grants: bundle(OPERATIONS, ['view', 'manage', 'review']).concat(
      bundle(['reports', 'support', 'content', 'events', 'competitions'], ['view', 'manage', 'review']),
      P('staff', 'view', 'assign', 'review'),
      P('analytics', 'view', 'export')
    ),
  },
  {
    key: 'deputy_general_manager',
    nameAr: 'نائب المدير العام',
    nameEn: 'Deputy General Manager',
    level: 6,
    tier: 'executive',
    color: '#c2183b',
    summary: 'مساندة المدير العام وإدارة المهام المفوضة.',
    grants: bundle(OPERATIONS, ['view', 'manage']).concat(
      bundle(['reports', 'support', 'content', 'events'], ['view', 'review']),
      P('staff', 'view', 'review')
    ),
  },
  {
    key: 'operations_manager',
    nameAr: 'مدير العمليات',
    nameEn: 'Operations Manager',
    level: 7,
    tier: 'manager',
    color: '#c2183b',
    summary: 'متابعة سير العمليات اليومية.',
    grants: bundle(['rooms', 'room_create', 'room_owners', 'chat', 'calls', 'support'], [
      'view',
      'manage',
      'review',
    ]).concat(P('stats', 'view'), P('reports', 'view', 'review'), P('staff', 'view', 'assign')),
  },
  {
    key: 'staff_manager',
    nameAr: 'مدير الموظفين',
    nameEn: 'Staff Manager',
    level: 8,
    tier: 'manager',
    color: '#c2183b',
    summary: 'إدارة الموظفين والتعيينات والمهام.',
    grants: bundle(['staff'], ['view', 'create', 'edit', 'assign', 'suspend', 'restore', 'review']).concat(
      P('permissions', 'view'),
      P('logs', 'view'),
      P('profiles', 'view'),
      P('analytics', 'view')
    ),
  },
  {
    key: 'moderator_manager',
    nameAr: 'مدير المشرفين',
    nameEn: 'Moderator Manager',
    level: 9,
    tier: 'manager',
    color: '#c2183b',
    summary: 'إدارة المشرفين ومراجعة أدائهم.',
    grants: bundle(['staff'], ['view', 'assign', 'review']).concat(
      bundle(['reports', 'chat', 'rooms'], ['view', 'manage', 'review']),
      P('logs', 'view')
    ),
  },
  {
    key: 'agent_manager',
    nameAr: 'مدير الوكلاء',
    nameEn: 'Agent Manager',
    level: 10,
    tier: 'manager',
    color: '#c2183b',
    summary: 'إدارة وكلاء الشحن وملفاتهم وطلباتهم.',
    grants: bundle(['agents'], ['view', 'create', 'edit', 'approve', 'reject', 'manage', 'review']).concat(
      P('wallets', 'view'),
      P('stats', 'view'),
      P('reports', 'review')
    ),
  },
  {
    key: 'games_manager',
    nameAr: 'مدير الألعاب',
    nameEn: 'Games Manager',
    level: 11,
    tier: 'manager',
    color: '#c2183b',
    summary: 'إدارة إعدادات الألعاب ومتابعة مشاكلها.',
    grants: bundle(['games', 'ludo', 'jackaroo', 'kerm', 'competitions'], [
      'view',
      'edit',
      'manage',
      'review',
    ]).concat(P('reports', 'review'), P('stats', 'view')),
  },
  {
    key: 'rooms_manager',
    nameAr: 'مدير الغرف',
    nameEn: 'Rooms Manager',
    level: 12,
    tier: 'manager',
    color: '#c2183b',
    summary: 'إدارة الغرف وأصحابها والمشرفين — بلا أي صلاحية مالية.',
    grants: bundle(['rooms', 'room_create', 'room_owners'], [
      'view',
      'create',
      'edit',
      'manage',
      'review',
      'suspend',
      'restore',
    ]).concat(P('chat', 'review'), P('reports', 'view', 'review'), P('stats', 'view')),
  },
  {
    key: 'technical_support_manager',
    nameAr: 'مدير الدعم الفني',
    nameEn: 'Technical Support Manager',
    level: 13,
    tier: 'manager',
    color: '#c2183b',
    summary: 'إدارة الدعم والمشكلات التقنية.',
    grants: bundle(['support'], ['view', 'create', 'edit', 'manage', 'assign', 'review']).concat(
      P('reports', 'view', 'review'),
      P('settings', 'view'),
      P('logs', 'view')
    ),
  },
  {
    key: 'events_manager',
    nameAr: 'مدير الفعاليات',
    nameEn: 'Events Manager',
    level: 14,
    tier: 'manager',
    color: '#c2183b',
    summary: 'إدارة الفعاليات والمسابقات.',
    grants: bundle(['events', 'competitions'], ['view', 'create', 'edit', 'manage', 'approve', 'review']).concat(
      P('ads', 'view', 'create', 'edit'),
      P('notifications', 'view', 'create')
    ),
  },
  {
    key: 'marketing_manager',
    nameAr: 'مدير التسويق',
    nameEn: 'Marketing Manager',
    level: 15,
    tier: 'manager',
    color: '#c2183b',
    summary: 'إدارة الحملات التسويقية والمحتوى الإعلاني.',
    grants: bundle(['ads', 'content'], ['view', 'create', 'edit', 'manage']).concat(
      P('notifications', 'view', 'create'),
      P('events', 'view'),
      P('stats', 'view', 'export')
    ),
  },
  {
    key: 'admin',
    nameAr: 'الأدمن',
    nameEn: 'Admin',
    level: 16,
    tier: 'staff',
    color: '#c2183b',
    summary: 'تنفيذ الإجراءات الإدارية المفوضة.',
    grants: bundle(['users', 'profiles'], ['view', 'edit', 'suspend', 'restore']).concat(
      P('rooms', 'view', 'edit'),
      P('chat', 'view', 'review'),
      P('reports', 'view', 'review'),
      P('support', 'view')
    ),
  },
  {
    key: 'general_moderator',
    nameAr: 'المشرف العام',
    nameEn: 'General Moderator',
    level: 17,
    tier: 'moderator',
    color: '#c2183b',
    summary: 'الإشراف على المشرفين والبلاغات.',
    grants: bundle(['reports'], ['view', 'manage', 'review', 'approve', 'reject']).concat(
      P('chat', 'view', 'review'),
      P('rooms', 'view', 'review'),
      P('users', 'view'),
      P('staff', 'view', 'assign')
    ),
  },
  {
    key: 'moderator',
    nameAr: 'المشرف',
    nameEn: 'Moderator',
    level: 18,
    tier: 'moderator',
    color: '#c2183b',
    summary: 'متابعة المخالفات والبلاغات حسب الصلاحيات.',
    grants: bundle(['reports'], ['view', 'review']).concat(
      P('chat', 'view', 'review'),
      P('users', 'view')
    ),
  },
  {
    key: 'room_moderator',
    nameAr: 'مشرف الغرف',
    nameEn: 'Room Moderator',
    level: 19,
    tier: 'moderator',
    color: '#c2183b',
    summary: 'متابعة الغرف الصوتية.',
    grants: bundle(['rooms'], ['view', 'review', 'edit']).concat(
      P('chat', 'review'),
      P('reports', 'view', 'review')
    ),
  },
  {
    key: 'game_moderator',
    nameAr: 'مشرف الألعاب',
    nameEn: 'Game Moderator',
    level: 20,
    tier: 'moderator',
    color: '#c2183b',
    summary: 'متابعة مخالفات الألعاب والبلاغات.',
    grants: bundle(['ludo', 'jackaroo', 'kerm', 'games'], ['view', 'review']).concat(
      P('reports', 'view', 'review')
    ),
  },
  {
    key: 'chat_moderator',
    nameAr: 'مشرف الدردشة',
    nameEn: 'Chat Moderator',
    level: 21,
    tier: 'moderator',
    color: '#c2183b',
    summary: 'متابعة البلاغات المتعلقة بالدردشة.',
    grants: bundle(['chat'], ['view', 'review', 'manage', 'delete']).concat(
      P('reports', 'view', 'review'),
      P('users', 'view')
    ),
  },
  {
    key: 'support_agent',
    nameAr: 'موظف الدعم',
    nameEn: 'Support Agent',
    level: 22,
    tier: 'staff',
    color: '#c2183b',
    summary: 'استقبال طلبات الدعم ومعالجتها.',
    grants: bundle(['support'], ['view', 'create', 'edit', 'review']).concat(
      P('users', 'view'),
      P('reports', 'create', 'view')
    ),
  },
  {
    key: 'customer_service',
    nameAr: 'موظف خدمة العملاء',
    nameEn: 'Customer Service',
    level: 23,
    tier: 'staff',
    color: '#c2183b',
    summary: 'خدمة المستخدمين والرد على الاستفسارات.',
    grants: bundle(['support'], ['view', 'create', 'edit']).concat(
      P('users', 'view'),
      P('profiles', 'view')
    ),
  },
  {
    key: 'review_staff',
    nameAr: 'موظف المراجعة',
    nameEn: 'Review Staff',
    level: 24,
    tier: 'staff',
    color: '#c2183b',
    summary: 'مراجعة الطلبات والمحتوى.',
    grants: bundle(['reports', 'content'], ['view', 'review']).concat(
      P('agents', 'view', 'review'),
      P('events', 'view')
    ),
  },
  {
    key: 'reports_staff',
    nameAr: 'موظف متابعة البلاغات',
    nameEn: 'Reports Staff',
    level: 25,
    tier: 'staff',
    color: '#c2183b',
    summary: 'متابعة البلاغات والشكاوى.',
    grants: bundle(['reports'], ['view', 'manage', 'review', 'export']).concat(
      P('users', 'view'),
      P('chat', 'view')
    ),
  },
  {
    key: 'content_manager',
    nameAr: 'مسؤول إدارة المحتوى',
    nameEn: 'Content Manager',
    level: 26,
    tier: 'staff',
    color: '#c2183b',
    summary: 'إدارة المحتوى والمراجعات.',
    grants: bundle(['content'], ['view', 'create', 'edit', 'manage', 'review']).concat(
      P('ads', 'view'),
      P('badges', 'view'),
      P('events', 'view')
    ),
  },
  {
    key: 'monitoring_staff',
    nameAr: 'موظف المراقبة',
    nameEn: 'Monitoring Staff',
    level: 27,
    tier: 'staff',
    color: '#c2183b',
    summary: 'متابعة مؤشرات نشاط النظام.',
    grants: bundle(['stats'], ['view']).concat(
      P('logs', 'view'),
      P('reports', 'view'),
      P('rooms', 'view'),
      P('analytics', 'view')
    ),
  },
  {
    key: 'security_officer',
    nameAr: 'مسؤول الأمان',
    nameEn: 'Security Officer',
    level: 28,
    tier: 'technical',
    color: '#c2183b',
    summary: 'مراجعة التنبيهات الأمنية والحوادث.',
    grants: bundle(['security'], ['view', 'manage', 'review']).concat(
      P('logs', 'view', 'export'),
      P('staff', 'view'),
      P('reports', 'review')
    ),
  },
  {
    key: 'finance_officer',
    nameAr: 'مسؤول الحسابات',
    nameEn: 'Finance Officer',
    level: 29,
    tier: 'technical',
    color: '#c2183b',
    summary: 'مراجعة المعاملات المالية وسجلاتها — دون تعديل الأرصدة إلا بتفويض مستقل.',
    grants: bundle(['wallets', 'diamonds'], ['view', 'export', 'review']).concat(
      P('agents', 'view'),
      P('stats', 'view'),
      P('analytics', 'view', 'export'),
      P('logs', 'view')
    ),
  },
  {
    key: 'system_admin',
    nameAr: 'مسؤول النظام',
    nameEn: 'System Administrator',
    level: 30,
    tier: 'technical',
    color: '#c2183b',
    summary: 'إدارة الخدمات التقنية والبنية التشغيلية — بلا صلاحيات مالية.',
    grants: bundle(['settings'], ['view', 'edit']).concat(
      P('logs', 'view', 'export'),
      P('security', 'view'),
      P('stats', 'view'),
      P('staff', 'view')
    ),
  },
];

export const STAFF_ROLE_KEYS = STAFF_ROLES.map((role) => role.key);

export function staffRoleDef(key: string): StaffRoleDef | undefined {
  return STAFF_ROLES.find((role) => role.key === key);
}

/** The badge a position wears — `is_staff` badge of the staff category. */
export function roleBadgeKey(roleKey: string): string {
  return `badge-staff-${roleKey}`;
}

/** Expand `*` and validate a grant list against the catalog. */
export function normalizeGrants(grants: string[]): string[] {
  if (grants.includes('*')) return ['*'];
  const valid = new Set(ALL_STAFF_PERMISSION_KEYS);
  return [...new Set(grants.filter((key) => valid.has(key)))];
}

export const STAFF_TIERS: { key: StaffTier; label: string }[] = [
  { key: 'owner', label: 'المالك' },
  { key: 'executive', label: 'الإدارة العليا' },
  { key: 'manager', label: 'مدراء الأقسام' },
  { key: 'moderator', label: 'الإشراف' },
  { key: 'staff', label: 'الموظفون' },
  { key: 'technical', label: 'الأقسام التقنية' },
];
