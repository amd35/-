import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';
import { formatCoins } from '../../lib/ui';
import { betChips, newRequestId, type BetGameSetting, type BetRound } from './types';

interface SpinResult extends BetRound {
  gold: number;
}

/** «مكينة الحظ» — three real reels; the server draws and settles every spin. */
export function JackpotGame({
  settings,
  gold,
  onBack,
  onChanged,
}: {
  settings: BetGameSetting;
  gold: number;
  onBack: () => void;
  onChanged: () => Promise<void> | void;
}) {
  const symbols = (settings.odds ?? []).filter((symbol) => symbol.weight > 0);
  const chips = betChips(settings.minBet, settings.maxBet);
  const [bet, setBet] = useState(chips[0] ?? settings.minBet);
  const [reels, setReels] = useState<string[]>(symbols.slice(0, 3).map((symbol) => symbol.emoji));
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<SpinResult | null>(null);
  const [error, setError] = useState('');
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current) window.clearInterval(timer.current);
    },
    []
  );

  const spin = async () => {
    if (spinning || !symbols.length) return;
    setSpinning(true);
    setError('');
    setResult(null);
    timer.current = window.setInterval(() => {
      setReels([
        symbols[Math.floor(Math.random() * symbols.length)].emoji,
        symbols[Math.floor(Math.random() * symbols.length)].emoji,
        symbols[Math.floor(Math.random() * symbols.length)].emoji,
      ]);
    }, 70);

    try {
      const response = await api<SpinResult>('/bet-games/jackpot/spin', {
        method: 'POST',
        body: { bet, requestId: newRequestId() },
      });
      await new Promise((resolve) => window.setTimeout(resolve, 1400));
      const emojis = (response.result.emojis as string[]) ?? [];
      if (emojis.length === 3) setReels(emojis);
      setResult(response);
      await onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      if (timer.current) window.clearInterval(timer.current);
      timer.current = null;
      setSpinning(false);
    }
  };

  return createPortal(
    <div className="bg-screen" dir="rtl">
      <div className="bg-head">
        <button type="button" className="bg-round-btn" onClick={onBack} aria-label="رجوع">
          ‹
        </button>
        <span className="bg-head-title">مكينة الحظ</span>
        <span className="bg-gold-chip">
          🪙 <b>{formatCoins(result?.gold ?? gold)}</b>
        </span>
      </div>

      <div className="bg-reels">
        {reels.map((emoji, index) => (
          <div key={index} className={`bg-reel ${spinning ? 'is-spinning' : ''}`}>
            {emoji}
          </div>
        ))}
      </div>

      {result ? (
        <div className={`bg-result ${result.multiplier > 0 ? 'win' : 'lose'}`}>
          {result.multiplier > 0
            ? `ربحت ${formatCoins(result.payout)} ذهب · ×${result.multiplier}`
            : 'لا تطابق — حاول مرة أخرى'}
        </div>
      ) : (
        <div className="bg-note">
          {spinning ? 'البكرات تدور… النتيجة تُحسب على السيرفر' : 'اختر قيمة المشاركة ثم أدر البكرات'}
        </div>
      )}

      {error ? <div className="bg-error">{error}</div> : null}

      <div className="bg-bets">
        {chips.map((value) => (
          <button
            key={value}
            type="button"
            className={`bg-bet ${bet === value ? 'is-active' : ''}`}
            onClick={() => setBet(value)}
            disabled={spinning}
          >
            {formatCoins(value)}
          </button>
        ))}
        <input
          className="bg-bet-input"
          type="number"
          min={settings.minBet}
          max={settings.maxBet}
          value={bet}
          disabled={spinning}
          onChange={(event) => setBet(Number(event.target.value))}
          aria-label="قيمة المشاركة"
        />
      </div>

      <button
        type="button"
        className="bg-action"
        onClick={() => void spin()}
        disabled={spinning || !settings.enabled || bet < settings.minBet || bet > settings.maxBet}
      >
        {spinning ? 'تدور…' : `أدر البكرات · ${formatCoins(bet)} 🪙`}
      </button>

      <div className="bg-sheet-head" style={{ marginTop: 8 }}>
        <b>الاحتمالات والجوائز</b>
      </div>
      <div className="bg-odds">
        {symbols.map((symbol) => (
          <div key={symbol.id} className="bg-odd">
            <span>{symbol.emoji} ×3</span>
            <b>×{symbol.triple}</b>
            <span className="tiny muted">{symbol.tripleChance}%</span>
          </div>
        ))}
      </div>
      <p className="bg-note">
        كل رمز له وزنه في السحب الآمن على السيرفر؛ الجائزة تُضاف إلى رصيد الذهب فوراً، والمشاركة تُخصم مرة واحدة لكل
        دورة.
      </p>
    </div>,
    document.body
  );
}
