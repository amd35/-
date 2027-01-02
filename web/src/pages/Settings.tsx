import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { notificationPermission, requestNotificationPermission, showNotification } from '../lib/appNotify';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { useNotify } from '../lib/notifyCenter';
import { formatCoins, formatCountdown, Icon, Sheet, useCountdown, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { GiftCodeSheet } from '../components/GiftCodeSheet';
import { LoginMethodsSheet } from '../components/auth/LoginMethodsSheet';
import { NotificationPrefsSheet } from '../components/NotificationPrefsSheet';
import { useSnowSetting } from '../lib/snow';

type SheetKind =
  | 'gift'
  | 'password'
  | 'privacy'
  | 'calls'
  | 'support'
  | 'about'
  | 'delete'
  | 'login'
  | 'admin'
  | 'push'
  | null;

export default function Settings() {
  const { me, refresh, logout } = useAuth();
  const { t, lang, setLang } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const isAdmin = Boolean(me?.user.isAdmin);
  const randomCallsOn = me?.user.randomCallsAllowed !== false;
  /** «الخصوصية»: switch incoming random calls off without leaving the app. */
  const toggleRandomCalls = async () => {
    try {
      await api('/auth/me', { method: 'PATCH', body: { randomCallsAllowed: !randomCallsOn } });
      await refresh();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };
  /** The official administration (super admin / admin_*) always keeps the panel entry. */
  const isOfficialAdmin = Boolean(
    me?.rank && (me.rank.key === 'super_admin' || me.rank.key.startsWith('admin_'))
  );
  const free = me?.freeCalls;
  const countdown = useCountdown(free?.nextResetAt);
  const notify = useNotify();
  /** «تساقط الثلج» — each member's own switch, kept on the device. */
  const [snow, setSnow] = useSnowSetting();
  const [notifState, setNotifState] = useState<'granted' | 'denied' | 'prompt'>('prompt');

  useEffect(() => {
    void notificationPermission().then(setNotifState);
  }, []);

  /** Enables OS notifications and shows a sample of the luxury card. */
  const enableAppNotifications = async () => {
    const granted = await requestNotificationPermission();
    setNotifState(granted ? 'granted' : await notificationPermission());
    notify.show({
      kind: 'system',
      title: 'يلا فون',
      body: granted
        ? 'إشعاراتك صارت جاهزة ✨ رح توصلك رسائل الأصدقاء وهدايا الإدارة حتى وأنت خارج التطبيق.'
        : 'هكذا يوصلك إشعار يلا فون الفخم — فعّل الإشعارات من إعدادات الهاتف حتى يصلك وأنت خارج التطبيق.',
      route: '/notifications',
    });
    if (!granted) {
      toast.push(
        lang === 'ar'
          ? 'الإشعارات معطلة — فعّلها من إعدادات الهاتف'
          : 'Notifications are blocked — enable them in phone settings',
        'error'
      );
      return;
    }
    void showNotification({
      kind: 'system',
      title: 'يلا فون',
      body: 'إشعاراتك مفعّلة — رح ندلّعك برسائل فخمة 💜',
    });
    toast.push(lang === 'ar' ? 'تم تفعيل إشعارات يلا فون' : 'Yalla Phone notifications enabled', 'success');
  };

  const changePassword = async () => {
    setBusy(true);
    try {
      await api('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      toast.push(t('saved'), 'success');
      setSheet(null);
      setCurrentPassword('');
      setNewPassword('');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const deleteAccount = async () => {
    setBusy(true);
    try {
      await api('/auth/me', { method: 'DELETE', body: { password: deletePassword } });
      logout();
      navigate('/login', { replace: true });
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const enableAdminMode = async () => {
    setBusy(true);
    try {
      await api('/auth/admin-mode', { method: 'POST', body: { password: adminPassword } });
      await refresh();
      setAdminPassword('');
      setSheet(null);
      toast.push(lang === 'ar' ? 'تم تفعيل وضع الأدمن' : 'Admin mode enabled', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const disableAdminMode = async () => {
    setBusy(true);
    try {
      await api('/auth/admin-mode', { method: 'DELETE' });
      await refresh();
      toast.push(lang === 'ar' ? 'تم إيقاف وضع الأدمن' : 'Admin mode disabled', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const markAll = async () => {
    await api('/notifications/read-all', { method: 'POST' }).catch(() => undefined);
    await refresh();
    toast.push(t('saved'), 'success');
  };

  return (
    <AppShell
      title={t('settings')}
      active="profile"
      right={
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="back">
          <Icon name="arrowRight" size={19} />
        </button>
      }
    >
      <div className="page page-tight">
        <section className="card stack">
          <div className="inline" style={{ justifyContent: 'space-between' }}>
            <div>
              <div className="row-title">{t('freeAttempts')}</div>
              <div className="row-sub">
                {free?.remaining ?? 0} / {free?.perDay ?? 5} • {t('renewsIn')}{' '}
                {formatCountdown(countdown, lang)}
              </div>
            </div>
            <span className="pill pill-gold">
              <Icon name="gift" size={13} /> {t('free')}
            </span>
          </div>
          <div className="divider" />
          <div className="inline" style={{ justifyContent: 'space-between' }}>
            <span className="row-sub">{t('priceVoice')}</span>
            <strong>
              {me?.config.voicePrice ?? 100} {t('coins')} / {t('minutes')}
            </strong>
          </div>
          <div className="inline" style={{ justifyContent: 'space-between' }}>
            <span className="row-sub">{t('priceVideo')}</span>
            <strong>
              {me?.config.videoPrice ?? 100} {t('coins')} / {t('minutes')}
            </strong>
          </div>
          <div className="inline" style={{ justifyContent: 'space-between' }}>
            <span className="row-sub">{t('balance')}</span>
            <strong>
              {formatCoins(me?.wallet.balance ?? 0)} {t('coins')}
            </strong>
          </div>
        </section>

        <section className="list">
          <div className="row" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
            <Icon name="globe" size={19} />
            <div className="row-main">
              <div className="row-title">{t('language')}</div>
              <div className="row-sub">{lang === 'ar' ? 'العربية' : 'English'}</div>
            </div>
            <span className="pill">{lang === 'ar' ? 'EN' : 'AR'}</span>
          </div>

          <div className="row" onClick={() => void toggleRandomCalls()}>
            <Icon name="phone" size={19} />
            <div className="row-main">
              <div className="row-title">المكالمات العشوائية</div>
              <div className="row-sub">استقبال اتصالات من أعضاء جدد ضمن البحث العشوائي</div>
            </div>
            <span className={`pill ${randomCallsOn ? 'pill-green' : ''}`}>
              {randomCallsOn ? 'مفعّل' : 'متوقف'}
            </span>
          </div>

          <div className="row" onClick={() => setSnow(!snow)}>
            <Icon name="sparkle" size={19} />
            <div className="row-main">
              <div className="row-title">تساقط الثلج ❄️</div>
              <div className="row-sub">ثلج يتساقط عند لمس أي مكان في التطبيق</div>
            </div>
            <span className={`pill ${snow ? 'pill-green' : ''}`}>
              {snow ? 'مفعّل' : 'متوقف'}
            </span>
          </div>

          <div className="row" onClick={() => setSheet('gift')}>
            <Icon name="gift" size={19} />
            <div className="row-main">
              <div className="row-title">{t('redeemGiftCode')}</div>
              <div className="row-sub">{t('giftCodeHint')}</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>

          <div className="row" onClick={() => navigate('/leaderboards')}>
            <Icon name="chart" size={19} />
            <div className="row-main">
              <div className="row-title">التصنيفات والترتيب</div>
              <div className="row-sub">ترتيب الداعمين والغرف</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>

          <div className="row" onClick={() => navigate('/families')}>
            <Icon name="shield" size={19} />
            <div className="row-main">
              <div className="row-title">العائلات</div>
              <div className="row-sub">عائلتي والعائلات الأعلى نشاطاً</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>

          <div className="row" onClick={() => navigate('/earnings')}>
            <Icon name="crown" size={19} />
            <div className="row-main">
              <div className="row-title">توثيق الحساب وأرباح الإناث</div>
              <div className="row-sub">توثيق الهوية • أرباح الرسائل والهدايا • السحب بالدولار</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>

          <div className="row" onClick={() => setSheet('login')}>
            <Icon name="shield" size={19} />
            <div className="row-main">
              <div className="row-title">طرق الدخول</div>
              <div className="row-sub">البريد الإلكتروني • واتساب • جوجل</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>

          {me?.user.email && !me.user.emailVerified ? (
            <div className="row" onClick={() => navigate('/verify-email')}>
              <Icon name="mail" size={19} />
              <div className="row-main">
                <div className="row-title">تأكيد بريدك الإلكتروني</div>
                <div className="row-sub">لم يتم التحقق بعد — اضغط لإرسال الرابط</div>
              </div>
              <Icon name="arrowLeft" size={17} />
            </div>
          ) : null}

          <div className="row" onClick={() => setSheet('password')}>
            <Icon name="lock" size={19} />
            <div className="row-main">
              <div className="row-title">{t('privacySecurity')}</div>
              <div className="row-sub">{t('changePassword')}</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>

          <div className="row" onClick={() => setSheet('calls')}>
            <Icon name="phone" size={19} />
            <div className="row-main">
              <div className="row-title">{t('callSettings')}</div>
              <div className="row-sub">
                {me?.config.voicePrice ?? 100} / {me?.config.videoPrice ?? 100} {t('coins')} / {t('minutes')}
              </div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>

          <div className="row" onClick={() => navigate('/notifications')}>
            <Icon name="bell" size={19} />
            <div className="row-main">
              <div className="row-title">{t('notifications')}</div>
              <div className="row-sub">
                {me?.unreadNotifications ?? 0} • {t('markAllRead')}
              </div>
            </div>
            <button
              className="btn btn-ghost btn-xs"
              onClick={(event) => {
                event.stopPropagation();
                void markAll();
              }}
            >
              {t('markAllRead')}
            </button>
          </div>

          <div className="row" onClick={() => void enableAppNotifications()}>
            <Icon name="sparkle" size={19} />
            <div className="row-main">
              <div className="row-title">{t('appNotifications')}</div>
              <div className="row-sub">
                {notifState === 'granted'
                  ? lang === 'ar'
                    ? 'مفعّلة — تصلك رسائل يلا فون حتى خارج التطبيق'
                    : 'On — you get Yalla Phone alerts outside the app'
                  : notifState === 'denied'
                    ? lang === 'ar'
                      ? 'معطلة من إعدادات الهاتف'
                      : 'Blocked in phone settings'
                    : lang === 'ar'
                      ? 'اضغط للتفعيل واستلام الرسائل خارج التطبيق'
                      : 'Tap to enable notifications'}
              </div>
            </div>
            <button
              className="btn btn-ghost btn-xs"
              onClick={(event) => {
                event.stopPropagation();
                void enableAppNotifications();
              }}
            >
              {notifState === 'granted'
                ? lang === 'ar'
                  ? 'مفعّلة'
                  : 'On'
                : lang === 'ar'
                  ? 'تفعيل'
                  : 'Enable'}
            </button>
          </div>

          <div className="row" onClick={() => setSheet('push')}>
            <Icon name="bell" size={19} />
            <div className="row-main">
              <div className="row-title">أنواع الإشعارات</div>
              <div className="row-sub">اختر ما يصلك على هاتفك</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>

          <div className="row" onClick={() => setSheet('privacy')}>
            <Icon name="shield" size={19} />
            <div className="row-main">
              <div className="row-title">{t('privacy')}</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>

          <div className="row" onClick={() => navigate('/support')}>
            <Icon name="chat" size={19} />
            <div className="row-main">
              <div className="row-title">{t('support')}</div>
              <div className="row-sub">محادثة رسمية مع فريق الدعم</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>

          <div className="row" onClick={() => navigate('/explore')}>
            <Icon name="layers" size={19} />
            <div className="row-main">
              <div className="row-title">مركز الأقسام</div>
              <div className="row-sub">كل أقسام التطبيق في مكان واحد</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>

          <div className="row" onClick={() => navigate('/search')}>
            <Icon name="search" size={19} />
            <div className="row-main">
              <div className="row-title">البحث الشامل</div>
              <div className="row-sub">أعضاء · غرف · أقسام</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>

          <div className="row" onClick={() => setSheet('about')}>
            <Icon name="sparkle" size={19} />
            <div className="row-main">
              <div className="row-title">{t('about')}</div>
              <div className="row-sub">يلا فون 1.0.0</div>
            </div>
            <Icon name="arrowLeft" size={17} />
          </div>

          {(me?.staffPermissions?.length ?? 0) > 0 ? (
            <div className="row" onClick={() => navigate('/staff')}>
              <Icon name="shield" size={19} />
              <div className="row-main">
                <div className="row-title">
                  {lang === 'ar' ? 'لوحة الطاقم' : 'Staff panel'}
                </div>
                <div className="row-sub">
                  {lang === 'ar'
                    ? 'الدعم والإشراف حسب رتبتك'
                    : 'Support and supervision for your rank'}
                </div>
              </div>
              <Icon name="arrowLeft" size={17} />
            </div>
          ) : null}

          {me?.agent?.status === 'active' ? (
            <div className="row" onClick={() => navigate('/agent')}>
              <Icon name="send" size={19} />
              <div className="row-main">
                <div className="row-title">{lang === 'ar' ? 'لوحة الوكيل' : 'Agent panel'}</div>
                <div className="row-sub">
                  {lang === 'ar' ? 'إرسال الماس للأعضاء بأيديهم' : 'Send diamonds by account ID'}
                </div>
              </div>
              <Icon name="arrowLeft" size={17} />
            </div>
          ) : null}

          {isAdmin || isOfficialAdmin ? (
            <>
              <div className="row" onClick={() => navigate('/admin')}>
                <Icon name="chart" size={19} />
                <div className="row-main">
                  <div className="row-title">{t('adminPanel')}</div>
                  <div className="row-sub">{t('adminLogin')}</div>
                </div>
                <Icon name="arrowLeft" size={17} />
              </div>
              {isAdmin ? (
                <div className="row" onClick={() => void disableAdminMode()}>
                  <Icon name="lock" size={19} />
                  <div className="row-main">
                    <div className="row-title">
                      {lang === 'ar' ? 'إيقاف وضع الأدمن' : 'Turn off admin mode'}
                    </div>
                    <div className="row-sub">
                      {lang === 'ar'
                        ? 'إخفاء أدوات الإدارة من هذا الحساب'
                        : 'Hide admin tools from this account'}
                    </div>
                  </div>
                  <Icon name="arrowLeft" size={17} />
                </div>
              ) : (
                <div className="row" onClick={() => setSheet('admin')}>
                  <Icon name="lock" size={19} />
                  <div className="row-main">
                    <div className="row-title">
                      {lang === 'ar' ? 'تفعيل وضع الأدمن' : 'Enable admin mode'}
                    </div>
                    <div className="row-sub">
                      {lang === 'ar'
                        ? 'أدخل كلمة سر الأدمن لتفعيل أدوات الإدارة داخل التطبيق'
                        : 'Enter the admin password to enable in-app admin tools'}
                    </div>
                  </div>
                  <Icon name="arrowLeft" size={17} />
                </div>
              )}
            </>
          ) : null}
        </section>

        <section className="list">
          <button
            className="btn btn-block logout-btn"
            onClick={() => {
              logout();
              navigate('/login', { replace: true });
            }}
          >
            <Icon name="logout" size={17} /> {t('logout')}
          </button>
          <button className="btn btn-danger btn-block" onClick={() => setSheet('delete')}>
            <Icon name="trash" size={17} /> {t('deleteAccount')}
          </button>
        </section>
      </div>

      <Sheet open={sheet === 'password'} onClose={() => setSheet(null)} title={t('changePassword')}>
        <div className="stack">
          <div className="field">
            <label>{t('currentPassword')}</label>
            <input
              className="input"
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              dir="ltr"
            />
          </div>
          <div className="field">
            <label>{t('newPassword')}</label>
            <input
              className="input"
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              dir="ltr"
            />
          </div>
          <button className="btn btn-primary btn-block" onClick={() => void changePassword()} disabled={busy}>
            {t('save')}
          </button>
        </div>
      </Sheet>

      <GiftCodeSheet open={sheet === 'gift'} onClose={() => setSheet(null)} />

      <LoginMethodsSheet open={sheet === 'login'} onClose={() => setSheet(null)} />

      <NotificationPrefsSheet open={sheet === 'push'} onClose={() => setSheet(null)} />

      <Sheet open={sheet === 'calls'} onClose={() => setSheet(null)} title={t('callSettings')}>
        <div className="stack">
          <div className="inline" style={{ justifyContent: 'space-between' }}>
            <span className="row-sub">{t('priceVoice')}</span>
            <strong>
              {me?.config.voicePrice ?? 100} {t('coins')} / {t('minutes')}
            </strong>
          </div>
          <div className="inline" style={{ justifyContent: 'space-between' }}>
            <span className="row-sub">{t('priceVideo')}</span>
            <strong>
              {me?.config.videoPrice ?? 100} {t('coins')} / {t('minutes')}
            </strong>
          </div>
          <div className="inline" style={{ justifyContent: 'space-between' }}>
            <span className="row-sub">{t('freeAttempts')}</span>
            <strong>
              {free?.remaining ?? 0} / {free?.perDay ?? 5}
            </strong>
          </div>
          <p className="tiny muted">{t('nextCallPaid')}</p>
        </div>
      </Sheet>

      <Sheet open={sheet === 'privacy'} onClose={() => setSheet(null)} title={t('privacy')}>
        <p className="tiny muted" style={{ lineHeight: 1.9 }}>
          {t('privacyBody')}
        </p>
      </Sheet>

      <Sheet open={sheet === 'about'} onClose={() => setSheet(null)} title={t('about')}>
        <p className="tiny muted" style={{ lineHeight: 1.9 }}>
          {t('aboutBody')}
        </p>
      </Sheet>

      <Sheet
        open={sheet === 'admin'}
        onClose={() => setSheet(null)}
        title={lang === 'ar' ? 'وضع الأدمن' : 'Admin mode'}
      >
        <div className="stack">
          <p className="tiny muted" style={{ lineHeight: 1.9 }}>
            {lang === 'ar'
              ? 'أدخل كلمة سر لوحة التحكم مرة واحدة ليصبح هذا الحساب أدمن داخل التطبيق: إدارة المستخدمين والرسائل والصلاحيات بدون فتح اللوحة.'
              : 'Enter the panel password once so this account becomes an in-app admin: manage users, messages and powers without opening the panel.'}
          </p>
          <div className="field">
            <label>{t('password')}</label>
            <input
              className="input"
              type="password"
              value={adminPassword}
              onChange={(event) => setAdminPassword(event.target.value)}
              dir="ltr"
            />
          </div>
          <button
            className="btn btn-primary btn-block"
            onClick={() => void enableAdminMode()}
            disabled={busy || !adminPassword}
          >
            {lang === 'ar' ? 'تفعيل' : 'Enable'}
          </button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'delete'} onClose={() => setSheet(null)} title={t('deleteAccount')}>
        <div className="stack">
          <div className="error-text">{t('confirmDelete')}</div>
          <div className="field">
            <label>{t('password')}</label>
            <input
              className="input"
              type="password"
              value={deletePassword}
              onChange={(event) => setDeletePassword(event.target.value)}
              dir="ltr"
            />
          </div>
          <button className="btn btn-danger btn-block" onClick={() => void deleteAccount()} disabled={busy}>
            {t('deleteAccount')}
          </button>
        </div>
      </Sheet>
    </AppShell>
  );
}
