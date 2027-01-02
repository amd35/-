import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import SupportBar from '../components/support/SupportBar';
import { useAuth } from '../lib/auth';
import { authError } from '../lib/authErrors';
import { googleCredential } from '../lib/google';
import { useToast } from '../lib/ui';
import { assertDevice, enrollDevice, platformAuthenticatorAvailable } from '../lib/webauthn';
import { FingerIcon, GuestIcon } from '../components/login/LoginArt';
import YallaLogo from '../components/login/YallaLogo';
import LoginSheet, { type SheetMode } from '../components/login/LoginSheet';
import { CheckGlyph, EnvelopeGlyph, LockGlyph } from '../components/login/loginGlyphs';

/**
 * «شاشة تسجيل الدخول» — DEEP ICE BLUE.
 *
 * A frozen-glass card on an ice-blue gradient: e-mail + password sign in through the
 * real `POST /auth/login`, with «إنشاء حساب» and «استعادة كلمة المرور» in the same
 * identity, plus the app's other real doors (phone, account ID, Google, guest,
 * fingerprint). Facebook and X have no provider on the server, so they report that
 * instead of faking a sign-in.
 */

const SOCIAL_MISSING = 'هذه الطريقة غير مهيّأة على التطبيق بعد — استخدم بريدك أو رقم هاتفك.';
const NEED_AGREEMENT = 'يرجى الموافقة على الشروط وسياسة الخصوصية أولاً.';
const NEED_BOTH = 'أدخل بريدك الإلكتروني وكلمة المرور.';

export default function LoginGate() {
  const { login, applyAuth, token } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();

  const [email, setEmail] = useState(params.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [agreed, setAgreed] = useState(true);
  const [sheet, setSheet] = useState<SheetMode | null>(() => {
    const wanted = params.get('method');
    if (wanted === 'password' || wanted === 'email' || wanted === 'guest' || wanted === 'fingerprint') {
      return wanted === 'email' ? 'email' : 'id';
    }
    return null;
  });
  const [moreOpen, setMoreOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [stage, setStage] = useState<'form' | 'enroll'>('form');
  const [bioSupported, setBioSupported] = useState<boolean | null>(null);
  const [googleReady, setGoogleReady] = useState<string | null>(null);

  const handledLoginRef = useRef(false);

  useEffect(() => {
    if (token && !handledLoginRef.current) navigate('/', { replace: true });
  }, [token, navigate]);

  useEffect(() => {
    void platformAuthenticatorAvailable().then(setBioSupported);
  }, []);

  useEffect(() => {
    void api<{ google: boolean; googleClientId: string | null }>('/auth/providers')
      .then((res) => setGoogleReady(res.google && res.googleClientId ? res.googleClientId : null))
      .catch(() => setGoogleReady(null));
  }, []);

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
      /* the offer is optional */
    }
    navigate('/', { replace: true });
  }, [bioSupported, navigate]);

  const submitLogin = async (value: string, pass: string) => {
    if (!agreed) {
      setError(NEED_AGREEMENT);
      return;
    }
    if (!value || !pass) {
      setError(NEED_BOTH);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(value, pass);
      handledLoginRef.current = true;
      await finishLogin();
    } catch (err) {
      setError(authError(err));
    } finally {
      setBusy(false);
    }
  };

  const guestLogin = async () => {
    if (!agreed) {
      setError(NEED_AGREEMENT);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await api<Parameters<typeof applyAuth>[0]>('/auth/guest', { method: 'POST' });
      handledLoginRef.current = true;
      applyAuth(response);
      toast.push('دخلت كزائر — التصفح فقط', 'info');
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
      setNotice('جهازك لا يدعم البصمة — استخدم كلمة المرور.');
      return;
    }
    setBusy(true);
    try {
      const start = await api<{ flowId: string; options: Parameters<typeof assertDevice>[0] }>(
        '/auth/webauthn/login/options',
        { method: 'POST', body: {} }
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
      setError(name === 'NotAllowedError' ? 'تم إلغاء التحقق بالبصمة.' : authError(err));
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
      toast.push('تم تفعيل الدخول بالبصمة على هذا الجهاز', 'success');
    } catch {
      toast.push('تعذر تفعيل البصمة على هذا الجهاز', 'error');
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

  const socialMissing = (label: string) => {
    setError(null);
    setNotice(`${label}: ${SOCIAL_MISSING}`);
  };

  return (
    <div className="yl-shell" dir="rtl">
      <div className="yl-bg" aria-hidden="true">
        <span className="yl-aurora" />
        <span className="yl-glow yl-glow-a" />
        <span className="yl-glow yl-glow-b" />
        <span className="yl-snow">
          {Array.from({ length: 14 }, (_, i) => (
            <i key={i} style={{ left: `${(i * 7.3) % 100}%`, animationDelay: `${(i % 7) * 0.9}s`, animationDuration: `${7 + (i % 5)}s` }} />
          ))}
        </span>
      </div>

      <div className="yl-scroll">
        <div className="yl-support">
          <SupportBar />
        </div>

        <header className="yl-head">
          <YallaLogo />
          <p className="yl-tagline">دردشة · اتصالات · ألعاب</p>
        </header>

        <section className="yl-card">
          <h1 className="yl-title">تسجيل الدخول</h1>
          <p className="yl-sub">أدخل بياناتك للمتابعة إلى حسابك</p>

          <label className="yl-field">
            <span className="yl-field-ico">
              <EnvelopeGlyph />
            </span>
            <input
              className="yl-input"
              type="email"
              inputMode="email"
              autoComplete="email"
              dir="ltr"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="البريد الإلكتروني"
              aria-label="البريد الإلكتروني"
            />
          </label>

          <label className="yl-field">
            <span className="yl-field-ico">
              <LockGlyph />
            </span>
            <input
              className="yl-input"
              dir="ltr"
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="كلمة المرور"
              aria-label="كلمة المرور"
            />
            <button
              type="button"
              className="yl-eye"
              onClick={() => setShow((on) => !on)}
              aria-label={show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
            >
              {show ? '🙈' : '👁'}
            </button>
          </label>

          {error ? (
            <p className="yl-error" role="alert">
              {error}
            </p>
          ) : null}
          {notice ? <p className="yl-notice">{notice}</p> : null}

          <button
            type="button"
            className="yl-primary"
            onClick={() => void submitLogin(email.trim(), password)}
            disabled={busy}
          >
            {busy ? <span className="yl-spinner" /> : 'تسجيل الدخول'}
          </button>

          <div className="yl-secondary-row">
            <button type="button" className="yl-secondary" onClick={() => navigate('/register')}>
              إنشاء حساب
            </button>
            <button type="button" className="yl-secondary" onClick={() => navigate('/forgot')}>
              استعادة كلمة المرور
            </button>
          </div>
        </section>

        <div className="yl-alt">
          <button type="button" className="yl-alt-btn" onClick={() => setSheet('phone')}>
            <span className="yl-alt-ico">📱</span>
            <span>رقم الهاتف</span>
          </button>
          <button type="button" className="yl-alt-btn" onClick={() => setSheet('id')}>
            <span className="yl-alt-ico">🆔</span>
            <span>معرّف يلا</span>
          </button>
          {googleReady ? (
            <button type="button" className="yl-alt-btn" onClick={() => void googleLogin()} disabled={busy}>
              <span className="yl-alt-ico yl-alt-google">G</span>
              <span>Google</span>
            </button>
          ) : null}
          <button type="button" className="yl-alt-btn" onClick={() => void guestLogin()} disabled={busy}>
            <span className="yl-alt-ico">
              <GuestIcon />
            </span>
            <span>دخول زائر</span>
          </button>
          <button type="button" className="yl-alt-btn" onClick={() => void fingerprintLogin()} disabled={busy}>
            <span className="yl-alt-ico">
              <FingerIcon />
            </span>
            <span>البصمة</span>
          </button>
          <button
            type="button"
            className={`yl-alt-btn ${moreOpen ? 'is-open' : ''}`}
            onClick={() => {
              setMoreOpen((open) => !open);
              setNotice(null);
            }}
            aria-expanded={moreOpen}
          >
            <span className="yl-alt-ico">＋</span>
            <span>المزيد</span>
          </button>
        </div>

        {moreOpen ? (
          <div className="yl-more">
            <button type="button" className="yl-more-row" onClick={() => socialMissing('Facebook')}>
              <span className="yl-more-ico">f</span>
              <span>الدخول بحساب Facebook</span>
            </button>
            <button type="button" className="yl-more-row" onClick={() => socialMissing('X')}>
              <span className="yl-more-ico">𝕏</span>
              <span>الدخول بحساب X</span>
            </button>
            <button type="button" className="yl-more-row" onClick={() => setSheet('email')}>
              <span className="yl-more-ico">✉</span>
              <span>الدخول بالبريد الإلكتروني فقط</span>
            </button>
          </div>
        ) : null}

        <footer className="yl-terms">
          <p>
            بالمتابعة أنت توافق على <b>شروط الاستخدام</b> و<b>سياسة الخصوصية</b>.
          </p>
          <button
            type="button"
            role="checkbox"
            aria-checked={agreed}
            aria-label="أوافق على الشروط وسياسة الخصوصية"
            className={`yl-check ${agreed ? 'is-on' : ''}`}
            onClick={() => {
              setAgreed((on) => !on);
              setError(null);
            }}
          >
            {agreed ? <CheckGlyph /> : null}
          </button>
        </footer>
      </div>

      {sheet ? (
        <LoginSheet
          mode={sheet}
          busy={busy}
          error={error}
          onClose={() => {
            setSheet(null);
            setError(null);
          }}
          onSubmit={(value, pass) => void submitLogin(value, pass)}
          onRegister={() => navigate('/register')}
          onForgot={() => navigate('/forgot')}
        />
      ) : null}

      {stage === 'enroll' ? (
        <div className="yl-sheet-layer" role="dialog" aria-modal="true">
          <div className="yl-modal">
            <h2>تفعيل الدخول بالبصمة</h2>
            <p>ادخل في المرة القادمة ببصمة جهازك بدل كتابة كلمة المرور.</p>
            <div className="yl-modal-actions">
              <button type="button" className="yl-primary" onClick={() => void enroll()} disabled={busy}>
                تفعيل البصمة
              </button>
              <button type="button" className="yl-modal-later" onClick={() => navigate('/', { replace: true })}>
                لاحقاً
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
