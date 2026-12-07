import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { setToken } from '../lib/api';
import { Icon } from '../lib/ui';

/**
 * «حساب واحد · جلسة نشطة واحدة»: the moment the server says this device's session was
 * replaced by a newer sign-in (or ended by the member/admin), the app stops showing
 * the signed-in shell and explains what happened, in Arabic, with one way back.
 */
export function SessionEndedNotice() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [replaced, setReplaced] = useState(true);

  useEffect(() => {
    const onEnded = (event: Event) => {
      const detail = (event as CustomEvent<{ code?: string }>).detail;
      setReplaced(detail?.code !== 'session_revoked');
      setOpen(true);
    };
    window.addEventListener('connect:session-ended', onEnded);
    return () => window.removeEventListener('connect:session-ended', onEnded);
  }, []);

  if (!open) return null;

  const backToLogin = () => {
    setToken(null);
    setOpen(false);
    navigate('/login', { replace: true });
  };

  return (
    <div className="session-ended" dir="rtl" role="alertdialog" aria-modal="true">
      <div className="session-ended-card">
        <span className="session-ended-icon" aria-hidden="true">
          <Icon name="shield" size={26} />
        </span>
        <h2>{replaced ? 'تم تسجيل الدخول من جهاز آخر' : 'انتهت جلستك'}</h2>
        {replaced ? (
          <>
            <p>⚠️ تم تسجيل الدخول إلى حسابك من جهاز آخر.</p>
            <p>تم إنهاء جلستك الحالية حفاظاً على أمان حسابك.</p>
            <p>
              إذا لم تكن أنت من قام بتسجيل الدخول، يرجى تغيير كلمة المرور والتواصل مع الدعم.
            </p>
          </>
        ) : (
          <p>انتهت هذه الجلسة. سجّل الدخول من جديد للمتابعة.</p>
        )}
        <button type="button" className="btn btn-primary" onClick={backToLogin}>
          العودة إلى تسجيل الدخول
        </button>
      </div>
    </div>
  );
}
