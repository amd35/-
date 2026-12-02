import { useState } from 'react';
import { Icon } from '../../lib/ui';

/**
 * The stage dock, in the reference order:
 * الهدايا · الألعاب · صندوق الرسائل · إرسال · الصوت.
 *
 * The message box is the room's real chat: typing there sends to the same room
 * thread the chat panel shows, so a member never has to open the panel first.
 */
export function RoomBottomBar({
  onGifts,
  onGames,
  onSend,
  onChat,
  onSound,
  soundOn,
  onMic,
  micOn,
  micMuted,
  sending,
  unreadGifts,
}: {
  onGifts: () => void;
  onGames: () => void;
  onSend: (text: string) => Promise<boolean>;
  /** Opens the full chat panel (history, gifts in the thread). */
  onChat: () => void;
  /** Music / room audio on or muted. */
  onSound: () => void;
  soundOn: boolean;
  /** The room mic: takes/leaves a seat, mutes while seated. */
  onMic: () => void;
  micOn: boolean;
  micMuted: boolean;
  sending: boolean;
  /** Gift badge shown on the gift button. */
  unreadGifts?: number;
}) {
  const [text, setText] = useState('');

  const submit = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setText('');
    const ok = await onSend(body);
    if (!ok) setText(body);
  };

  return (
    <nav className="room-dock" aria-label="أزرار الغرفة">
      <button type="button" className="room-dock-btn gift" onClick={onGifts} aria-label="الهدايا">
        <Icon name="gift" size={21} />
        {unreadGifts ? <span className="room-dock-badge">{unreadGifts}</span> : null}
      </button>

      <button type="button" className="room-dock-btn game" onClick={onGames} aria-label="الألعاب">
        <Icon name="game" size={21} />
      </button>

      <div className="room-dock-input">
        <button type="button" className="room-dock-open" onClick={onChat} aria-label="الدردشة">
          <Icon name="chat" size={15} />
        </button>
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void submit();
            }
          }}
          placeholder="قل شيئاً..."
          aria-label="اكتب رسالة في الغرفة"
          maxLength={300}
        />
        <button
          type="button"
          className="room-dock-send"
          onClick={() => void submit()}
          disabled={sending || !text.trim()}
          aria-label="إرسال"
        >
          <Icon name="send" size={17} />
        </button>
      </div>

      <button
        type="button"
        className={`room-dock-btn mic${micOn ? ' on' : ''}${micMuted ? ' muted' : ''}`}
        onClick={onMic}
        aria-label={micOn ? (micMuted ? 'إلغاء كتم المايك' : 'كتم المايك') : 'الصعود إلى المايك'}
        aria-pressed={micOn && !micMuted}
        title={micOn ? (micMuted ? 'المايك مكتوم' : 'المايك مفتوح') : 'المايك'}
      >
        <Icon name={micOn && !micMuted ? 'mic' : 'micOff'} size={20} />
      </button>

      <button
        type="button"
        className={`room-dock-btn sound${soundOn ? ' on' : ''}`}
        onClick={onSound}
        aria-label={soundOn ? 'كتم الصوت' : 'تشغيل الصوت'}
        aria-pressed={soundOn}
      >
        <Icon name={soundOn ? 'volume' : 'volumeOff'} size={20} />
      </button>
    </nav>
  );
}
