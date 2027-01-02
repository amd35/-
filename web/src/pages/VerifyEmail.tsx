import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { authError } from '../lib/authErrors';
import { useAuth } from '../lib/auth';
import { Icon, Spinner, useToast } from '../lib/ui';
import SupportBar from '../components/support/SupportBar';

/**
 * One page for both halves of email confirmation:
 *  - opened from the mailed link (`?token=…`) it confirms the address;
 *  - opened after signup it explains what to do and can resend the link.
 */
export default function VerifyEmail() {
  const [params] = useSearchParams();
  const location = useLocation();
  const { me, refresh } = useAuth();
  const toast = useToast();
  const token = params.get('token') || '';
  const [email, setEmail] = useState(me?.user.email || (location.state as { email?: string } | null)?.email || '');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');
  // Preview sandbox only: the freshly created confirmation link arrives from the signup call.
  const [devLink, setDevLink] = useState(
    (location.state as { devLink?: string } | null)?.devLink || ''
  );

  // 1. A mailed link confirms the address as soon as the page opens.
  useEffect(() => {
    if (!token) return;
    setState('busy');
    api<{ verified: boolean; email: string }>('/auth/verify-email', {
      method: 'POST',
      body: { token },
    })
      .then(async (response) => {
        setState('done');
        setMessage(`تم التحقق من البريد ${response.email}`);
        setDevLink('');
        await refresh();
      })
      .catch((error) => {
        setState('error');
        setMessage(authError(error));
      });
  }, [token, refresh]);

  const resend = async () => {
    setState('busy');
    setDevLink('');
    try {
      const response = await api<{ sent: boolean; alreadyVerified?: boolean; devLink?: string }>(
        '/auth/verify-email/resend',
        { method: 'POST', body: { email } }
      );
      if (response.alreadyVerified) {
        setState('done');
        setMessage('بريدك موثّق بالفعل');
        return;
      }
      setState('done');
      setMessage('تم إرسال رابط التحقق إلى بريدك الإلكتروني');
      if (response.devLink) setDevLink(response.devLink);
      toast.push('تحقق من صندوق بريدك', 'success');
    } catch (error) {
      setState('error');
      setMessage(authError(error));
    }
  };

  return (
    <div className="auth-shell">
      <SupportBar compact />
      <button
        className="icon-btn"
        style={{ alignSelf: 'flex-start' }}
        onClick={() => window.history.back()}
        aria-label="back"
      >
        <Icon name="arrowRight" size={19} />
      </button>
      <div className="auth-card stack">
        <div className="center stack" style={{ gap: 6 }}>
          <Icon name="mail" size={30} />
          <h2 style={{ margin: 0 }}>تأكيد البريد الإلكتروني</h2>
          <p className="tiny muted center" style={{ lineHeight: 1.8 }}>
            {token
              ? 'جارٍ التحقق من رابط التأكيد…'
              : 'أرسلنا رابط تأكيد إلى بريدك. اضغط الرابط داخل الرسالة لتفعيل حسابك، أو اطلب رابطاً جديداً.'}
          </p>
        </div>

        {state === 'busy' ? <Spinner /> : null}
        {message ? (
          <div className={state === 'error' ? 'error-text' : 'hint'} style={state === 'done' ? { color: '#98c4dd' } : undefined}>
            {message}
          </div>
        ) : null}
        {devLink ? (
          <p className="tiny muted center" style={{ lineHeight: 1.8 }}>
            وضع المعاينة — رابط التحقق:
            <br />
            <Link to={devLink.replace(/^https?:\/\/[^/]+/, '')} className="tiny">
              فتح رابط التحقق
            </Link>
          </p>
        ) : null}

        {!token ? (
          <>
            <div className="field">
              <label>البريد الإلكتروني</label>
              <input
                className="input"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                dir="ltr"
              />
            </div>
            <button className="btn btn-primary btn-block" onClick={() => void resend()} disabled={state === 'busy'}>
              إعادة إرسال رابط التحقق
            </button>
          </>
        ) : null}

        <Link className="tiny muted center" to={me ? '/' : '/login'}>
          {me ? 'العودة إلى التطبيق' : 'تسجيل الدخول'}
        </Link>
      </div>
    </div>
  );
}
