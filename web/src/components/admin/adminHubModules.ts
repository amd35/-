/** Every card of the admin hub and the existing admin tab it opens. */
export interface AdminHubModule {
  tab: string;
  label: string;
  hint: string;
  icon: string;
}

export const ADMIN_HUB_MODULES: AdminHubModule[] = [
  { tab: 'overview', label: 'التقارير والإحصائيات', hint: 'أرقام التطبيق لحظة بلحظة', icon: 'chart' },
  { tab: 'users', label: 'إدارة المستخدمين', hint: 'حسابات، حظر وتعديل', icon: 'users' },
  { tab: 'rooms', label: 'إدارة الغرف الصوتية', hint: 'الغرف والمايكات', icon: 'mic' },
  { tab: 'ranks', label: 'الرتب والصلاحيات', hint: 'منح وسحب وسجل الإدارة', icon: 'star' },
  { tab: 'royal', label: 'النظام الملكي', hint: '50 مستوى وهويات ملكية', icon: 'star' },
  { tab: 'agents', label: 'وكلاء الشحن', hint: 'الوكلاء والعمولات', icon: 'card' },
  { tab: 'support', label: 'خدمة العملاء', hint: 'طلبات الدعم', icon: 'shield' },
  { tab: 'reports', label: 'الشكاوى والتبليغات', hint: 'بلاغات المستخدمين', icon: 'alert' },
  { tab: 'finance', label: 'المحفظة والماس', hint: 'الأرصدة والمعاملات', icon: 'coins' },
  { tab: 'financial', label: 'الأرباح والسحوبات', hint: 'التسويات والمدفوعات', icon: 'percent' },
  { tab: 'pricing', label: 'نسب أرباح الهدايا', hint: 'عمولات المضيف', icon: 'percent' },
  { tab: 'gift-store', label: 'الهدايا والمتاجر', hint: 'كتالوج الهدايا', icon: 'gift' },
  { tab: 'families', label: 'العائلات وألعاب الرهن', hint: 'الترتيب وإعدادات الرهان', icon: 'users' },
  { tab: 'activities', label: 'المسابقات والأنشطة', hint: 'صناديق الشحن والاستهلاك', icon: 'gift' },
  { tab: 'room-ads', label: 'المتجر اليومي', hint: 'إعلانات الغرفة', icon: 'package' },
  { tab: 'broadcast', label: 'إشعار عام', hint: 'رسالة لكل المستخدمين', icon: 'bell' },
  { tab: 'security', label: 'إعدادات وأمان التطبيق', hint: 'الإعدادات العامة', icon: 'lock' },
];
