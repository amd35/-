/**
 * The organised map of the administration panel: eight systems, each holding the
 * existing admin tabs that manage it, plus the quick tools row. Nothing here owns
 * behaviour — every entry only names a tab that already exists in `Admin.tsx`, so
 * the hub is a navigation layer over the real screens.
 *
 * `permission` is one key of the shared catalog (`server/src/permissionCatalog.ts`).
 * The server returns the account's permissions already expanded, so a broad grant
 * (`manage_gifts`) still shows every gift screen.
 */
export interface AdminHubItem {
  tab: string;
  label: string;
  hint: string;
  icon: string;
  /** Permission key that shows this entry; omitted = every admin sees it. */
  permission?: string;
}

export interface AdminHubGroup {
  key: string;
  label: string;
  hint: string;
  icon: string;
  tone: 'violet' | 'gold' | 'rose' | 'aqua';
  items: AdminHubItem[];
}

export const ADMIN_HUB_GROUPS: AdminHubGroup[] = [
  {
    key: 'users',
    label: 'إدارة المستخدمين',
    hint: 'حسابات • حظر • صلاحيات • موظفون',
    icon: 'users',
    tone: 'violet',
    items: [
      { tab: 'users', label: 'المستخدمون والحسابات', hint: 'بحث • تعديل • حظر وفك حظر • تفعيل', icon: 'users', permission: 'manage_users' },
      { tab: 'ranks', label: 'المشرفون والموظفون', hint: 'الرتب • منح وسحب • سجل الإدارة', icon: 'star', permission: 'manage_ranks' },
      { tab: 'permissions', label: 'الوظائف والصلاحيات', hint: 'كل الصلاحيات • منح وسحب • سجل', icon: 'lock', permission: 'manage_permissions' },
      { tab: 'staff', label: 'إدارة الموظفين والمناصب', hint: '30 منصباً • 360 صلاحية • مهام وسجلات', icon: 'users', permission: 'manage_ranks' },
      { tab: 'badges', label: 'إدارة الأوسمة', hint: '1060 وساماً • منح وسحب • الندرة', icon: 'star', permission: 'manage_ranks' },
      { tab: 'premium-ids', label: 'أرقام ID المميزة', hint: 'أرقام قصيرة للحسابات', icon: 'card', permission: 'manage_premium_ids' },
      { tab: 'sessions', label: 'جلسات المستخدمين', hint: 'الأجهزة النشطة وإنهاء الجلسات', icon: 'shield', permission: 'manage_sessions' },
      { tab: 'support', label: 'الدعم الفني وخدمة العملاء', hint: 'طلبات ومحادثات الدعم', icon: 'shield', permission: 'support_tickets' },
    ],
  },
  {
    key: 'rooms',
    label: 'إدارة الغرف',
    hint: 'غرف • مايكات • مشرفون • خلفيات',
    icon: 'mic',
    tone: 'aqua',
    items: [
      { tab: 'rooms', label: 'الغرف والمايكات', hint: 'إنشاء • تعديل • مقاعد ومشرفون', icon: 'mic', permission: 'manage_rooms' },
      { tab: 'room-upgrades', label: 'متجر ترقيات الغرف', hint: 'ترقيات ومميزات الغرفة', icon: 'package', permission: 'manage_rooms' },
      { tab: 'room-cup', label: 'كأس الغرف والأرباح', hint: 'الكؤوس وجوائز الغرف', icon: 'star', permission: 'manage_room_cup' },
      { tab: 'music', label: 'الموسيقى المحفوظة', hint: 'مكتبات الموسيقى في الغرف', icon: 'music', permission: 'manage_music' },
    ],
  },
  {
    key: 'economy',
    label: 'المتجر والاقتصاد',
    hint: 'ماس • ذهب • شحن • وكلاء',
    icon: 'wallet',
    tone: 'gold',
    items: [
      { tab: 'orders', label: 'طلبات الشحن', hint: 'مراجعة وموافقة الطلبات', icon: 'card', permission: 'view_recharge_orders' },
      { tab: 'packages', label: 'باقات الشحن والأسعار', hint: 'باقات الماس والذهب', icon: 'package', permission: 'manage_recharge' },
      { tab: 'agents', label: 'وكلاء الشحن والمضيفين', hint: 'الوكلاء والعمولات والأرصدة', icon: 'users', permission: 'manage_agents' },
      { tab: 'topup', label: 'ICE TOPUP ❄️', hint: 'أسعار الجواهر • الحدود • مراقبة الطلبات', icon: 'sparkle', permission: 'manage_agents' },
      { tab: 'finance', label: 'المحفظة والماس', hint: 'الأرصدة والمعاملات', icon: 'wallet', permission: 'manage_balances' },
      { tab: 'financial', label: 'الأرباح والسحوبات', hint: 'التسويات والمدفوعات', icon: 'percent', permission: 'manage_withdrawals' },
      { tab: 'female-earnings', label: 'أرباح الإناث الموثّقات', hint: 'توثيق • مكافآت • سحوبات', icon: 'wallet', permission: 'manage_host_earnings' },
      { tab: 'pricing', label: 'الأسعار ونسب الأرباح', hint: 'أسعار المكالمات والعمولات', icon: 'phone', permission: 'manage_pricing' },
      { tab: 'room-ads', label: 'المتجر اليومي', hint: 'إعلانات الغرفة والمنتجات', icon: 'shoppingBag', permission: 'manage_store' },
    ],
  },
  {
    key: 'gifts',
    label: 'الهدايا والمميزات',
    hint: 'هدايا • إطارات • فقاعات • دخوليات',
    icon: 'gift',
    tone: 'rose',
    items: [
      { tab: 'gift-packages', label: 'باقات الهدايا', hint: 'حزم الهدايا وأسعارها', icon: 'package', permission: 'manage_gift_packages' },
      { tab: 'gift-announcements', label: 'إعلانات الهدايا', hint: 'شريط إعلانات الهدايا', icon: 'sparkle', permission: 'manage_gift_announcements' },
      { tab: 'lucky-gifts', label: 'هدايا الحظ', hint: 'السعر وسلّم الجوائز', icon: 'gift', permission: 'manage_lucky_gifts' },
      { tab: 'gifts', label: 'أكواد الهدايا', hint: 'إنشاء ومتابعة الأكواد', icon: 'card', permission: 'manage_gift_codes' },
      { tab: 'room-frames', label: 'إطارات الغرف', hint: 'إطارات تُمنح داخل الغرف', icon: 'frame', permission: 'manage_room_frames' },
      { tab: 'appearance', label: 'مظهر الإدارة', hint: 'هوية الحسابات الإدارية', icon: 'sparkle', permission: 'manage_admin_look' },
    ],
  },
  {
    key: 'games',
    label: 'الألعاب والمحتوى',
    hint: 'لودو • كيرم • عائلات • محتوى',
    icon: 'game',
    tone: 'violet',
    items: [
      {
        tab: 'games-hub',
        label: 'قسم الألعاب',
        hint: 'بطاقات • مهام وإنجازات • رسوم • غرف • نرد',
        icon: 'game',
        permission: 'manage_games',
      },
      { tab: 'game', label: 'لعبة كيرم', hint: 'إعدادات اللعبة والجوائز', icon: 'game', permission: 'manage_games' },
      { tab: 'ludo', label: 'لعبة لودو', hint: 'اللوحات والقطع والمتجر', icon: 'layers', permission: 'manage_games' },
      {
        tab: 'royal-dice',
        label: 'ROYAL DICE CONTROL',
        hint: 'نرد ملكي • أوجه وصور • فيديو ٦ • مؤثرات',
        icon: 'game',
        permission: 'manage_royal_dice',
      },
      { tab: 'families', label: 'العائلات وألعاب الرهن', hint: 'الترتيب وإعدادات الرهان', icon: 'users', permission: 'manage_families' },
      { tab: 'ai-girls', label: 'شخصيات الذكاء الاصطناعي', hint: 'الشخصيات والمكالمات الذكية', icon: 'video', permission: 'manage_games' },
    ],
  },
  {
    key: 'vip',
    label: 'نظام المستويات و VIP',
    hint: 'مستويات • أوسمة • جوائز • LOVE',
    icon: 'crown',
    tone: 'gold',
    items: [
      { tab: 'levels-vip', label: 'المستويات و VIP', hint: 'باقات العضوية والمزايا', icon: 'star', permission: 'manage_vip' },
      { tab: 'level-grants', label: 'مستويات المستخدمين', hint: 'منح المستويات والمكافآت', icon: 'userCheck', permission: 'manage_user_levels' },
      { tab: 'royal', label: 'النظام الملكي', hint: '50 مستوى وهويات ملكية', icon: 'crown', permission: 'manage_royal' },
      { tab: 'love', label: 'ROYAL LOVE', hint: 'العلاقات والقلوب', icon: 'heart', permission: 'manage_love' },
    ],
  },
  {
    key: 'reports',
    label: 'التقارير والإحصائيات',
    hint: 'أرقام • أنشطة • بلاغات',
    icon: 'chart',
    tone: 'aqua',
    items: [
      { tab: 'overview', label: 'نظرة عامة', hint: 'أرقام التطبيق لحظة بلحظة', icon: 'chart', permission: 'view_reports' },
      { tab: 'activity-recharge', label: 'إدارة نشاط الشحن', hint: 'صناديق الشحن وترتيب المشحنين', icon: 'card', permission: 'manage_activity_recharge' },
      { tab: 'activity-consumption', label: 'إدارة نشاط الاستهلاك', hint: 'صناديق الدعم وترتيب المستهلكين', icon: 'gift', permission: 'manage_activity_consumption' },
      { tab: 'activity-leaderboards', label: 'إدارة التصنيفات والترتيب', hint: 'الداعمون والغرف وقواعد الترتيب', icon: 'chart', permission: 'manage_leaderboards' },
      { tab: 'reports', label: 'الشكاوى والبلاغات', hint: 'بلاغات المستخدمين', icon: 'alert', permission: 'manage_reports' },
    ],
  },
  {
    key: 'settings',
    label: 'إعدادات التطبيق',
    hint: 'عام • إشعارات • أمان • اتصال',
    icon: 'settings',
    tone: 'rose',
    items: [
      { tab: 'security', label: 'الإعدادات العامة والأمان', hint: 'اسم التطبيق والأمان', icon: 'lock', permission: 'system_settings' },
      { tab: 'push', label: 'إشعارات الهاتف', hint: 'حملات Firebase', icon: 'bell', permission: 'send_push' },
      { tab: 'broadcast', label: 'إشعار عام', hint: 'رسالة لكل المستخدمين', icon: 'send', permission: 'send_broadcast' },
      { tab: 'ai-security', label: 'الحماية الذكية AI', hint: 'الكلمات والاعتراضات', icon: 'shield', permission: 'manage_security' },
      { tab: 'calls', label: 'المكالمات والصوت والفيديو', hint: 'إعدادات الاتصال', icon: 'phone', permission: 'manage_calls' },
      { tab: 'free', label: 'المحاولات المجانية', hint: 'الحد اليومي للمكالمات', icon: 'phoneIn', permission: 'manage_calls' },
    ],
  },
];

/** The always-visible shortcuts row (also listed in the sidebar). */
export const ADMIN_QUICK_TOOLS: AdminHubItem[] = [
  { tab: 'home', label: 'الرئيسية والبانرات', hint: 'بانرات الرئيسية وأقسامها', icon: 'image', permission: 'manage_home' },
  { tab: 'ads', label: 'الدخوليات والفيديوهات', hint: 'إعلانات بصورة أو فيديو', icon: 'play', permission: 'manage_events' },
  { tab: 'frames', label: 'الفقاعات والإطارات', hint: 'المظاهر والدخوليات', icon: 'sparkle', permission: 'manage_cards' },
  { tab: 'chat-bubbles', label: 'فقاعات الدردشة', hint: 'ألوان فقاعات دردشة الغرف', icon: 'sparkle', permission: 'manage_cards' },
  { tab: 'backgrounds', label: 'البطاقات والخلفيات', hint: 'خلفيات التطبيق', icon: 'image', permission: 'manage_backgrounds' },
  { tab: 'gift-store', label: 'المتجر والأسعار', hint: 'كتالوج الهدايا وأسعارها', icon: 'gift', permission: 'manage_gifts' },
];

/** `quick` for a shortcut, the group key for a section, `undefined` when unknown. */
export function groupKeyOf(tab: string): string | undefined {
  if (ADMIN_QUICK_TOOLS.some((item) => item.tab === tab)) return 'quick';
  return ADMIN_HUB_GROUPS.find((group) => group.items.some((item) => item.tab === tab))?.key;
}
