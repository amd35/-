import { useCallback, useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { api, assetUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useCall } from '../lib/call';
import { useI18n } from '../lib/i18n';
import { moneyEntryPath } from '../lib/moneyEntry';
import { useRealtime } from '../lib/realtime';
import {
  Avatar,
  EmptyState,
  formatCoins,
  Icon,
  Sheet,
  Spinner,
  useToast,
} from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { RankTag } from '../components/RankBadge';
import { ProfileHero, type ConnectionKind } from '../components/profile/ProfileHero';
import type { ProfileFunction } from '../components/profile/ProfileFunctions';
import { ConnectionsSheet } from '../components/profile/ConnectionsSheet';
import { StatusLinkCard } from '../components/profile/StatusLinkCard';
import { InviteCodesCard } from '../components/profile/InviteCodesCard';
import { StaffDashboardCard } from '../components/profile/StaffDashboardCard';
import { LevelBadge, VipBadge, formatXp } from '../components/ProgressionBadges';
import { ProfileCustomize } from '../components/ProfileCustomize';
import { LookEntryOverlay } from '../components/looks/LookEntryOverlay';
import { CountryPicker } from '../components/CountryPicker';
import { GenderBadge, GenderPicker } from '../components/GenderPicker';
import { SecurityCenterSheet } from '../components/security/SecurityCenterSheet';
import { GiftGallery } from '../components/profile/GiftGallery';
import { RoyalLoveCard, type LoveProfileSummary } from '../components/profile/RoyalLoveCard';
import type { UserCardData } from '../components/UserCard';

interface ProfileResponse {
  user: UserCardData;
  counts: { friends: number; followers: number; following: number; rooms?: number; visitors?: number };
  earnings: { total: number; calls: number } | null;
  gifts?: { count: number; coins: number; sent?: number };
  /** ROYAL LOVE — the relationship card both partners share. */
  love?: LoveProfileSummary | null;
  isSelf: boolean;
}

/** «صورة شخصية متحركة» — the royal level that unlocks an animated (GIF) picture. */
const ANIMATED_AVATAR_LEVEL = 4;

export function Profile() {
  const { me, refresh } = useAuth();
  const { t, lang } = useI18n();
  const { onCoalesced } = useRealtime();
  const navigate = useNavigate();
  const toast = useToast();
  const [editOpen, setEditOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [connections, setConnections] = useState<ConnectionKind | null>(null);
  const [invitesOpen, setInvitesOpen] = useState(false);
  const [requests, setRequests] = useState<{ id: string; user: UserCardData }[]>([]);
  const [stats, setStats] = useState<ProfileResponse | null>(null);
  /* «الوظائف شائعة الاستخدام» — the tiles the server allows this account. */
  const [functions, setFunctions] = useState<ProfileFunction[]>([]);
  const [invites, setInvites] = useState<{ joins: number; earned: number } | null>(null);
  const [name, setName] = useState(me?.user.displayName ?? '');
  const [bio, setBio] = useState(me?.user.bio ?? '');
  const [age, setAge] = useState(me?.user.age ? String(me.user.age) : '');
  const [country, setCountry] = useState(me?.user.country ?? 'IQ');
  const [gender, setGender] = useState<string | null>(me?.user.gender ?? null);
  const [height, setHeight] = useState(me?.user.heightCm ? String(me.user.heightCm) : '');
  const [city, setCity] = useState(me?.user.city ?? '');
  const [occupation, setOccupation] = useState(me?.user.occupation ?? '');
  /* «صور الألبوم»: تظهر في الملف وأعلى المحادثة، وتُحتسب في مهام المركز. */
  const [photos, setPhotos] = useState<{ id: string; url: string }[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The equipped profile entry plays once per session (never on every re-render). */
  const [profileEntryOpen, setProfileEntryOpen] = useState(false);
  const profileEntryLook = me?.cosmetics?.profile_entry ?? null;

  useEffect(() => {
    if (!me?.user.id || !profileEntryLook) return;
    const key = `yalal.profile-entry.${me.user.id}.${profileEntryLook.id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    setProfileEntryOpen(true);
  }, [me?.user.id, profileEntryLook?.id]);

  const userId = me?.user.id;

  const loadStats = useCallback(async () => {
    if (!userId) return;
    const [profile, friendRequests, referral, tileData] = await Promise.all([
      api<ProfileResponse>(`/users/${userId}`).catch(() => null),
      api<{ requests: { id: string; user: UserCardData }[] }>('/users/friends/requests').catch(() => null),
      api<{ joins: number; earned: number }>('/referrals/me').catch(() => null),
      api<{ functions: ProfileFunction[] }>('/profile/functions').catch(() => null),
    ]);
    if (profile) setStats(profile);
    if (tileData) setFunctions(tileData.functions);
    if (friendRequests) setRequests(friendRequests.requests);
    if (referral) setInvites({ joins: referral.joins, earned: referral.earned });
  }, [userId]);

  useEffect(() => {
    if (!me) return;
    setName(me.user.displayName);
    setBio(me.user.bio ?? '');
    setAge(me.user.age ? String(me.user.age) : '');
    setCountry(me.user.country ?? 'IQ');
    setGender(me.user.gender ?? null);
    setHeight(me.user.heightCm ? String(me.user.heightCm) : '');
    setCity(me.user.city ?? '');
    setOccupation(me.user.occupation ?? '');
    void loadStats();
  }, [userId, loadStats]);

  // صور الألبوم تُقرأ من الخادم عند فتح ورقة التعديل.
  useEffect(() => {
    if (!editOpen || !userId) return;
    let alive = true;
    api<{ photos: { id: string; url: string }[] }>(`/users/${userId}/photos`)
      .then((response) => {
        if (alive) setPhotos(response.photos ?? []);
      })
      .catch(() => {
        if (alive) setPhotos([]);
      });
    return () => {
      alive = false;
    };
  }, [editOpen, userId]);

  // Keep the counters live: refresh friends / followers / following / earnings when a
  // relevant event arrives or the app regains focus, instead of freezing on load values.
  useEffect(() => {
    if (!userId) return;
    const offNotification = onCoalesced('notification', () => void loadStats(), 1200);
    const offWallet = onCoalesced('wallet:update', () => void loadStats(), 1200);
    // The profits card reads the beans balance from the session payload.
    const offProfit = onCoalesced(
      'profit:update',
      () => {
        void loadStats();
        void refresh();
      },
      1500
    );
    const onVisible = () => {
      if (document.visibilityState === 'visible') void loadStats();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      offNotification();
      offWallet();
      offProfit();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, onCoalesced, loadStats, refresh]);

  if (!me) return null;

  const animatedAvatarAllowed = (me.royalLevel ?? 1) >= ANIMATED_AVATAR_LEVEL;

  const save = async () => {
    setBusy(true);
    try {
      await api('/auth/me', {
        method: 'PATCH',
        body: {
          displayName: name,
          bio,
          country,
          gender: gender ?? undefined,
          age: age ? Number(age) : undefined,
          heightCm: height ? Number(height) : undefined,
          city,
          occupation,
        },
      });
      await refresh();
      setEditOpen(false);
      toast.push(t('profileUpdated'), 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const uploadAvatar = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    setBusy(true);
    try {
      const upload = await api<{ url: string }>('/uploads', { method: 'POST', form });
      await api('/auth/me', { method: 'PATCH', body: { avatarUrl: upload.url } });
      await refresh();
      toast.push(t('saved'), 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
      event.target.value = '';
    }
  };

  /** «ألبوم الصور»: كل صورة تُرفع إلى /uploads ثم تُسجَّل على الحساب. */
  const uploadPhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    setPhotoBusy(true);
    try {
      const upload = await api<{ url: string }>('/uploads', { method: 'POST', form });
      const response = await api<{ photo: { id: string; url: string } }>('/users/me/photos', {
        method: 'POST',
        body: { url: upload.url },
      });
      setPhotos((current) => (current.some((item) => item.id === response.photo.id) ? current : [...current, response.photo]));
      toast.push('أُضيفت الصورة إلى ألبومك', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setPhotoBusy(false);
      event.target.value = '';
    }
  };

  const removePhoto = async (photoId: string) => {
    setPhotoBusy(true);
    try {
      await api(`/users/me/photos/${photoId}`, { method: 'DELETE' });
      setPhotos((current) => current.filter((item) => item.id !== photoId));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setPhotoBusy(false);
    }
  };

  const acceptRequest = async (id: string) => {
    try {
      await api(`/users/friends/${id}/accept`, { method: 'POST' });
      setRequests((current) => current.filter((item) => item.id !== id));
      toast.push(t('friendAdded'), 'success');
      await Promise.all([refresh(), loadStats()]);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  return (
    <AppShell title={t('profile')} active="profile" bare>
      {profileEntryOpen && profileEntryLook ? (
        <LookEntryOverlay
          variant="profile"
          data={{
            userId: me.user.id,
            displayName: me.user.displayName,
            title: me.cosmetics?.title?.name ?? me.user.title ?? null,
            level: me.level?.level ?? 1,
            vipTier: me.vip?.tier ?? 0,
            entry: profileEntryLook,
          }}
          onDone={() => setProfileEntryOpen(false)}
        />
      ) : null}
      <div className="page page-tight">
        <ProfileHero
          me={me}
          stats={stats ? { ...stats, invites } : null}
          functions={functions}
          sections={[
            ...(me.user.gender === 'female'
              ? [
                  {
                    key: 'earnings',
                    label: lang === 'ar' ? 'سحب الأرباح' : 'Withdraw earnings',
                    icon: 'wallet',
                    tone: 'gold',
                    onClick: () => navigate('/earnings'),
                  },
                ]
              : []),
            {
              key: 'activities',
              label: lang === 'ar' ? 'نشاط الشحن' : 'Recharge activity',
              icon: 'gift',
              tone: 'gold',
              onClick: () => navigate('/activities/recharge'),
            },
            {
              key: 'frames',
              label: lang === 'ar' ? 'مظاهري' : 'My looks',
              icon: 'sparkle',
              tone: 'violet',
              onClick: () => navigate('/frames'),
            },
            {
              key: 'calls',
              label: t('callHistory'),
              icon: 'phone',
              tone: 'blue',
              onClick: () => navigate('/calls'),
            },
            {
              key: 'agents',
              label: lang === 'ar' ? 'وكلاء الشحن' : 'Recharge agents',
              icon: 'users',
              tone: 'pink',
              onClick: () => navigate('/agents'),
            },
            {
              key: 'security',
              label: lang === 'ar' ? 'الحماية والاعتراض' : 'Safety & appeals',
              icon: 'shield',
              tone: 'rose',
              onClick: () => setSecurityOpen(true),
            },
          ]}
          onSettings={() => navigate('/settings')}
          onCustomize={() => setCustomizeOpen(true)}
          onEdit={() => setEditOpen(true)}
          onWallet={() => navigate(moneyEntryPath(me.user.gender))}
          onGold={() => navigate(moneyEntryPath(me.user.gender))}
          onRooms={() => navigate('/rooms')}
          onConnections={setConnections}
          onInvites={() => setInvitesOpen(true)}
          onGifts={() =>
            document.getElementById('profile-gifts')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }
          onAchievements={() => navigate('/levels')}
        />

        <StaffDashboardCard />

        {stats?.love ? (
          <RoyalLoveCard
            love={stats.love}
            me={me.user}
            onEnded={() => void loadStats()}
          />
        ) : null}

        <div id="profile-gifts">
          <GiftGallery userId={me.user.id} />
        </div>

        {requests.length > 0 ? (
          <section className="stack">
            <div className="section-head">
              <h2>{t('friends')}</h2>
              <span className="tiny muted">{requests.length}</span>
            </div>
            <div className="list">
              {requests.map((request) => (
                <div key={request.id} className="row static">
                  <Avatar user={request.user} />
                  <div className="row-main">
                    <div className="row-title">{request.user.displayName}</div>
                    <div className="row-sub">#{request.user.username}</div>
                  </div>
                  <button className="btn btn-primary btn-xs" onClick={() => void acceptRequest(request.id)}>
                    {t('accept')}
                  </button>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <section className="list">
          <div className="row level-entry-row" onClick={() => navigate('/levels')}>
            <span className="rank-entry-icon" aria-hidden="true">✦</span>
            <div className="row-main">
              <div className="row-title">{t('levelsAndVip')}</div>
              <div className="row-sub">
                {t('level')} {me.level?.level ?? 1} • {formatXp(me.level?.xp ?? 0)} XP
                {me.vip ? ` • VIP ${me.vip.tier}` : ''}
              </div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>
          <div className="row activity-entry-row" onClick={() => navigate('/royal')}>
            <span className="rank-entry-icon" aria-hidden="true">👑</span>
            <div className="row-main">
              <div className="row-title">التميّز الملكي</div>
              <div className="row-sub">المستوى الملكي والامتيازات والهوية</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>
          {me.agent?.status === 'active' ? (
            <div className="row agent-entry-row" onClick={() => navigate('/agent')}>
              <Icon name="shield" size={19} />
              <div className="row-main">
                <div className="row-title">{lang === 'ar' ? 'لوحة الوكيل' : 'Agent panel'}</div>
                <div className="row-sub">
                  {lang === 'ar' ? 'رصيد الشحن والأرباح وطلبات العملاء' : 'Balance, commission and customer requests'}
                </div>
              </div>
              <Icon name="arrowLeft" size={17} />
            </div>
          ) : null}
          <div className="row" onClick={() => navigate('/settings')}>
            <Icon name="settings" size={19} />
            <div className="row-main">
              <div className="row-title">{t('settings')}</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>
          <div className="row" onClick={() => navigate('/notifications')}>
            <Icon name="bell" size={19} />
            <div className="row-main">
              <div className="row-title">{t('notifications')}</div>
            </div>
            {me.unreadNotifications > 0 ? (
              <span className="pill pill-pink" style={{ fontSize: 10 }}>
                {me.unreadNotifications}
              </span>
            ) : null}
          </div>
        </section>
      </div>

      <Sheet open={editOpen} onClose={() => setEditOpen(false)} title={t('editProfile')}>
        <div className="stack">
          <div className="center stack" style={{ alignItems: 'center' }}>
            <Avatar user={me.user} size={84} />
            <label className="btn btn-ghost btn-sm">
              <Icon name="image" size={15} /> {t('chooseAvatar')}
              <input
                type="file"
                accept="image/*,.gif"
                hidden
                onChange={(event) => void uploadAvatar(event)}
              />
            </label>
            {/* «صورة متحركة» — GIF avatars open at royal level 4 (and every level above it). */}
            <div className="tiny muted center">
              {animatedAvatarAllowed
                ? lang === 'ar'
                  ? 'ميزة ملكية: تقدر ترفع صورة متحركة (GIF)'
                  : 'Royal perk: you can upload an animated (GIF) picture'
                : lang === 'ar'
                  ? `الصورة المتحركة تُفتح من المستوى الملكي ${ANIMATED_AVATAR_LEVEL}`
                  : `Animated pictures open at royal level ${ANIMATED_AVATAR_LEVEL}`}
            </div>
          </div>
          <div className="field">
            <label>{t('name')}</label>
            <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="field">
            <label>{t('gender')}</label>
            <GenderPicker value={gender} onChange={setGender} />
          </div>
          <div className="field">
            <label>{t('age')}</label>
            <input
              className="input"
              type="number"
              min={13}
              max={120}
              value={age}
              onChange={(event) => setAge(event.target.value)}
              dir="ltr"
            />
          </div>
          <CountryPicker value={country} onChange={setCountry} label={t('country')} />
          <div className="row" style={{ gap: 8 }}>
            <div className="field grow">
              <label>الطول (سم)</label>
              <input
                className="input"
                type="number"
                min={100}
                max={250}
                value={height}
                onChange={(event) => setHeight(event.target.value)}
                dir="ltr"
                placeholder="165"
              />
            </div>
            <div className="field grow">
              <label>المدينة</label>
              <input
                className="input"
                value={city}
                onChange={(event) => setCity(event.target.value)}
                placeholder="بغداد"
              />
            </div>
          </div>
          <div className="field">
            <label>المهنة</label>
            <input
              className="input"
              value={occupation}
              onChange={(event) => setOccupation(event.target.value)}
              placeholder="طالبة / مهندس / ..."
              maxLength={60}
            />
          </div>
          <div className="field">
            <label>{t('bio')}</label>
            <textarea className="textarea" value={bio} onChange={(event) => setBio(event.target.value)} />
          </div>

          <div className="field">
            <label>صور الألبوم ({photos.length}/12)</label>
            <div className="album-grid">
              {photos.map((photo) => (
                <span key={photo.id} className="album-item">
                  <img src={assetUrl(photo.url)} alt="" loading="lazy" />
                  <button type="button" onClick={() => void removePhoto(photo.id)} aria-label="حذف">
                    <Icon name="x" size={11} />
                  </button>
                </span>
              ))}
              {photos.length < 12 ? (
                <label className="album-add">
                  {photoBusy ? <span className="spinner" /> : <Icon name="plus" size={18} />}
                  <input type="file" accept="image/*" hidden onChange={(event) => void uploadPhoto(event)} />
                </label>
              ) : null}
            </div>
            <span className="tiny muted">الصور تظهر في ملفك وأعلى محادثاتك، وتُكمل مهمة الألبوم.</span>
          </div>
          <button className="btn btn-primary btn-block" onClick={() => void save()} disabled={busy}>
            {busy ? <span className="spinner" /> : t('save')}
          </button>
        </div>
      </Sheet>

      <ProfileCustomize
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        onEditInfo={() => setEditOpen(true)}
      />

      <SecurityCenterSheet open={securityOpen} onClose={() => setSecurityOpen(false)} />

      <ConnectionsSheet kind={connections} userId={me.user.id} onClose={() => setConnections(null)} />

      <Sheet open={invitesOpen} onClose={() => setInvitesOpen(false)} title={t('invites')}>
        <InviteCodesCard />
        <StatusLinkCard />
      </Sheet>
    </AppShell>
  );
}

export function UserProfile() {
  const { id } = useParams<{ id: string }>();
  const { me } = useAuth();
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const { startCall } = useCall();
  const { online } = useRealtime();
  const toast = useToast();
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState('harassment');
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminCoins, setAdminCoins] = useState('');
  const [adminGold, setAdminGold] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [adminBusy, setAdminBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    api<ProfileResponse>(`/users/${id}`)
      .then(setData)
      .catch((error: Error) => toast.push(error.message, 'error'))
      .finally(() => setLoading(false));
  }, [id, toast]);

  if (me?.user.id === id) {
    return <Navigate to="/profile" replace />;
  }

  const patch = (changes: Partial<UserCardData>) =>
    setData((current) => (current ? { ...current, user: { ...current.user, ...changes } } : current));

  const toggleFollow = async () => {
    if (!id || !data) return;
    const response = await api<{ following: boolean }>(`/users/${id}/follow`, { method: 'POST' });
    patch({ isFollowing: response.following });
  };

  const toggleFavorite = async () => {
    if (!id || !data) return;
    const response = await api<{ favorite: boolean }>(`/users/${id}/favorite`, { method: 'POST' });
    patch({ isFavorite: response.favorite });
  };

  const addFriend = async () => {
    if (!id) return;
    const response = await api<{ status: string }>(`/users/${id}/friend`, { method: 'POST' });
    patch({ isFriend: response.status === 'accepted' });
    toast.push(response.status === 'accepted' ? t('friendAdded') : t('friendRequested'), 'success');
  };

  const openChat = async () => {
    if (!id) return;
    try {
      const response = await api<{ conversationId: string }>('/chat/conversations', {
        method: 'POST',
        body: { userId: id },
      });
      navigate(`/chats/${response.conversationId}`);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const block = async () => {
    if (!id) return;
    const response = await api<{ blocked: boolean }>(`/users/${id}/block`, { method: 'POST' });
    patch({ isBlocked: response.blocked });
    toast.push(response.blocked ? t('blocked') : t('unblock'), 'success');
  };

  const adminSetBan = async (ban: boolean) => {
    if (!id) return;
    setAdminBusy(true);
    try {
      await api(`/admin/users/${id}/${ban ? 'ban' : 'unban'}`, {
        method: 'POST',
        body: ban ? { reason: 'مخالفة السياسات' } : {},
      });
      toast.push(ban ? 'تم حظر الحساب' : 'تم رفع الحظر', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setAdminBusy(false);
    }
  };

  const adminGiveCoins = async () => {
    if (!id) return;
    const amount = Math.trunc(Number(adminCoins));
    if (!Number.isFinite(amount) || amount === 0) {
      toast.push('أدخل مبلغاً غير صفري', 'error');
      return;
    }
    setAdminBusy(true);
    try {
      await api(`/admin/users/${id}/coins`, {
        method: 'POST',
        body: { amount, note: adminNote || 'Admin adjustment' },
      });
      toast.push(`تم تعديل الرصيد: ${amount}`, 'success');
      setAdminCoins('');
      setAdminNote('');
      setAdminOpen(false);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setAdminBusy(false);
    }
  };

  const adminGiveGold = async () => {
    if (!id) return;
    const amount = Math.trunc(Number(adminGold));
    if (!Number.isFinite(amount) || amount === 0) {
      toast.push('أدخل مبلغاً غير صفري', 'error');
      return;
    }
    setAdminBusy(true);
    try {
      await api(`/admin/users/${id}/gold`, {
        method: 'POST',
        body: { amount, note: adminNote || 'Admin adjustment' },
      });
      toast.push(`تم تعديل الذهب: ${amount}`, 'success');
      setAdminGold('');
      setAdminNote('');
      setAdminOpen(false);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setAdminBusy(false);
    }
  };

  const submitReport = async () => {
    if (!id) return;
    try {
      await api(`/users/${id}/report`, { method: 'POST', body: { reason } });
      toast.push(t('report'), 'success');
      setReportOpen(false);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  if (loading) {
    return (
      <AppShell title={t('profile')} active="home">
        <Spinner label={t('loading')} />
      </AppShell>
    );
  }

  if (!data) {
    return (
      <AppShell title={t('profile')} active="home">
        <EmptyState icon="user" title={t('noResults')} />
      </AppShell>
    );
  }

  const user = data.user;
  const isOnline = online.has(user.id) || user.online;

  return (
    <AppShell
      title={user.displayName}
      subtitle={`#${user.username}`}
      active="home"
      right={
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="back">
          <Icon name="arrowRight" size={19} />
        </button>
      }
    >
      <div className="page page-tight">
        <section className="royal-profile">
          <div className="royal-name-row">
            <span className="royal-status">
              <i className={`royal-status-dot${isOnline ? '' : ' is-off'}`} aria-hidden="true" />
              {isOnline ? t('onlineNow') : t('offline')}
            </span>
          </div>
          <div className="royal-avatar">
            <span className="royal-avatar-glow" aria-hidden="true" />
            <div className="royal-avatar-ring is-static">
              <Avatar user={{ ...user, online: isOnline }} size={104} />
            </div>
          </div>
          <div className="royal-info">
            <span className="royal-id">
              <span className="royal-id-label">{t('id')}</span>
              <b className="royal-id-value" dir="ltr">
                {user.username}
              </b>
              <GenderBadge gender={user.gender} size={13} />
              <LevelBadge level={user.level ?? 1} size={22} />
            </span>
            <VipBadge vip={user.vip} size={18} showTitle />
            {user.rank ? <RankTag rank={user.rank} size={16} /> : null}
            {user.verified ? (
              <span className="royal-verified">
                <Icon name="check" size={12} /> {t('verified')}
              </span>
            ) : null}
            {user.identityVerified ? (
              <span className="royal-verified is-gold">
                <Icon name="crown" size={12} /> {lang === 'ar' ? 'توثيق الهوية' : 'Verified identity'}
              </span>
            ) : null}
            {user.isAgent ? (
              <span className="agent-badge">
                <Icon name="shield" size={11} />
                {lang === 'ar' ? 'وكيل شحن رسمي' : 'Official agent'}
              </span>
            ) : null}
            {user.isBlocked ? <span className="pill pill-red">{t('blocked')}</span> : null}
          </div>
          <section className="royal-card">
            {user.bio ? <p className="royal-bio">{user.bio}</p> : null}
            {user.createdAt ? (
              <div className="royal-meta">
                <span className="royal-meta-item">
                  <Icon name="clock" size={13} /> {t('joined')}:{' '}
                  {new Date(user.createdAt).toLocaleDateString(lang === 'ar' ? 'ar-IQ' : 'en-GB', {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                  })}
                </span>
              </div>
            ) : null}
          </section>
          <div className="royal-stats">
            <div className="royal-stat">
              <b>{formatCoins(data.counts.friends)}</b>
              <span>{t('friendsCount')}</span>
            </div>
            <div className="royal-stat">
              <b>{formatCoins(data.counts.followers)}</b>
              <span>{t('followers')}</span>
            </div>
            <div className="royal-stat">
              <b>{formatCoins(data.gifts?.count ?? 0)}</b>
              <span>{t('receivedGifts')}</span>
            </div>
          </div>
        </section>

        <section className="card stack">
          <div className="inline" style={{ gap: 8 }}>
            {/* ROYAL LOVE — المتابعة الإجبارية: المراسلة تظهر بعد المتابعة فقط. */}
            {user.isFollowing ? (
              <button className="btn btn-primary btn-sm grow" onClick={() => void openChat()}>
                <Icon name="chat" size={15} /> {t('message')}
              </button>
            ) : (
              <button className="btn btn-primary btn-sm grow" onClick={() => void toggleFollow()}>
                <Icon name="users" size={15} /> متابعة لبدء المراسلة
              </button>
            )}
            <button
              className="btn btn-ghost btn-sm grow"
              onClick={() => void startCall({ id: user.id, displayName: user.displayName, avatarUrl: user.avatarUrl, gender: user.gender }, 'voice')}
            >
              <Icon name="phone" size={15} /> {t('voiceCall')}
            </button>
            <button
              className="btn btn-ghost btn-sm grow"
              onClick={() => void startCall({ id: user.id, displayName: user.displayName, avatarUrl: user.avatarUrl, gender: user.gender }, 'video')}
            >
              <Icon name="video" size={15} /> {t('videoCall')}
            </button>
          </div>
          {!user.isFollowing ? (
            <div className="tiny muted">
              لا يمكن بدء محادثة جديدة قبل متابعة المستخدم — بعد المتابعة يظهر زر المراسلة.
            </div>
          ) : null}
          <div className="inline" style={{ gap: 8 }}>
            <button className="btn btn-outline btn-sm grow" onClick={() => void toggleFollow()}>
              <Icon name="users" size={15} /> {user.isFollowing ? 'إلغاء المتابعة' : 'متابعة'}
            </button>
            <button className="btn btn-outline btn-sm grow" onClick={() => void addFriend()}>
              <Icon name="plus" size={15} /> {user.isFriend ? t('friends') : t('addFriend')}
            </button>
            <button className="icon-btn" onClick={() => void toggleFavorite()} aria-label="favorite">
              <Icon name="star" size={17} fill={user.isFavorite ? 'currentColor' : 'none'} />
            </button>
          </div>
          <div className="inline" style={{ gap: 8 }}>
            <button className="btn btn-ghost btn-xs grow" onClick={() => void block()}>
              <Icon name="ban" size={13} /> {user.isBlocked ? t('unblock') : t('block')}
            </button>
            <button className="btn btn-ghost btn-xs grow" onClick={() => setReportOpen(true)}>
              <Icon name="alert" size={13} /> {t('report')}
            </button>
          </div>
          {me?.user.isAdmin ? (
            <button className="btn btn-outline btn-sm btn-block" onClick={() => setAdminOpen(true)}>
              <Icon name="lock" size={15} /> أدوات الأدمن
            </button>
          ) : null}
        </section>

        {data.earnings ? (
          <section className="card">
            <div className="tiny muted">{t('earnings')}</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: '#ffd75e' }}>
              {formatCoins(data.earnings.total)} {t('coins')}
            </div>
            <div className="tiny muted">
              {data.earnings.calls} {t('calls')}
            </div>
          </section>
        ) : null}

        {data.love ? (
          <RoyalLoveCard love={data.love} me={me?.user ?? null} />
        ) : null}

        <GiftGallery userId={user.id} />
      </div>

      <Sheet open={reportOpen} onClose={() => setReportOpen(false)} title={t('report')}>
        <div className="stack">
          <div className="field">
            <label>{t('report')}</label>
            <select className="select" value={reason} onChange={(event) => setReason(event.target.value)}>
              <option value="harassment">تحرش أو إساءة</option>
              <option value="spam">سبام</option>
              <option value="impersonation">انتحال شخصية</option>
              <option value="fraud">احتيال</option>
              <option value="other">أخرى</option>
            </select>
          </div>
          <button className="btn btn-danger btn-block" onClick={() => void submitReport()}>
            {t('send')}
          </button>
        </div>
      </Sheet>

      <Sheet open={adminOpen} onClose={() => setAdminOpen(false)} title="أدوات الأدمن">
        <div className="stack">
          <div className="field">
            <label>تعديل رصيد الماس (موجب للإضافة، سالب للخصم)</label>
            <input
              className="input"
              type="number"
              value={adminCoins}
              onChange={(event) => setAdminCoins(event.target.value)}
              dir="ltr"
            />
          </div>
          <div className="field">
            <label>تعديل رصيد الذهب (موجب للإضافة، سالب للخصم)</label>
            <input
              className="input"
              type="number"
              value={adminGold}
              onChange={(event) => setAdminGold(event.target.value)}
              dir="ltr"
            />
          </div>
          <div className="field">
            <label>ملاحظة</label>
            <input
              className="input"
              value={adminNote}
              onChange={(event) => setAdminNote(event.target.value)}
            />
          </div>
          <button
            className="btn btn-primary btn-block"
            onClick={() => void adminGiveCoins()}
            disabled={adminBusy}
          >
            تطبيق على الماس
          </button>
          <button
            className="btn btn-primary btn-block"
            onClick={() => void adminGiveGold()}
            disabled={adminBusy}
          >
            تطبيق على الذهب
          </button>
          <button
            className="btn btn-danger btn-block"
            onClick={() => void adminSetBan(true)}
            disabled={adminBusy}
          >
            حظر الحساب
          </button>
          <button
            className="btn btn-ghost btn-block"
            onClick={() => void adminSetBan(false)}
            disabled={adminBusy}
          >
            رفع الحظر
          </button>
        </div>
      </Sheet>
    </AppShell>
  );
}
