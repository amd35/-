/**
 * The central administration panel: one screen with the general-admin banner and
 * a grid of every system in the app. Each card opens the tab that manages it, so
 * the whole administration is reachable in one tap on a phone.
 */
import { Icon } from '../../lib/ui';

export interface AdminHubModule {
  tab: string;
  label: string;
  hint: string;
  icon: string;
}

/** Every card maps to an existing admin tab — no screen is a dead end. */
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

export function AdminHub({ onNavigate }: { onNavigate: (tab: string) => void }) {
  return (
    <div className="admin-hub">
      <section className="admin-hub-hero">
        <span className="admin-hub-crown" aria-hidden="true">👑</span>
        <h2>لوحة التحكم الإدارية</h2>
        <p className="tiny">إدارة كاملة لجميع أنظمة يلا فون</p>
        <div className="admin-hub-role">
          <span className="admin-hub-role-icon">
            <Icon name="shield" size={18} />
          </span>
          <div className="admin-hub-role-main">
            <b>الادمن العام</b>
            <span className="tiny">تحكم شامل وكامل • مستوى عالي</span>
          </div>
          <span className="admin-hub-vip">VIP</span>
        </div>
        <div className="admin-hub-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate('ranks')}>
            <Icon name="plus" size={15} /> إضافة سوبر أدمن
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('ranks')}>
            <Icon name="clock" size={15} /> سجل الإدارة
          </button>
        </div>
      </section>

      <div className="admin-hub-grid">
        {ADMIN_HUB_MODULES.map((module) => (
          <button
            key={module.tab}
            type="button"
            className="admin-hub-card"
            onClick={() => onNavigate(module.tab)}
          >
            <span className="admin-hub-card-icon">
              <Icon name={module.icon} size={20} />
            </span>
            <b>{module.label}</b>
            <span className="tiny muted">{module.hint}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
