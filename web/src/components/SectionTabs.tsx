import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../lib/ui';

export interface SectionTab {
  key: string;
  label: string;
}

/**
 * شريط الأقسام الفرعية الموحّد. كل قسم في التطبيق (المستخدمون · الغرف · المكالمات ·
 * الدردشة) يستخدم نفس الشكل، فالتنقل يبدو متشابهاً في كل مكان.
 */
export function SectionTabs({
  tabs,
  value,
  onChange,
}: {
  tabs: SectionTab[];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="tabs sec-tabs" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          aria-selected={value === tab.key}
          className={`tab ${value === tab.key ? 'active' : ''}`}
          onClick={() => onChange(tab.key)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** حقل بحث داخلي لأي قسم يحتاج البحث. */
export function SectionSearch({
  value,
  onChange,
  placeholder,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  return (
    <div className="search sec-search">
      <Icon name="search" size={17} />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
      />
      {value ? (
        <button type="button" className="icon-btn plain" onClick={() => onChange('')} aria-label="مسح">
          <Icon name="x" size={16} />
        </button>
      ) : null}
    </div>
  );
}

export interface SectionShortcutItem {
  label: string;
  hint?: string;
  icon: string;
  path: string;
}

/** اختصارات أفقية تربط القسم بأقسام أخرى قريبة منه (بلا تكرار للمحتوى). */
export function SectionShortcuts({ items }: { items: SectionShortcutItem[] }) {
  const navigate = useNavigate();
  return (
    <div className="sec-shortcuts">
      {items.map((item) => (
        <button
          key={item.path + item.label}
          type="button"
          className="sec-shortcut"
          onClick={() => navigate(item.path)}
        >
          <span className="sec-shortcut-icon">
            <Icon name={item.icon} size={16} />
          </span>
          <span className="sec-shortcut-txt">
            <b>{item.label}</b>
            {item.hint ? <em>{item.hint}</em> : null}
          </span>
        </button>
      ))}
    </div>
  );
}

/** عنوان قسم فرعي داخل الصفحة. */
export function SectionHeading({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children?: ReactNode;
}) {
  return (
    <div className="sec-heading">
      <b>{title}</b>
      {typeof count === 'number' ? <span className="pill pill-pink sec-count">{count}</span> : null}
      <span className="spacer" />
      {children}
    </div>
  );
}
