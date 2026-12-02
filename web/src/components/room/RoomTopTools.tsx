import type { ReactNode } from 'react';
import { Icon } from '../../lib/ui';

/**
 * «خصائص الغرفة» — every tool of the room opens as one full sheet from the ⋯
 * button, so the top bar keeps only the room info and the dock stays clean.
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
