import { Avatar, Icon } from '../../lib/ui';
import type { RoomPerson } from './types';

/**
 * «شريط الأعضاء الخمسة» — the first five people who walked into the room, in
 * real entry order, plus the eye button that opens everyone else. It is its own
 * strip above the stage: it never sits over the mic seats.
 */
export function RoomPeopleStrip({
  people,
  total,
  onOpenEye,
  onOpenUser,
}: {
  people: RoomPerson[];
  total: number;
  onOpenEye: () => void;
  onOpenUser: (userId: string) => void;
}) {
  return (
    <nav className="room-people" aria-label="أعضاء الغرفة">
      <div className="room-people-row">
        {people.map((person) => (
          <button
            key={person.id}
            type="button"
            className={`rp-person${person.muted ? ' is-muted' : ''}`}
            onClick={() => onOpenUser(person.id)}
            aria-label={`${person.displayName}${person.muted ? ' — مكتوم' : ''}`}
          >
            <span className="rp-avatar">
              <Avatar user={{ ...person, online: person.online }} size={28} />
              {person.muted ? (
                <span className="rp-mute-badge" title="مكتوم" aria-hidden="true">
                  🚫
                </span>
              ) : null}
            </span>
            <span className="rp-name">{person.displayName}</span>
          </button>
        ))}
        {!people.length ? <span className="rp-empty">لا يوجد أحد بعد</span> : null}
      </div>

      <button
        type="button"
        className="rp-eye"
        onClick={onOpenEye}
        aria-label={`قائمة العين — ${total} في الغرفة`}
      >
        <Icon name="eye" size={13} />
        <b>{total}</b>
        <span>العين</span>
      </button>
    </nav>
  );
}
