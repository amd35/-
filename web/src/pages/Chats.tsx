import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { useRealtime } from '../lib/realtime';
import {
  Avatar,
  EmptyState,
  formatTimeAgo,
  Icon,
  Sheet,
  useAsyncData,
  useToast,
} from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { SectionShortcuts, SectionTabs } from '../components/SectionTabs';
import type { UserCardData } from '../components/UserCard';
import { LevelBadge, VipBadge, type VipInfo } from '../components/ProgressionBadges';
import { RoyalBadge } from '../components/RoyalBadge';
import { GenderBadge } from '../components/GenderPicker';

interface Conversation {
  id: string;
  lastMessageAt: string;
  unread: number;
  peer: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
    gender?: string | null;
    online: boolean;
    lastSeenAt: string | null;
    frame?: UserCardData['frame'];
    level?: number;
    vip?: VipInfo | null;
    royalTier?: number;
    isSupport?: boolean;
    isBot?: boolean;
  };
  lastMessage: { body: string; type: string; attachmentUrl: string | null; mine: boolean; createdAt: string } | null;
}

export default function Chats() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const { online, onCoalesced } = useRealtime();
  const { refresh } = useAuth();
  const { data, loading, reload } = useAsyncData(
    () => api<{ conversations: Conversation[] }>('/chat/conversations'),
    []
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [people, setPeople] = useState<UserCardData[]>([]);
  const [tab, setTab] = useState<'all' | 'unread' | 'support' | 'bot'>('all');

  // A busy conversation sends many events per second; one reload per burst keeps
  // the list fresh without refetching it for every single message.
  useEffect(() => {
    const off = onCoalesced('message:new', () => reload(), 600);
    const offRead = onCoalesced('message:read', () => reload(), 1200);
    return () => {
      off();
      offRead();
    };
  }, [onCoalesced, reload]);

  useEffect(() => {
    if (!sheetOpen) return;
    api<{ users: UserCardData[] }>(`/users?q=${encodeURIComponent(search)}`)
      .then((response) => setPeople(response.users))
      .catch(() => undefined);
  }, [sheetOpen, search]);

  const openConversation = async (userId: string) => {
    try {
      const response = await api<{ conversationId: string }>('/chat/conversations', {
        method: 'POST',
        body: { userId },
      });
      setSheetOpen(false);
      navigate(`/chats/${response.conversationId}`);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const conversations = data?.conversations ?? [];

  /** تبويبات القسم: كل المحادثات · غير المقروءة · الدعم الرسمي · المساعد. */
  const visible = useMemo(() => {
    if (tab === 'unread') return conversations.filter((conversation) => conversation.unread > 0);
    if (tab === 'support') return conversations.filter((conversation) => conversation.peer.isSupport);
    if (tab === 'bot') return conversations.filter((conversation) => conversation.peer.isBot);
    return conversations;
  }, [conversations, tab]);

  const CHAT_TABS = [
    { key: 'all', label: 'الكل' },
    { key: 'unread', label: 'غير مقروءة' },
    { key: 'support', label: 'الدعم الفني' },
    { key: 'bot', label: 'المساعد' },
  ];

  return (
    <AppShell
      title={t('chats')}
      active="chats"
      right={
        <button className="icon-btn" onClick={() => setSheetOpen(true)} aria-label="new chat">
          <Icon name="plus" size={19} />
        </button>
      }
    >
      <div className="page page-tight">
        <SectionTabs tabs={CHAT_TABS} value={tab} onChange={(key) => setTab(key as typeof tab)} />
        <SectionShortcuts
          items={[
            { label: 'الغرف الصوتية', hint: 'دردشة مباشرة', icon: 'mic', path: '/rooms' },
            { label: 'قسم المستخدمين', hint: 'أصدقاء ومتابعون', icon: 'users', path: '/users' },
            { label: 'الإشعارات', hint: 'كل ما وصلك', icon: 'bell', path: '/notifications' },
          ]}
        />
        {loading ? (
          <div className="stack">
            {[0, 1, 2].map((index) => (
              <div key={index} className="skeleton" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState
            icon="chat"
            title={tab === 'all' ? t('noChats') : 'لا محادثات في هذا التبويب'}
            action={
              <button className="btn btn-primary btn-sm" onClick={() => setSheetOpen(true)}>
                {t('message')}
              </button>
            }
          />
        ) : (
          <div className="list">
            {visible.map((conversation) => (
              <div
                key={conversation.id}
                className="row"
                onClick={() => {
                  void api(`/chat/conversations/${conversation.id}/read`, { method: 'POST' }).catch(
                    () => undefined
                  );
                  void refresh();
                  navigate(`/chats/${conversation.id}`);
                }}
              >
                <Avatar
                  user={{ ...conversation.peer, online: online.has(conversation.peer.id) || conversation.peer.online }}
                  id={conversation.peer.isBot || conversation.peer.isSupport ? null : conversation.peer.id}
                />
                <div className="row-main">
                  <div className="row-title name-with-rank">
                    <LevelBadge level={conversation.peer.level ?? 1} size={13} />
                    <VipBadge vip={conversation.peer.vip} size={12} />
                    <RoyalBadge tier={conversation.peer.royalTier} size={20} />
                    <GenderBadge gender={conversation.peer.gender} size={11} />
                    <span>{conversation.peer.displayName}</span>
                    {conversation.peer.isSupport ? (
                      <span className="official-badge">{t('officialBadge')}</span>
                    ) : null}
                  </div>
                  <div className="row-sub">
                    {conversation.lastMessage
                      ? `${conversation.lastMessage.mine ? `${t('send')}: ` : ''}${
                          conversation.lastMessage.type === 'image'
                            ? `📷 ${t('photo')}`
                            : conversation.lastMessage.type === 'video'
                              ? `🎬 ${t('videoMessage')}`
                              : conversation.lastMessage.type === 'audio'
                                ? `🎙️ ${t('voiceMessage')}`
                                : conversation.lastMessage.type === 'file'
                                  ? `📎 ${t('file')}`
                                  : conversation.lastMessage.body
                        }`
                      : t('noChats')}
                  </div>
                </div>
                <div className="row-meta">
                  <span>{formatTimeAgo(conversation.lastMessageAt, lang)}</span>
                  {conversation.unread > 0 ? (
                    <span className="pill pill-pink" style={{ padding: '2px 8px', fontSize: 10 }}>
                      {conversation.unread}
                    </span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title={t('message')}>
        <div className="stack">
          <div className="search">
            <Icon name="search" size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('search')}
              autoFocus
            />
          </div>
          <div className="list">
            {people.map((person) => (
              <div key={person.id} className="row" onClick={() => void openConversation(person.id)}>
                <Avatar user={{ ...person, online: online.has(person.id) || person.online }} id={person.id} />
                <div className="row-main">
                  <div className="row-title">{person.displayName}</div>
                  <div className="row-sub">#{person.username}</div>
                </div>
                <Icon name="chat" size={18} />
              </div>
            ))}
            {people.length === 0 ? <EmptyState icon="users" title={t('noResults')} /> : null}
          </div>
        </div>
      </Sheet>
    </AppShell>
  );
}
