import { useCallback, useEffect, useRef, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { useRealtime } from '../../lib/realtime';
import { Icon, Spinner, useToast } from '../../lib/ui';
import { FAMILY_ROLE_ICON, type FamilyMessage } from './FamilyBits';

/**
 * «الدردشة العائلية» — the family's own private thread. It lives on the server
 * and is pushed over the existing websocket, so it stays separate from private
 * chats and voice-room chat.
 */
export function FamilyChat({ familyId, canChat }: { familyId: string; canChat: boolean }) {
  const toast = useToast();
  const { on } = useRealtime();
  const [messages, setMessages] = useState<FamilyMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const response = await api<{ messages: FamilyMessage[] }>(`/families/${familyId}/messages`);
      setMessages(response.messages);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [familyId, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const off = on('family:message', (data) => {
      if (String(data.familyId) !== familyId) return;
      const message = data.message as FamilyMessage | undefined;
      if (!message) return;
      setMessages((current) =>
        current.some((item) => item.id === message.id) ? current : [...current, message]
      );
    });
    return off;
  }, [familyId, on]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  const send = async () => {
    const text = body.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const response = await api<{ message: FamilyMessage }>(`/families/${familyId}/messages`, {
        method: 'POST',
        body: { body: text },
      });
      setMessages((current) =>
        current.some((item) => item.id === response.message.id) ? current : [...current, response.message]
      );
      setBody('');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  if (!canChat) {
    return (
      <div className="lb-empty">
        <Icon name="lock" size={22} />
        <span>الدردشة العائلية للأعضاء فقط</span>
      </div>
    );
  }

  return (
    <div className="family-chat">
      <div className="family-chat-list">
        {loading ? (
          <Spinner label="جارٍ تحميل الدردشة" />
        ) : messages.length === 0 ? (
          <p className="tiny muted center" style={{ padding: 18 }}>
            لا رسائل بعد — ابدأ أول حديث عائلي 💜
          </p>
        ) : (
          messages.map((message) => (
            <div key={message.id} className="family-chat-row">
              <span className="family-chat-avatar">
                {message.avatarUrl ? (
                  <img src={assetUrl(message.avatarUrl)} alt={message.displayName} loading="lazy" />
                ) : (
                  message.displayName.slice(0, 1)
                )}
              </span>
              <div className="family-chat-bubble">
                <span className="family-chat-name">
                  {FAMILY_ROLE_ICON[message.role]} {message.displayName}
                </span>
                <span className="family-chat-body">{message.body}</span>
              </div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>
      <div className="family-chat-input">
        <input
          value={body}
          maxLength={500}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void send();
          }}
          placeholder="اكتب رسالة للعائلة"
        />
        <button type="button" className="btn btn-primary" onClick={() => void send()} disabled={sending || !body.trim()}>
          <Icon name="send" size={16} />
        </button>
      </div>
    </div>
  );
}
