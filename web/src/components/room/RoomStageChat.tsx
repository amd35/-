import { useEffect, useRef } from 'react';
import { joinLineFresh, useJoinLineClock } from '../../lib/roomChat';
import { Icon } from '../../lib/ui';
import { RoomChatBubble } from './RoomChatBubble';
import type { RoomMessageData } from './types';

/**
 * «دردشة الغرفة على المسرح» — the room's real chat, drawn inside the room itself
 * (not in a popup). Every line is the same luxury glass bubble the panel draws:
 * the member's picture, their name above the text, their rank/crown badges and
 * their own coloured, glowing frame. The messages are the room thread the API
 * pushes over the socket, so a new line appears the moment it is sent.
 *
 * The writing box stays in the dock (`RoomBottomBar`) below this block, so the
 * mics and the members are never covered. The block is in flow, never fixed.
 */
export function RoomStageChat({
  messages,
  meId,
  canModerate,
  onDelete,
  onOpenUser,
  onOpenFull,
}: {
  messages: RoomMessageData[];
  meId: string | null;
  canModerate: boolean;
  onDelete: (messageId: string) => void;
  onOpenUser?: (userId: string) => void;
  /** Opens the full panel (clear chat, admin announcement, history). */
  onOpenFull: () => void;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  // «دخل الغرفة» lines fade out by themselves one minute after the entry.
  const now = useJoinLineClock();
  const shown = messages.filter(
    (message) => message.type !== 'join' || joinLineFresh(message.createdAt, now)
  );
  // The stage keeps the newest lines only; the full history stays in the panel.
  const latest = shown.slice(-40);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [shown.length]);

  return (
    <section className="room-chat-stage" aria-label="دردشة الغرفة">
      <div className="rcs-head">
        <span className="rcs-title">
          <Icon name="chat" size={12} /> دردشة الغرفة
        </span>
        <button type="button" className="rcs-all" onClick={onOpenFull}>
          الكل
        </button>
      </div>
      <div className="rcs-list" ref={listRef} role="log" aria-live="polite">
        {latest.length === 0 ? (
          <p className="rcs-empty">لا توجد رسائل بعد — اكتب أول رسالة من صندوق الرسائل بالأسفل.</p>
        ) : null}
        {latest.map((message) => {
          // «دخل الغرفة»: a royal arrival line, not a message bubble.
          if (message.type === 'join') {
            return (
              <div key={message.id} className="room-join-line">
                <Icon name="sparkle" size={11} />
                {onOpenUser ? (
                  <button
                    type="button"
                    className="room-join-name"
                    onClick={() => onOpenUser(message.userId)}
                  >
                    {message.displayName}
                  </button>
                ) : (
                  <span className="room-join-name">{message.displayName}</span>
                )}
                <span className="room-join-text">دخل الغرفة</span>
                <Icon name="sparkle" size={11} />
              </div>
            );
          }
          return (
            <RoomChatBubble
              key={message.id}
              message={message}
              mine={message.userId === meId}
              canModerate={canModerate}
              onDelete={onDelete}
              onOpenUser={onOpenUser}
            />
          );
        })}
      </div>
    </section>
  );
}
