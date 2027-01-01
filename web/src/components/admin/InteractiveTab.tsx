import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Stat, Table, Toggle, useAdminData } from './shared';

/**
 * INTERACTIVE MANAGEMENT — the admin section of the interactive system
 * (10,000 virtual accounts, rooms, messages, cards, tasks, games, server health).
 */
interface Settings {
  isEnabled: boolean;
  accountTarget: number;
  roomTarget: number;
  messagesPerCard: number;
  superCardDays: number;
  superCardMessages: number;
  dailyReplyCap: number;
  minSecondsBetweenMessages: number;
  autoMessages: boolean;
  roomJoinMessages: boolean;
  gamesEnabled: boolean;
}

interface Overview {
  settings: Settings;
  counts: {
    accounts: number;
    activeAccounts: number;
    bannedAccounts: number;
    rooms: number;
    activeRooms: number;
    messages: number;
    messagesToday: number;
    messagesFromMembers: number;
    cards: number;
    cardsMessagesUsed: number;
    superCards: number;
    tasksDone: number;
    tasksTotal: number;
  };
  rooms: { id: string; name: string; members_count: number; is_active: boolean; category: string }[];
  games: { id: string; key: string; name: string; is_enabled: boolean; kind: string }[];
  server: { uptimeSeconds: number; rssMb: number; heapMb: number; dbSize: string; node: string };
}

interface AdminAccount {
  id: string;
  code: string;
  name: string;
  gender: string;
  age: number;
  city: string | null;
  style: string;
  bio: string;
  is_active: boolean;
  is_banned: boolean;
  messages_sent: number;
  room_name: string | null;
}

interface AdminMessage {
  id: string;
  sender: string;
  body: string;
  intent: string | null;
  created_at: string;
  account_name: string;
  user_name: string;
  user_code: string;
}

interface TaskStat {
  key: string;
  title: string;
  reward: number;
  done: number;
  assigned: number;
}

export default function InteractiveTab() {
  const { push: toast } = useToast();
  const { data, loading, error, reload } = useAdminData<Overview>('/admin/interactive');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);

  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [accountTotal, setAccountTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [accountPage, setAccountPage] = useState(0);

  const [messages, setMessages] = useState<AdminMessage[]>([]);
  const [tasks, setTasks] = useState<TaskStat[]>([]);

  const [roomName, setRoomName] = useState('');
  const [roomDescription, setRoomDescription] = useState('');
  const [grantUser, setGrantUser] = useState('');
  const [grantKind, setGrantKind] = useState<'normal' | 'task' | 'super'>('normal');
  const [grantMessages, setGrantMessages] = useState('10');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data?.settings) setSettings(data.settings);
  }, [data]);

  const loadAccounts = useCallback(async (term: string, page: number) => {
    const query = term.trim() ? `&q=${encodeURIComponent(term.trim())}` : '';
    try {
      const payload = await api<{ accounts: AdminAccount[]; total: number }>(
        `/admin/interactive/accounts?limit=25&offset=${page * 25}${query}`,
        { admin: true, fresh: true }
      );
      setAccounts(payload.accounts);
      setAccountTotal(payload.total);
    } catch {
      setAccounts([]);
    }
  }, []);

  const loadMessages = useCallback(async () => {
    try {
      const payload = await api<{ messages: AdminMessage[] }>('/admin/interactive/messages?limit=25', {
        admin: true,
        fresh: true,
      });
      setMessages(payload.messages);
    } catch {
      setMessages([]);
    }
  }, []);

  const loadTasks = useCallback(async () => {
    try {
      const payload = await api<{ tasks: TaskStat[] }>('/admin/interactive/tasks', { admin: true, fresh: true });
      setTasks(payload.tasks);
    } catch {
      setTasks([]);
    }
  }, []);

  useEffect(() => {
    void loadAccounts(search, accountPage);
  }, [search, accountPage, loadAccounts]);

  useEffect(() => {
    void loadMessages();
    void loadTasks();
  }, [loadMessages, loadTasks]);

  const patchSettings = async (patch: Partial<Settings>) => {
    setSaving(true);
    try {
      const payload = await api<{ settings: Settings }>('/admin/interactive/settings', {
        method: 'PATCH',
        body: patch,
        admin: true,
      });
      setSettings(payload.settings);
      toast('تم حفظ إعدادات النظام التفاعلي', 'success');
      reload();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const updateAccount = async (account: AdminAccount, patch: Record<string, unknown>) => {
    try {
      await api(`/admin/interactive/accounts/${account.id}`, { method: 'PATCH', body: patch, admin: true });
      void loadAccounts(search, accountPage);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const createRoom = async () => {
    if (!roomName.trim()) return;
    setBusy(true);
    try {
      await api('/admin/interactive/rooms', {
        method: 'POST',
        body: { name: roomName.trim(), description: roomDescription.trim() },
        admin: true,
      });
      setRoomName('');
      setRoomDescription('');
      toast('تم إنشاء الغرفة', 'success');
      reload();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleRoom = async (room: Overview['rooms'][number]) => {
    try {
      await api(`/admin/interactive/rooms/${room.id}`, {
        method: 'PATCH',
        body: { isActive: !room.is_active },
        admin: true,
      });
      reload();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const toggleGame = async (game: Overview['games'][number]) => {
    try {
      await api(`/admin/interactive/games/${game.id}`, {
        method: 'PATCH',
        body: { isEnabled: !game.is_enabled },
        admin: true,
      });
      reload();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const grantCard = async () => {
    if (!grantUser.trim()) return;
    setBusy(true);
    try {
      await api('/admin/interactive/cards/grant', {
        method: 'POST',
        body: { userId: grantUser.trim(), kind: grantKind, messages: Number(grantMessages) || 10 },
        admin: true,
      });
      toast('تم إنشاء البطاقة للمستخدم', 'success');
      setGrantUser('');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const reseed = async () => {
    setBusy(true);
    try {
      const payload = await api<{ accounts: number }>('/admin/interactive/seed', { method: 'POST', admin: true });
      toast(`تمت المزامنة — ${payload.accounts.toLocaleString('ar-IQ')} حساب`, 'success');
      reload();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <AdminCard title="INTERACTIVE MANAGEMENT"><Empty text="جارٍ التحميل…" /></AdminCard>;
  if (error && !data) return <AdminCard title="INTERACTIVE MANAGEMENT"><Empty text={error} /></AdminCard>;
  if (!data) return null;

  const counts = data.counts;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <AdminCard
        title="INTERACTIVE MANAGEMENT"
        subtitle="إدارة 10,000 حساب افتراضي · الغرف · الرسائل · البطاقات · المهام · الألعاب"
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" disabled={busy} onClick={() => void reseed()}>
              مزامنة الحسابات
            </button>
            <button type="button" className="btn ghost" onClick={() => reload()}>
              تحديث
            </button>
          </div>
        }
      >
        <div className="stats-grid">
          <Stat label="الحسابات الافتراضية" value={counts.accounts.toLocaleString('ar-IQ')} hint={`${counts.activeAccounts} نشط`} />
          <Stat label="الغرف" value={counts.rooms} hint={`${counts.activeRooms} مفتوحة`} />
          <Stat label="رسائل اليوم" value={counts.messagesToday} hint={`${counts.messages} إجمالاً`} />
          <Stat label="بطاقات المراسلة" value={counts.cards} hint={`${counts.superCards} فائقة`} />
          <Stat label="مهام مكتملة" value={counts.tasksDone} hint={`من ${counts.tasksTotal}`} />
          <Stat label="استهلاك الذاكرة" value={`${data.server.rssMb} MB`} hint={`uptime ${Math.round(data.server.uptimeSeconds / 60)} دقيقة`} />
          <Stat label="حجم قاعدة البيانات" value={data.server.dbSize} hint={data.server.node} />
        </div>
      </AdminCard>

      <AdminCard title="إعدادات النظام" subtitle="إيقاف/تشغيل النظام كاملاً، عدد الحسابات، حدود الرسائل، مدة البطاقات">
        {settings ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Toggle
              checked={settings.isEnabled}
              label="تشغيل النظام التفاعلي بالكامل"
              onChange={(value) => void patchSettings({ isEnabled: value })}
            />
            <Toggle
              checked={settings.autoMessages}
              label="السماح بالرسائل التلقائية من الحسابات"
              onChange={(value) => void patchSettings({ autoMessages: value })}
            />
            <Toggle
              checked={settings.roomJoinMessages}
              label="رسالة ترحيب عند دخول الغرفة"
              onChange={(value) => void patchSettings({ roomJoinMessages: value })}
            />
            <Toggle
              checked={settings.gamesEnabled}
              label="تشغيل الألعاب التفاعلية"
              onChange={(value) => void patchSettings({ gamesEnabled: value })}
            />
            <div className="grid-3">
              <Field label="عدد الحسابات المستهدف">
                <input
                  type="number"
                  value={settings.accountTarget}
                  onChange={(event) => setSettings({ ...settings, accountTarget: Number(event.target.value) })}
                  onBlur={() => void patchSettings({ accountTarget: settings.accountTarget })}
                />
              </Field>
              <Field label="عدد الغرف التلقائية">
                <input
                  type="number"
                  value={settings.roomTarget}
                  onChange={(event) => setSettings({ ...settings, roomTarget: Number(event.target.value) })}
                  onBlur={() => void patchSettings({ roomTarget: settings.roomTarget })}
                />
              </Field>
              <Field label="رسائل البطاقة العادية">
                <input
                  type="number"
                  value={settings.messagesPerCard}
                  onChange={(event) => setSettings({ ...settings, messagesPerCard: Number(event.target.value) })}
                  onBlur={() => void patchSettings({ messagesPerCard: settings.messagesPerCard })}
                />
              </Field>
              <Field label="مدة بطاقة الشحن (أيام)">
                <input
                  type="number"
                  value={settings.superCardDays}
                  onChange={(event) => setSettings({ ...settings, superCardDays: Number(event.target.value) })}
                  onBlur={() => void patchSettings({ superCardDays: settings.superCardDays })}
                />
              </Field>
              <Field label="رسائل البطاقة الفائقة">
                <input
                  type="number"
                  value={settings.superCardMessages}
                  onChange={(event) => setSettings({ ...settings, superCardMessages: Number(event.target.value) })}
                  onBlur={() => void patchSettings({ superCardMessages: settings.superCardMessages })}
                />
              </Field>
              <Field label="الحد اليومي للرسائل">
                <input
                  type="number"
                  value={settings.dailyReplyCap}
                  onChange={(event) => setSettings({ ...settings, dailyReplyCap: Number(event.target.value) })}
                  onBlur={() => void patchSettings({ dailyReplyCap: settings.dailyReplyCap })}
                />
              </Field>
              <Field label="أقل مدة بين رسالتين (ثانية)">
                <input
                  type="number"
                  value={settings.minSecondsBetweenMessages}
                  onChange={(event) => setSettings({ ...settings, minSecondsBetweenMessages: Number(event.target.value) })}
                  onBlur={() => void patchSettings({ minSecondsBetweenMessages: settings.minSecondsBetweenMessages })}
                />
              </Field>
            </div>
            {saving ? <span className="tiny">جارٍ الحفظ…</span> : null}
          </div>
        ) : (
          <Empty text="لا توجد إعدادات" />
        )}
      </AdminCard>

      <AdminCard title="الغرف التفاعلية" subtitle="إنشاء غرفة جديدة (لا يُسمح بالتكرار) وإيقاف/تشغيل أي غرفة">
        <div className="grid-3">
          <Field label="اسم الغرفة">
            <input value={roomName} onChange={(event) => setRoomName(event.target.value)} placeholder="مثال: سهرة أهل بغداد" />
          </Field>
          <Field label="وصف الغرفة">
            <input
              value={roomDescription}
              onChange={(event) => setRoomDescription(event.target.value)}
              placeholder="وصف قصير يظهر للأعضاء"
            />
          </Field>
          <Field label="&nbsp;">
            <button type="button" className="btn" disabled={busy || !roomName.trim()} onClick={() => void createRoom()}>
              إنشاء الغرفة
            </button>
          </Field>
        </div>
        <Table head={['الغرفة', 'الأعضاء', 'الحالة', '']}>
          {data.rooms.map((room) => (
            <tr key={room.id}>
              <td>{room.name}</td>
              <td>{room.members_count}</td>
              <td>{room.is_active ? 'مفتوحة' : 'مخفية'}</td>
              <td>
                <button type="button" className="btn ghost" onClick={() => void toggleRoom(room)}>
                  {room.is_active ? 'إخفاء' : 'تشغيل'}
                </button>
              </td>
            </tr>
          ))}
        </Table>
      </AdminCard>

      <AdminCard title="الحسابات الافتراضية" subtitle="بحث، إيقاف، حظر وإعادة تشغيل أي حساب من الـ10,000">
        <div className="grid-3">
          <Field label="بحث">
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="اسم أو رمز الحساب" />
          </Field>
          <Field label="الإجمالي">
            <div className="tiny">{accountTotal.toLocaleString('ar-IQ')} حساب</div>
          </Field>
          <Field label="التنقل">
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn ghost" disabled={accountPage === 0} onClick={() => setAccountPage((p) => Math.max(0, p - 1))}>
                السابق
              </button>
              <button
                type="button"
                className="btn ghost"
                disabled={(accountPage + 1) * 25 >= accountTotal}
                onClick={() => setAccountPage((p) => p + 1)}
              >
                التالي
              </button>
            </div>
          </Field>
        </div>
        <Table head={['الرمز', 'الاسم', 'النمط', 'الغرفة', 'رسائل', 'الحالة', 'إجراء']}>
          {accounts.map((account) => (
            <tr key={account.id}>
              <td className="tiny">{account.code}</td>
              <td>{account.name}</td>
              <td className="tiny">{account.style}</td>
              <td className="tiny">{account.room_name || '—'}</td>
              <td>{account.messages_sent}</td>
              <td>{account.is_banned ? 'محظور' : account.is_active ? 'نشط' : 'موقوف'}</td>
              <td>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => void updateAccount(account, { isActive: !account.is_active })}
                  >
                    {account.is_active ? 'إيقاف' : 'تشغيل'}
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => void updateAccount(account, { isBanned: !account.is_banned })}
                  >
                    {account.is_banned ? 'رفع الحظر' : 'حظر'}
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      </AdminCard>

      <AdminCard title="بطاقات المراسلة" subtitle="إنشاء بطاقة لأي مستخدم بالمعرّف (uuid) مع تحديد عدد الرسائل">
        <div className="grid-3">
          <Field label="معرّف المستخدم">
            <input value={grantUser} onChange={(event) => setGrantUser(event.target.value)} placeholder="uuid" />
          </Field>
          <Field label="نوع البطاقة">
            <select value={grantKind} onChange={(event) => setGrantKind(event.target.value as 'normal' | 'task' | 'super')}>
              <option value="normal">عادية</option>
              <option value="task">مهمة</option>
              <option value="super">فائقة</option>
            </select>
          </Field>
          <Field label="عدد الرسائل">
            <input type="number" value={grantMessages} onChange={(event) => setGrantMessages(event.target.value)} />
          </Field>
        </div>
        <button type="button" className="btn" disabled={busy || !grantUser.trim()} onClick={() => void grantCard()}>
          إنشاء البطاقة
        </button>
      </AdminCard>

      <AdminCard title="الألعاب التفاعلية" subtitle="تشغيل/إيقاف كل لعبة — الحسابات الافتراضية تشارك فعلياً في الجولات">
        <Table head={['اللعبة', 'النوع', 'الحالة', '']}>
          {data.games.map((game) => (
            <tr key={game.id}>
              <td>{game.name}</td>
              <td className="tiny">{game.kind}</td>
              <td>{game.is_enabled ? 'مفعّلة' : 'موقوفة'}</td>
              <td>
                <button type="button" className="btn ghost" onClick={() => void toggleGame(game)}>
                  {game.is_enabled ? 'إيقاف' : 'تشغيل'}
                </button>
              </td>
            </tr>
          ))}
        </Table>
      </AdminCard>

      <AdminCard title="المهام" subtitle="نسبة إنجاز كل مهمة من مهام المستخدمين الجدد">
        <Table head={['المهمة', 'المكافأة', 'أُنجزت', 'أُسندت']}>
          {tasks.map((task) => (
            <tr key={task.key}>
              <td>{task.title}</td>
              <td>{task.reward} رسالة</td>
              <td>{task.done}</td>
              <td>{task.assigned}</td>
            </tr>
          ))}
        </Table>
      </AdminCard>

      <AdminCard title="آخر الرسائل" subtitle="مراقبة المحادثات بين الأعضاء الحقيقيين والحسابات الافتراضية">
        {messages.length ? (
          <Table head={['المستخدم', 'الحساب الافتراضي', 'المرسل', 'الرسالة']}>
            {messages.map((message) => (
              <tr key={message.id}>
                <td className="tiny">{message.user_name}</td>
                <td className="tiny">{message.account_name}</td>
                <td className="tiny">{message.sender === 'user' ? 'عضو' : 'افتراضي'}</td>
                <td className="tiny">{message.body.slice(0, 90)}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty text="لا توجد رسائل بعد" />
        )}
      </AdminCard>
    </div>
  );
}
