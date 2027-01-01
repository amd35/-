import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { authError } from '../lib/authErrors';
import { useToast } from '../lib/ui';
import { GenderPicker, type Gender } from '../components/GenderPicker';
import SupportBar from '../components/support/SupportBar';

/**
 * «تحويل حساب الزائر إلى حساب دائم» — the same account (same chats, same wallet)
 * gains an email, a password and a gender, and stops being read-only.
 */
export default function GuestUpgrade() {
  const { me, applyAuth } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [displayName, setDisplayName] = useState(me?.user?.displayName?.trim() || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [gender, setGender] = useState<Gender | null>((me?.user?.gender as Gender | null) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!gender) {
      setError('اختر جنسك أولاً');
      return;
    }
    setBusy(true);
    try {
      const response = await api<Parameters<typeof applyAuth>[0]>('/auth/guest/upgrade', {
        method: 'POST',
        body: { displayName, email, password, gender },
      });
      applyAuth(response);
      toast.push('تم ترقية حسابك — أهلاً بك عضواً دائماً', 'success');
      navigate('/', { replace: true });
    } catch (err) {
      setError(authError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-shell">
      <SupportBar compact />
      <div className="stack">
        <button className="icon-btn" style={{ alignSelf: 'flex-start' }} onClick={() => navigate(-1)} aria-label="back">
          ←
        </button>
        <div>
          <h2 style={{ fontSize: 24, fontWeight: 800 }}>ترقية حساب الزائر</h2>
          <p className="muted tiny">
            حسابك الحالي يبقى كما هو — المحادثات والملف — ويصبح حساباً دائماً ببريد وكلمة مرور.
          </p>
        </div>
      </div>

      <form className="auth-card" onSubmit={submit}>
        <div className="field">
          <label>الاسم</label>
          <input
            className="input"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            placeholder="اسمك"
          />
        </div>
        <div className="field">
          <label>البريد الإلكتروني</label>
          <input
            className="input"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            dir="ltr"
          />
        </div>
        <div className="field">
          <label>كلمة المرور</label>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••••"
            dir="ltr"
          />
        </div>
        <div className="field">
          <label>
            الجنس <span style={{ color: 'var(--pink)' }}>*</span>
          </label>
          <GenderPicker value={gender} onChange={setGender} />
        </div>

        {error ? <div className="error-text">{error}</div> : null}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? <span className="spinner" /> : 'ترقية الحساب'}
        </button>
        <Link className="tiny muted center" to="/">
          لاحقاً
        </Link>
      </form>
    </div>
  );
}
