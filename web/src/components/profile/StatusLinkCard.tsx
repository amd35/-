import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { formatCoins, Icon, useToast } from '../../lib/ui';
import { statusLink } from '../../lib/statusLink';

interface LinkStats {
  code: string;
  joins: number;
  earned: number;
  reward: number;
}

/**
 * «رابط حالتك» — the member's own share link. Every new account that signs up
 * through it pays the owner the reward shown here (50,000 diamonds).
 */
export function StatusLinkCard() {
  const { lang } = useI18n();
  const toast = useToast();
  const [stats, setStats] = useState<LinkStats | null>(null);

  const ar = lang === 'ar';

  useEffect(() => {
    api<LinkStats>('/referrals/me')
      .then(setStats)
      .catch(() => setStats(null));
  }, []);

  const link = stats?.code ? statusLink(stats.code) : '';

  const copy = useCallback(async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast.push(ar ? 'تم نسخ رابط حالتك' : 'Status link copied', 'success');
    } catch {
      const field = document.createElement('textarea');
      field.value = link;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      field.select();
      document.execCommand('copy');
      field.remove();
      toast.push(ar ? 'تم نسخ رابط حالتك' : 'Status link copied', 'success');
    }
  }, [link, ar, toast]);

  const share = useCallback(async () => {
    if (!link) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: ar ? 'يلا فون' : 'Yalla Phone',
          text: ar ? 'ادخل يلا فون من رابط حالتي' : 'Join me on Yalla Phone',
          url: link,
        });
        return;
      } catch {
        /* the member closed the share sheet — fall back to copying */
      }
    }
    await copy();
  }, [link, ar, copy]);

  if (!stats?.code) return null;

  return (
    <section className="card stack">
      <div className="inline" style={{ justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontWeight: 800 }}>{ar ? 'رابط حالتك' : 'Your status link'}</div>
          <div className="tiny muted">
            {ar
              ? `كل عضو يدخل من رابطك تكسب ${formatCoins(stats.reward)} ماسة`
              : `Earn ${formatCoins(stats.reward)} diamonds for every member who joins through it`}
          </div>
        </div>
        <Icon name="sparkle" size={18} />
      </div>

      <div className="inline" style={{ gap: 8, justifyContent: 'space-between' }}>
        <span className="tiny muted">{ar ? 'كود حالتك' : 'Your code'}</span>
        <b dir="ltr" style={{ letterSpacing: 2, fontSize: 18, color: '#ffd75e' }}>
          {stats.code}
        </b>
      </div>

      <div className="field">
        <input className="input" value={link} readOnly dir="ltr" onFocus={(event) => event.target.select()} />
      </div>

      <div className="inline" style={{ gap: 8 }}>
        <button className="btn btn-primary btn-sm grow" type="button" onClick={() => void copy()}>
          <Icon name="copy" size={15} /> {ar ? 'نسخ الرابط' : 'Copy link'}
        </button>
        <button className="btn btn-outline btn-sm grow" type="button" onClick={() => void share()}>
          <Icon name="send" size={15} /> {ar ? 'مشاركة' : 'Share'}
        </button>
      </div>

      <div className="tiny muted center">
        {ar
          ? 'الماس يوصل لحسابك بعد ما العضو الجديد يكمّل إنشاء حسابه من رابطك'
          : 'Diamonds arrive once the new member finishes signing up through your link'}
      </div>

      <div className="inline" style={{ gap: 18, justifyContent: 'center' }}>
        <div className="tiny muted center">
          <b style={{ display: 'block', fontSize: 16, color: '#ffd75e' }}>{formatCoins(stats.joins)}</b>
          {ar ? 'دخلوا من رابطك' : 'Joined through it'}
        </div>
        <div className="tiny muted center">
          <b style={{ display: 'block', fontSize: 16, color: '#ffd75e' }}>{formatCoins(stats.earned)}</b>
          {ar ? 'ماسات مكسوبة' : 'Diamonds earned'}
        </div>
      </div>
    </section>
  );
}
