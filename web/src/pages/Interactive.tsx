import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell } from '../components/AppShell';
import { api, ApiError, assetUrl } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Avatar, Icon, Sheet, Spinner } from '../lib/ui';

/**
 * «عالم يلا فون التفاعلي» — the member-facing screen of the interactive system.
 * Everything here talks to real API routes: 10,000 virtual personas, the
 * interactive rooms, the newcomer tasks, the messaging-card wallet and the games.
 * Virtual accounts are labelled «افتراضي» everywhere so nobody mistakes them for
 * real members.
 */

interface InteractiveAccount {
  id: string;
  code: string;
  name: string;
  gender: string;
  age: number;
  city: string | null;
  style: string;
  personality: string;
  interests: string[];
  bio: string;
  avatarUrl: string;
  roomId: string | null;
  roomName: string | null;
}

interface InteractiveRoom {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  members: number;
  coverUrl: string;
}

interface InteractiveTask {
  key: string;
  title: string;
  reward: number;
  done: boolean;
  ready: boolean;
}

interface CardItem {
  id: string;
  kind: 'normal' | 'task' | 'super';
  total: number;
  used: number;
  remaining: number;
  activatedAt: string;
  expiresAt: string | null;
  usable: boolean;
}

interface WalletPayload {
  balance: number;
  cards: { normal: number; task: number; super: number };
  sent: number;
  cardsList: CardItem[];
  superCard: { activatedAt: string; expiresAt: string | null; remaining: number } | null;
  transactions: { id: string; kind: string; messages: number; note: string; created_at: string }[];
  recharges: { id: string; package_name: string; coins: number; amount: string; status: string; created_at: string }[];
}

interface MePayload {
  enabled: boolean;
  autoMessages: boolean;
  settings: { messagesPerCard: number; superCardDays: number; superCardMessages: number; dailyReplyCap: number; gamesEnabled: boolean };
  wallet: WalletPayload;
  tasks: InteractiveTask[];
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'account' | 'system';
  body: string;
  created_at: string;
}

interface GameItem {
  key: string;
  name: string;
  description: string;
  kind: string;
  players: number;
}

interface GameSession {
  sessionId: string;
  game: string;
  question: string;
  options: string[];
  participants: { id: string; name: string }[];
}

interface GameResult {
  correctIndex: number;
  userRight: boolean;
  scores: { id: string; name: string; right: boolean }[];
  correctCount: number;
  message: string;
}

const TABS = [
  { id: 'accounts', label: 'الحسابات', icon: 'users' },
  { id: 'rooms', label: 'الغرف', icon: 'rooms' },
  { id: 'tasks', label: 'المهام', icon: 'check' },
  { id: 'wallet', label: 'المحفظة', icon: 'wallet' },
  { id: 'games', label: 'الألعاب', icon: 'game' },
] as const;

type TabId = (typeof TABS)[number]['id'];

const CARD_LABEL: Record<string, string> = { normal: 'بطاقة عادية', task: 'بطاقة مهمة', super: 'بطاقة الشحن الفائقة' };

export default function Interactive() {
  const { dir } = useI18n();
  const [tab, setTab] = useState<TabId>('accounts');
  const [me, setMe] = useState<MePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<InteractiveAccount[]>([]);
  const [accountTotal, setAccountTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [listLoading, setListLoading] = useState(false);

  const [rooms, setRooms] = useState<InteractiveRoom[]>([]);
  const [games, setGames] = useState<GameItem[]>([]);

  const [chatAccount, setChatAccount] = useState<InteractiveAccount | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatLoading, setChatLoading] = useState(false);
  const threadRef = useRef<HTMLDivElement | null>(null);

  const [roomSheet, setRoomSheet] = useState<{ room: InteractiveRoom; members: InteractiveAccount[] } | null>(null);
  const [session, setSession] = useState<GameSession | null>(null);
  const [result, setResult] = useState<GameResult | null>(null);
  const [gameBusy, setGameBusy] = useState(false);

  const loadMe = useCallback(async () => {
    try {
      const payload = await api<MePayload>('/interactive/me');
      setMe(payload);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذّر تحميل النظام التفاعلي');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAccounts = useCallback(async (term: string) => {
    setListLoading(true);
    try {
      const query = term.trim() ? `&q=${encodeURIComponent(term.trim())}` : '';
      const payload = await api<{ accounts: InteractiveAccount[]; total: number }>(
        `/interactive/accounts?limit=24${query}`,
        { fresh: true }
      );
      setAccounts(payload.accounts);
      setAccountTotal(payload.total);
    } catch {
      setAccounts([]);
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMe();
    void loadAccounts('');
    api<{ rooms: InteractiveRoom[] }>('/interactive/rooms').then((payload) => setRooms(payload.rooms)).catch(() => setRooms([]));
    api<{ games: GameItem[] }>('/interactive/games').then((payload) => setGames(payload.games)).catch(() => setGames([]));
  }, [loadMe, loadAccounts]);

  useEffect(() => {
    const timer = setTimeout(() => void loadAccounts(search), 350);
    return () => clearTimeout(timer);
  }, [search, loadAccounts]);

  const openChat = useCallback(async (account: InteractiveAccount) => {
    setChatAccount(account);
    setChatError(null);
    setMessages([]);
    setChatLoading(true);
    try {
      const payload = await api<{ messages: ChatMessage[]; balance: number }>(`/interactive/accounts/${account.id}/messages`, {
        fresh: true,
      });
      setMessages(payload.messages);
    } catch {
      setChatError('تعذّر تحميل المحادثة');
    } finally {
      setChatLoading(false);
    }
  }, []);

  const send = useCallback(async () => {
    if (!chatAccount || !draft.trim() || sending) return;
    const text = draft.trim();
    setSending(true);
    setChatError(null);
    const clientRef = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      const payload = await api<{ message: ChatMessage; reply: ChatMessage | null; balance: number }>(
        `/interactive/accounts/${chatAccount.id}/messages`,
        { method: 'POST', body: { text, clientRef } }
      );
      setMessages((prev) => [...prev, payload.message, ...(payload.reply ? [payload.reply] : [])]);
      setDraft('');
      setMe((prev) => (prev ? { ...prev, wallet: { ...prev.wallet, balance: payload.balance } } : prev));
      void loadMe();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      setChatError(
        code === 'no_messages'
          ? 'لا يوجد رصيد رسائل — أكمل مهمة أو استخدم بطاقة من المحفظة'
          : code === 'too_fast'
            ? 'انتظر قليلاً قبل إرسال رسالة أخرى'
            : code === 'daily_cap'
              ? 'وصلت للحد اليومي من الرسائل'
              : err instanceof ApiError
                ? err.message
                : 'تعذّر إرسال الرسالة'
      );
    } finally {
      setSending(false);
    }
  }, [chatAccount, draft, sending, loadMe]);

  useEffect(() => {
    if (threadRef.current) threadRef.current.scrollTop = threadRef.current.scrollHeight;
  }, [messages, chatAccount]);

  const completeTask = useCallback(
    async (key: string) => {
      try {
        await api(`/interactive/tasks/${key}/complete`, { method: 'POST' });
        await loadMe();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'تعذّر إكمال المهمة');
      }
    },
    [loadMe]
  );

  const joinRoom = useCallback(async (room: InteractiveRoom) => {
    try {
      const payload = await api<{ members: InteractiveAccount[]; welcome: { body: string } | null }>(
        `/interactive/rooms/${room.id}/join`,
        { method: 'POST' }
      );
      setRoomSheet({ room, members: payload.members });
      if (payload.welcome) setRoomSheet({ room, members: payload.members });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذّر دخول الغرفة');
    }
  }, []);

  const playGame = useCallback(async (key: string) => {
    setGameBusy(true);
    setResult(null);
    try {
      const payload = await api<GameSession>(`/interactive/games/${key}/start`, { method: 'POST' });
      setSession(payload);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذّر بدء اللعبة');
    } finally {
      setGameBusy(false);
    }
  }, []);

  const answerGame = useCallback(
    async (index: number) => {
      if (!session) return;
      setGameBusy(true);
      try {
        const payload = await api<GameResult>(`/interactive/games/sessions/${session.sessionId}/answer`, {
          method: 'POST',
          body: { index },
        });
        setResult(payload);
        void loadMe();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'تعذّر إرسال الإجابة');
      } finally {
        setGameBusy(false);
      }
    },
    [session, loadMe]
  );

  const wallet = me?.wallet;
  const doneTasks = useMemo(() => me?.tasks.filter((task) => task.done).length ?? 0, [me]);

  return (
    <AppShell title="عالم يلا فون التفاعلي" subtitle="حسابات افتراضية · غرف · مهام · بطاقات مراسلة" active="games">
      <div className="page ix-page" dir={dir}>
        <section className="ix-hero">
          <div className="ix-hero-glow" aria-hidden="true" />
          <h1>عالم يلا فون التفاعلي</h1>
          <p>
            10,000 حساب افتراضي، غرف تلقائية، مهام ومكافآت، وبطاقات مراسلة — كل الحسابات هنا <b>افتراضية</b> وليست أعضاء
            حقيقيين.
          </p>
          <div className="ix-hero-stats">
            <span>
              <b>{accountTotal.toLocaleString('ar-IQ')}</b> حساب افتراضي
            </span>
            <span>
              <b>{rooms.length}</b> غرفة
            </span>
            <span>
              <b>{wallet?.balance ?? 0}</b> رسالة متاحة
            </span>
          </div>
        </section>

        {error ? <div className="ix-alert">{error}</div> : null}
        {me && !me.enabled ? <div className="ix-alert">النظام التفاعلي متوقف حالياً من الإدارة.</div> : null}

        <nav className="ix-tabs" aria-label="أقسام النظام التفاعلي">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`ix-tab ${tab === item.id ? 'is-active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {loading ? <Spinner /> : null}

        {tab === 'accounts' ? (
          <section className="ix-section">
            <div className="ix-search">
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="ابحث باسم أو مدينة أو اهتمام…"
                aria-label="بحث الحسابات الافتراضية"
              />
              <span className="ix-count">{accountTotal.toLocaleString('ar-IQ')} حساب</span>
            </div>
            {listLoading && !accounts.length ? <Spinner /> : null}
            <div className="ix-accounts">
              {accounts.map((account) => (
                <button key={account.id} type="button" className="ix-account" onClick={() => void openChat(account)}>
                  <Avatar user={{ displayName: account.name, avatarUrl: assetUrl(account.avatarUrl) }} size={52} />
                  <span className="ix-account-body">
                    <span className="ix-account-name">
                      {account.name} <em className="ix-virtual">افتراضي</em>
                    </span>
                    <span className="ix-account-meta">
                      {account.age} سنة · {account.city} · {account.personality}
                    </span>
                    <span className="ix-account-bio">{account.bio}</span>
                  </span>
                </button>
              ))}
            </div>
            {!listLoading && !accounts.length ? <p className="ix-empty">لا توجد نتائج.</p> : null}
          </section>
        ) : null}

        {tab === 'rooms' ? (
          <section className="ix-section">
            <div className="ix-rooms">
              {rooms.map((room) => (
                <article key={room.id} className="ix-room">
                  <img className="ix-room-cover" src={assetUrl(room.coverUrl)} alt="" loading="lazy" decoding="async" />
                  <div className="ix-room-body">
                    <h3>{room.name}</h3>
                    <p>{room.description}</p>
                    <div className="ix-room-foot">
                      <span>{room.members.toLocaleString('ar-IQ')} عضو افتراضي</span>
                      <button type="button" className="ix-btn" onClick={() => void joinRoom(room)}>
                        دخول الغرفة
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {tab === 'tasks' ? (
          <section className="ix-section">
            <div className="ix-section-head">
              <h2>مهام المستخدم الجديد</h2>
              <span>
                {doneTasks} / {me?.tasks.length ?? 0} مكتملة
              </span>
            </div>
            <ul className="ix-tasks">
              {(me?.tasks || []).map((task) => (
                <li key={task.key} className={`ix-task ${task.done ? 'is-done' : ''}`}>
                  <span className="ix-task-icon" aria-hidden="true">
                    {task.done ? '✓' : task.ready ? '★' : '•'}
                  </span>
                  <span className="ix-task-body">
                    <b>{task.title}</b>
                    <small>المكافأة: بطاقة مراسلة {task.reward} رسائل</small>
                  </span>
                  {task.done ? (
                    <span className="ix-task-state">تم</span>
                  ) : (
                    <button type="button" className="ix-btn" disabled={!task.ready} onClick={() => void completeTask(task.key)}>
                      {task.ready ? 'استلام' : 'غير مكتملة'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {tab === 'wallet' ? (
          <section className="ix-section">
            <div className="ix-wallet-top">
              <div className="ix-wallet-balance">
                <small>رصيد الرسائل</small>
                <b>{wallet?.balance ?? 0}</b>
                <span>رسالة</span>
              </div>
              <div className="ix-wallet-cards">
                <span>عادية: {wallet?.cards.normal ?? 0}</span>
                <span>مهام: {wallet?.cards.task ?? 0}</span>
                <span>فائقة: {wallet?.cards.super ?? 0}</span>
              </div>
            </div>

            {wallet?.superCard ? (
              <div className="ix-super">
                <b>بطاقة الشحن الفائقة مفعّلة</b>
                <span>تنتهي: {new Date(wallet.superCard.expiresAt || Date.now()).toLocaleDateString('ar-IQ')}</span>
                <span>متبقي: {wallet.superCard.remaining} رسالة</span>
              </div>
            ) : (
              <p className="ix-hint">
                بطاقة الشحن الفائقة تُفعّل تلقائياً بعد أول عملية شحن ناجحة، وصلاحيتها {me?.settings.superCardDays ?? 7} أيام.
              </p>
            )}

            <h3 className="ix-sub">بطاقاتي</h3>
            <ul className="ix-cards">
              {(wallet?.cardsList || []).map((card) => (
                <li key={card.id} className={`ix-card ${card.usable ? '' : 'is-spent'}`}>
                  <b>{CARD_LABEL[card.kind]}</b>
                  <span>
                    {card.remaining} / {card.total} رسالة
                  </span>
                  <small>
                    {card.expiresAt
                      ? `تنتهي ${new Date(card.expiresAt).toLocaleDateString('ar-IQ')}`
                      : card.usable
                        ? 'صالحة'
                        : 'مستهلكة'}
                  </small>
                </li>
              ))}
              {!wallet?.cardsList?.length ? <li className="ix-empty">لا توجد بطاقات بعد — أكمل مهمة لتحصل على بطاقة.</li> : null}
            </ul>

            <h3 className="ix-sub">سجل استخدام الرسائل</h3>
            <ul className="ix-log">
              {(wallet?.transactions || []).map((row) => (
                <li key={row.id}>
                  <span>{row.note}</span>
                  <b className={row.kind === 'grant' ? 'is-plus' : 'is-minus'}>
                    {row.kind === 'grant' ? '+' : '−'}
                    {row.messages}
                  </b>
                  <small>{new Date(row.created_at).toLocaleDateString('ar-IQ')}</small>
                </li>
              ))}
              {!wallet?.transactions?.length ? <li className="ix-empty">لا يوجد سجل بعد.</li> : null}
            </ul>

            <h3 className="ix-sub">سجل الشحن</h3>
            <ul className="ix-log">
              {(wallet?.recharges || []).map((row) => (
                <li key={row.id}>
                  <span>{row.package_name}</span>
                  <b>{row.coins} ماس</b>
                  <small>{new Date(row.created_at).toLocaleDateString('ar-IQ')}</small>
                </li>
              ))}
              {!wallet?.recharges?.length ? <li className="ix-empty">لا يوجد شحن بعد.</li> : null}
            </ul>
          </section>
        ) : null}

        {tab === 'games' ? (
          <section className="ix-section">
            {!session ? (
              <div className="ix-games">
                {games.map((game) => (
                  <button key={game.key} type="button" className="ix-game" disabled={gameBusy} onClick={() => void playGame(game.key)}>
                    <b>{game.name}</b>
                    <small>{game.description}</small>
                    <span>{game.players} لاعبين</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="ix-quiz">
                <h3>{session.game}</h3>
                <p className="ix-quiz-q">{session.question}</p>
                <div className="ix-quiz-options">
                  {session.options.map((option, index) => (
                    <button
                      key={option}
                      type="button"
                      className={`ix-quiz-option ${result ? (index === result.correctIndex ? 'is-correct' : '') : ''}`}
                      disabled={Boolean(result) || gameBusy}
                      onClick={() => void answerGame(index)}
                    >
                      {option}
                    </button>
                  ))}
                </div>
                {result ? (
                  <div className="ix-quiz-result">
                    <b>{result.message}</b>
                    <ul>
                      {result.scores.map((score) => (
                        <li key={score.id}>
                          <span>{score.name}</span>
                          <em className={score.right ? 'is-plus' : 'is-minus'}>{score.right ? 'صحيح' : 'خطأ'}</em>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      className="ix-btn"
                      onClick={() => {
                        setSession(null);
                        setResult(null);
                      }}
                    >
                      جولة أخرى
                    </button>
                  </div>
                ) : null}
              </div>
            )}
          </section>
        ) : null}
      </div>

      <Sheet open={Boolean(chatAccount)} onClose={() => setChatAccount(null)} title={chatAccount?.name || ''}>
        {chatAccount ? (
          <div className="ix-chat">
            <div className="ix-chat-head">
              <Avatar user={{ displayName: chatAccount.name, avatarUrl: assetUrl(chatAccount.avatarUrl) }} size={44} />
              <div>
                <b>
                  {chatAccount.name} <em className="ix-virtual">حساب افتراضي</em>
                </b>
                <small>
                  {chatAccount.personality} · {chatAccount.city} · {chatAccount.interests.join(' · ')}
                </small>
              </div>
            </div>
            <div className="ix-thread" ref={threadRef}>
              {chatLoading ? <Spinner /> : null}
              {!chatLoading && !messages.length ? (
                <p className="ix-empty">قل مرحباً — كل رسالة تستهلك رسالة واحدة من بطاقاتك.</p>
              ) : null}
              {messages.map((message) => (
                <div key={message.id} className={`ix-bubble ${message.sender === 'user' ? 'is-me' : 'is-them'}`}>
                  {message.body}
                </div>
              ))}
            </div>
            {chatError ? <div className="ix-alert">{chatError}</div> : null}
            <div className="ix-composer">
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void send();
                }}
                placeholder={`اكتب رسالة… (${wallet?.balance ?? 0} رسالة متاحة)`}
                aria-label="نص الرسالة"
              />
              <button type="button" className="ix-btn" disabled={sending || !draft.trim()} onClick={() => void send()}>
                {sending ? '…' : <Icon name="send" size={18} />}
              </button>
            </div>
          </div>
        ) : null}
      </Sheet>

      <Sheet open={Boolean(roomSheet)} onClose={() => setRoomSheet(null)} title={roomSheet?.room.name || ''}>
        {roomSheet ? (
          <div className="ix-room-sheet">
            <p>{roomSheet.room.description}</p>
            <h4>الأعضاء الافتراضيون</h4>
            <ul className="ix-room-members">
              {roomSheet.members.map((member) => (
                <li key={member.id}>
                  <Avatar user={{ displayName: member.name, avatarUrl: assetUrl(member.avatarUrl) }} size={40} />
                  <span>
                    <b>{member.name}</b>
                    <small>{member.personality}</small>
                  </span>
                  <button type="button" className="ix-btn is-ghost" onClick={() => void openChat(member)}>
                    رسالة
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Sheet>
    </AppShell>
  );
}
