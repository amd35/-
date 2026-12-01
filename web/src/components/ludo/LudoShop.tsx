import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { formatCoins, formatCoinsCompact, Sheet, useToast } from '../../lib/ui';
import { CurrencyIcon } from '../CurrencyIcon';
import type { LudoCosmetic } from '../../lib/ludoTypes';

interface Props {
  open: boolean;
  onClose: () => void;
  cosmetics: LudoCosmetic[];
  diamonds: number;
  onChanged: () => void;
}

const KIND_LABEL: Record<LudoCosmetic['kind'], string> = {
  dice: 'النرد',
  piece: 'الأحجار',
};

/** In-game cosmetic store: bought with diamonds, equipped per kind. */
export function LudoShop({ open, onClose, cosmetics, diamonds, onChanged }: Props) {
  const toast = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);

  const act = async (item: LudoCosmetic) => {
    if (busy) return;
    setBusy(item.id);
    try {
      if (!item.owned) {
        if (item.price > diamonds) {
          toast.push('رصيد الماس لا يكفي — اشحن محفظتك أولاً', 'error');
          return;
        }
        await api(`/ludo/shop/${item.id}/buy`, { method: 'POST' });
        toast.push(`تم شراء «${item.name}»`, 'success');
      } else {
        await api(`/ludo/shop/${item.id}/equip`, { method: 'POST' });
        toast.push(`تم تجهيز «${item.name}»`, 'success');
      }
      onChanged();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="متجر TON LUDO GOLD">
      <div className="ludo-shop" dir="rtl">
        <div className="ludo-shop-wallet">
          <span>
            <CurrencyIcon code="DIAMOND" size={18} /> {formatCoinsCompact(diamonds)} ماس
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/wallet')}>
            شحن المحفظة
          </button>
        </div>
        <p className="tiny muted">
          العناصر تجميلية فقط — لا تمنح أي أفضلية في اللعب. تُخصم قيمتها من رصيد الماس بعد تأكيد الشراء،
          والشحن يتم من خلال متجر التطبيق ونظام الدفع الحالي.
        </p>

        {(['dice', 'piece'] as const).map((kind) => (
          <div key={kind} className="ludo-shop-group">
            <h4>{KIND_LABEL[kind]}</h4>
            <div className="ludo-shop-grid">
              {cosmetics
                .filter((item) => item.kind === kind)
                .map((item) => (
                  <article key={item.id} className={`ludo-shop-card ${item.equipped ? 'on' : ''}`}>
                    <span
                      className="ludo-shop-swatch"
                      style={{
                        background: `radial-gradient(circle at 35% 30%, ${item.art.light ?? '#fff'}, ${item.art.dark ?? '#c9a227'})`,
                        boxShadow: `0 0 16px ${item.art.glow ?? '#ffd166'}66`,
                      }}
                    />
                    <b>{item.name}</b>
                    <span className="ludo-shop-price">
                      {item.owned ? (
                        item.equipped ? 'مجهّز' : 'مملوك'
                      ) : (
                        <>
                          <CurrencyIcon code="DIAMOND" size={13} /> {formatCoins(item.price)}
                        </>
                      )}
                    </span>
                    <button
                      type="button"
                      className={`btn btn-sm ${item.equipped ? 'btn-ghost' : 'btn-gold'}`}
                      disabled={busy === item.id || item.equipped}
                      onClick={() => void act(item)}
                    >
                      {item.equipped ? 'قيد الاستخدام' : item.owned ? 'تجهيز' : 'شراء'}
                    </button>
                  </article>
                ))}
            </div>
          </div>
        ))}
      </div>
    </Sheet>
  );
}
