/**
 * كتالوج الصلاحيات — the single source of truth for every administrative
 * permission an account can hold.
 *
 * Pure data on purpose (no imports): `permissions.ts`, `ranks.ts`, the admin
 * panel and the staff panel all read from here, so a permission can never exist
 * in one screen and be missing from another.
 *
 * Five tiers:
 *  - `general`  صلاحيات عامة — active for every member, never granted or revoked.
 *  - `official` موظفون رسميون — support, rooms, content and reporting.
 *  - `agency`   موظفو الوكالات — recharge agents, host agents and their staff.
 *  - `admin`    أدمن — money, gifts, VIP and games.
 *  - `super`    سوبر أدمن — ranks, permissions, settings, security and calls.
 *
 * `parent` keeps the old broad keys working: an account holding `manage_gifts`
 * also satisfies `manage_gift_codes`, so no existing rank loses a screen.
 */

export type PermissionGroupKey = 'general' | 'official' | 'agency' | 'admin' | 'super';

export interface PermissionGroup {
  key: PermissionGroupKey;
  label: string;
  hint: string;
  /** `true` = the tier is active for every member and cannot be granted. */
  memberDefault?: boolean;
}

export interface PermissionDef {
  key: string;
  label: string;
  group: PermissionGroupKey;
  /** The panel section this permission opens. */
  section: string;
  /** A broad key that also satisfies this permission (backward compatible). */
  parent?: string;
  hint?: string;
  memberDefault?: boolean;
}

export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    key: 'general',
    label: 'صلاحيات عامة لكل الأعضاء',
    hint: 'مفعّلة تلقائياً لكل حساب — لا تُمنح ولا تُسحب من هنا',
    memberDefault: true,
  },
  { key: 'official', label: 'موظفون رسميون', hint: 'الدعم • الغرف • المحتوى • التقارير' },
  { key: 'agency', label: 'موظفو الوكالات', hint: 'وكيل شحن • وكيل مضيفين • موظف وكالة' },
  { key: 'admin', label: 'أدمن', hint: 'المال • الهدايا • المستويات • الألعاب' },
  { key: 'super', label: 'سوبر أدمن', hint: 'الرتب • الصلاحيات • الإعدادات • الأمان' },
];

/** Active for every member automatically. */
export const MEMBER_PERMISSIONS: PermissionDef[] = [
  { key: 'member_chat', label: 'الدردشة والرسائل', group: 'general', section: 'chat', memberDefault: true },
  { key: 'member_calls', label: 'المكالمات الصوتية والفيديو', group: 'general', section: 'calls', memberDefault: true },
  { key: 'member_rooms', label: 'الغرف والمايكات', group: 'general', section: 'rooms', memberDefault: true },
  { key: 'member_gifts', label: 'إرسال الهدايا', group: 'general', section: 'gifts', memberDefault: true },
  { key: 'member_games', label: 'الألعاب والرهانات', group: 'general', section: 'games', memberDefault: true },
  { key: 'member_wallet', label: 'المحفظة والسحب', group: 'general', section: 'wallet', memberDefault: true },
  { key: 'member_profile', label: 'الملف الشخصي والصور', group: 'general', section: 'profile', memberDefault: true },
];

/** The 50 grantable permissions, tier by tier. */
export const GRANTABLE_PERMISSIONS: PermissionDef[] = [
  /* ------------------------------------------------------ موظفون رسميون (18) */
  { key: 'support_tickets', label: 'طلبات الدعم والشكاوى', group: 'official', section: 'support' },
  { key: 'manage_reports', label: 'الشكاوى والبلاغات', group: 'official', section: 'reports', parent: 'view_reports' },
  { key: 'view_users', label: 'عرض المستخدمين', group: 'official', section: 'users' },
  { key: 'manage_users', label: 'إدارة المستخدمين والحظر', group: 'official', section: 'users' },
  { key: 'manage_rooms', label: 'إدارة الغرف والمايكات', group: 'official', section: 'rooms' },
  { key: 'manage_mic_layout', label: 'تحرير ترتيب المايكات', group: 'official', section: 'rooms', parent: 'manage_rooms' },
  { key: 'manage_room_cup', label: 'كأس الغرف وجوائزها', group: 'official', section: 'room-cup', parent: 'manage_rooms' },
  { key: 'manage_music', label: 'الموسيقى المحفوظة', group: 'official', section: 'music' },
  { key: 'manage_events', label: 'الفعاليات والدخوليات', group: 'official', section: 'ads' },
  { key: 'manage_home', label: 'الرئيسية والبانرات', group: 'official', section: 'home', parent: 'system_settings' },
  { key: 'manage_backgrounds', label: 'خلفيات التطبيق', group: 'official', section: 'backgrounds', parent: 'system_settings' },
  { key: 'manage_cards', label: 'الفقاعات والإطارات', group: 'official', section: 'frames' },
  { key: 'manage_room_frames', label: 'إطارات الغرف', group: 'official', section: 'room-frames', parent: 'manage_cards' },
  { key: 'manage_admin_look', label: 'مظهر الإدارة', group: 'official', section: 'appearance', parent: 'manage_cards' },
  { key: 'view_reports', label: 'الإحصائيات ونظرة عامة', group: 'official', section: 'overview' },
  { key: 'manage_leaderboards', label: 'التصنيفات والترتيب', group: 'official', section: 'activity-leaderboards', parent: 'view_reports' },
  { key: 'manage_activity_recharge', label: 'نشاط الشحن', group: 'official', section: 'activity-recharge', parent: 'view_reports' },
  { key: 'manage_activity_consumption', label: 'نشاط الاستهلاك', group: 'official', section: 'activity-consumption', parent: 'view_reports' },

  /* --------------------------------------------------------- موظفو الوكالات (12) */
  { key: 'agent_panel', label: 'لوحة الوكيل', group: 'agency', section: 'agent', hint: 'لوحة الوكيل داخل التطبيق' },
  { key: 'manage_agents', label: 'وكلاء الشحن', group: 'agency', section: 'agents' },
  { key: 'manage_host_agents', label: 'وكلاء المضيفين', group: 'agency', section: 'agents', hint: 'إدارة وكالات المضيفين وأرصدتها' },
  { key: 'manage_agency_staff', label: 'موظفو الوكالات', group: 'agency', section: 'staff', parent: 'manage_ranks' },
  { key: 'view_recharge_orders', label: 'عرض طلبات الشحن', group: 'agency', section: 'orders' },
  { key: 'manage_recharge', label: 'باقات الشحن والأسعار', group: 'agency', section: 'packages' },
  { key: 'manage_host_earnings', label: 'أرباح المضيفين الموثّقين', group: 'agency', section: 'female-earnings', parent: 'manage_balances' },
  { key: 'manage_gift_codes', label: 'أكواد الهدايا', group: 'agency', section: 'gifts', parent: 'manage_gifts' },
  { key: 'manage_store', label: 'المتجر اليومي وإعلانات الغرف', group: 'agency', section: 'room-ads' },
  { key: 'manage_pricing', label: 'الأسعار ونسب الأرباح', group: 'agency', section: 'pricing', parent: 'manage_balances' },
  { key: 'manage_premium_ids', label: 'أرقام ID المميزة', group: 'agency', section: 'premium-ids', parent: 'manage_users' },
  { key: 'manage_sessions', label: 'جلسات المستخدمين', group: 'agency', section: 'sessions' },

  /* ------------------------------------------------------------------ أدمن (12) */
  { key: 'manage_balances', label: 'الأرصدة والمعاملات', group: 'admin', section: 'finance' },
  { key: 'manage_withdrawals', label: 'الأرباح والسحوبات', group: 'admin', section: 'financial', parent: 'manage_balances' },
  { key: 'manage_gifts', label: 'المتجر والهدايا', group: 'admin', section: 'gift-store' },
  { key: 'manage_gift_packages', label: 'باقات الهدايا', group: 'admin', section: 'gift-packages', parent: 'manage_gifts' },
  { key: 'manage_gift_announcements', label: 'إعلانات الهدايا', group: 'admin', section: 'gift-announcements', parent: 'manage_gifts' },
  { key: 'manage_lucky_gifts', label: 'هدايا الحظ', group: 'admin', section: 'lucky-gifts', parent: 'manage_gifts' },
  { key: 'manage_vip', label: 'المستويات و VIP', group: 'admin', section: 'levels-vip' },
  { key: 'manage_user_levels', label: 'مستويات المستخدمين', group: 'admin', section: 'level-grants', parent: 'manage_vip' },
  { key: 'manage_royal', label: 'النظام الملكي', group: 'admin', section: 'royal', parent: 'manage_vip' },
  { key: 'manage_love', label: 'ROYAL LOVE', group: 'admin', section: 'love', parent: 'manage_vip' },
  { key: 'manage_games', label: 'الألعاب والمحتوى', group: 'admin', section: 'games' },
  {
    key: 'manage_royal_dice',
    label: 'النرد الملكي (ROYAL DICE)',
    group: 'admin',
    section: 'games',
    hint: 'صور النرد وأوجهه وفيديو الرقم 6 ومؤثراته — يمنحه الأدمن العام فقط',
  },
  { key: 'manage_families', label: 'العائلات وألعاب الرهن', group: 'admin', section: 'families', parent: 'manage_games' },

  /* ------------------------------------------------------------- سوبر أدمن (8) */
  { key: 'manage_ranks', label: 'الرتب والمناصب', group: 'super', section: 'ranks' },
  { key: 'manage_permissions', label: 'الصلاحيات والوظائف', group: 'super', section: 'permissions', parent: 'manage_ranks' },
  { key: 'manage_boxes', label: 'البوكسات اليومية', group: 'super', section: 'boxes' },
  { key: 'system_settings', label: 'الإعدادات العامة والأمان', group: 'super', section: 'settings' },
  { key: 'send_push', label: 'إشعارات الهاتف', group: 'super', section: 'push', parent: 'system_settings' },
  { key: 'send_broadcast', label: 'إشعار عام لكل المستخدمين', group: 'super', section: 'broadcast', parent: 'system_settings' },
  { key: 'manage_security', label: 'الحماية الذكية AI', group: 'super', section: 'security' },
  { key: 'manage_calls', label: 'المكالمات والمحاولات المجانية', group: 'super', section: 'calls' },
];

/** Every permission shown in the admin panel, general tier first. */
export const PERMISSION_CATALOG: PermissionDef[] = [...MEMBER_PERMISSIONS, ...GRANTABLE_PERMISSIONS];

export const PERMISSION_LABELS: Record<string, string> = {
  '*': 'جميع الصلاحيات',
  ...Object.fromEntries(PERMISSION_CATALOG.map((item) => [item.key, item.label])),
};

export const GRANTABLE_KEYS: string[] = GRANTABLE_PERMISSIONS.map((item) => item.key);

export interface PermissionPreset {
  key: string;
  label: string;
  hint: string;
  group: PermissionGroupKey;
  permissions: string[];
}

/**
 * One-tap bundles: the account gets exactly what its job needs, nothing more.
 * `super_admin` is `*`, so the server only accepts it from a superadmin session.
 */
export const PERMISSION_PRESETS: PermissionPreset[] = [
  {
    key: 'official_staff',
    label: 'موظف رسمي',
    hint: 'الدعم • المستخدمون • الغرف • التقارير',
    group: 'official',
    permissions: [
      'support_tickets',
      'view_users',
      'manage_reports',
      'manage_rooms',
      'manage_music',
      'view_reports',
    ],
  },
  {
    key: 'agency_staff',
    label: 'موظف وكالة',
    hint: 'لوحة الوكيل • طلبات الشحن',
    group: 'agency',
    permissions: ['agent_panel', 'view_recharge_orders'],
  },
  {
    key: 'recharge_agent',
    label: 'وكيل شحن',
    hint: 'وكالة شحن • باقات • أرباح',
    group: 'agency',
    permissions: ['agent_panel', 'view_recharge_orders', 'manage_recharge', 'manage_agents'],
  },
  {
    key: 'host_agent',
    label: 'وكيل مضيفين',
    hint: 'وكالة مضيفين • أرباح المضيفين',
    group: 'agency',
    permissions: ['agent_panel', 'manage_host_agents', 'manage_host_earnings', 'view_users'],
  },
  {
    key: 'admin',
    label: 'أدمن',
    hint: 'المال • الهدايا • المستويات • الألعاب',
    group: 'admin',
    permissions: [
      'manage_balances',
      'manage_withdrawals',
      'manage_gifts',
      'manage_gift_packages',
      'manage_gift_announcements',
      'manage_lucky_gifts',
      'manage_vip',
      'manage_user_levels',
      'manage_royal',
      'manage_love',
      'manage_games',
      'manage_families',
      'view_reports',
      'manage_users',
    ],
  },
  {
    key: 'super_admin',
    label: 'سوبر أدمن',
    hint: 'كل الصلاحيات — للسوبر أدمن فقط',
    group: 'super',
    permissions: ['*'],
  },
];

export function presetByKey(key: string): PermissionPreset | undefined {
  return PERMISSION_PRESETS.find((item) => item.key === key);
}

/**
 * Admin API paths and the permissions that may open them. Longest prefix wins;
 * a path that is not listed stays reserved for the official administration.
 */
export const ADMIN_PATH_PERMISSIONS: { prefix: string; permissions: string[] }[] = [
  { prefix: '/api/admin/users', permissions: ['manage_users', 'view_users', 'manage_premium_ids', 'manage_balances'] },
  { prefix: '/api/admin/accounts', permissions: ['manage_users'] },
  { prefix: '/api/admin/staff', permissions: ['manage_ranks', 'manage_agency_staff'] },
  { prefix: '/api/admin/badges', permissions: ['manage_ranks', 'manage_permissions'] },
  { prefix: '/api/admin/premium-ids', permissions: ['manage_premium_ids', 'manage_users'] },
  { prefix: '/api/admin/permission-grants', permissions: ['manage_permissions', 'manage_ranks'] },
  { prefix: '/api/admin/permissions', permissions: ['manage_permissions', 'manage_ranks'] },
  { prefix: '/api/admin/profile-functions', permissions: ['manage_permissions', 'manage_ranks'] },
  { prefix: '/api/admin/ranks', permissions: ['manage_ranks'] },
  { prefix: '/api/admin/rewards', permissions: ['manage_boxes'] },
  { prefix: '/api/admin/support', permissions: ['support_tickets'] },
  { prefix: '/api/admin/room-cup', permissions: ['manage_room_cup', 'manage_rooms'] },
  { prefix: '/api/admin/room-frames', permissions: ['manage_room_frames', 'manage_cards'] },
  { prefix: '/api/admin/room-ads', permissions: ['manage_store'] },
  { prefix: '/api/admin/rooms', permissions: ['manage_rooms', 'manage_mic_layout', 'manage_room_cup'] },
  { prefix: '/api/admin/music', permissions: ['manage_music'] },
  { prefix: '/api/admin/agents', permissions: ['manage_agents', 'manage_host_agents'] },
  { prefix: '/api/admin/topup', permissions: ['manage_agents', 'manage_recharge'] },
  { prefix: '/api/admin/orders', permissions: ['view_recharge_orders'] },
  { prefix: '/api/admin/packages', permissions: ['manage_recharge'] },
  { prefix: '/api/admin/finance', permissions: ['manage_balances'] },
  { prefix: '/api/admin/financial', permissions: ['manage_withdrawals', 'manage_balances'] },
  { prefix: '/api/admin/withdrawals', permissions: ['manage_withdrawals', 'manage_balances'] },
  { prefix: '/api/admin/earnings', permissions: ['manage_balances', 'manage_host_earnings'] },
  { prefix: '/api/admin/diamonds', permissions: ['manage_balances'] },
  { prefix: '/api/admin/female-earnings', permissions: ['manage_host_earnings', 'manage_balances'] },
  { prefix: '/api/admin/pricing', permissions: ['manage_pricing', 'manage_balances'] },
  { prefix: '/api/admin/gift-codes', permissions: ['manage_gift_codes', 'manage_gifts'] },
  { prefix: '/api/admin/gift-transactions', permissions: ['manage_gifts'] },
  { prefix: '/api/admin/gift-packages', permissions: ['manage_gift_packages', 'manage_gifts'] },
  { prefix: '/api/admin/gift-announcements', permissions: ['manage_gift_announcements', 'manage_gifts'] },
  { prefix: '/api/admin/lucky-gifts', permissions: ['manage_lucky_gifts', 'manage_gifts'] },
  { prefix: '/api/admin/gifts', permissions: ['manage_gifts', 'manage_gift_codes'] },
  { prefix: '/api/admin/frames', permissions: ['manage_cards'] },
  { prefix: '/api/admin/cosmetics', permissions: ['manage_cards'] },
  { prefix: '/api/admin/look', permissions: ['manage_admin_look', 'manage_cards'] },
  { prefix: '/api/admin/backgrounds', permissions: ['manage_backgrounds', 'system_settings'] },
  { prefix: '/api/admin/home', permissions: ['manage_home', 'system_settings'] },
  { prefix: '/api/admin/ads', permissions: ['manage_events'] },
  { prefix: '/api/admin/banners', permissions: ['manage_events', 'manage_home'] },
  { prefix: '/api/admin/activities', permissions: ['view_reports', 'manage_activity_recharge', 'manage_activity_consumption', 'manage_leaderboards'] },
  { prefix: '/api/admin/overview', permissions: ['view_reports'] },
  { prefix: '/api/admin/reports', permissions: ['view_reports', 'manage_reports'] },
  { prefix: '/api/admin/sessions', permissions: ['manage_sessions'] },
  { prefix: '/api/admin/game', permissions: ['manage_games'] },
  { prefix: '/api/admin/ludo', permissions: ['manage_games'] },
  // «إدارة قسم الألعاب» — the hub board itself (cards, sections, reward overrides
  // and the two real entry fees). Longest prefix wins, so it never falls through
  // to the carrom entry above.
  { prefix: '/api/admin/games-hub', permissions: ['manage_games'] },
  // ROYAL DICE is its own grant on purpose: the general admin (`*`) owns it, and
  // no other administrator or staff member may touch the dice artwork, the video
  // or the celebration until the general admin hands them this exact key.
  { prefix: '/api/admin/royal-dice', permissions: ['manage_royal_dice'] },
  { prefix: '/api/admin/bet-games', permissions: ['manage_families', 'manage_games'] },
  { prefix: '/api/admin/families', permissions: ['manage_families', 'manage_games'] },
  { prefix: '/api/admin/ai-girls', permissions: ['manage_games'] },
  { prefix: '/api/admin/companions', permissions: ['manage_games'] },
  { prefix: '/api/admin/interactive', permissions: ['manage_games'] },
  { prefix: '/api/admin/level-grants', permissions: ['manage_user_levels', 'manage_vip'] },
  { prefix: '/api/admin/levels', permissions: ['manage_vip'] },
  { prefix: '/api/admin/progression', permissions: ['manage_user_levels', 'manage_vip'] },
  { prefix: '/api/admin/royal', permissions: ['manage_royal', 'manage_vip'] },
  { prefix: '/api/admin/love', permissions: ['manage_love', 'manage_vip'] },
  { prefix: '/api/admin/vip', permissions: ['manage_vip'] },
  { prefix: '/api/admin/ai-security', permissions: ['manage_security'] },
  { prefix: '/api/admin/security', permissions: ['manage_security'] },
  { prefix: '/api/admin/push', permissions: ['send_push', 'system_settings'] },
  { prefix: '/api/admin/notifications', permissions: ['send_broadcast', 'send_push', 'system_settings'] },
  { prefix: '/api/admin/settings', permissions: ['system_settings'] },
  { prefix: '/api/admin/theme', permissions: ['system_settings'] },
  { prefix: '/api/admin/chat-bubbles', permissions: ['manage_cards'] },
  { prefix: '/api/admin/calls', permissions: ['manage_calls'] },
  { prefix: '/api/admin/free-calls', permissions: ['manage_calls'] },
];
