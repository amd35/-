import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { formatCoins, Icon, useToast } from '../../lib/ui';

interface Invite {
  id: string;
  code: string;
  note: string | null;
  status: 'pending' | 'joined';
  reward: number;
  createdAt: string;
  acceptedAt: string | null;
  invitee: { id: string; displayName: string; username: string; avatarUrl: string | null } | null;
}

interface Overview {
  invites: Invite[];
  stats: { invites: number; joined: number; pending: number; earned: number; reward: number };
}

/** Copies text with the async clipboard, falling back to a hidden field. */
async function copyText(value: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    return;
  } catch {
    const field = document.createElement('textarea');
    field.value = value;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    document.execCommand('copy');
    field.remove();
  }
}

/**
 * «دعوة الأصدقاء بالكود» — the invitation lives inside the app: every member holds
 * a few 8-character codes, copies one and sends it by any chat, and a friend pastes
 * it here to join. No link is needed in either direction.
 */
export function InviteCodesCard() {
  const { lang } = useI18n();
  const toast = useToast();
  const ar = lang === 'ar';
  const [data, setData] = useState<Overview | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<Overview>('/friend-invites'));
    } catch {
      setData(null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const copy = async (value: string) => {
    await copyText(value);
    toast.push(ar ? 'تم نسخ كود الدعوة' : 'Invite code copied', 'success');
  };

  const create = async () => {
    setBusy(true);
    try {
      const response = await api<{ invite: Invite }>('/friend-invites', { method: 'POST' });
      await load();
      await copy(response.invite.code);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const accept = async () => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    setBusy(true);
    try {
      const result = await api<{ inviterName: string; reward: number }>('/friend-invites/accept', {
        method: 'POST',
        body: { code: clean },
      });
      setCode('');
      toast.push(
        ar
          ? `تم تفعيل دعوة ${result.inviterName || 'صديقك'} 🎉`
          : `Invitation from ${result.inviterName || 'your friend'} accepted`,
        'success'
      );
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card stack">
      <div className="inline" style={{ justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontWeight: 800 }}>{ar ? 'كود دعوة الأصدقاء' : 'Friend invite code'}</div>
          <div className="tiny muted">
            {ar
              ? `أرسل الكود لصديقك، وكل صديق يدخل به تكسب ${formatCoins(data?.stats.reward ?? 0)} ماسة`
              : `Send a code to a friend — you earn ${formatCoins(data?.stats.reward ?? 0)} diamonds per join`}
          </div>
        </div>
        <Icon name="sparkle" size={18} />
      </div>

      <div className="stack" style={{ gap: 8 }}>
        {(data?.invites ?? []).map((invite) => (
          <div key={invite.id} className="inline" style={{ gap: 8, justifyContent: 'space-between' }}>
            <b dir="ltr" style={{ letterSpacing: 3, fontSize: 17, color: '#7dd3fc' }}>
              {invite.code}
            </b>
            {invite.status === 'joined' ? (
              <span className="tiny muted">
                {ar ? `دخل بواسطته: ${invite.invitee?.displayName || 'عضو'}` : `Joined: ${invite.invitee?.displayName || 'member'}`}
              </span>
            ) : (
              <button
                className="btn btn-ghost btn-xs"
                type="button"
                onClick={() => void copy(invite.code)}
              >
                <Icon name="copy" size={14} /> {ar ? 'نسخ' : 'Copy'}
              </button>
            )}
          </div>
        ))}
        {data && data.invites.length === 0 ? (
          <div className="tiny muted center">{ar ? 'لا يوجد كود بعد' : 'No code yet'}</div>
        ) : null}
      </div>

      <button className="btn btn-outline btn-sm btn-block" type="button" onClick={() => void create()} disabled={busy}>
        <Icon name="plus" size={15} /> {ar ? 'كود دعوة جديد' : 'New invite code'}
      </button>

      <div className="field">
        <label>{ar ? 'الصق كود دعوة صديقك' : "Paste your friend's invite code"}</label>
        <div className="inline" style={{ gap: 8 }}>
          <input
            className="input grow"
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            placeholder="ABCD1234"
            dir="ltr"
            maxLength={8}
          />
          <button className="btn btn-primary btn-sm" type="button" onClick={() => void accept()} disabled={busy || !code.trim()}>
            {ar ? 'تفعيل' : 'Activate'}
          </button>
        </div>
      </div>

      <div className="inline" style={{ gap: 18, justifyContent: 'center' }}>
        <div className="tiny muted center">
          <b style={{ display: 'block', fontSize: 16, color: '#7dd3fc' }}>{formatCoins(data?.stats.joined ?? 0)}</b>
          {ar ? 'دخلوا بأكوادك' : 'Joined with your codes'}
        </div>
        <div className="tiny muted center">
          <b style={{ display: 'block', fontSize: 16, color: '#7dd3fc' }}>{formatCoins(data?.stats.earned ?? 0)}</b>
          {ar ? 'ماسات مكسوبة' : 'Diamonds earned'}
        </div>
      </div>
    </section>
  );
}
