import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import CompanionAvatar from '../components/ai/CompanionAvatar';
import { Icon, useToast } from '../lib/ui';
import { useRealtime } from '../lib/realtime';
import {
  deleteCompanionConversation,
  getCompanionConversation,
  markCompanionRead,
  sendCompanionMessage,
  updateCompanionConversation,
  type CompanionMessage,
} from '../lib/aiCompanions';
import type { AiPersona } from '../lib/aiPersonas';
import '../ai-girls.css';

function clock(value: string): string {
  return new Intl.DateTimeFormat('ar-IQ', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

/** A real chat with one virtual companion: context, memory, and a live reply. */
export default function AiChat() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const realtime = useRealtime();
  const [persona, setPersona] = useState<AiPersona | null>(null);
  const [conversationId, setConversationId] = useState('');
  const [messages, setMessages] = useState<CompanionMessage[]>([]);
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [menu, setMenu] = useState(false);
  const streamRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getCompanionConversation(id);
      setPersona(data.persona);
      setConversationId(data.conversation.id);
      setAutoEnabled(data.conversation.autoEnabled);
      setBlocked(data.conversation.blocked);
      setMessages(data.messages);
      void markCompanionRead(id);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const node = streamRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, sending]);

  useEffect(() => {
    if (!conversationId) return undefined;
    return realtime.on('ai:message', (data) => {
      if (String(data.conversationId || '') !== conversationId) return;
      if (data.role !== 'persona') return;
      const body = String(data.body || '');
      if (!body) return;
      const liveId = String(data.id || `live-${String(data.createdAt || Date.now())}`);
      setMessages((current) => {
        // The same message can arrive twice: as the HTTP answer and over the
        // socket. Keep one copy.
        if (current.some((item) => item.id === liveId)) return current;
        const recentEcho = current.some(
          (item) =>
            item.role === 'persona' &&
            item.body === body &&
            Date.now() - new Date(item.createdAt).getTime() < 8_000
        );
        if (recentEcho) return current;
        return [
          ...current,
          {
            id: liveId,
            role: 'persona',
            body,
            createdAt: String(data.createdAt || new Date().toISOString()),
          },
        ];
      });
      void markCompanionRead(id);
    });
  }, [conversationId, id, realtime]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending || blocked || !persona) return;
    setText('');
    setSending(true);
    const tempId = `temp-${Date.now()}`;
    setMessages((current) => [
      ...current,
      { id: tempId, role: 'user', body, createdAt: new Date().toISOString() },
    ]);
    try {
      const response = await sendCompanionMessage(id, body);
      setMessages((current) => {
        const withoutTemp = current.filter((item) => item.id !== tempId);
        // The socket may already have delivered this reply before the HTTP
        // response arrived — never show it twice.
        const echoed = withoutTemp.some(
          (item) => item.role === 'persona' && item.body === response.reply.body
        );
        return [
          ...withoutTemp,
          { ...response.userMessage, role: 'user' },
          ...(echoed ? [] : [{ ...response.reply, role: 'persona' as const }]),
        ];
      });
    } catch (error) {
      setMessages((current) => current.filter((item) => item.id !== tempId));
      setText(body);
      toast.push((error as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  const toggleAuto = async () => {
    try {
      const response = await updateCompanionConversation(id, { autoEnabled: !autoEnabled });
      setAutoEnabled(response.autoEnabled);
      toast.push(response.autoEnabled ? 'سأرسل لك رسائل تلقائية' : 'أوقفت الرسائل التلقائية', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const toggleBlock = async () => {
    try {
      const response = await updateCompanionConversation(id, { blocked: !blocked });
      setBlocked(response.blocked);
      setMenu(false);
      toast.push(response.blocked ? 'تم حظر الشخصية' : 'تم إلغاء الحظر', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const remove = async () => {
    if (!window.confirm('حذف المحادثة نهائياً؟ سيُحذف سجل الرسائل والذاكرة.')) return;
    try {
      await deleteCompanionConversation(id);
      navigate('/ai-girls?tab=chats');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  return (
    <div className="ac-shell">
      <header className="ac-top">
        <button className="icon-btn plain" onClick={() => navigate('/ai-girls?tab=chats')} aria-label="رجوع">
          <Icon name="arrowRight" size={20} />
        </button>
        <CompanionAvatar name={persona?.name || '…'} avatarUrl={persona?.avatarUrl ?? null} size={44} />
        <div className="ac-who">
          <b>{persona?.name || 'المحادثة'}</b>
          <span className="ac-virtual">
            <Icon name="shield" size={11} /> شخصية افتراضية
          </span>
        </div>
        <button
          className="icon-btn plain"
          onClick={() => setMenu((value) => !value)}
          aria-label="خيارات المحادثة"
        >
          <Icon name="settings" size={19} />
        </button>
      </header>

      {menu ? (
        <div className="ac-menu">
          <button type="button" onClick={() => void toggleAuto()}>
            <Icon name={autoEnabled ? 'x' : 'chat'} size={16} />
            {autoEnabled ? 'إيقاف رسائلها التلقائية' : 'تشغيل رسائلها التلقائية'}
          </button>
          <button type="button" onClick={() => void toggleBlock()}>
            <Icon name="ban" size={16} /> {blocked ? 'إلغاء الحظر' : 'حظر هذه الشخصية'}
          </button>
          <button type="button" className="danger" onClick={() => void remove()}>
            <Icon name="trash" size={16} /> حذف المحادثة
          </button>
        </div>
      ) : null}

      <div className="ac-disclosure">
        <Icon name="alert" size={14} />
        <span>
          هذه شخصية افتراضية (ذكاء اصطناعي) وليست امرأة حقيقية. المحادثة تبقى داخل التطبيق.
          {persona?.photoStatus === 'pending' ? ' الصورة مؤقتة بانتظار صورة مرخّصة.' : ''}
        </span>
      </div>

      <div className="ac-stream" ref={streamRef}>
        {loading ? (
          <div className="ac-empty muted">جارٍ فتح المحادثة…</div>
        ) : messages.length === 0 ? (
          <div className="ac-empty muted">ابدأ الكلام — ستقرأ رسالتك وترد على معناها.</div>
        ) : (
          messages.map((message) => (
            <div key={message.id} className={`ac-row ${message.role === 'user' ? 'mine' : ''}`}>
              {message.role === 'persona' ? (
                <CompanionAvatar
                  name={persona?.name || ''}
                  avatarUrl={persona?.avatarUrl ?? null}
                  size={28}
                />
              ) : null}
              <div className="ac-bubble">
                <p>{message.body}</p>
                <span className="ac-time">{clock(message.createdAt)}</span>
              </div>
            </div>
          ))
        )}
        {sending ? (
          <div className="ac-row">
            <CompanionAvatar name={persona?.name || ''} avatarUrl={persona?.avatarUrl ?? null} size={28} />
            <div className="ac-bubble ac-typing" aria-label="تكتب">
              <i />
              <i />
              <i />
            </div>
          </div>
        ) : null}
      </div>

      {blocked ? (
        <div className="ac-blocked">
          <span>حظرت هذه الشخصية، لن تصلك رسائلها.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void toggleBlock()}>
            إلغاء الحظر
          </button>
        </div>
      ) : (
        <form
          className="ac-composer"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="اكتب رسالتك…"
            maxLength={1000}
            disabled={sending}
            aria-label="رسالتك"
          />
          <button type="submit" className="ac-send" disabled={!text.trim() || sending} aria-label="إرسال">
            <Icon name="send" size={18} />
          </button>
        </form>
      )}
    </div>
  );
}
