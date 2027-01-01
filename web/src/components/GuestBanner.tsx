import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';

const HIDDEN_KEY = 'yalal.guest-banner-hidden';

/**
 * «دخول زائر» — a guest account is read-only, so the app always offers the real
 * upgrade (same account, same chats, now with an email and password).
 */
export function GuestBanner() {
  const { me } = useAuth();
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(() => sessionStorage.getItem(HIDDEN_KEY) === '1');

  if (!me?.user?.isGuest || hidden) return null;

  return (
    <div className="guest-banner" role="status">
      <span className="guest-banner-text">
        أنت تتصفح كزائر — الميزات الكاملة تحتاج حساباً
      </span>
      <button className="guest-banner-cta" onClick={() => navigate('/upgrade')}>
        ترقية الحساب
      </button>
      <button
        className="guest-banner-x"
        aria-label="إغلاق"
        onClick={() => {
          sessionStorage.setItem(HIDDEN_KEY, '1');
          setHidden(true);
        }}
      >
        ×
      </button>
    </div>
  );
}
