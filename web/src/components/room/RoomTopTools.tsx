import type { ReactNode } from 'react';
import { Icon } from '../../lib/ui';

/**
 * «خصائص الغرفة في الأعلى» — every tool of the room (the whole old «المزيد»
 * list) sits in one icon strip under the top bar, and the same list opens as a
 * full sheet from the ⋯ button. Nothing covers the seats or the room info.
 */
export interface RoomTool {
  key: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  /** Only the owner / room management sees it. */
  manageOnly?: boolean;
  badge?: string;
}

export function RoomTopTools({ tools }: { tools: RoomTool[] }) {
  return (
    <nav className="room-tools" aria-label="خصائص الغرفة">
      {tools.map((tool) => (
        <button key={tool.key} type="button" className="room-tool" onClick={tool.onClick}>
          <span className="room-tool-icon">{tool.icon}</span>
          <span className="room-tool-label">{tool.label}</span>
          {tool.badge ? <span className="room-tool-badge">{tool.badge}</span> : null}
        </button>
      ))}
    </nav>
  );
}

export function RoomToolsSheet({
  open,
  tools,
  onClose,
}: {
  open: boolean;
  tools: RoomTool[];
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <>
      <button type="button" className="room-tools-backdrop" onClick={onClose} aria-label="إغلاق" />
      <div className="room-tools-sheet" role="dialog" aria-label="كل خصائص الغرفة">
        <header className="room-tools-head">
          <span>
            <Icon name="sparkle" size={16} /> خصائص الغرفة
          </span>
          <button type="button" onClick={onClose} aria-label="إغلاق">
            <Icon name="x" size={15} />
          </button>
        </header>
        <div className="room-tools-grid">
          {tools.map((tool) => (
            <button
              key={tool.key}
              type="button"
              className="room-tools-cell"
              onClick={() => {
                onClose();
                tool.onClick();
              }}
            >
              <span className="room-tools-cell-icon">{tool.icon}</span>
              <span>{tool.label}</span>
              {tool.badge ? <em className="room-more-new">{tool.badge}</em> : null}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
