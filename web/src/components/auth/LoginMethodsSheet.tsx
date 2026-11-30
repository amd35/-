import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { authError } from '../../lib/authErrors';
import { useAuth } from '../../lib/auth';
import { googleCredential } from '../../lib/google';
import { Icon, Sheet, Spinner, useToast } from '../../lib/ui';

interface Methods {
  email: string | null;
  emailVerified: boolean;
  phone: string | null;
  phoneVerified: boolean;
  googleLinked: boolean;
  hasPassword: boolean;
}

/**
 * «طرق الدخول»: shows every way this account can sign in and lets the member
 * attach another one without ever creating a second UID.
 */
export function LoginMethodsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { me, applyAuth, refresh } = useAuth();
  const toast = useToast();
  const [methods, setMethods] = useState<Methods | null>(null);
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const [mode, setMode] = useState<'none' | 'email' | 'phone'>('none');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [devLink, setDevLink] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setMethods(await api<Methods>('/auth/methods'));
    } catch (err) {
      setError(authError(err));
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setMode('none');
      setNotice('');
      setError('');
      setDevLink('');
      setCodeSent(false);
      setCode('');
      return;
    }
    void load();
    api<{ google: boolean; googleClientId: string | null }>('/auth/providers')
      .then((providers) => setGoogleClientId(providers.google ? providers.googleClientId : null))
      .catch(() => undefined);
  }, [open, load]);

  const linkEmail = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await api<{ sent: boolean; devLink?: string }>('/auth/link/email', {
        method: 'POST',
        body: { email, password },
      });
      setNotice('أرسلنا رابط تحقق إلى البريد الجديد. اضغط الرابط لربطه بحسابك.');
      setDevLink(response.devLink || '');
    } catch (err) {
      setError(authError(err));
    } finally {
      setBusy(false);
    }
  };

  const requestPhoneCode = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await api<{ devCode?: string; delivery: string }>('/auth/link/phone/request', {
        method: 'POST',
        body: { phone },
      });
      setCodeSent(true);
      setDevCode(response.devCode ?? null);
      if (response.delivery === 'unconfigured' && !response.devCode) {
        setError('خدمة إرسال الرموز غير مفعّلة بعد');
      }
    } catch (err) {
      setError(authError(err));
    } finally {
      setBusy(false);
    }
  };

  const verifyPhoneCode = async () => {
    setBusy(true);
    setError('');
    try {
      await api('/auth/link/phone/verify', { method: 'POST', body: { phone, code } });
      await load();
      await refresh();
      setMode('none');
      setCodeSent(false);
      setCode('');
      setPhone('');
      toast.push('تم التحقق من رقم الهاتف', 'success');
    } catch (err) {
      setError(authError(err));
    } finally {
      setBusy(false);
    }
  };

  const linkGoogle = async () => {
    if (!googleClientId) {
      setError('تسجيل الدخول بجوجل غير مفعّل بعد');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const credential = await googleCredential(googleClientId);
      await api('/auth/link/google', { method: 'POST', body: { ...credential } });
      await load();
      await refresh();
      toast.push('تم ربط حساب جوجل', 'success');
    } catch (err) {
      setError(authError(err));
    } finally {
      setBusy(false);
    }
  };

  const logoutEverywhere = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await api<{ token: string }>('/auth/logout-all', { method: 'POST' });
      if (me) applyAuth({ ...me, token: response.token });
      toast.push('تم تسجيل الخروج من جميع الأجهزة الأخرى', 'success');
    } catch (err) {
      setError(authError(err));
    } finally {
      setBusy(false);
    }
  };

  const status = (ok: boolean) => (
    <span className="pill" style={ok ? { color: '#86efac' } : undefined}>
      {ok ? 'موثّق ✓' : 'غير مرتبط'}
    </span>
  );

  return (
    <Sheet open={open} onClose={onClose} title="طرق الدخول">
      <div className="stack">
        {!methods ? (
          <Spinner />
        ) : (
          <>
            <div className="row static">
              <Icon name="mail" size={18} />
              <div className="row-main">
                <div className="row-title">البريد الإلكتروني</div>
                <div className="row-sub" dir="ltr">
                  {methods.email || 'غير مرتبط'}
                </div>
              </div>
              {status(Boolean(methods.email && methods.emailVerified))}
            </div>

            <div className="row static">
              <Icon name="phone" size={18} />
              <div className="row-main">
                <div className="row-title">رقم الهاتف</div>
                <div className="row-sub" dir="ltr">
                  {methods.phone || 'غير مرتبط'}
                </div>
              </div>
              {status(Boolean(methods.phone && methods.phoneVerified))}
            </div>

            <div className="row static">
              <Icon name="shield" size={18} />
              <div className="row-main">
                <div className="row-title">حساب جوجل</div>
                <div className="row-sub">{methods.googleLinked ? 'مرتبط بهذا الحساب' : 'غير مرتبط'}</div>
              </div>
              {status(methods.googleLinked)}
            </div>

            {notice ? <div className="hint" style={{ color: '#86efac' }}>{notice}</div> : null}
            {devLink ? (
              <p className="tiny muted center">
                رابط التحقق (معاينة): <a href={devLink}>اضغط هنا</a>
              </p>
            ) : null}
            {error ? <div className="error-text">{error}</div> : null}

            {mode === 'email' ? (
              <div className="stack">
                <div className="field">
                  <label>البريد الإلكتروني الجديد</label>
                  <input
                    className="input"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                    dir="ltr"
                  />
                </div>
                {methods.hasPassword ? (
                  <div className="field">
                    <label>كلمة المرور الحالية</label>
                    <input
                      className="input"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      dir="ltr"
                    />
                  </div>
                ) : null}
                <button className="btn btn-primary btn-block" onClick={() => void linkEmail()} disabled={busy}>
                  إرسال رابط التحقق
                </button>
              </div>
            ) : null}

            {mode === 'phone' ? (
              <div className="stack">
                <div className="field">
                  <label>رقم الهاتف</label>
                  <div className="inline">
                    <input
                      className="input"
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                      placeholder="+964 770 000 0000"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void requestPhoneCode()}
                      disabled={busy}
                    >
                      إرسال الرمز
                    </button>
                  </div>
                </div>
                {codeSent ? (
                  <div className="field">
                    <label>رمز التحقق</label>
                    <div className="inline">
                      <input
                        className="input"
                        value={code}
                        onChange={(event) => setCode(event.target.value)}
                        placeholder="123456"
                        dir="ltr"
                        inputMode="numeric"
                      />
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void verifyPhoneCode()}
                        disabled={busy}
                      >
                        تحقق
                      </button>
                    </div>
                    {devCode ? <span className="hint">رمز المعاينة: {devCode}</span> : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {mode === 'none' ? (
              <div className="stack">
                <button className="btn btn-outline btn-block" onClick={() => setMode('email')}>
                  ربط بريد إلكتروني
                </button>
                <button className="btn btn-outline btn-block" onClick={() => setMode('phone')}>
                  ربط رقم هاتف عبر واتساب
                </button>
                <button
                  className="btn btn-outline btn-block"
                  onClick={() => void linkGoogle()}
                  disabled={busy || !googleClientId}
                >
                  ربط حساب جوجل {googleClientId ? '' : '(قريباً)'}
                </button>
              </div>
            ) : null}

            <div className="divider" />
            <button className="btn btn-danger btn-block" onClick={() => void logoutEverywhere()} disabled={busy}>
              <Icon name="logout" size={17} /> تسجيل الخروج من جميع الأجهزة
            </button>
            <p className="tiny muted center">يبقى هذا الجهاز مسجلاً، وتُغلق الجلسات على الأجهزة الأخرى.</p>
          </>
        )}
      </div>
    </Sheet>
  );
}
