import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../lib/ui';
import { visibleInterval } from '../../lib/timers';
import { SUPPORT_FAQ } from '../../lib/supportFaq';
import { SupportHeadset } from './SupportArt';

/**
 * «نافذة الدعم الفني» — the independent support window of the sign-in screens.
 *
 * It is not a second support system: «Live Chat» and «Submit a Ticket» write into
 * the member's real `support_tickets` thread (`GET /api/support`), and a visitor
 * without an account gets a guest thread on the same desk (`/api/support/guest/*`),
 * which the support team answers from the admin / staff panel like any other ticket.
 */

type Tab = 'chat' | 'ticket' | 'faq';

interface SupportMessage {
  id: string;
  body: string;
  type: string;
  mine: boolean;
  createdAt: string;
}

interface CenterInfo {
  team: { total: number; online: number; status: 'online' | 'away' | 'offline' };
  contact: string;
}

const GUEST_KEY_STORAGE = 'yalal.support-guest';

function storedKey(): string {
  try {
    return localStorage.getItem(GUEST_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

function rememberKey(key: string): void {
  try {
    localStorage.setItem(GUEST_KEY_STORAGE, key);
  } catch {
    /* a private window simply starts a new thread next time */
  }
}

const STATUS_COPY: Record<CenterInfo['team']['status'], string> = {
  online: 'فريق الدعم متصل الآن',
  away: 'لا يوجد موظف متصل الآن — نرد بأقرب وقت',
  offline: 'الدعم متاح عبر التذاكر',
};

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'chat', label: 'Live Chat' },
  { key: 'ticket', label: 'Submit a Ticket' },
  { key: 'faq', label: 'FAQ' },
];

export default function SupportCenter({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('chat');
  const [center, setCenter] = useState<CenterInfo | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [key, setKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ticketSent, setTicketSent] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', subject: '', message: '' });
  const threadRef = useRef<HTMLDivElement | null>(null);

  const ticketCode = useMemo(() => (ticketId ? ticketId.slice(0, 8).toUpperCase() : ''), [ticketId]);

  const loadThread = useCallback(async () => {
    if (token) {
      const member = await api<{ conversationId: string; ticketId: string }>('/support', { fresh: true });
      setConversationId(member.conversationId);
      setTicketId(member.ticketId);
      return;
    }
    const guest = await api<{ key: string; ticketId: string; messages: SupportMessage[] }>(
      '/support/guest/start',
      { method: 'POST', body: { key: storedKey() || undefined } }
    );
    rememberKey(guest.key);
    setKey(guest.key);
    setTicketId(guest.ticketId);
    setMessages(guest.messages);
  }, [token]);

  // Opening the window reads the desk status and reattaches the visitor's thread.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setLoading(true);
    void api<CenterInfo>('/support/center', { fresh: true })
      .then(setCenter)
      .catch(() => setCenter(null));
    void loadThread()
      .catch((err) => setError((err as Error).message || 'تعذّر فتح الدعم'))
      .finally(() => setLoading(false));
  }, [open, loadThread]);

  // A guest thread is polled while it is on screen, so the desk's answer appears live.
  useEffect(() => {
    if (!open || token || !key) return;
    return visibleInterval(() => {
      void api<{ messages: SupportMessage[] }>(`/support/guest/thread?key=${key}`, { fresh: true })
        .then((res) => setMessages(res.messages))
        .catch(() => undefined);
    }, 5000);
  }, [open, token, key]);

  useEffect(() => {
    const node = threadRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, tab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await api<{ messages: SupportMessage[] }>('/support/guest/messages', {
        method: 'POST',
        body: { key, body },
      });
      setDraft('');
      setMessages(res.messages);
    } catch (err) {
      setError((err as Error).message || 'تعذّر إرسال الرسالة');
    } finally {
      setSending(false);
    }
  };

  const submitTicket = async () => {
    if (sending) return;
    if (!form.message.trim()) {
      setError('اكتب تفاصيل المشكلة أولاً');
      return;
    }
    setSending(true);
    setError(null);
    try {
      const body = `${form.subject ? `${form.subject}\n` : ''}${form.message}`;
      if (token && conversationId) {
        await api(`/chat/conversations/${conversationId}/messages`, { method: 'POST', body: { body } });
      } else {
        const res = await api<{ key: string; ticketId: string; messages: SupportMessage[] }>(
          '/support/guest/ticket',
          { method: 'POST', body: { key: key || undefined, ...form } }
        );
        rememberKey(res.key);
        setKey(res.key);
        setTicketId(res.ticketId);
        setMessages(res.messages);
      }
      setTicketSent(true);
      toast.push('تم إرسال تذكرتك إلى فريق الدعم', 'success');
    } catch (err) {
      setError((err as Error).message || 'تعذّر إرسال التذكرة');
    } finally {
      setSending(false);
    }
  };

  const openLiveChat = () => {
    if (!conversationId) return;
    onClose();
    navigate(`/chats/${conversationId}`);
  };

  const status = center?.team.status ?? null;

  return createPortal(
    <div className="sc-layer" role="dialog" aria-modal="true" aria-label="مركز الدعم" onClick={onClose}>
      <div className="sc-panel" onClick={(event) => event.stopPropagation()}>
        <header className="sc-head">
          <span className="sc-head-icon" aria-hidden="true">
            <SupportHeadset size={34} />
          </span>
          <div className="sc-head-text">
            <b>مركز الدعم</b>
            <span className={`sc-status ${status ? `is-${status}` : 'is-away'}`}>
              <i aria-hidden="true" />
              {status ? STATUS_COPY[status] : 'جارٍ التحقق من الفريق…'}
            </span>
          </div>
          <button type="button" className="sc-close" onClick={onClose} aria-label="إغلاق">
            ✕
          </button>
        </header>

        <div className="sc-tabs" role="tablist">
          {TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              className={`sc-tab ${tab === item.key ? 'is-active' : ''}`}
              onClick={() => {
                setTab(item.key);
                setError(null);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="sc-body">
          {error ? <div className="sc-error">{error}</div> : null}

          {tab === 'chat' ? (
            token ? (
              <div className="sc-cta">
                <p>
                  هذه محادثتك الرسمية مع فريق الدعم داخل التطبيق — نفس المحادثة تبقى في قائمة الدردشة، وترد
                  عليك بأقرب وقت.
                </p>
                <button type="button" className="sc-primary" onClick={openLiveChat} disabled={!conversationId}>
                  افتح محادثة الدعم
                </button>
              </div>
            ) : (
              <>
                <div className="sc-thread" ref={threadRef}>
                  {loading && !messages.length ? <div className="sc-hint">جارٍ فتح المحادثة…</div> : null}
                  {messages.map((message) => (
                    <div key={message.id} className={`sc-msg ${message.mine ? 'is-mine' : ''}`}>
                      <span className="sc-msg-who">{message.mine ? 'أنت' : 'الدعم الفني'}</span>
                      <p>{message.body}</p>
                    </div>
                  ))}
                  {!loading && !messages.length ? (
                    <div className="sc-hint">اكتب مشكلتك هنا وسيصل رد الفريق إلى هذه النافذة.</div>
                  ) : null}
                </div>
                <form
                  className="sc-compose"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void send();
                  }}
                >
                  <input
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder="اكتب رسالتك لفريق الدعم…"
                    maxLength={2000}
                    aria-label="رسالة الدعم"
                  />
                  <button type="submit" className="sc-send" disabled={sending || !draft.trim()}>
                    {sending ? '…' : 'إرسال'}
                  </button>
                </form>
                <p className="sc-note">
                  محادثة حقيقية مع الدعم الفني — لا تحتاج تسجيل دخول. لو أغلقت النافذة تبقى المحادثة محفوظة على
                  هذا الجهاز.
                </p>
              </>
            )
          ) : null}

          {tab === 'ticket' ? (
            ticketSent ? (
              <div className="sc-cta">
                <b>تم تسجيل تذكرتك ✅</b>
                {ticketCode ? <p className="sc-code">رقم التذكرة: {ticketCode}</p> : null}
                <p>سيراجعها فريق الدعم ويرد عليك في نفس المحادثة.</p>
                <button type="button" className="sc-primary" onClick={() => setTab('chat')}>
                  متابعة في المحادثة
                </button>
              </div>
            ) : (
              <form
                className="sc-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitTicket();
                }}
              >
                <label className="sc-field">
                  <span>الاسم</span>
                  <input
                    value={form.name}
                    onChange={(event) => setForm({ ...form, name: event.target.value })}
                    placeholder="اسمك"
                    maxLength={60}
                  />
                </label>
                <label className="sc-field">
                  <span>البريد الإلكتروني أو رقم الحساب</span>
                  <input
                    value={form.email}
                    onChange={(event) => setForm({ ...form, email: event.target.value })}
                    placeholder="you@example.com أو 123456"
                    dir="ltr"
                    maxLength={160}
                  />
                </label>
                <label className="sc-field">
                  <span>الموضوع</span>
                  <input
                    value={form.subject}
                    onChange={(event) => setForm({ ...form, subject: event.target.value })}
                    placeholder="مشكلة في تسجيل الدخول"
                    maxLength={120}
                  />
                </label>
                <label className="sc-field">
                  <span>تفاصيل المشكلة</span>
                  <textarea
                    value={form.message}
                    onChange={(event) => setForm({ ...form, message: event.target.value })}
                    placeholder="اكتب ما حدث بالتفصيل…"
                    rows={4}
                    maxLength={2000}
                  />
                </label>
                <button type="submit" className="sc-primary" disabled={sending}>
                  {sending ? 'جارٍ الإرسال…' : 'إرسال التذكرة'}
                </button>
              </form>
            )
          ) : null}

          {tab === 'faq' ? (
            <div className="sc-faq">
              {SUPPORT_FAQ.map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          ) : null}
        </div>

        {center?.contact ? (
          <footer className="sc-foot">
            <span dir="ltr">{center.contact}</span>
          </footer>
        ) : null}
      </div>
    </div>,
    document.body
  );
}
