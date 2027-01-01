import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { moneyEntryPath } from '../../lib/moneyEntry';
import { formatCoins, formatCoinsCompact, Sheet, useToast } from '../../lib/ui';
import { CurrencyIcon } from '../CurrencyIcon';
import { LudoDice3D } from './LudoDice3D';
import { LudoDiamondSheet } from './LudoDiamondSheet';
import type { LudoCosmetic } from '../../lib/ludoTypes';

interface Props {
  open: boolean;
  onClose: () => void;
  cosmetics: LudoCosmetic[];
  diamonds: number;
  gold: number;
  onChanged: () => void;
}

const GROUPS: { kind: LudoCosmetic['kind']; label: string; hint: string }[] = [
  { kind: 'board', label: 'أغلفة لوحات اللعب', hint: 'إطار اللوحة: مخمل، ذهب، رخام وأونكس حصري' },
  { kind: 'table', label: 'خلفيات الطاولات', hint: 'خلفية الطاولة كاملة خلف اللوحة أثناء المباراة' },
  { kind: 'piece', label: 'أشكال القطع', hint: 'قطع ثلاثية الأبعاد: كريستال، ذهب، لهب وملكية' },
  { kind: 'dice', label: 'أشكال النرد', hint: 'نرد ثلاثي الأبعاد يدور ويتدحرج عند كل رمية' },
  { kind: 'roll', label: 'تأثيرات رمي النرد', hint: 'شرر وعاصفة لهب ومجرة حول النرد عند الرمي' },
  { kind: 'entry', label: 'تأثيرات دخول القطع', hint: 'وميض يظهر لحظة خروج القطعة من قاعدتها' },
  { kind: 'effect', label: 'تأثيرات الفوز والمظاهر الملكية', hint: 'انفجار ذهبي وألعاب نارية وتاج ملكي عند الفوز' },
];

/** Preview of a cosmetic: real artwork when it has one, a piece sprite, or its colour swatch. */
function CosmeticPreview({ item }: { item: LudoCosmetic }) {
  // A die is shown as the real 3D die, so its stone, gold pips and moving light are what you buy.
  if (item.kind === 'dice') {
    return (
      <span className="ludo-shop-dice">
        <LudoDice3D mini value={5} art={item.art} size={46} />
      </span>
    );
  }
  if (item.art.image) {
    return (
      <span className={`ludo-shop-art kind-${item.kind}`}>
        <img src={item.art.image} alt={item.name} loading="lazy" />
      </span>
    );
  }
  if (item.art.sprite) {
    return (
      <span className="ludo-shop-art piece">
        <img src={item.art.sprite.replace('{color}', 'green')} alt={item.name} loading="lazy" />
      </span>
    );
  }
  return (
    <span
      className={`ludo-shop-swatch kind-${item.kind} style-${item.art.style ?? 'classic'}`}
      style={{
        background: `radial-gradient(circle at 35% 28%, ${item.art.light ?? '#fff'}, ${item.art.dark ?? '#54849c'})`,
        boxShadow: `0 0 16px ${item.art.glow ?? '#88badd'}66`,
      }}
    />
  );
}

/** In-game cosmetic store: bought with gold or diamonds, equipped per kind. */
export function LudoShop({ open, onClose, cosmetics, diamonds, gold, onChanged }: Props) {
  const toast = useToast();
  const navigate = useNavigate();
  const { me } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [topUp, setTopUp] = useState(false);

  const act = async (item: LudoCosmetic) => {
    if (busy) return;
    const balance = item.currency === 'gold' ? gold : diamonds;
    if (!item.owned && item.price > balance) {
      toast.push(
        item.currency === 'gold' ? 'رصيد الذهب لا يكفي لهذا العنصر' : 'رصيد الماس لا يكفي — اشحن محفظتك أولاً',
        'error'
      );
      return;
    }
    setBusy(item.id);
    try {
      if (!item.owned) {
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
    <Sheet open={open} onClose={onClose} title="متجر اللودو — المظاهر والمؤثرات">
      <div className="ludo-shop" dir="rtl">
        <div className="ludo-shop-wallet">
          <span>
            <CurrencyIcon code="GOLD" size={18} /> {formatCoinsCompact(gold)}
          </span>
          <span>
            <CurrencyIcon code="DIAMOND" size={18} /> {formatCoinsCompact(diamonds)}
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTopUp(true)}>
            شحن الماس
          </button>
        </div>
        <p className="tiny muted">
          العناصر تجميلية فقط — لا تمنح أي أفضلية في اللعب. تُخصم قيمتها من رصيد العملة المكتوبة على العنصر،
          والملكية تُحفظ في حسابك وتظهر لكل خصومك على الطاولة.
        </p>

        {GROUPS.map((group) => {
          const items = cosmetics.filter((item) => item.kind === group.kind);
          if (!items.length) return null;
          return (
            <div key={group.kind} className="ludo-shop-group">
              <h4>{group.label}</h4>
              <p className="tiny muted ludo-shop-hint">{group.hint}</p>
              <div className="ludo-shop-grid">
                {items.map((item) => (
                  <article key={item.id} className={`ludo-shop-card ${item.equipped ? 'on' : ''}`}>
                    <CosmeticPreview item={item} />
                    <b>{item.name}</b>
                    <span className="ludo-shop-price">
                      {item.owned ? (
                        item.equipped ? 'مجهّز' : 'مملوك'
                      ) : item.price > 0 ? (
                        <>
                          <CurrencyIcon code={item.currency === 'gold' ? 'GOLD' : 'DIAMOND'} size={13} />{' '}
                          {formatCoins(item.price)}
                        </>
                      ) : (
                        'مجاني'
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
          );
        })}
      </div>
      <LudoDiamondSheet open={topUp} onClose={() => setTopUp(false)} />
    </Sheet>
  );
}
