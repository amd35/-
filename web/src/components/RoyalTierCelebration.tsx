/**
 * «مبروك رويال n» — the celebration of a ROYAL tier.
 *
 * The server emits `royal:tier` the moment a confirmed recharge opens a tier
 * (`server/src/royalPoints.ts`, called from `confirmOrder`), and only once per
 * tier. The card shows the member's own crown artwork, the rank it just opened
 * and the real reward that was credited to the wallet.
 */
import { useEffect, useRef, useState } from 'react';
import { useRealtime } from '../lib/realtime';
import { formatCoins } from '../lib/ui';
import { loadRoyalTiers, type RoyalTierUnlock } from '../lib/royalTiers';

export function RoyalTierCelebration() {
  const { on } = useRealtime();
  const [unlock, setUnlock] = useState<RoyalTierUnlock | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    const off = on('royal:tier', (data) => {
      const tier = Number(data?.tier);
      if (!Number.isFinite(tier) || tier < 1) return;
      setUnlock({
        tier,
        nameAr: typeof data?.nameAr === 'string' ? data.nameAr : `رويال ${tier}`,
        crownUrl: typeof data?.crownUrl === 'string' ? data.crownUrl : `/royal/royal-${tier}.webp`,
        rewardDiamonds: Number(data?.rewardDiamonds ?? 0),
      });
      // The badge, the crown and the profile card read the new tier right away.
      void loadRoyalTiers(true).catch(() => undefined);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setUnlock(null), 7000);
    });
    return () => {
      off();
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [on]);

  if (!unlock) return null;

  return (
    <div
      className="levelup-overlay royal-unlock"
      role="dialog"
      aria-live="polite"
      onClick={() => setUnlock(null)}
    >
      <div className="levelup-rays" aria-hidden="true" />
      <div className="levelup-card">
        <span className="levelup-kicker">مبروك</span>
        <span className="royal-unlock-crown">
          {/* The worn crown is `crown-N.webp` — the member's artwork with the card's
              background removed, so the celebration shows the crown alone. */}
          <img
            src={`/royal/crown-${unlock.tier}.webp`}
            alt=""
            onError={(event) => {
              const image = event.currentTarget;
              if (image.dataset.fallback) return;
              image.dataset.fallback = '1';
              image.src = unlock.crownUrl;
            }}
          />
        </span>
        <h2 className="levelup-title">{unlock.nameAr}</h2>
        <p className="levelup-sub">
          {unlock.rewardDiamonds > 0
            ? `أُضيفت إلى حسابك مكافأة ${formatCoins(unlock.rewardDiamonds)} ماسة`
            : 'وصلت إلى رتبة رويال جديدة'}
        </p>
        <button type="button" className="btn btn-gold btn-sm" onClick={() => setUnlock(null)}>
          متابعة
        </button>
      </div>
    </div>
  );
}
