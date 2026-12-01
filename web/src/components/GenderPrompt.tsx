import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { Sheet, useToast } from '../lib/ui';
import { GenderPicker, type Gender } from './GenderPicker';

/**
 * Accounts created before gender existed (or via Google) pick it once here.
 * The choice is stored on the account; «لاحقاً» only silences this card on this
 * device — the same field stays editable from the profile.
 */
export function GenderPrompt() {
  const { me, refresh } = useAuth();
  const { t } = useI18n();
  const toast = useToast();
  const location = useLocation();
  const [picked, setPicked] = useState<Gender | null>(null);
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('yalal.gender-prompt-skipped') || '[]');
    } catch {
      return [];
    }
  });

  const userId = me?.user.id ?? '';
  const open = Boolean(
    me &&
      !me.user.gender &&
      userId &&
      !dismissed.includes(userId) &&
      !['/welcome', '/login', '/register', '/forgot', '/verify-email'].includes(location.pathname)
  );

  const skip = () => {
    const next = [...new Set([...dismissed, userId])];
    setDismissed(next);
    localStorage.setItem('yalal.gender-prompt-skipped', JSON.stringify(next));
  };

  const save = async () => {
    if (!picked) {
      toast.push(t('genderRequired'), 'error');
      return;
    }
    setBusy(true);
    try {
      await api('/auth/me', { method: 'PATCH', body: { gender: picked } });
      await refresh();
      toast.push(t('genderUpdated'), 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={skip} title={t('chooseGender')}>
      <div className="stack">
        <p className="tiny muted" style={{ margin: 0 }}>
          {t('genderPromptSub')}
        </p>
        <GenderPicker value={picked} onChange={setPicked} />
        <button className="btn btn-primary btn-block" disabled={busy || !picked} onClick={() => void save()}>
          {busy ? <span className="spinner" /> : t('save')}
        </button>
        <button className="btn btn-ghost btn-block" onClick={skip} disabled={busy}>
          {t('later')}
        </button>
      </div>
    </Sheet>
  );
}
