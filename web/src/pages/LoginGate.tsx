import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { authError } from '../lib/authErrors';
import { googleCredential } from '../lib/google';
import { useI18n } from '../lib/i18n';
import { useToast } from '../lib/ui';
import { assertDevice, enrollDevice, platformAuthenticatorAvailable } from '../lib/webauthn';
import {
  ChevronIcon,
  CrownMark,
  DiamondDivider,
  FingerIcon,
  GlobeIcon,
  GuestIcon,
  HelpIcon,
  KeyHelpIcon,
  LockIcon,
  MailIcon,
  RecommendedBadge,
  RoyalPhoneScene,
} from '../components/login/LoginArt';

/**
 * «شاشة تسجيل الدخول الرئيسية» — the reference design, wired to the real API.
 *
 * Four independent ways in: email (lookup → sign in or sign up), guest (a temporary
 * read-only account that can be upgraded), fingerprint (device WebAuthn, the app
 * never stores biometrics) and email + password. The gold button runs whichever
 * option is open; every failure is shown in Arabic above it.
 */

type Method = 'email' | 'guest' | 'fingerprint' | 'password';

interface Copy {
  language: string;
  tagline: string;
  signIn: string;
  emailTitle: string;
  emailSub: string;
  recommended: string;
  guestTitle: string;
  guestSub: string;
  guestWarn: string;
  fingerTitle: string;
  fingerSub: string;
  passTitle: string;
  passSub: string;
  submit: string;
  forgot: string;
  help: string;
  emailLabel: string;
  passwordLabel: string;
  continue: string;
  emailHint: string;
  haveAccount: string;
  needEmail: string;
  needBoth: string;
  guestHint: string;
  guestStart: string;
  fingerSupported: string;
  fingerUnsupported: string;
  fingerStart: string;
  fingerUsePassword: string;
  fingerCancelled: string;
  passHint: string;
  showPassword: string;
  hidePassword: string;
  helpTitle: string;
  helpText: string;
  helpOpenChat: string;
  close: string;
  enrollTitle: string;
  enrollText: string;
  enrollYes: string;
  enrollLater: string;
  enrolled: string;
  enrollFailed: string;
  guestWelcome: string;
  google: string;
  googleBusy: string;
}

const COPY: Record<'ar' | 'en', Copy> = {
  ar: {
    language: 'العربية',
    tagline: 'دردشة و اتصالات',
    signIn: 'تسجيل الدخول',
    emailTitle: 'الدخول بالبريد الإلكتروني',
    emailSub: 'أدخل بريدك الإلكتروني للمتابعة',
    recommended: 'موصى به',
    guestTitle: 'دخول زائر',
    guestSub: 'يمكنك الدخول كزائر بدون تسجيل',
    guestWarn: 'دخول الزائر يمنحك تصفح فقط ولن تتمكن من استخدام الميزات الكاملة',
    fingerTitle: 'الدخول ببصمة الإصبع',
    fingerSub: 'استخدم بصمتك للدخول بسرعة',
    passTitle: 'الدخول بكلمة المرور',
    passSub: 'أدخل بريدك وكلمة المرور',
    submit: 'تسجيل الدخول الآن',
    forgot: 'نسيت كلمة المرور؟',
    help: 'مساعدة ودعم',
    emailLabel: 'البريد الإلكتروني',
    passwordLabel: 'كلمة المرور',
    continue: 'متابعة',
    emailHint: 'نتحقق من بريدك ثم ننقلك إلى تسجيل الدخول أو إنشاء حساب جديد',
    haveAccount: 'لديك حساب — أدخل كلمة المرور',
    needEmail: 'أدخل بريدك الإلكتروني أولاً',
    needBoth: 'أدخل البريد وكلمة المرور',
    guestHint: 'حساب مؤقت للتصفح فقط، ينتهي تلقائياً — ويمكنك ترقيته إلى حساب دائم لاحقاً',
    guestStart: 'دخول كزائر الآن',
    fingerSupported: 'جهازك يدعم البصمة — ستظهر نافذة التحقق الآمنة من النظام',
    fingerUnsupported: 'جهازك لا يدعم البصمة — استخدم كلمة المرور أو البريد',
    fingerStart: 'الدخول بالبصمة',
    fingerUsePassword: 'استخدام كلمة المرور بدلاً من ذلك',
    fingerCancelled: 'تم إلغاء التحقق بالبصمة',
    passHint: 'بياناتك مشفّرة ولا تُخزَّن كلمة المرور في التطبيق',
    showPassword: 'إظهار',
    hidePassword: 'إخفاء',
    helpTitle: 'المساعدة والدعم',
    helpText: 'فريق يلا فون متاح لمساعدتك في تسجيل الدخول والحساب',
    helpOpenChat: 'افتح محادثة الدعم',
    close: 'إغلاق',
    enrollTitle: 'تفعيل الدخول ببصمة الإصبع',
    enrollText: 'ادخل في المرة القادمة ببصمة جهازك بدل كتابة كلمة المرور',
    enrollYes: 'تفعيل البصمة',
    enrollLater: 'لاحقاً',
    enrolled: 'تم تفعيل الدخول بالبصمة على هذا الجهاز',
    enrollFailed: 'تعذر تفعيل البصمة على هذا الجهاز',
    guestWelcome: 'دخلت كزائر — التصفح فقط',
    google: 'أو تابع بحساب Google',
    googleBusy: 'جارٍ الاتصال بجوجل…',
  },
  en: {
    language: 'English',
    tagline: 'Chat & Calls',
    signIn: 'Sign in',
    emailTitle: 'Continue with email',
    emailSub: 'Enter your email to continue',
    recommended: 'Recommended',
    guestTitle: 'Guest access',
    guestSub: 'Browse without an account',
    guestWarn: 'Guest access is view-only — full features need a real account',
    fingerTitle: 'Sign in with fingerprint',
    fingerSub: 'Use your device fingerprint for fast access',
    passTitle: 'Sign in with password',
    passSub: 'Enter your email and password',
    submit: 'Sign in now',
    forgot: 'Forgot password?',
    help: 'Help & support',
    emailLabel: 'Email',
    passwordLabel: 'Password',
    continue: 'Continue',
    emailHint: 'We check your email, then take you to sign in or create an account',
    haveAccount: 'Account found — enter your password',
    needEmail: 'Enter your email first',
    needBoth: 'Enter your email and password',
    guestHint: 'A temporary view-only account that expires by itself — upgrade it any time',
    guestStart: 'Continue as guest',
    fingerSupported: 'This device supports fingerprints — the system prompt will appear',
    fingerUnsupported: 'This device has no fingerprint support — use your password or email',
    fingerStart: 'Sign in with fingerprint',
    fingerUsePassword: 'Use a password instead',
    fingerCancelled: 'Fingerprint verification was cancelled',
    passHint: 'Your data is encrypted; the password is never stored in the app',
    showPassword: 'Show',
    hidePassword: 'Hide',
    helpTitle: 'Help & support',
    helpText: 'The Yalla Phone team can help with signing in and your account',
    helpOpenChat: 'Open the support chat',
    close: 'Close',
    enrollTitle: 'Enable fingerprint sign-in',
    enrollText: 'Next time use your device fingerprint instead of typing a password',
    enrollYes: 'Enable fingerprint',
    enrollLater: 'Later',
    enrolled: 'Fingerprint sign-in is enabled on this device',
    enrollFailed: 'Could not enable the fingerprint on this device',
    guestWelcome: 'You are browsing as a guest',
    google: 'Or continue with Google',
    googleBusy: 'Connecting to Google…',
  },
};

export default function LoginGate() {
  const { lang, setLang, dir } = useI18n();
  const copy = COPY[lang];
  const { login, applyAuth, token, me } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();

  const [method, setMethod] = useState<Method | null>(() => {
    const wanted = params.get('method');
    return wanted === 'password' || wanted === 'email' || wanted === 'guest' || wanted === 'fingerprint'
      ? wanted
      : null;
  });
  const [email, setEmail] = useState(params.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [bioSupported, setBioSupported] = useState<boolean | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [support, setSupport] = useState('');
  const [stage, setStage] = useState<'form' | 'enroll'>('form');
  const [googleReady, setGoogleReady] = useState<string | null>(null);

  const busyRef = useRef(false);
  const handledLoginRef = useRef(false);

  useEffect(() => {
    if (token && !handledLoginRef.current) navigate('/', { replace: true });
  }, [token, navigate]);

  useEffect(() => {
    void platformAuthenticatorAvailable().then(setBioSupported);
  }, []);

  // Google stays available from the new screen (it is a real configured provider).
  useEffect(() => {
    void api<{ google: boolean; googleClientId: string | null }>('/auth/providers')
      .then((res) => setGoogleReady(res.google && res.googleClientId ? res.googleClientId : null))
      .catch(() => setGoogleReady(null));
  }, []);

  const openHelp = useCallback(() => {
    setHelpOpen(true);
    if (!support) {
      void api<{ contact: string }>('/auth/support')
        .then((res) => setSupport(res.contact || ''))
        .catch(() => setSupport(''));
    }
  }, [support]);

  /** Runs the enrolment offer after a successful sign-in, then leaves the screen. */
  const finishLogin = useCallback(async () => {
    try {
      if (bioSupported) {
        const list = await api<{ credentials: { id: string }[] }>('/auth/webauthn/credentials');
        if (!list.credentials.length) {
          setStage('enroll');
          return;
        }
      }
    } catch {
      /* the offer is optional — a failure just skips it */
    }
    navigate('/', { replace: true });
  }, [bioSupported, navigate]);

  const passwordLogin = async () => {
    if (!email.trim() || !password) {
      setError(copy.needBoth);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(email.trim(), password);
      handledLoginRef.current = true;
      await finishLogin();
    } catch (err) {
      setError(authError(err));
    } finally {
      setBusy(false);
    }
  };

  const lookupEmail = async () => {
    const address = email.trim();
    if (!address) {
      setError(copy.needEmail);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api<{ exists: boolean }>('/auth/email/lookup', {
        method: 'POST',
        body: { email: address },
      });
      if (result.exists) {
        setMethod('password');
        setNotice(copy.haveAccount);
      } else {
        navigate(`/register?email=${encodeURIComponent(address)}`);
      }
    } catch (err) {
      setError(authError(err));
    } finally {
      setBusy(false);
    }
  };

  const guestLogin = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await api<Parameters<typeof applyAuth>[0]>('/auth/guest', { method: 'POST' });
      handledLoginRef.current = true;
      applyAuth(response);
      toast.push(copy.guestWelcome, 'info');
      navigate('/', { replace: true });
    } catch (err) {
      setError(authError(err));
    } finally {
      setBusy(false);
    }
  };

  const fingerprintLogin = async () => {
    setError(null);
    const supported = bioSupported ?? (await platformAuthenticatorAvailable());
    setBioSupported(supported);
    if (!supported) {
      setError(copy.fingerUnsupported);
      return;
    }
    setBusy(true);
    try {
      const start = await api<{ flowId: string; options: Parameters<typeof assertDevice>[0] }>(
        '/auth/webauthn/login/options',
        { method: 'POST', body: { email: email.trim() || undefined } }
      );
      const assertion = await assertDevice(start.options);
      const response = await api<Parameters<typeof applyAuth>[0]>('/auth/webauthn/login/verify', {
        method: 'POST',
        body: { flowId: start.flowId, id: assertion.id, response: assertion.response },
      });
      handledLoginRef.current = true;
      applyAuth(response);
      navigate('/', { replace: true });
    } catch (err) {
      const name = (err as { name?: string }).name;
      setError(name === 'NotAllowedError' ? copy.fingerCancelled : authError(err));
    } finally {
      setBusy(false);
    }
  };

  const enroll = async () => {
    setBusy(true);
    try {
      const start = await api<{ flowId: string; options: Parameters<typeof enrollDevice>[0] }>(
        '/auth/webauthn/register/options',
        { method: 'POST' }
      );
      const credential = await enrollDevice(start.options);
      await api('/auth/webauthn/register/verify', {
        method: 'POST',
        body: {
          flowId: start.flowId,
          id: credential.id,
          response: credential.response,
          label: navigator.userAgent.slice(0, 50),
        },
      });
      toast.push(copy.enrolled, 'success');
    } catch {
      toast.push(copy.enrollFailed, 'error');
    } finally {
      setBusy(false);
      navigate('/', { replace: true });
    }
  };

  const googleLogin = async () => {
    if (!googleReady) return;
    setBusy(true);
    setError(null);
    try {
      const credential = await googleCredential(googleReady);
      const response = await api<Parameters<typeof applyAuth>[0]>('/auth/google', {
        method: 'POST',
        body: credential,
      });
      handledLoginRef.current = true;
      applyAuth(response);
      navigate('/', { replace: true });
    } catch (err) {
      setError((err as Error).message || authError(err));
    } finally {
      setBusy(false);
    }
  };

  /** The gold button runs whichever option is open (and opens one when none is). */
  const submit = () => {
    if (busyRef.current) return;
    if (!method) {
      setMethod('password');
      setError(null);
      return;
    }
    busyRef.current = true;
    const done = (promise: Promise<void>) => {
      void promise.finally(() => {
        busyRef.current = false;
      });
    };
    if (method === 'password') done(passwordLogin());
    else if (method === 'email') done(lookupEmail());
    else if (method === 'guest') done(guestLogin());
    else done(fingerprintLogin());
  };

  const toggle = (next: Method) => {
    setError(null);
    setNotice(null);
    setMethod((current) => (current === next ? null : next));
  };

  const rows: { key: Method; title: string; sub: string; icon: ReactNode; badge?: string }[] = [
    { key: 'email', title: copy.emailTitle, sub: copy.emailSub, icon: <MailIcon />, badge: copy.recommended },
    { key: 'guest', title: copy.guestTitle, sub: copy.guestSub, icon: <GuestIcon /> },
    { key: 'fingerprint', title: copy.fingerTitle, sub: copy.fingerSub, icon: <FingerIcon /> },
    { key: 'password', title: copy.passTitle, sub: copy.passSub, icon: <LockIcon /> },
  ];

  const field = (label: string, children: ReactNode) => (
    <label className="lg-field">
      <span className="lg-field-label">{label}</span>
      {children}
    </label>
  );

  const panels: Record<Method, ReactNode> = {
    email: (
      <div className="lg-panel-body">
        {field(
          copy.emailLabel,
          <input
            className="lg-input"
            type="email"
            inputMode="email"
            autoComplete="email"
            dir="ltr"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
          />
        )}
        <p className="lg-hint">{copy.emailHint}</p>
        <button type="button" className="lg-ghost" onClick={() => void lookupEmail()} disabled={busy}>
          {copy.continue}
        </button>
        {googleReady ? (
          <button type="button" className="lg-link" onClick={() => void googleLogin()} disabled={busy}>
            {busy ? copy.googleBusy : copy.google}
          </button>
        ) : null}
      </div>
    ),
    guest: (
      <div className="lg-panel-body">
        <p className="lg-hint">{copy.guestHint}</p>
        <button type="button" className="lg-ghost" onClick={() => void guestLogin()} disabled={busy}>
          {copy.guestStart}
        </button>
      </div>
    ),
    fingerprint: (
      <div className="lg-panel-body">
        <p className={`lg-hint ${bioSupported === false ? 'is-warn' : ''}`}>
          {bioSupported === false ? copy.fingerUnsupported : copy.fingerSupported}
        </p>
        <button
          type="button"
          className="lg-ghost"
          onClick={() => void fingerprintLogin()}
          disabled={busy || bioSupported === false}
        >
          {copy.fingerStart}
        </button>
        <button type="button" className="lg-link" onClick={() => setMethod('password')}>
          {copy.fingerUsePassword}
        </button>
      </div>
    ),
    password: (
      <div className="lg-panel-body">
        {field(
          copy.emailLabel,
          <input
            className="lg-input"
            type="email"
            inputMode="email"
            autoComplete="username"
            dir="ltr"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
          />
        )}
        {field(
          copy.passwordLabel,
          <span className="lg-pass-wrap">
            <input
              className="lg-input"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              dir="ltr"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
            />
            <button
              type="button"
              className="lg-eye"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? copy.hidePassword : copy.showPassword}
            >
              {showPassword ? '🙈' : '👁'}
            </button>
          </span>
        )}
        <p className="lg-hint">{copy.passHint}</p>
        <Link className="lg-link" to="/forgot">
          {copy.forgot}
        </Link>
      </div>
    ),
  };

  return (
    <div className="lg-shell" dir={dir}>
      <div className="lg-bg" aria-hidden="true">
        <span className="lg-bg-glow lg-bg-glow-a" />
        <span className="lg-bg-glow lg-bg-glow-b" />
        <span className="lg-bg-orb lg-bg-orb-a" />
        <span className="lg-bg-orb lg-bg-orb-b" />
      </div>

      <button
        type="button"
        className="lg-lang"
        onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
        aria-label={copy.language}
      >
        <GlobeIcon />
        <span>{copy.language}</span>
        <span className="lg-lang-chev">▾</span>
      </button>

      <div className="lg-scroll">
        <header className="lg-head">
          <RoyalPhoneScene />
          <h1 className="lg-wordmark">Yalla Phone</h1>
          <div className="lg-tagline">
            <CrownMark size={13} />
            <span>{copy.tagline}</span>
          </div>
        </header>

        <div className="lg-divider">
          <DiamondDivider />
          <span>{copy.signIn}</span>
          <DiamondDivider />
        </div>

        <div className="lg-options">
          {rows.map((row) => (
            <div key={row.key} className={`lg-opt-wrap ${method === row.key ? 'is-open' : ''}`}>
              <button
                type="button"
                className={`lg-opt ${row.key === 'guest' ? 'is-guest' : ''} ${
                  row.badge ? 'is-email' : ''
                }`}
                onClick={() => toggle(row.key)}
                aria-expanded={method === row.key}
              >
                {row.icon}
                <span className="lg-opt-text">
                  <span className="lg-opt-title">
                    {row.title}
                    {row.badge ? <RecommendedBadge label={row.badge} /> : null}
                  </span>
                  <span className="lg-opt-sub">{row.sub}</span>
                </span>
                <span className="lg-chev">
                  <ChevronIcon />
                </span>
              </button>
              {row.key === 'guest' ? (
                <div className="lg-warn">
                  <span className="lg-warn-ico">!</span>
                  <span>{copy.guestWarn}</span>
                </div>
              ) : null}
              {method === row.key ? <div className="lg-panel">{panels[row.key]}</div> : null}
            </div>
          ))}
        </div>

        {error ? (
          <div className="lg-error" role="alert">
            <span className="lg-error-ico">!</span>
            <span>{error}</span>
          </div>
        ) : null}
        {notice ? <div className="lg-notice">{notice}</div> : null}

        <button type="button" className="lg-submit" onClick={submit} disabled={busy}>
          <span className="lg-submit-shine" aria-hidden="true" />
          {busy ? (
            <span className="lg-spinner" />
          ) : (
            <>
              <span>{copy.submit}</span>
              <span className="lg-submit-arrow" aria-hidden="true">
                ➜
              </span>
            </>
          )}
        </button>

        <footer className="lg-foot">
          <button type="button" className="lg-foot-link" onClick={openHelp}>
            <HelpIcon />
            <span>{copy.help}</span>
          </button>
          <span className="lg-foot-gem" aria-hidden="true">
            ◆
          </span>
          <Link className="lg-foot-link" to="/forgot">
            <KeyHelpIcon />
            <span>{copy.forgot}</span>
          </Link>
        </footer>
      </div>

      {helpOpen ? (
        <div className="lg-modal-layer" role="dialog" aria-modal="true" onClick={() => setHelpOpen(false)}>
          <div className="lg-modal" onClick={(event) => event.stopPropagation()}>
            <h2>{copy.helpTitle}</h2>
            <p>{copy.helpText}</p>
            {support ? (
              <p className="lg-support-contact" dir="ltr">
                {support}
              </p>
            ) : null}
            <div className="lg-modal-actions">
              {me ? (
                <button type="button" className="lg-ghost" onClick={() => navigate('/chats')}>
                  {copy.helpOpenChat}
                </button>
              ) : null}
              <button type="button" className="lg-ghost is-quiet" onClick={() => setHelpOpen(false)}>
                {copy.close}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {stage === 'enroll' ? (
        <div className="lg-modal-layer" role="dialog" aria-modal="true">
          <div className="lg-modal">
            <h2>{copy.enrollTitle}</h2>
            <p>{copy.enrollText}</p>
            <div className="lg-modal-actions">
              <button type="button" className="lg-ghost" onClick={() => void enroll()} disabled={busy}>
                {copy.enrollYes}
              </button>
              <button
                type="button"
                className="lg-ghost is-quiet"
                onClick={() => navigate('/', { replace: true })}
              >
                {copy.enrollLater}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
