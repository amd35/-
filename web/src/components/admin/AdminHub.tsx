/**
 * The central administration panel: one screen with the general-admin banner and
 * a grid of every system in the app. Each card opens the tab that manages it, so
 * the whole administration is reachable in one tap on a phone.
 */
import { Icon } from '../../lib/ui';
import { ADMIN_HUB_MODULES } from './adminHubModules';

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
