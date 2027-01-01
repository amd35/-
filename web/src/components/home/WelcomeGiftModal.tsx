import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Icon, useToast } from '../../lib/ui';
import '../../memberFeed.css';

interface GiftItem {
  key: string;
  kind: 'card' | 'frame';
  label: string;
  quantity: number;
  card?: string;
  slug?: string;
  days?: number;
}

interface WelcomeGift {
  title: string;
  subtitle: string;
  lines: string[];
  items: GiftItem[];
}

interface WelcomeState {
  claimed: boolean;
  gift: WelcomeGift;
}

const ITEM_ICON: Record<string, string> = {
  chat: 'chat',
  audio_match: 'mic',
  video_match: 'video',
  frame: 'frame',
};

/**
 * «هدايا عمار الترحيبية» — the welcome popup of the reference design. It is shown
 * once, while the server says the gift was never claimed, and the claim itself is
 * stored (and can only happen once) on the API.
 */
export function WelcomeGiftModal({ onClaimed }: { onClaimed?: () => void }) {
  const toast = useToast();
  const [state, setState] = useState<WelcomeState | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [celebrate, setCelebrate] = useState(false);

  useEffect(() => {
    let alive = true;
    api<WelcomeState>('/rewards/welcome-gift')
      .then((response) => {
        if (!alive) return;
        setState(response);
        if (!response.claimed) setOpen(true);
      })
      .catch(() => {
        // A missing popup must never block the home screen.
      });
    return () => {
      alive = false;
    };
  }, []);

  const claim = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api('/rewards/welcome-gift/claim', { method: 'POST' });
      setCelebrate(true);
      onClaimed?.();
      window.setTimeout(() => {
        setOpen(false);
        setCelebrate(false);
        setState((current) => (current ? { ...current, claimed: true } : current));
      }, 1800);
    } catch (error) {
      const code = (error as { code?: string }).code;
      toast.push(
        code === 'welcome_gift_claimed' ? 'استلمت هدية الترحيب مسبقاً' : (error as Error).message,
        'error'
      );
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  if (!open || !state) return null;
  const gift = state.gift;

  return (
    <div className={`wgm ${celebrate ? 'is-claiming' : ''}`} role="dialog" aria-modal="true">
      <div className="wgm-backdrop" onClick={() => setOpen(false)} />
      <div className="wgm-card">
        <button type="button" className="wgm-close" onClick={() => setOpen(false)} aria-label="إغلاق">
          <Icon name="x" size={16} />
        </button>

        <div className="wgm-gift" aria-hidden="true">
          <span className="wgm-gift-box">
            <i className="wgm-gift-lid" />
            <i className="wgm-gift-ribbon" />
            <i className="wgm-gift-bow" />
          </span>
          <span className="wgm-spark wgm-spark-1" />
          <span className="wgm-spark wgm-spark-2" />
          <span className="wgm-spark wgm-spark-3" />
          <span className="wgm-spark wgm-spark-4" />
        </div>

        <h2 className="wgm-title">{gift.title}</h2>
        <p className="wgm-sub">{gift.subtitle}</p>

        <ul className="wgm-lines">
          {(gift.lines ?? []).map((line) => (
            <li key={line}>
              <Icon name="sparkle" size={12} /> {line}
            </li>
          ))}
        </ul>

        <div className="wgm-items">
          {gift.items.map((item) => (
            <div key={item.key} className={`wgm-item wgm-item-${item.kind}`}>
              <span className="wgm-item-art">
                <Icon name={ITEM_ICON[item.card ?? 'frame'] ?? 'gift'} size={20} />
              </span>
              <b>{item.label}</b>
              <em>x{item.quantity}</em>
            </div>
          ))}
        </div>

        <button type="button" className="wgm-cta" onClick={() => void claim()} disabled={busy}>
          {celebrate ? 'وصلت الهدية ✓' : busy ? '...' : 'استمتع بالهدية'}
        </button>
      </div>
    </div>
  );
}
