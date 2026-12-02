import type { RoomMessageData } from './types';

/**
 * «رسائل الغرفة على المسرح» — the last few room messages, shown the moment they
 * arrive. Until now a message only lived inside «دردشة الغرفة», so a member who
 * typed in the dock saw nothing happen; this strip makes the room talk visible.
 * Tapping a line opens the full chat panel.
 */
export function RoomLiveChat({
  messages,
  onOpen,
}: {
  messages: RoomMessageData[];
  onOpen: () => void;
}) {
  const latest = messages.slice(-4);
  if (!latest.length) return null;
  return (
    <div className="room-live-chat" role="log" aria-live="polite">
      {latest.map((message) => (
        <button
          key={message.id}
          type="button"
          className={`room-live-line${message.isAnnouncement ? ' is-announcement' : ''}${
            message.type === 'join' ? ' is-join' : ''
          }`}
          onClick={onOpen}
        >
          <b>{message.displayName}</b>
          <span>{message.body}</span>
        </button>
      ))}
    </div>
  );
}