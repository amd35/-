import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useCall } from '../lib/call';
import { useI18n } from '../lib/i18n';
import { useRealtime } from '../lib/realtime';
import { Avatar, EmptyState, formatCoins, formatDuration, formatTimeAgo, Icon, useAsyncData } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { SectionShortcuts, SectionTabs } from '../components/SectionTabs';
import '../random-calls.css';
import '../sections.css';

interface CallRecord {
  id: string;
  kind: 'voice' | 'video';
  status: string;
  isFree: boolean;
  durationSeconds: number;
  coinsCharged: number;
  coinsRefunded: number;
  ratePerMinute: number;
  createdAt: string;
  direction: 'incoming' | 'outgoing';
  missed: boolean;
  endReason: string | null;
  peer: {
    id: string;
    displayName: string;
    username: string;
    avatarUrl: string | null;
    frame?: { id: string; design: string | null; kind: string; imageUrl: string | null; rarity: string } | null;
  };
}

type Tab = 'all' | 'voice' | 'video' | 'missed' | 'incoming' | 'outgoing' | 'contacts';

/** المرشّح الذي يفهمه الخادم؛ الواردة/الصادرة وجهات الاتصال تُصفّى في الشاشة. */
const SERVER_FILTER: Record<Tab, string> = {
  all: 'all',
  voice: 'voice',
  video: 'video',
  missed: 'missed',
  incoming: 'all',
  outgoing: 'all',
  contacts: 'all',
};

const CALL_TABS: Array<{ key: Tab; label: string }> = [
  { key: 'all', label: 'الكل' },
  { key: 'voice', label: 'صوتية' },
  { key: 'video', label: 'فيديو' },
  { key: 'missed', label: 'فائتة' },
  { key: 'incoming', label: 'الواردة' },
  { key: 'outgoing', label: 'الصادرة' },
  { key: 'contacts', label: 'جهات الاتصال' },
];

interface Contact {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
}

export default function Calls() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const { startCall } = useCall();
  const { on } = useRealtime();
  const [tab, setTab] = useState<Tab>('all');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const { data, loading, reload } = useAsyncData(
    () => api<{ calls: CallRecord[] }>(`/calls/history?filter=${SERVER_FILTER[tab]}`),
    [tab]
  );

  useEffect(() => {
    const off = on('call:ended', () => reload());
    return () => off();
  }, [on, reload]);

  // «جهات الاتصال» = الأصدقاء الحقيقيون من دليل الأعضاء.
  useEffect(() => {
    if (tab !== 'contacts') return;
    setContactsLoading(true);
    api<{ users: Contact[] }>('/users?filter=friends&limit=60')
      .then((response) => setContacts(response.users ?? []))
      .catch(() => setContacts([]))
      .finally(() => setContactsLoading(false));
  }, [tab]);

  const calls = useMemo(() => {
    const list = data?.calls ?? [];
    if (tab === 'incoming') return list.filter((call) => call.direction === 'incoming');
    if (tab === 'outgoing') return list.filter((call) => call.direction === 'outgoing');
    return list;
  }, [data, tab]);

  return (
    <AppShell title={t('callHistory')} active="calls">
      <div className="page page-tight">
        <button type="button" className="rc-entry" onClick={() => navigate('/random-calls')}>
          <div>
            <strong>الاتصال العشوائي</strong>
            <span className="rc-entry-sub">تحدث مع عضو جديد — صوت أو فيديو، بموافقة الطرفين</span>
          </div>
          <div className="rc-entry-chips">
            <span className="rc-chip">
              <Icon name="phone" size={12} /> صوتي
            </span>
            <span className="rc-chip">
              <Icon name="video" size={12} /> فيديو
            </span>
          </div>
        </button>

        <SectionTabs tabs={CALL_TABS} value={tab} onChange={(key) => setTab(key as Tab)} />
        <SectionShortcuts
          items={[
            { label: 'قسم المستخدمين', hint: 'ابحث عن عضو', icon: 'users', path: '/users' },
            { label: 'البحث الشامل', hint: 'أعضاء وغرف', icon: 'search', path: '/search' },
            { label: 'الدردشة', hint: 'محادثاتك', icon: 'chat', path: '/chats' },
          ]}
        />

        {tab === 'contacts' ? (
          contactsLoading ? (
            <div className="stack">
              {[0, 1, 2, 3].map((index) => (
                <div key={index} className="skeleton" />
              ))}
            </div>
          ) : contacts.length === 0 ? (
            <EmptyState icon="users" title="لا أصدقاء بعد" hint="أضف صديقاً من قسم المستخدمين ليظهر هنا" />
          ) : (
            <div className="list">
              {contacts.map((contact) => (
                <div key={contact.id} className="row" onClick={() => navigate(`/u/${contact.id}`)}>
                  <Avatar user={contact} />
                  <div className="row-main">
                    <div className="row-title">{contact.displayName}</div>
                    <div className="row-sub">#{contact.username}</div>
                  </div>
                  <div className="inline" style={{ gap: 6 }}>
                    <button
                      className="icon-btn"
                      onClick={(event) => {
                        event.stopPropagation();
                        void startCall(
                          { id: contact.id, displayName: contact.displayName, avatarUrl: contact.avatarUrl },
                          'voice'
                        );
                      }}
                      aria-label="call"
                    >
                      <Icon name="phone" size={17} />
                    </button>
                    <button
                      className="icon-btn"
                      onClick={(event) => {
                        event.stopPropagation();
                        void startCall(
                          { id: contact.id, displayName: contact.displayName, avatarUrl: contact.avatarUrl },
                          'video'
                        );
                      }}
                      aria-label="video call"
                    >
                      <Icon name="video" size={17} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : loading ? (
          <div className="stack">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="skeleton" />
            ))}
          </div>
        ) : calls.length === 0 ? (
          <EmptyState icon="phone" title={t('noCalls')} hint={t('freeCallsInfo')} />
        ) : (
          <div className="list">
            {calls.map((call) => {
              const missed = call.status === 'missed';
              return (
                <div key={call.id} className="row" onClick={() => navigate(`/u/${call.peer.id}`)}>
                  <Avatar user={call.peer} />
                  <div className="row-main">
                    <div className="row-title" style={{ color: missed ? '#fca5a5' : undefined }}>
                      {call.peer.displayName}
                    </div>
                    <div className="row-sub inline" style={{ gap: 6 }}>
                      <Icon
                        name={call.direction === 'outgoing' ? 'phoneOut' : 'phoneIn'}
                        size={12}
                        style={{ color: missed ? '#f87171' : '#86efac' }}
                      />
                      <span>{t(call.direction)}</span>
                      <span>•</span>
                      <span>{call.kind === 'video' ? t('videoCall') : t('voiceCall')}</span>
                      {call.durationSeconds > 0 ? (
                        <>
                          <span>•</span>
                          <span>{formatDuration(call.durationSeconds)}</span>
                        </>
                      ) : null}
                    </div>
                    <div className="row-sub inline" style={{ gap: 6 }}>
                      <span>{formatTimeAgo(call.createdAt, lang)}</span>
                      <span className={`pill ${call.isFree ? 'pill-green' : 'pill-gold'}`} style={{ padding: '1px 7px', fontSize: 10 }}>
                        {call.isFree ? t('free') : `${formatCoins(call.coinsCharged)} ${t('coins')}`}
                      </span>
                    </div>
                  </div>
                  <div className="inline" style={{ gap: 6 }}>
                    <button
                      className="icon-btn"
                      onClick={(event) => {
                        event.stopPropagation();
                        void startCall(
                          { id: call.peer.id, displayName: call.peer.displayName, avatarUrl: call.peer.avatarUrl },
                          'voice'
                        );
                      }}
                      aria-label="call again"
                    >
                      <Icon name="phone" size={17} />
                    </button>
                    <button
                      className="icon-btn"
                      onClick={(event) => {
                        event.stopPropagation();
                        void startCall(
                          { id: call.peer.id, displayName: call.peer.displayName, avatarUrl: call.peer.avatarUrl },
                          'video'
                        );
                      }}
                      aria-label="video call"
                    >
                      <Icon name="video" size={17} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
