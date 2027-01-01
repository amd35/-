import { assetUrl } from '../../lib/api';
import { bubbleKeyFor, useChatBubbles } from '../../lib/chatBubbles';
import { joinLineFresh, useJoinLineClock } from '../../lib/roomChat';
import type { RoomMessageData } from './types';

/**
 * «رسائل الغرفة على المسرح» — the last few room messages, shown the moment they
 * arrive. Until now a message only lived inside «دردشة الغرفة», so a member who
 * typed in the dock saw nothing happen; this strip makes the room talk visible.
 * Tapping a line opens the full chat panel.
 *
 * A «دخل الغرفة» line leaves by itself after a minute and wears the sender's
 * picture plus their «مالك» title when the room's owner walked in.
 */
export function RoomLiveChat({
  messages,
  ownerId,
  onOpen,
}: {
  messages: RoomMessageData[];
  /** The room owner's account id — their entry line carries the «مالك» title. */
  ownerId?: string | null;
  onOpen: () => void;
}) {
  const now = useJoinLineClock();
  const { vipMinLevel } = useChatBubbles();
  const latest = messages
    .filter((message) => message.type !== 'join' || joinLineFresh(message.createdAt, now))
    .slice(-4);
  if (!latest.length) return null;
  return (
    <div className="room-live-chat" role="log" aria-live="polite">
      {latest.map((message) => {
        const join = message.type === 'join';
        return (
          <button
            key={message.id}
            type="button"
            className={`room-live-line cb-${bubbleKeyFor(message, vipMinLevel)}${
              message.isAnnouncement ? ' is-announcement' : ''
            }${join ? ' is-join' : ''}`}
            onClick={onOpen}
          >
            {join ? (
              <>
                <span className="rl-avatar">
                  {message.avatarUrl ? (
                    <img src={assetUrl(message.avatarUrl)} alt="" loading="lazy" decoding="async" />
                  ) : null}
                </span>
                <span className="rl-body">
                  <span className="rl-top">
                    <b>{message.displayName}</b>
                    {ownerId && message.userId === ownerId ? (
                      <em className="rl-owner">مالك</em>
                    ) : null}
                  </span>
                  <span className="rl-text">{message.body}</span>
                </span>
              </>
            ) : (
              <>
                <b>{message.displayName}</b>
                <span>{message.body}</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
