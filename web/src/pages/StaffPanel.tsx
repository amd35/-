import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import '../staff.css';
import { api, assetUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { Avatar, formatCoins, formatTimeAgo, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { RankBadge, rankName, type RankInfo } from '../components/RankBadge';
import StaffRanksPanel from '../components/staff/StaffRanksPanel';
import StaffBoxesPanel from '../components/staff/StaffBoxesPanel';
import StaffBalancesPanel from '../components/staff/StaffBalancesPanel';

/**
 * «لوحة الطاقم» — the rank-based panel for the official support team and the
 * supervisors. Every section is rendered only when the signed-in rank carries
 * the matching permission, and the server re-checks each request, so hiding a
 * tab is a convenience and never the security boundary.
 */

interface StaffMe {
  staff: boolean;
  rank: (RankInfo & { power?: number }) | null;
  permissions: string[];
  /** Administrative permissions granted directly from the admin panel. */
  administrative?: { key: string; label: string }[];
  sections: {
    tickets: boolean;
    users: boolean;
    moderate: boolean;
    rooms: boolean;
    orders: boolean;
    ranks: boolean;
    boxes: boolean;
    balances: boolean;
    agent: boolean;
    admin: boolean;
  } | null;
  stats: {
    openTickets: number;
    unreadTickets: number;
    todayTickets: number;
    totalUsers: number;
    bannedUsers: number;
    activeRooms: number;
    pendingOrders: number;
  } | null;
}

interface TicketRow {
  id: string;
  status: 'open' | 'closed';
  unread: number;
  lastMessageAt: string;
  createdAt: string;
  user: { id: string; username: string; displayName: string; avatarUrl: string | null; banned: boolean };
  lastMessage: { body: string; type: string; mine: boolean; createdAt: string } | null;
}

interface TicketMessage {
  id: string;
  body: string;
  type: string;
  attachmentUrl: string | null;
  attachmentName: string | null;
  createdAt: string;
  mine: boolean;
}

interface StaffUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  banned: boolean;
  banReason: string | null;
  createdAt: string;
  isAdmin: boolean;
  balance: number;
  online: boolean;
  rank: { key: string; nameAr: string; color: string } | null;
}

interface StaffRoom {
  id: string;
  name: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  active: boolean;
  createdAt: string;
  members: number;
  online: number;
  owner: { id: string; displayName: string; username: string } | null;
}

interface StaffOrder {
  id: string;
  coins: number;
  amount: number;
  currency: string;
  status: string;
  provider: string;
  createdAt: string;
  paidAt: string | null;
  user: { id: string; username: string; displayName: string; avatarUrl: string | null };
}

type Tab = 'tickets' | 'users' | 'rooms' | 'orders' | 'ranks' | 'boxes' | 'balances' | 'agent';

const TEXT = {
  ar: {
    title: 'لوحة الطاقم',
    subtitle: 'أدوات الدعم والإشراف حسب رتبتك',
    noAccess: 'لوحة الطاقم غير متاحة',
    noAccessHint: 'هذه اللوحة تظهر فقط للحسابات التي تحمل رتبة رسمية تمنح صلاحيات الدعم أو الإشراف.',
    back: 'رجوع',
    openTickets: 'بلاغات مفتوحة',
    unread: 'غير مقروء',
    today: 'جديدة اليوم',
    users: 'المستخدمون',
    bannedUsers: 'محظورون',
    activeRooms: 'غرف نشطة',
    pendingOrders: 'شحن معلّق',
    tabs: {
      tickets: 'الدعم',
      users: 'المستخدمون',
      rooms: 'غرف الأنشطة',
      orders: 'طلبات الشحن',
      ranks: 'إدارة الرتب',
      boxes: 'البوكسات اليومية',
      balances: 'إدارة الأرصدة',
      agent: 'لوحة الوكيل',
    },
    agentOpen: 'فتح لوحة الوكيل',
    agentHint: 'صلاحيتك تتضمن لوحة الوكيل: الشحن المباشر وأرصدة الوكالة.',
    permissionPanel: 'هذا القسم يفتح بصلاحية',
    all: 'الكل',
    open: 'مفتوحة',
    closed: 'مغلقة',
    searchTickets: 'ابحث باسم المستخدم أو رقمه',
    searchUsers: 'ابحث بالاسم أو رقم ID',
    searchRooms: 'ابحث باسم الغرفة',
    empty: 'لا توجد نتائج',
    reply: 'اكتب ردك هنا…',
    send: 'إرسال',
    sending: 'جارٍ الإرسال…',
    closeTicket: 'إغلاق البلاغ',
    reopenTicket: 'إعادة فتح',
    ticketClosed: 'هذا البلاغ مغلق',
    noLast: 'لا توجد رسائل بعد',
    online: 'متصل',
    offline: 'غير متصل',
    balance: 'الرصيد',
    joined: 'تاريخ الانضمام',
    banned: 'محظور',
    banReason: 'سبب الحظر',
    ban: 'حظر الحساب',
    unban: 'إلغاء الحظر',
    notifyTitle: 'عنوان الرسالة',
    notifyBody: 'نص الرسالة',
    notify: 'إرسال إشعار',
    notifySent: 'تم إرسال الإشعار',
    done: 'تم',
    members: 'أعضاء',
    onlineNow: 'متصل الآن',
    owner: 'المالك',
    closeRoom: 'إخفاء الغرفة',
    openRoom: 'تفعيل الغرفة',
    roomClosed: 'مخفية',
    roomOpen: 'نشطة',
    orderPending: 'معلّق',
    orderPaid: 'مدفوع',
    orderFailed: 'فشل',
    orderCancelled: 'ملغى',
    coins: 'ماس',
    protectedAccount: 'لا يمكن إجراء هذا على حساب إداري',
    rankTooHigh: 'رتبة هذا العضو مساوية أو أعلى من رتبتك',
  },
  en: {
    title: 'Staff panel',
    subtitle: 'Support and supervision tools for your rank',
    noAccess: 'Staff panel is not available',
    noAccessHint: 'This panel is only for accounts holding an official rank with support or supervision permissions.',
    back: 'Back',
    openTickets: 'Open tickets',
    unread: 'Unread',
    today: 'New today',
    users: 'Users',
    bannedUsers: 'Banned',
    activeRooms: 'Active rooms',
    pendingOrders: 'Pending recharges',
    tabs: {
      tickets: 'Support',
      users: 'Users',
      rooms: 'Rooms',
      orders: 'Recharge',
      ranks: 'Ranks',
      boxes: 'Daily boxes',
      balances: 'Balances',
      agent: 'Agent panel',
    },
    agentOpen: 'Open agent panel',
    agentHint: 'Your permission includes the agent panel: direct recharge and agency balances.',
    permissionPanel: 'This section opens with the permission',
    all: 'All',
    open: 'Open',
    closed: 'Closed',
    searchTickets: 'Search by user name or ID',
    searchUsers: 'Search by name or ID',
    searchRooms: 'Search by room name',
    empty: 'No results',
    reply: 'Write your reply…',
    send: 'Send',
    sending: 'Sending…',
    closeTicket: 'Close ticket',
    reopenTicket: 'Reopen',
    ticketClosed: 'This ticket is closed',
    noLast: 'No messages yet',
    online: 'Online',
    offline: 'Offline',
    balance: 'Balance',
    joined: 'Joined',
    banned: 'Banned',
    banReason: 'Ban reason',
    ban: 'Ban account',
    unban: 'Unban',
    notifyTitle: 'Message title',
    notifyBody: 'Message body',
    notify: 'Send notice',
    notifySent: 'Notice sent',
    done: 'Done',
    members: 'members',
    onlineNow: 'online now',
    owner: 'Owner',
    closeRoom: 'Hide room',
    openRoom: 'Activate room',
    roomClosed: 'Hidden',
    roomOpen: 'Active',
    orderPending: 'Pending',
    orderPaid: 'Paid',
    orderFailed: 'Failed',
    orderCancelled: 'Cancelled',
    coins: 'coins',
    protectedAccount: 'This cannot be done to an admin account',
    rankTooHigh: 'This member holds an equal or higher rank',
  },
};

const ORDER_STATUS: Record<string, string> = {
  pending: 'orderPending',
  paid: 'orderPaid',
  failed: 'orderFailed',
  cancelled: 'orderCancelled',
};

export default function StaffPanel() {
  const navigate = useNavigate();
  const toast = useToast();
  const { lang } = useI18n();
  const { me } = useAuth();
  const L = TEXT[lang === 'ar' ? 'ar' : 'en'];

  const [data, setData] = useState<StaffMe | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // A dashboard tile deep-links straight to its own tool (`/staff?tab=balances`).
  const [params] = useSearchParams();
  const requestedTab = params.get('tab') as Tab | null;
  const [tab, setTab] = useState<Tab>(requestedTab ?? 'tickets');

  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [ticketFilter, setTicketFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [ticketQuery, setTicketQuery] = useState('');
  const [openTicket, setOpenTicket] = useState<{
    ticket: { id: string; status: string; user: TicketRow['user'] };
    messages: TicketMessage[];
  } | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);

  const [userQuery, setUserQuery] = useState('');
  const [users, setUsers] = useState<StaffUser[] | null>(null);
  const [selectedUser, setSelectedUser] = useState<StaffUser | null>(null);
  const [notice, setNotice] = useState({ title: '', body: '' });

  const [roomQuery, setRoomQuery] = useState('');
  const [rooms, setRooms] = useState<StaffRoom[]>([]);

  const [orderStatus, setOrderStatus] = useState('all');
  const [orders, setOrders] = useState<StaffOrder[]>([]);

  const loadMe = useCallback(async () => {
    try {
      const response = await api<StaffMe>('/staff/me');
      setData(response);
      const sections = response.sections;
      if (sections) {
        if (requestedTab && (sections as unknown as Record<string, boolean>)[requestedTab]) {
          setTab(requestedTab);
          return;
        }
        setTab(
          sections.tickets
            ? 'tickets'
            : sections.users
              ? 'users'
              : sections.ranks
                ? 'ranks'
                : sections.boxes
                  ? 'boxes'
                  : sections.balances
                    ? 'balances'
                    : sections.rooms
                      ? 'rooms'
                      : sections.orders
                        ? 'orders'
                        : 'agent'
        );
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [requestedTab]);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  const loadTickets = useCallback(async () => {
    try {
      const params = new URLSearchParams({ status: ticketFilter });
      if (ticketQuery.trim()) params.set('q', ticketQuery.trim());
      const response = await api<{ tickets: TicketRow[] }>(`/staff/tickets?${params.toString()}`);
      setTickets(response.tickets);
    } catch (err) {
      toast.push((err as Error).message, 'error');
    }
  }, [ticketFilter, ticketQuery, toast]);

  const loadRooms = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (roomQuery.trim()) params.set('q', roomQuery.trim());
      const response = await api<{ rooms: StaffRoom[] }>(`/staff/rooms?${params.toString()}`);
      setRooms(response.rooms);
    } catch (err) {
      toast.push((err as Error).message, 'error');
    }
  }, [roomQuery, toast]);

  const loadOrders = useCallback(async () => {
    try {
      const response = await api<{ orders: StaffOrder[] }>(`/staff/orders?status=${orderStatus}`);
      setOrders(response.orders);
    } catch (err) {
      toast.push((err as Error).message, 'error');
    }
  }, [orderStatus, toast]);

  useEffect(() => {
    if (!data?.sections) return;
    if (tab === 'tickets' && data.sections.tickets) void loadTickets();
    if (tab === 'rooms' && data.sections.rooms) void loadRooms();
    if (tab === 'orders' && data.sections.orders) void loadOrders();
  }, [tab, data, loadTickets, loadRooms, loadOrders]);

  const searchUsers = async () => {
    const value = userQuery.trim();
    if (!value) return;
    try {
      const response = await api<{ users: StaffUser[] }>(`/staff/users?q=${encodeURIComponent(value)}`);
      setUsers(response.users);
      setSelectedUser(null);
    } catch (err) {
      toast.push((err as Error).message, 'error');
    }
  };

  const openThread = async (id: string) => {
    try {
      const response = await api<{
        ticket: { id: string; status: string; user: TicketRow['user'] };
        messages: TicketMessage[];
      }>(`/staff/tickets/${id}`);
      setOpenTicket(response);
      setReply('');
      await loadTickets();
    } catch (err) {
      toast.push((err as Error).message, 'error');
    }
  };

  const sendReply = async () => {
    if (!openTicket || !reply.trim()) return;
    setBusy(true);
    try {
      await api(`/staff/tickets/${openTicket.ticket.id}/reply`, {
        method: 'POST',
        body: { body: reply.trim() },
      });
      setReply('');
      await openThread(openTicket.ticket.id);
      toast.push(L.done, 'success');
    } catch (err) {
      toast.push((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const setTicketStatus = async (status: 'open' | 'closed') => {
    if (!openTicket) return;
    setBusy(true);
    try {
      await api(`/staff/tickets/${openTicket.ticket.id}/status`, {
        method: 'POST',
        body: { status },
      });
      await openThread(openTicket.ticket.id);
      toast.push(L.done, 'success');
    } catch (err) {
      toast.push((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const moderate = async (action: 'ban' | 'unban') => {
    if (!selectedUser) return;
    setBusy(true);
    try {
      await api(`/staff/users/${selectedUser.id}/${action}`, {
        method: 'POST',
        body: action === 'ban' ? { reason: notice.body || 'Policy violation' } : {},
      });
      setSelectedUser({ ...selectedUser, banned: action === 'ban', banReason: action === 'ban' ? notice.body : null });
      toast.push(L.done, 'success');
      await searchUsers();
    } catch (err) {
      toast.push((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const sendNotice = async () => {
    if (!selectedUser || !notice.title.trim()) return;
    setBusy(true);
    try {
      await api(`/staff/users/${selectedUser.id}/notify`, {
        method: 'POST',
        body: { title: notice.title.trim(), body: notice.body.trim() },
      });
      toast.push(L.notifySent, 'success');
      setNotice({ title: '', body: '' });
    } catch (err) {
      toast.push((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleRoom = async (room: StaffRoom) => {
    try {
      await api(`/staff/rooms/${room.id}/active`, {
        method: 'POST',
        body: { active: !room.active },
      });
      setRooms((rows) => rows.map((row) => (row.id === room.id ? { ...row, active: !room.active } : row)));
    } catch (err) {
      toast.push((err as Error).message, 'error');
    }
  };

  if (loading) {
    return (
      <AppShell title={L.title} active="profile">
        <Spinner />
      </AppShell>
    );
  }

  if (!data?.staff || !data.sections) {
    return (
      <AppShell title={L.title} active="profile">
        <div className="page">
          <div className="card center stack">
            <Icon name="lock" size={28} />
            <h2 style={{ fontSize: 18 }}>{L.noAccess}</h2>
            <p className="tiny muted">{error || L.noAccessHint}</p>
            <button className="btn btn-ghost btn-block" onClick={() => navigate('/profile')}>
              {L.back}
            </button>
          </div>
        </div>
      </AppShell>
    );
  }

  const sections = data.sections;
  // One tab per permission the rank carries — each opens its own panel of tools.
  const allTabs: { key: Tab; label: string; on: boolean }[] = [
    { key: 'tickets', label: L.tabs.tickets, on: sections.tickets },
    { key: 'users', label: L.tabs.users, on: sections.users },
    { key: 'ranks', label: L.tabs.ranks, on: sections.ranks },
    { key: 'boxes', label: L.tabs.boxes, on: sections.boxes },
    { key: 'balances', label: L.tabs.balances, on: sections.balances },
    { key: 'rooms', label: L.tabs.rooms, on: sections.rooms },
    { key: 'orders', label: L.tabs.orders, on: sections.orders },
    { key: 'agent', label: L.tabs.agent, on: sections.agent },
  ];
  const tabs = allTabs.filter((row) => row.on);

  const stats = data.stats;

  return (
    <AppShell title={L.title} active="profile" bare>
      <div className="page page-tight staff-page">
        <header className="staff-hero">
          <div className="staff-hero-glow" aria-hidden="true" />
          <div className="staff-hero-top">
            <Avatar
              user={{
                displayName: me?.user.displayName ?? '',
                avatarUrl: me?.user.avatarUrl ?? null,
              }}
              size={58}
            />
            <div className="staff-hero-id">
              <div className="staff-hero-name">{me?.user.displayName}</div>
              {data.rank ? (
                <span className="staff-rank" style={{ color: data.rank.color }}>
                  <RankBadge rank={data.rank} size={22} />
                  {rankName(data.rank, lang === 'ar' ? 'ar' : 'en')}
                </span>
              ) : (
                <span className="staff-rank">{L.subtitle}</span>
              )}
              <div className="staff-hero-sub">#{me?.user.username}</div>
            </div>
            <button
              className="icon-btn plain"
              onClick={() => navigate('/settings')}
              aria-label={L.back}
            >
              <Icon name="x" size={19} />
            </button>
          </div>
        </header>

        {data.administrative?.length ? (
          <section className="staff-perm-chips">
            {data.administrative.map((item) => (
              <span key={item.key} className="staff-perm-chip">
                {item.label}
              </span>
            ))}
          </section>
        ) : null}

        {stats ? (
          <section className="staff-stats">
            {sections.tickets ? (
              <>
                <div className="staff-stat">
                  <span className="staff-stat-value">{formatCoins(stats.openTickets)}</span>
                  <span className="staff-stat-label">{L.openTickets}</span>
                </div>
                <div className="staff-stat accent">
                  <span className="staff-stat-value">{formatCoins(stats.unreadTickets)}</span>
                  <span className="staff-stat-label">{L.unread}</span>
                </div>
              </>
            ) : null}
            {sections.users ? (
              <div className="staff-stat">
                <span className="staff-stat-value">{formatCoins(stats.totalUsers)}</span>
                <span className="staff-stat-label">{L.users}</span>
              </div>
            ) : null}
            {sections.rooms ? (
              <div className="staff-stat">
                <span className="staff-stat-value">{formatCoins(stats.activeRooms)}</span>
                <span className="staff-stat-label">{L.activeRooms}</span>
              </div>
            ) : null}
            {sections.orders ? (
              <div className="staff-stat">
                <span className="staff-stat-value">{formatCoins(stats.pendingOrders)}</span>
                <span className="staff-stat-label">{L.pendingOrders}</span>
              </div>
            ) : null}
          </section>
        ) : null}

        <nav className="staff-tabs" role="tablist">
          {tabs.map((row) => (
            <button
              key={row.key}
              role="tab"
              aria-selected={tab === row.key}
              className={`staff-tab ${tab === row.key ? 'active' : ''}`}
              onClick={() => {
                setTab(row.key);
                setOpenTicket(null);
              }}
            >
              {row.label}
            </button>
          ))}
        </nav>

        {/* ------------------------------------------------------ support */}
        {tab === 'tickets' && sections.tickets ? (
          openTicket ? (
            <section className="staff-card staff-thread">
              <div className="staff-thread-head">
                <button className="icon-btn plain" onClick={() => setOpenTicket(null)} aria-label={L.back}>
                  <Icon name="arrowLeft" size={19} />
                </button>
                <Avatar user={openTicket.ticket.user} size={38} />
                <div className="staff-thread-id">
                  <div className="staff-thread-name">{openTicket.ticket.user.displayName}</div>
                  <div className="tiny muted">#{openTicket.ticket.user.username}</div>
                </div>
                <span className={`staff-pill ${openTicket.ticket.status === 'open' ? 'on' : ''}`}>
                  {openTicket.ticket.status === 'open' ? L.open : L.closed}
                </span>
              </div>

              <div className="staff-messages">
                {openTicket.messages.length === 0 ? (
                  <div className="tiny muted center">{L.noLast}</div>
                ) : (
                  openTicket.messages.map((message) => (
                    <div key={message.id} className={`staff-msg ${message.mine ? 'mine' : ''}`}>
                      {message.attachmentUrl ? (
                        <img
                          className="staff-msg-media"
                          src={assetUrl(message.attachmentUrl)}
                          alt={message.attachmentName ?? ''}
                        />
                      ) : null}
                      {message.body ? <div className="staff-msg-body">{message.body}</div> : null}
                      <span className="staff-msg-time">
                        {formatTimeAgo(message.createdAt, lang === 'ar' ? 'ar' : 'en')}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="staff-reply">
                <textarea
                  className="input staff-textarea"
                  placeholder={L.reply}
                  value={reply}
                  onChange={(event) => setReply(event.target.value)}
                  rows={3}
                />
                <div className="staff-reply-actions">
                  <button
                    className="btn btn-primary btn-sm grow"
                    disabled={busy || !reply.trim()}
                    onClick={() => void sendReply()}
                  >
                    <Icon name="send" size={15} /> {busy ? L.sending : L.send}
                  </button>
                  <button
                    className={`btn btn-sm ${openTicket.ticket.status === 'open' ? 'btn-ghost' : 'btn-outline'}`}
                    disabled={busy}
                    onClick={() =>
                      void setTicketStatus(openTicket.ticket.status === 'open' ? 'closed' : 'open')
                    }
                  >
                    {openTicket.ticket.status === 'open' ? L.closeTicket : L.reopenTicket}
                  </button>
                </div>
              </div>
            </section>
          ) : (
            <section className="staff-card">
              <div className="staff-filters">
                {(['all', 'open', 'closed'] as const).map((key) => (
                  <button
                    key={key}
                    className={`staff-chip ${ticketFilter === key ? 'on' : ''}`}
                    onClick={() => setTicketFilter(key)}
                  >
                    {key === 'all' ? L.all : key === 'open' ? L.open : L.closed}
                  </button>
                ))}
              </div>
              <div className="staff-search">
                <input
                  className="input"
                  placeholder={L.searchTickets}
                  value={ticketQuery}
                  onChange={(event) => setTicketQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void loadTickets();
                  }}
                />
                <button className="btn btn-primary btn-sm" onClick={() => void loadTickets()}>
                  {lang === 'ar' ? 'بحث' : 'Search'}
                </button>
              </div>

              <div className="staff-list">
                {tickets.length === 0 ? (
                  <div className="tiny muted center staff-empty">{L.empty}</div>
                ) : (
                  tickets.map((ticket) => (
                    <button
                      key={ticket.id}
                      className="staff-ticket"
                      onClick={() => void openThread(ticket.id)}
                    >
                      <Avatar user={ticket.user} size={44} />
                      <div className="staff-ticket-main">
                        <div className="staff-ticket-top">
                          <span className="staff-ticket-name">{ticket.user.displayName}</span>
                          <span className="staff-ticket-time">
                            {formatTimeAgo(ticket.lastMessageAt, lang === 'ar' ? 'ar' : 'en')}
                          </span>
                        </div>
                        <div className="staff-ticket-last">
                          {ticket.lastMessage
                            ? `${ticket.lastMessage.mine ? '↩ ' : ''}${
                                ticket.lastMessage.body || ticket.lastMessage.type
                              }`
                            : L.noLast}
                        </div>
                      </div>
                      {ticket.unread > 0 ? (
                        <span className="staff-unread">{ticket.unread > 9 ? '9+' : ticket.unread}</span>
                      ) : null}
                    </button>
                  ))
                )}
              </div>
            </section>
          )
        ) : null}

        {/* -------------------------------------------------------- users */}
        {tab === 'users' && sections.users ? (
          <section className="staff-card">
            <div className="staff-search">
              <input
                className="input"
                placeholder={L.searchUsers}
                value={userQuery}
                onChange={(event) => setUserQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void searchUsers();
                }}
              />
              <button className="btn btn-primary btn-sm" onClick={() => void searchUsers()}>
                {lang === 'ar' ? 'بحث' : 'Search'}
              </button>
            </div>

            {users && users.length === 0 ? <div className="tiny muted center staff-empty">{L.empty}</div> : null}

            <div className="staff-list">
              {(users ?? []).map((user) => (
                <button
                  key={user.id}
                  className="staff-ticket"
                  onClick={() => {
                    setSelectedUser(user);
                    setNotice({ title: '', body: '' });
                  }}
                >
                  <Avatar user={user} size={44} />
                  <div className="staff-ticket-main">
                    <div className="staff-ticket-top">
                      <span className="staff-ticket-name">{user.displayName}</span>
                      <span className={`staff-dot ${user.online ? 'on' : ''}`} title={user.online ? L.online : L.offline} />
                    </div>
                    <div className="staff-ticket-last">
                      #{user.username} · {formatCoins(user.balance)}
                      {user.rank ? ` · ${user.rank.nameAr}` : ''}
                    </div>
                  </div>
                  {user.banned ? <span className="staff-pill danger">{L.banned}</span> : null}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {/* -------------------------------------------------------- ranks */}
        {tab === 'ranks' && sections.ranks ? <StaffRanksPanel /> : null}

        {/* -------------------------------------------------------- boxes */}
        {tab === 'boxes' && sections.boxes ? <StaffBoxesPanel /> : null}

        {/* ----------------------------------------------------- balances */}
        {tab === 'balances' && sections.balances ? <StaffBalancesPanel /> : null}

        {/* -------------------------------------------------------- agent */}
        {tab === 'agent' && sections.agent ? (
          <section className="staff-card">
            <div className="tiny muted">{L.agentHint}</div>
            <button className="btn btn-primary btn-block" onClick={() => navigate('/agent')}>
              {L.agentOpen}
            </button>
          </section>
        ) : null}

        {/* -------------------------------------------------------- rooms */}
        {tab === 'rooms' && sections.rooms ? (
          <section className="staff-card">
            <div className="staff-search">
              <input
                className="input"
                placeholder={L.searchRooms}
                value={roomQuery}
                onChange={(event) => setRoomQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void loadRooms();
                }}
              />
              <button className="btn btn-primary btn-sm" onClick={() => void loadRooms()}>
                {lang === 'ar' ? 'بحث' : 'Search'}
              </button>
            </div>

            <div className="staff-list">
              {rooms.length === 0 ? <div className="tiny muted center staff-empty">{L.empty}</div> : null}
              {rooms.map((room) => (
                <div key={room.id} className="staff-room">
                  <div className="staff-room-art">
                    {room.avatarUrl || room.coverUrl ? (
                      <img src={assetUrl(room.avatarUrl || room.coverUrl)} alt={room.name} />
                    ) : (
                      <Icon name="volume" size={20} />
                    )}
                  </div>
                  <div className="staff-room-main">
                    <div className="staff-ticket-top">
                      <span className="staff-ticket-name">{room.name}</span>
                      <span className={`staff-pill ${room.active ? 'on' : 'danger'}`}>
                        {room.active ? L.roomOpen : L.roomClosed}
                      </span>
                    </div>
                    <div className="staff-ticket-last">
                      {room.owner ? `${L.owner}: ${room.owner.displayName}` : '—'} · {room.members} {L.members}
                      {room.online > 0 ? ` · ${room.online} ${L.onlineNow}` : ''}
                    </div>
                  </div>
                  <button
                    className={`btn btn-xs ${room.active ? 'btn-ghost' : 'btn-outline'}`}
                    onClick={() => void toggleRoom(room)}
                  >
                    {room.active ? L.closeRoom : L.openRoom}
                  </button>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* ------------------------------------------------------- orders */}
        {tab === 'orders' && sections.orders ? (
          <section className="staff-card">
            <div className="staff-filters">
              {['all', 'pending', 'paid', 'failed'].map((key) => (
                <button
                  key={key}
                  className={`staff-chip ${orderStatus === key ? 'on' : ''}`}
                  onClick={() => setOrderStatus(key)}
                >
                  {key === 'all' ? L.all : L[ORDER_STATUS[key] as keyof typeof L] as string}
                </button>
              ))}
            </div>
            <div className="staff-list">
              {orders.length === 0 ? <div className="tiny muted center staff-empty">{L.empty}</div> : null}
              {orders.map((order) => (
                <div key={order.id} className="staff-order">
                  <Avatar user={order.user} size={38} />
                  <div className="staff-order-main">
                    <div className="staff-ticket-top">
                      <span className="staff-ticket-name">{order.user.displayName}</span>
                      <span className="staff-ticket-time">
                        {formatTimeAgo(order.createdAt, lang === 'ar' ? 'ar' : 'en')}
                      </span>
                    </div>
                    <div className="staff-ticket-last">
                      {formatCoins(order.coins)} {L.coins} · {formatCoins(order.amount)} {order.currency}
                    </div>
                  </div>
                  <span className={`staff-pill status-${order.status}`}>
                    {L[ORDER_STATUS[order.status] as keyof typeof L] as string}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <Sheet
        open={Boolean(selectedUser)}
        onClose={() => setSelectedUser(null)}
        title={selectedUser?.displayName}
      >
        {selectedUser ? (
          <div className="staff-user-sheet">
            <div className="staff-user-head">
              <Avatar user={selectedUser} size={58} />
              <div>
                <div className="staff-user-name">{selectedUser.displayName}</div>
                <div className="tiny muted">#{selectedUser.username}</div>
                {selectedUser.rank ? (
                  <div className="tiny" style={{ color: selectedUser.rank.color }}>
                    {selectedUser.rank.nameAr}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="staff-user-facts">
              <div>
                <span className="tiny muted">{L.balance}</span>
                <strong>{formatCoins(selectedUser.balance)}</strong>
              </div>
              <div>
                <span className="tiny muted">{L.joined}</span>
                <strong>{formatTimeAgo(selectedUser.createdAt, lang === 'ar' ? 'ar' : 'en')}</strong>
              </div>
              <div>
                <span className="tiny muted">{L.online}</span>
                <strong>{selectedUser.online ? L.online : L.offline}</strong>
              </div>
            </div>

            {selectedUser.banned ? (
              <div className="staff-banned-note">
                {L.banned}
                {selectedUser.banReason ? ` — ${selectedUser.banReason}` : ''}
              </div>
            ) : null}

            {sections.moderate ? (
              <button
                className={`btn btn-block ${selectedUser.banned ? 'btn-outline' : 'btn-danger'}`}
                disabled={busy}
                onClick={() => void moderate(selectedUser.banned ? 'unban' : 'ban')}
              >
                <Icon name="ban" size={16} /> {selectedUser.banned ? L.unban : L.ban}
              </button>
            ) : null}

            {sections.tickets ? (
              <div className="staff-notice">
                <div className="tiny muted">{L.notify}</div>
                <input
                  className="input"
                  placeholder={L.notifyTitle}
                  value={notice.title}
                  onChange={(event) => setNotice({ ...notice, title: event.target.value })}
                />
                <textarea
                  className="input staff-textarea"
                  placeholder={L.notifyBody}
                  rows={2}
                  value={notice.body}
                  onChange={(event) => setNotice({ ...notice, body: event.target.value })}
                />
                <button
                  className="btn btn-primary btn-block"
                  disabled={busy || !notice.title.trim()}
                  onClick={() => void sendNotice()}
                >
                  <Icon name="send" size={15} /> {L.notify}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </Sheet>
    </AppShell>
  );
}
