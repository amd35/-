import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../lib/ui';

/**
 * «حسابك دخل من جهاز آخر»: the server ends the older device's session the moment a
 * new sign-in succeeds. This notice is shown app-wide (over whatever screen was open)
 * so the member understands why they were signed out and can sign back in.
 */
export function SessionEndedModal() {
  const [reason, setReason] = useState<'replaced' | 'admin' | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const onEnded = (event: Event) => {
      const code = String((event as CustomEvent<{ reason?: string }>).detail?.reason || '');
      if (code === 'new_login' || code === 'session_replaced') setReason('replaced');
      else if (code === 'admin' || code === 'session_ended') setReason('admin');
    };
    window.addEventListener('connect:session-ended', onEnded);
    return () => window.removeEventListener('connect:session-ended', onEnded);
  }, []);

  if (!reason) return null;

  return createPortal(
    <div className="overlay center session-ended-overlay" dir="rtl">
      <div className="dialog session-ended-card">
        <div className="session-ended-icon">
          <Icon name="shield" size={30} />
        </div>
        {reason === 'replaced' ? (
          <>
            <h3>⚠️ تم تسجيل الدخول إلى حسابك من جهاز آخر.</h3>
            <p>تم إنهاء جلستك الحالية حفاظاً على أمان حسابك.</p>
            <p>إذا لم تكن أنت من قام بتسجيل الدخول، يرجى تغيير كلمة المرور والتواصل مع الدعم.</p>
          </>
        ) : (
          <>
            <h3>تم إنهاء جلستك</h3>
            <p>أنهت إدارة التطبيق هذه الجلسة. سجّل الدخول من جديد للمتابعة.</p>
          </>
        )}
        <button
          className="btn btn-primary btn-block"
          onClick={() => {
            setReason(null);
            navigate('/login', { replace: true });
          }}
        >
          العودة إلى تسجيل الدخول
        </button>
      </div>
    </div>,
    document.body
  );
}
