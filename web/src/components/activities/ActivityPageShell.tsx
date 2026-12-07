import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../AppShell';
import { Icon } from '../../lib/ui';
import '../../activities-rank.css';
import type { ActivitySectionInfo, ActivitySectionKey } from './types';

const TABS: Array<{ key: ActivitySectionKey; label: string; icon: string; to: string }> = [
  { key: 'recharge', label: 'نشاط الشحن', icon: 'card', to: '/activities/recharge' },
  { key: 'consumption', label: 'نشاط الاستهلاك', icon: 'gift', to: '/activities/consumption' },
  { key: 'leaderboards', label: 'التصنيفات والترتيب', icon: 'chart', to: '/activities/leaderboards' },
];

/**
 * The frame shared by the three activity screens: one tab per section, and each tab
 * opens its own route and its own page — never one page for all three.
 */
export function ActivityPageShell({ current, children }: { current: ActivitySectionKey; children: ReactNode }) {
  const navigate = useNavigate();
  return (
    <AppShell
      title="النشاطات"
      active="profile"
      right={
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="رجوع">
          <Icon name="arrowRight" size={19} />
        </button>
      }
    >
      <div className="page page-tight activities-page">
        <div className="act-tabs act-tabs-3" role="tablist">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={current === tab.key}
              className={`act-tab ${current === tab.key ? 'active' : ''}`}
              onClick={() => navigate(tab.to)}
            >
              <Icon name={tab.icon} size={14} />
              {tab.label}
            </button>
          ))}
        </div>
        {children}
      </div>
    </AppShell>
  );
}

/** Shown when the admin switched the section off or its window has not opened/ended. */
export function SectionWindowNotice({ section }: { section: ActivitySectionInfo }) {
  if (section.active) return null;
  const message = !section.enabled
    ? 'هذا القسم متوقف حالياً من الإدارة.'
    : section.startsAt && new Date(section.startsAt).getTime() > Date.now()
      ? `يبدأ هذا النشاط في ${new Date(section.startsAt).toLocaleString('ar-IQ')}.`
      : `انتهت مدة هذا النشاط في ${new Date(section.endsAt || '').toLocaleString('ar-IQ')}.`;
  return (
    <div className="card" style={{ textAlign: 'center' }}>
      <b style={{ fontSize: 14 }}>⏳ {message}</b>
      <p className="tiny muted" style={{ marginTop: 6 }}>
        النتائج المعروضة هي بيانات حقيقية من السجل، لكن النشاط غير مفعّل الآن.
      </p>
    </div>
  );
}
