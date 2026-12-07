/**
 * The central administration panel: one organised screen with the general-admin
 * banner, a quick search, the shortcuts row and the eight systems of the app.
 * Every card opens a tab that already exists in `Admin.tsx` — this screen is
 * navigation only, it never holds a rule or a price.
 */
import { useState } from 'react';
import { Icon } from '../../lib/ui';
import { ADMIN_HUB_GROUPS, ADMIN_QUICK_TOOLS, type AdminHubItem } from './adminHubModules';

interface Props {
  onNavigate: (tab: string) => void;
  onHome: () => void;
  onExit: () => void;
  exitLabel: string;
  /** `null` = full access (admin token or users.is_admin); otherwise the granted keys. */
  permissions: string[] | null;
  expandedGroup: string | null;
  onToggleGroup: (key: string | null) => void;
}

export function AdminHub({ onNavigate, onHome, onExit, exitLabel, permissions, expandedGroup, onToggleGroup }: Props) {
  const [query, setQuery] = useState('');

  const canSee = (item: AdminHubItem) =>
    !permissions || permissions.includes('*') || !item.permission || permissions.includes(item.permission);

  const groups = ADMIN_HUB_GROUPS.map((group) => ({ ...group, items: group.items.filter(canSee) })).filter(
    (group) => group.items.length > 0
  );
  const quickTools = ADMIN_QUICK_TOOLS.filter(canSee);

  const term = query.trim();
  const results = term
    ? [
        ...groups.flatMap((group) => group.items.map((item) => ({ ...item, group: group.label }))),
        ...quickTools.map((item) => ({ ...item, group: 'أدوات سريعة' })),
      ].filter((item) => `${item.label} ${item.hint} ${item.group}`.includes(term))
    : [];

  return (
    <div className="admin-hub">
      <section className="admin-hub-hero">
        <span className="admin-hub-crown" aria-hidden="true">
          👑
        </span>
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

      <div className="admin-hub-search">
        <Icon name="search" size={16} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="ابحث عن قسم أو وظيفة…"
          aria-label="بحث سريع في أقسام لوحة التحكم"
        />
        {query ? (
          <button type="button" onClick={() => setQuery('')} aria-label="مسح البحث">
            <Icon name="x" size={14} />
          </button>
        ) : null}
      </div>

      {term ? (
        <div className="admin-hub-results">
          {results.length ? (
            results.map((item) => (
              <button
                key={`${item.group}-${item.tab}`}
                type="button"
                className="admin-hub-item"
                onClick={() => onNavigate(item.tab)}
              >
                <span className="admin-hub-item-icon">
                  <Icon name={item.icon} size={16} />
                </span>
                <span className="admin-hub-item-main">
                  <b>{item.label}</b>
                  <span className="tiny muted">
                    {item.group} • {item.hint}
                  </span>
                </span>
                <Icon name="arrowLeft" size={14} />
              </button>
            ))
          ) : (
            <div className="admin-hub-empty tiny">لا يوجد قسم بهذا الاسم</div>
          )}
        </div>
      ) : (
        <>
          <div className="admin-hub-section-title">
            <Icon name="layers" size={14} /> أقسام الإدارة
          </div>
          <div className="admin-hub-grid">
            {groups.map((group) => {
              const open = expandedGroup === group.key;
              return (
                <div key={group.key} className={`admin-hub-group tone-${group.tone} ${open ? 'is-open' : ''}`}>
                  <button
                    type="button"
                    className="admin-hub-group-head"
                    aria-expanded={open}
                    onClick={() => onToggleGroup(open ? null : group.key)}
                  >
                    <span className="admin-hub-group-icon">
                      <Icon name={group.icon} size={20} />
                    </span>
                    <span className="admin-hub-group-main">
                      <b>{group.label}</b>
                      <span className="tiny muted">{group.hint}</span>
                    </span>
                    <span className="admin-hub-count">{group.items.length}</span>
                    <Icon name={open ? 'x' : 'arrowLeft'} size={13} />
                  </button>
                  {open ? (
                    <div className="admin-hub-items">
                      {group.items.map((item) => (
                        <button
                          key={item.tab}
                          type="button"
                          className="admin-hub-item"
                          onClick={() => onNavigate(item.tab)}
                        >
                          <span className="admin-hub-item-icon">
                            <Icon name={item.icon} size={16} />
                          </span>
                          <span className="admin-hub-item-main">
                            <b>{item.label}</b>
                            <span className="tiny muted">{item.hint}</span>
                          </span>
                          <Icon name="arrowLeft" size={14} />
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="admin-hub-section-title">
            <Icon name="sparkle" size={14} /> أدوات سريعة
          </div>
          <div className="admin-hub-quick">
            {quickTools.map((item) => (
              <button key={item.tab} type="button" className="admin-hub-quick-btn" onClick={() => onNavigate(item.tab)}>
                <span className="admin-hub-quick-icon">
                  <Icon name={item.icon} size={17} />
                </span>
                <span className="admin-hub-quick-main">
                  <b>{item.label}</b>
                  <span className="tiny muted">{item.hint}</span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="admin-hub-footer">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onExit}>
          <Icon name="logout" size={15} /> {exitLabel}
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={onHome}>
          <Icon name="home" size={15} /> العودة للرئيسية
        </button>
      </div>
    </div>
  );
}
