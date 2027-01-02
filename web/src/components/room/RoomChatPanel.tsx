import { useEffect, useRef, useState } from 'react';
import { joinLineFresh, useJoinLineClock } from '../../lib/roomChat';
import { Icon, Sheet } from '../../lib/ui';
import { RoomChatBubble } from './RoomChatBubble';
import type { RoomMessageData } from './types';

/** The room's live text chat: avatars, ranks, admin badges and message moderation. */
export function RoomChatPanel({
  open,
  onClose,
  messages,
  meId,
  canModerate,
  canClear,
  sending,
  canAnnounce,
  onSend,
  onDelete,
  onClear,
  onOpenUser,
}: {
  open: boolean;
  onClose: () => void;
  messages: RoomMessageData[];
  meId: string | null;
  canModerate: boolean;
  /** Owner or vice-owner: may wipe the whole room chat. */
  canClear: boolean;
  sending: boolean;
  canAnnounce: boolean;
  onSend: (body: string, announcement: boolean) => Promise<boolean>;
  onDelete: (messageId: string) => void;
  onClear: () => void;
  /** Tapping a sender's picture opens that member's profile card. */
  onOpenUser?: (userId: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const [announce, setAnnounce] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  // «دخل الغرفة» lines fade out by themselves one minute after the entry.
  const now = useJoinLineClock();
  const shown = messages.filter(
    (message) => message.type !== 'join' || joinLineFresh(message.createdAt, now)
  );

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [shown.length, open]);

  const send = async () => {
    const body = draft.trim();
    if (!body) return;
    const ok = await onSend(body, announce);
    if (ok) {
      setDraft('');
      setAnnounce(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="دردشة الغرفة">
      <div className="room-chat-panel">
        {canClear && messages.length > 0 ? (
          <div className="room-chat-tools">
            {confirmClear ? (
              <>
                <button
                  type="button"
                  className="room-chat-clear is-confirm"
                  onClick={() => {
                    setConfirmClear(false);
                    onClear();
                  }}
                >
                  تأكيد المسح
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmClear(false)}>
                  إلغاء
                </button>
              </>
            ) : (
              <button type="button" className="room-chat-clear" onClick={() => setConfirmClear(true)}>
                <Icon name="trash" size={12} /> مسح الرسائل
              </button>
            )}
          </div>
        ) : null}
        <div className="room-chat-list" ref={listRef}>
          {shown.length === 0 ? <p className="tiny muted center">لا توجد رسائل بعد</p> : null}
          {shown.map((message) => {
            // «دخل الغرفة»: a royal arrival line, not a normal message bubble.
            if (message.type === 'join') {
              const joinName = onOpenUser ? (
                <button
                  type="button"
                  className="room-join-name"
                  onClick={() => onOpenUser(message.userId)}
                >
                  {message.displayName}
                </button>
              ) : (
                <span className="room-join-name">{message.displayName}</span>
              );
              return (
                <div key={message.id} className="room-join-line">
                  <Icon name="sparkle" size={11} />
                  {joinName}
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
        <div className="room-chat-compose">
          <input
            className="room-input"
            value={draft}
            maxLength={500}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void send();
            }}
            placeholder="اكتب رسالتك هنا…"
          />
          {canAnnounce ? (
            <button
              type="button"
              className={`icon-btn plain room-announce-btn${announce ? ' on' : ''}`}
              onClick={() => setAnnounce((value) => !value)}
              aria-label="إعلان إداري"
              title="إرسال كإعلان إداري"
            >
              <Icon name="bell" size={17} />
            </button>
          ) : null}
          <button
            type="button"
            className="icon-btn plain"
            onClick={() => void send()}
            disabled={!draft.trim() || sending}
            aria-label="إرسال"
          >
            <Icon name="send" size={18} />
          </button>
        </div>
      </div>
    </Sheet>
  );
}
