import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import SupportBar from '../components/support/SupportBar';
import { useAuth } from '../lib/auth';
import { authError } from '../lib/authErrors';
import { googleCredential } from '../lib/google';
import { useToast } from '../lib/ui';
import { assertDevice, enrollDevice, platformAuthenticatorAvailable } from '../lib/webauthn';
import { FingerIcon, GuestIcon, KeyHelpIcon } from '../components/login/LoginArt';
import YallaLogo from '../components/login/YallaLogo';
import LoginSheet, { type SheetMode } from '../components/login/LoginSheet';
import {
  CheckGlyph,
  FacebookGlyph,
  MailTileGlyph,
  PhoneGlyph,
  XTileGlyph,
  YallaBubbleGlyph,
} from '../components/login/loginGlyphs';

/**
 * «شاشة تسجيل الدخول الرئيسية» — the reference design, wired to the real API.
 *
 * Three doors in: «Login with Yalla Phone» (account ID / e-mail / phone + password),
 * «Login with Phone» (mobile number + password) and «Email» — all of them through the
 * same real `POST /auth/login`. «More Options» adds guest access, fingerprint
 * (device WebAuthn) and Google. Facebook and X have no provider configured on the
 * server, so their buttons say so instead of faking a sign-in.
 */

const SOCIAL_MISSING = 'This sign-in method is not configured yet — use your phone number, e-mail or the Yalla Phone account.';
const NEED_AGREEMENT = 'Please agree to the Terms and Privacy Policy first.';
const NEED_BOTH = 'Enter your account and your password.';

export default function LoginGate() {
  const { login, applyAuth, token } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();

  const [sheet, setSheet] = useState<SheetMode | null>(() => {
    const wanted = params.get('method');
    if (wanted === 'password' || wanted === 'email' || wanted === 'guest' || wanted === 'fingerprint') {
      return wanted === 'email' ? 'email' : 'id';
    }
    return null;
  });
  const [moreOpen, setMoreOpen] = useState(false);
  const [agreed, setAgreed] = useState(true);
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

  // Google stays available from the new screen (it is a real configured provider).
  useEffect(() => {
    void api<{ google: boolean; googleClientId: string | null }>('/auth/providers')
      .then((res) => setGoogleReady(res.google && res.googleClientId ? res.googleClientId : null))
      .catch(() => setGoogleReady(null));
  }, []);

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

  const submitLogin = async (value: string, password: string) => {
    if (!agreed) {
      setError(NEED_AGREEMENT);
      return;
    }
    if (!value || !password) {
      setError(NEED_BOTH);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(value, password);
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
      toast.push('You are browsing as a guest', 'info');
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
      setNotice('This device has no fingerprint support — use your password or e-mail.');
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
      setError(name === 'NotAllowedError' ? 'Fingerprint verification was cancelled.' : authError(err));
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
      toast.push('Fingerprint sign-in is enabled on this device', 'success');
    } catch {
      toast.push('Could not enable the fingerprint on this device', 'error');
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

  const openSheet = (mode: SheetMode) => {
    setError(null);
    setNotice(null);
    setMoreOpen(false);
    setSheet(mode);
  };

  const socialMissing = (label: string) => {
    setError(null);
    setNotice(`${label}: ${SOCIAL_MISSING}`);
  };

  return (
    <div className="yl-shell" dir="ltr">
      <div className="yl-bg" aria-hidden="true">
        <span className="yl-rays" />
        <span className="yl-glow yl-glow-a" />
        <span className="yl-glow yl-glow-b" />
        <span className="yl-spark yl-spark-a" />
        <span className="yl-spark yl-spark-b" />
        <span className="yl-spark yl-spark-c" />
      </div>

      <div className="yl-scroll">
        <div className="yl-support">
          <SupportBar />
        </div>

        <header className="yl-head">
          <YallaLogo />
        </header>

        <div className="yl-actions">
          <button type="button" className="yl-btn is-yalla" onClick={() => openSheet('id')}>
            <span className="yl-btn-badge">
              <YallaBubbleGlyph />
            </span>
            <span className="yl-btn-label">Login with Yalla Phone</span>
          </button>

          <button type="button" className="yl-btn is-facebook" onClick={() => socialMissing('Facebook')}>
            <span className="yl-btn-badge">
              <FacebookGlyph />
            </span>
            <span className="yl-btn-label">Login with Facebook</span>
          </button>

          <div className="yl-phone-row">
            <button type="button" className="yl-btn is-phone" onClick={() => openSheet('phone')}>
              <span className="yl-btn-badge">
                <PhoneGlyph />
              </span>
              <span className="yl-btn-label">Login with Phone</span>
            </button>
            <button
              type="button"
              className={`yl-more-bubble ${moreOpen ? 'is-open' : ''}`}
              onClick={() => {
                setMoreOpen((open) => !open);
                setNotice(null);
              }}
              aria-expanded={moreOpen}
            >
              More Options
            </button>
          </div>

          {moreOpen ? (
            <div className="yl-more">
              {googleReady ? (
                <button type="button" className="yl-more-row" onClick={() => void googleLogin()} disabled={busy}>
                  <span className="yl-more-ico">G</span>
                  <span>Continue with Google</span>
                </button>
              ) : null}
              <button type="button" className="yl-more-row" onClick={() => void guestLogin()} disabled={busy}>
                <GuestIcon />
                <span>Browse as a guest</span>
              </button>
              <button type="button" className="yl-more-row" onClick={() => void fingerprintLogin()} disabled={busy}>
                <FingerIcon />
                <span>Sign in with fingerprint</span>
              </button>
              <button type="button" className="yl-more-row" onClick={() => navigate('/forgot')}>
                <KeyHelpIcon />
                <span>Forgot password</span>
              </button>
            </div>
          ) : null}

          {error && !sheet ? (
            <p className="yl-error" role="alert">
              {error}
            </p>
          ) : null}
          {notice ? <p className="yl-notice">{notice}</p> : null}

          <div className="yl-minis">
            <button type="button" className="yl-mini" onClick={() => openSheet('email')}>
              <MailTileGlyph />
              <span>Email</span>
            </button>
            <button type="button" className="yl-mini" onClick={() => socialMissing('X')}>
              <XTileGlyph />
              <span>X</span>
            </button>
          </div>
        </div>

        <footer className="yl-terms">
          <p>
            By continuing, you agree to the <b>Terms</b>{' '}
            <br />
            and <b>Privacy Policy</b>.
          </p>
          <button
            type="button"
            role="checkbox"
            aria-checked={agreed}
            aria-label="I agree to the Terms and Privacy Policy"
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
          onSubmit={(value, password) => void submitLogin(value, password)}
          onRegister={() => navigate('/register')}
          onForgot={() => navigate('/forgot')}
        />
      ) : null}

      {stage === 'enroll' ? (
        <div className="yl-sheet-layer" role="dialog" aria-modal="true">
          <div className="yl-modal">
            <h2>Enable fingerprint sign-in</h2>
            <p>Next time use your device fingerprint instead of typing a password.</p>
            <div className="yl-modal-actions">
              <button type="button" className="yl-sheet-go" onClick={() => void enroll()} disabled={busy}>
                Enable fingerprint
              </button>
              <button type="button" className="yl-modal-later" onClick={() => navigate('/', { replace: true })}>
                Later
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
