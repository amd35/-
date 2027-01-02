import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { Icon, useToast } from '../../lib/ui';

/**
 * «الغرفة الاحترافية» — the premium room control centre.
 *
 * One sheet, six real sections, every number read from the server:
 * المقاعد (seats + requests + reservations), الطلبات, التصويت, الفعاليات,
 * الصلاحيات (the 12 moderator permissions) and الإحصائيات + سجل النشاط.
 * It never decides anything locally: each action calls the API and re-reads
 * the server's answer.
 */

type Tab = 'seats' | 'requests' | 'polls' | 'events' | 'staff' | 'stats';

interface Seat {
  id: string;
  position: number;
  kind: string;
  label: string;
  locked: boolean;
  muted: boolean;
  state: string;
  userId: string | null;
  displayName: string;
  accountId: string;
  avatarUrl: string | null;
  reservedFor: { userId: string; displayName: string; accountId: string } | null;
  requestedBy: { userId: string; displayName: string; accountId: string } | null;
}

interface MicRequest {
  id: string;
  userId: string;
  displayName: string;
  accountId: string;
  avatarUrl: string | null;
  note: string;
  createdAt: string;
}

interface Poll {
  id: string;
  question: string;
  options: { label: string; votes: number }[];
  totalVotes: number;
  myVote: number | null;
  closed: boolean;
  closesAt: string | null;
}

interface RoomEvent {
  id: string;
  title: string;
  description: string;
  kind: string;
  startsAt: string;
  status: string;
}

interface StaffRow {
  userId: string;
  role: string;
  displayName: string;
  accountId: string;
  permissions: string[];
  all: boolean;
}

interface Analytics {
  visits: number;
  uniqueVisitors: number;
  presentNow: number;
  avgSessionSeconds: number;
  messages: number;
  gifts: number;
  giftDiamonds: number;
  speakers: number;
  events: number;
  followers: number;
  busiestHour: number | null;
}

interface LogRow {
  id: number;
  action: string;
  targetLabel: string;
  createdAt: string;
  actorName: string;
}

const SEAT_LABEL: Record<string, string> = {
  available: 'متاح',
  occupied: 'مشغول',
  muted: 'مكتوم',
  speaking: 'يتحدث',
  requested: 'مطلوب',
  reserved: 'محجوز',
  locked: 'مقفل',
};

const EVENT_KINDS: { key: string; label: string }[] = [
  { key: 'podcast', label: 'بودكاست' },
  { key: 'discussion', label: 'نقاش' },
  { key: 'quiz', label: 'مسابقة' },
  { key: 'game', label: 'لعبة' },
  { key: 'community', label: 'مجتمع' },
];

const EVENT_STATUS: Record<string, string> = {
  scheduled: 'مجدولة',
  live: 'مباشرة',
  done: 'منتهية',
  cancelled: 'ملغاة',
};

function timeLeft(iso: string | null): string {
  if (!iso) return '';
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0) return 'انتهى';
  const minutes = Math.round(diff / 60000);
  if (minutes < 60) return `${minutes} دقيقة`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ساعة`;
  return `${Math.round(hours / 24)} يوم`;
}

export function RoomProPanel({
  open,
  onClose,
  roomId,
  meId,
  canManage,
}: {
  open: boolean;
  onClose: () => void;
  roomId: string;
  meId: string;
  canManage: boolean;
}) {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('seats');
  const [seats, setSeats] = useState<Seat[]>([]);
  const [requests, setRequests] = useState<MicRequest[]>([]);
  const [can, setCan] = useState({ manageMics: false, acceptRequests: false, rejectRequests: false });
  const [polls, setPolls] = useState<Poll[]>([]);
  const [events, setEvents] = useState<RoomEvent[]>([]);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [catalog, setCatalog] = useState<{ key: string; label: string }[]>([]);
  const [myPermissions, setMyPermissions] = useState<string[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState('');
  const [eventTitle, setEventTitle] = useState('');
  const [eventKind, setEventKind] = useState('community');
  const [eventWhen, setEventWhen] = useState('');

  const seated = useMemo(() => seats.some((seat) => seat.userId === meId), [seats, meId]);
  const myRequest = useMemo(() => requests.some((row) => row.userId === meId), [requests, meId]);
  const locked = useMemo(() => seats.length > 0 && seats.every((seat) => seat.locked), [seats]);

  const loadSeats = useCallback(async () => {
    const data = await api<{ seats: Seat[]; requests: MicRequest[]; can: typeof can }>(`/rooms/${roomId}/seats`, {
      fresh: true,
    });
    setSeats(data.seats ?? []);
    setRequests(data.requests ?? []);
    setCan(data.can);
  }, [roomId]);

  const loadPolls = useCallback(async () => {
    const data = await api<{ polls: Poll[] }>(`/rooms/${roomId}/polls`, { fresh: true });
    setPolls(data.polls ?? []);
  }, [roomId]);

  const loadEvents = useCallback(async () => {
    const data = await api<{ events: RoomEvent[] }>(`/rooms/${roomId}/events`, { fresh: true });
    setEvents(data.events ?? []);
  }, [roomId]);

  const loadStaff = useCallback(async () => {
    const data = await api<{ staff: StaffRow[]; catalog: { key: string; label: string }[]; me: { permissions: string[] } }>(
      `/rooms/${roomId}/permissions`,
      { fresh: true }
    );
    setStaff(data.staff ?? []);
    setCatalog(data.catalog ?? []);
    setMyPermissions(data.me?.permissions ?? []);
  }, [roomId]);

  const loadStats = useCallback(async () => {
    const data = await api<Analytics>(`/rooms/${roomId}/analytics?range=day`, { fresh: true });
    setAnalytics(data);
    const log = await api<{ logs: LogRow[] }>(`/rooms/${roomId}/activity?limit=40`, { fresh: true });
    setLogs(log.logs ?? []);
  }, [roomId]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const run = async () => {
      try {
        if (tab === 'seats' || tab === 'requests') await loadSeats();
        else if (tab === 'polls') await loadPolls();
        else if (tab === 'events') await loadEvents();
        else if (tab === 'staff') await loadStaff();
        else if (tab === 'stats') await loadStats();
      } catch (error) {
        if (!cancelled) toast.push((error as Error).message || 'تعذّر تحميل البيانات', 'error');
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [open, tab, loadSeats, loadPolls, loadEvents, loadStaff, loadStats, toast]);

  const act = useCallback(
    async (run: () => Promise<void>, success: string) => {
      if (busy) return;
      setBusy(true);
      try {
        await run();
        toast.push(success, 'success');
      } catch (error) {
        toast.push((error as Error).message || 'فشلت العملية', 'error');
      } finally {
        setBusy(false);
      }
    },
    [busy, toast]
  );

  if (!open) return null;

  const tabs: { key: Tab; label: string }[] = [
    { key: 'seats', label: 'المقاعد' },
    { key: 'requests', label: `الطلبات${requests.length ? ` (${requests.length})` : ''}` },
    { key: 'polls', label: 'التصويت' },
    { key: 'events', label: 'الفعاليات' },
    ...(canManage || staff.length ? [{ key: 'staff' as Tab, label: 'الصلاحيات' }] : []),
    ...(canManage ? [{ key: 'stats' as Tab, label: 'الإحصائيات' }] : []),
  ];

  return (
    <>
      <button type="button" className="rpp-backdrop" onClick={onClose} aria-label="إغلاق" />
      <section className="rpp-sheet" role="dialog" aria-label="الغرفة الاحترافية">
        <header className="rpp-head">
          <span>
            <Icon name="crown" size={16} /> الغرفة الاحترافية
          </span>
          <button type="button" onClick={onClose} aria-label="إغلاق">
            <Icon name="x" size={15} />
          </button>
        </header>

        <nav className="rpp-tabs">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`rpp-tab${tab === item.key ? ' is-on' : ''}`}
              onClick={() => setTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="rpp-body">
          {tab === 'seats' ? (
            <>
              <div className="rpp-actions">
                {seated ? (
                  <button
                    type="button"
                    className="rpp-btn"
                    disabled={busy}
                    onClick={() =>
                      act(async () => {
                        await api(`/rooms/${roomId}/seats/${meId}/unseat`, { method: 'POST' });
                        await loadSeats();
                      }, 'نزلت من المايك')
                    }
                  >
                    <Icon name="mic" size={15} /> النزول من المايك
                  </button>
                ) : myRequest ? (
                  <button
                    type="button"
                    className="rpp-btn"
                    disabled={busy}
                    onClick={() =>
                      act(async () => {
                        await api(`/rooms/${roomId}/mic-requests`, { method: 'DELETE' });
                        await loadSeats();
                      }, 'أُلغي طلب الصعود')
                    }
                  >
                    <Icon name="clock" size={15} /> إلغاء الطلب
                  </button>
                ) : (
                  <button
                    type="button"
                    className="rpp-btn is-primary"
                    disabled={busy}
                    onClick={() =>
                      act(async () => {
                        await api(`/rooms/${roomId}/mic-requests`, { method: 'POST', body: {} });
                        await loadSeats();
                      }, 'وصل طلبك إلى إدارة الغرفة')
                    }
                  >
                    <Icon name="mic" size={15} /> طلب الصعود للمايك
                  </button>
                )}
                {can.manageMics ? (
                  <button
                    type="button"
                    className={`rpp-btn${locked ? ' is-danger' : ''}`}
                    disabled={busy}
                    onClick={() =>
                      act(async () => {
                        await api(`/rooms/${roomId}/seats/lock-all`, { method: 'POST', body: { locked: !locked } });
                        await loadSeats();
                      }, locked ? 'فُتحت كل المايكات' : 'أُقفلت كل المايكات')
                    }
                  >
                    <Icon name="lock" size={15} /> {locked ? 'فتح كل المايكات' : 'قفل كل المايكات'}
                  </button>
                ) : null}
              </div>

              <ul className="rpp-seats">
                {seats.map((seat) => (
                  <li key={seat.id} className={`rpp-seat is-${seat.state}`}>
                    <span className="rpp-seat-no">{seat.position}</span>
                    <span className="rpp-seat-name">
                      {seat.userId ? seat.displayName || 'عضو' : seat.reservedFor ? `محجوز · ${seat.reservedFor.displayName}` : 'مقعد فارغ'}
                      {seat.userId ? <small>ID {seat.accountId}</small> : null}
                    </span>
                    <span className={`rpp-pill is-${seat.state}`}>{SEAT_LABEL[seat.state] ?? seat.state}</span>
                    <span className="rpp-seat-tools">
                      {seat.userId && seat.userId !== meId && can.manageMics ? (
                        <button
                          type="button"
                          className="rpp-mini"
                          disabled={busy}
                          onClick={() =>
                            act(async () => {
                              await api(`/rooms/${roomId}/seats/${seat.userId}/unseat`, { method: 'POST' });
                              await loadSeats();
                            }, 'أُخرج العضو من المايك')
                          }
                        >
                          إخراج
                        </button>
                      ) : null}
                      {!seat.userId && can.manageMics && !seat.reservedFor ? (
                        <button
                          type="button"
                          className="rpp-mini"
                          disabled={busy}
                          onClick={() =>
                            act(async () => {
                              await api(`/rooms/${roomId}/seats/reserve`, {
                                method: 'POST',
                                body: { position: seat.position, minutes: 30 },
                              });
                              await loadSeats();
                            }, 'حُجز المقعد ٣٠ دقيقة')
                          }
                        >
                          حجز
                        </button>
                      ) : null}
                      {!seat.userId && seat.reservedFor && can.manageMics ? (
                        <button
                          type="button"
                          className="rpp-mini"
                          disabled={busy}
                          onClick={() =>
                            act(async () => {
                              await api(`/rooms/${roomId}/seats/${seat.position}/reserve`, { method: 'DELETE' });
                              await loadSeats();
                            }, 'أُلغي الحجز')
                          }
                        >
                          إلغاء الحجز
                        </button>
                      ) : null}
                      {!seat.userId && seated && !seat.locked ? (
                        <button
                          type="button"
                          className="rpp-mini"
                          disabled={busy}
                          onClick={() =>
                            act(async () => {
                              await api(`/rooms/${roomId}/seats/${seat.id}/move`, { method: 'POST', body: {} });
                              await loadSeats();
                            }, 'انتقلت إلى المقعد')
                          }
                        >
                          انتقال
                        </button>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {tab === 'requests' ? (
            requests.length === 0 ? (
              <p className="rpp-empty">لا توجد طلبات صعود الآن.</p>
            ) : (
              <ul className="rpp-list">
                {requests.map((row) => (
                  <li key={row.id} className="rpp-row">
                    <span className="rpp-row-main">
                      <strong>{row.displayName || 'عضو'}</strong>
                      <small>
                        ID {row.accountId} · {timeLeft(row.createdAt)} مضت
                      </small>
                      {row.note ? <em>{row.note}</em> : null}
                    </span>
                    <span className="rpp-row-tools">
                      <button
                        type="button"
                        className="rpp-mini is-ok"
                        disabled={busy || !can.acceptRequests}
                        onClick={() =>
                          act(async () => {
                            await api(`/rooms/${roomId}/mic-requests/${row.id}/approve`, { method: 'POST' });
                            await loadSeats();
                          }, 'صعد العضو إلى المايك')
                        }
                      >
                        قبول
                      </button>
                      <button
                        type="button"
                        className="rpp-mini is-danger"
                        disabled={busy || !can.rejectRequests}
                        onClick={() =>
                          act(async () => {
                            await api(`/rooms/${roomId}/mic-requests/${row.id}/reject`, {
                              method: 'POST',
                              body: { reason: 'غير مسموح' },
                            });
                            await loadSeats();
                          }, 'رُفض الطلب')
                        }
                      >
                        رفض
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )
          ) : null}

          {tab === 'polls' ? (
            <>
              {canManage ? (
                <div className="rpp-form">
                  <input
                    className="rpp-input"
                    placeholder="سؤال التصويت"
                    value={pollQuestion}
                    onChange={(event) => setPollQuestion(event.target.value)}
                    maxLength={200}
                  />
                  <input
                    className="rpp-input"
                    placeholder="الخيارات مفصولة بفاصلة — مثال: نعم، لا"
                    value={pollOptions}
                    onChange={(event) => setPollOptions(event.target.value)}
                  />
                  <button
                    type="button"
                    className="rpp-btn is-primary"
                    disabled={busy || pollQuestion.trim().length < 3}
                    onClick={() =>
                      act(async () => {
                        await api(`/rooms/${roomId}/polls`, {
                          method: 'POST',
                          body: {
                            question: pollQuestion,
                            options: pollOptions.split(',').map((item) => item.trim()).filter(Boolean),
                            minutes: 30,
                          },
                        });
                        setPollQuestion('');
                        setPollOptions('');
                        await loadPolls();
                      }, 'أُنشئ التصويت')
                    }
                  >
                    <Icon name="plus" size={15} /> إنشاء تصويت
                  </button>
                </div>
              ) : null}
              {polls.length === 0 ? <p className="rpp-empty">لا يوجد تصويت بعد.</p> : null}
              <ul className="rpp-list">
                {polls.map((poll) => (
                  <li key={poll.id} className="rpp-poll">
                    <header>
                      <strong>{poll.question}</strong>
                      <small>{poll.closed ? 'مغلق' : poll.closesAt ? `يُغلق بعد ${timeLeft(poll.closesAt)}` : 'مفتوح'}</small>
                    </header>
                    <div className="rpp-poll-options">
                      {poll.options.map((option, index) => {
                        const share = poll.totalVotes ? Math.round((option.votes / poll.totalVotes) * 100) : 0;
                        return (
                          <button
                            key={`${poll.id}-${index}`}
                            type="button"
                            className={`rpp-option${poll.myVote === index ? ' is-mine' : ''}`}
                            disabled={busy || poll.closed || poll.myVote !== null}
                            onClick={() =>
                              act(async () => {
                                await api(`/rooms/${roomId}/polls/${poll.id}/vote`, {
                                  method: 'POST',
                                  body: { option: index },
                                });
                                await loadPolls();
                              }, 'سُجّل تصويتك')
                            }
                          >
                            <span>{option.label}</span>
                            <span className="rpp-option-bar" style={{ width: `${share}%` }} />
                            <em>
                              {option.votes} · {share}%
                            </em>
                          </button>
                        );
                      })}
                    </div>
                    <footer>
                      <small>{poll.totalVotes} صوت</small>
                      {canManage && !poll.closed ? (
                        <button
                          type="button"
                          className="rpp-mini"
                          disabled={busy}
                          onClick={() =>
                            act(async () => {
                              await api(`/rooms/${roomId}/polls/${poll.id}/close`, { method: 'POST' });
                              await loadPolls();
                            }, 'أُغلق التصويت')
                          }
                        >
                          إغلاق
                        </button>
                      ) : null}
                    </footer>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {tab === 'events' ? (
            <>
              {canManage ? (
                <div className="rpp-form">
                  <input
                    className="rpp-input"
                    placeholder="عنوان الفعالية"
                    value={eventTitle}
                    onChange={(event) => setEventTitle(event.target.value)}
                    maxLength={120}
                  />
                  <select className="rpp-input" value={eventKind} onChange={(event) => setEventKind(event.target.value)}>
                    {EVENT_KINDS.map((kind) => (
                      <option key={kind.key} value={kind.key}>
                        {kind.label}
                      </option>
                    ))}
                  </select>
                  <input
                    className="rpp-input"
                    type="datetime-local"
                    value={eventWhen}
                    onChange={(event) => setEventWhen(event.target.value)}
                  />
                  <button
                    type="button"
                    className="rpp-btn is-primary"
                    disabled={busy || eventTitle.trim().length < 3}
                    onClick={() =>
                      act(async () => {
                        await api(`/rooms/${roomId}/events`, {
                          method: 'POST',
                          body: {
                            title: eventTitle,
                            kind: eventKind,
                            startsAt: eventWhen ? new Date(eventWhen).toISOString() : new Date().toISOString(),
                          },
                        });
                        setEventTitle('');
                        setEventWhen('');
                        await loadEvents();
                      }, 'أُضيفت الفعالية')
                    }
                  >
                    <Icon name="plus" size={15} /> إنشاء فعالية
                  </button>
                </div>
              ) : null}
              {events.length === 0 ? <p className="rpp-empty">لا فعاليات في هذه الغرفة بعد.</p> : null}
              <ul className="rpp-list">
                {events.map((row) => (
                  <li key={row.id} className="rpp-row">
                    <span className="rpp-row-main">
                      <strong>{row.title}</strong>
                      <small>
                        {EVENT_KINDS.find((kind) => kind.key === row.kind)?.label ?? row.kind} ·{' '}
                        {new Date(row.startsAt).toLocaleString('ar-IQ')}
                      </small>
                    </span>
                    <span className="rpp-row-tools">
                      <span className={`rpp-pill is-${row.status}`}>{EVENT_STATUS[row.status] ?? row.status}</span>
                      {canManage && row.status !== 'cancelled' ? (
                        <button
                          type="button"
                          className="rpp-mini"
                          disabled={busy}
                          onClick={() =>
                            act(async () => {
                              await api(`/rooms/${roomId}/events/${row.id}/status`, {
                                method: 'POST',
                                body: { status: row.status === 'live' ? 'done' : 'live' },
                              });
                              await loadEvents();
                            }, row.status === 'live' ? 'أُنهيت الفعالية' : 'بدأت الفعالية')
                          }
                        >
                          {row.status === 'live' ? 'إنهاء' : 'بدء'}
                        </button>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {tab === 'staff' ? (
            staff.length === 0 ? (
              <p className="rpp-empty">لا يوجد مشرفون معيّنون في هذه الغرفة.</p>
            ) : (
              <ul className="rpp-list">
                {staff.map((row) => (
                  <li key={row.userId} className="rpp-staff">
                    <header>
                      <strong>{row.displayName || 'عضو'}</strong>
                      <small>
                        {row.role === 'admin' ? 'نائب المالك' : 'مشرف'} · ID {row.accountId}
                      </small>
                    </header>
                    {row.all ? (
                      <p className="rpp-note">يملك كل الصلاحيات (نائب المالك).</p>
                    ) : (
                      <div className="rpp-perms">
                        {catalog.map((permission) => {
                          const on = row.permissions.includes(permission.key);
                          return (
                            <button
                              key={`${row.userId}-${permission.key}`}
                              type="button"
                              className={`rpp-perm${on ? ' is-on' : ''}`}
                              disabled={busy || !canManage}
                              onClick={() =>
                                act(async () => {
                                  await api(`/rooms/${roomId}/moderators/${row.userId}/permissions`, {
                                    method: 'POST',
                                    body: { permission: permission.key, granted: !on },
                                  });
                                  await loadStaff();
                                }, on ? 'أُخذت الصلاحية' : 'أُعطيت الصلاحية')
                              }
                            >
                              {permission.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )
          ) : null}

          {tab === 'stats' ? (
            <>
              {analytics ? (
                <div className="rpp-stats">
                  <span>
                    <em>{analytics.visits}</em> زيارة
                  </span>
                  <span>
                    <em>{analytics.uniqueVisitors}</em> زائر فريد
                  </span>
                  <span>
                    <em>{analytics.presentNow}</em> الآن
                  </span>
                  <span>
                    <em>{Math.round(analytics.avgSessionSeconds / 60)}</em> دقيقة متوسط الجلسة
                  </span>
                  <span>
                    <em>{analytics.messages}</em> رسالة
                  </span>
                  <span>
                    <em>{analytics.gifts}</em> هدية
                  </span>
                  <span>
                    <em>{analytics.speakers}</em> متحدث
                  </span>
                  <span>
                    <em>{analytics.followers}</em> متابع
                  </span>
                </div>
              ) : (
                <p className="rpp-empty">جارٍ حساب الإحصائيات…</p>
              )}
              <h4 className="rpp-h4">سجل النشاط</h4>
              {logs.length === 0 ? <p className="rpp-empty">لا إجراءات مسجّلة بعد.</p> : null}
              <ul className="rpp-list">
                {logs.map((row) => (
                  <li key={row.id} className="rpp-log">
                    <strong>{row.action}</strong>
                    <small>
                      {row.actorName || 'النظام'} · {new Date(row.createdAt).toLocaleString('ar-IQ')}
                    </small>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {myPermissions.length === 0 && (tab === 'seats' || tab === 'requests') ? (
            <p className="rpp-note">إدارة المايكات والطلبات تظهر فقط لمن يملك صلاحيتها في هذه الغرفة.</p>
          ) : null}
        </div>
      </section>
    </>
  );
}

export default RoomProPanel;
