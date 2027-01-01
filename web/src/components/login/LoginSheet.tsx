import { useState } from 'react';
import { CloseGlyph, EnvelopeGlyph, LockGlyph, MobileGlyph, UserGlyph } from './loginGlyphs';

export type SheetMode = 'id' | 'phone' | 'email';

const FIELDS: Record<SheetMode, { label: string; placeholder: string; icon: 'user' | 'phone' | 'mail'; hint: string }> = {
  id: {
    label: 'معرّف الحساب',
    placeholder: 'معرّف الحساب',
    icon: 'user',
    hint: 'رقم حسابك أو بريدك الإلكتروني أو رقم هاتفك',
  },
  phone: {
    label: 'رقم الهاتف',
    placeholder: '7XX XXX XXXX',
    icon: 'phone',
    hint: 'الرقم المسجّل على حسابك في يلا فون',
  },
  email: {
    label: 'البريد الإلكتروني',
    placeholder: 'you@example.com',
    icon: 'mail',
    hint: 'البريد المسجّل على حسابك',
  },
};

/**
 * «نافذة تسجيل الدخول» — the reference login card. It only collects the identifier
 * and the password; the caller performs the real `POST /auth/login`.
 */
export default function LoginSheet({
  mode,
  busy,
  error,
  onClose,
  onSubmit,
  onRegister,
  onForgot,
}: {
  mode: SheetMode;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (value: string, password: string) => void;
  onRegister: () => void;
  onForgot: () => void;
}) {
  const [value, setValue] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const field = FIELDS[mode];
  const Icon = field.icon === 'user' ? UserGlyph : field.icon === 'phone' ? MobileGlyph : EnvelopeGlyph;

  return (
    <div className="yl-sheet-layer" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="yl-sheet" onClick={(event) => event.stopPropagation()}>
        <div className="yl-sheet-head">
          <button type="button" className="yl-sheet-x" onClick={onClose} aria-label="إغلاق">
            <CloseGlyph />
          </button>
          <span className="yl-sheet-title">تسجيل الدخول</span>
        </div>

        <form
          className="yl-sheet-body"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) onSubmit(value.trim(), password);
          }}
        >
          <label className="yl-field">
            <span className="yl-field-ico">
              <Icon />
            </span>
            <input
              className="yl-field-input"
              dir={mode === 'email' || mode === 'phone' ? 'ltr' : 'rtl'}
              autoComplete={mode === 'email' ? 'email' : 'username'}
              inputMode={mode === 'email' ? 'email' : mode === 'phone' ? 'tel' : 'text'}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={field.label}
              aria-label={field.label}
            />
            {mode === 'phone' ? (
              <span className="yl-country" dir="ltr">
                <span>+964</span>
                <span className="yl-country-flag">🇮🇶</span>
                <span className="yl-country-caret">▾</span>
              </span>
            ) : null}
          </label>

          <label className="yl-field">
            <span className="yl-field-ico">
              <LockGlyph />
            </span>
            <input
              className="yl-field-input"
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

          <p className="yl-sheet-hint">{field.hint}</p>
          <p className="yl-sheet-terms">
            بالمتابعة أنت توافق على <b>شروط الاستخدام</b> و<b>سياسة الخصوصية</b>.
          </p>

          {error ? (
            <p className="yl-sheet-err" role="alert">
              {error}
            </p>
          ) : null}

          <button type="submit" className="yl-sheet-go" disabled={busy}>
            {busy ? <span className="yl-spinner" /> : 'دخول'}
          </button>

          <div className="yl-sheet-links">
            <button type="button" onClick={onRegister}>
              إنشاء حساب
            </button>
            <button type="button" onClick={onForgot}>
              استعادة كلمة المرور
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
