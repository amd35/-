import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';
import { formatCoins } from '../../lib/ui';
import {
  betChips,
  newRequestId,
  rocketMultiplierAt,
  type BetGameSetting,
  type BetRound,
  type RocketRound,
} from './types';

type Status = 'idle' | 'flying' | 'cashed' | 'crashed';

interface CashoutResult extends RocketRound {
  crashed: boolean;
  gold: number;
}

/**
 * «الصاروخ» — the multiplier climbs in real time, the explosion is drawn and kept
 * on the server. The screen only displays the server's round; the cashout is
 * validated there against server time, so the client can never extend a flight.
 */
export function RocketGame({
  settings,
  gold,
  openRound,
  growth,
  maxMultiplier,
  recent,
  onBack,
  onChanged,
}: {
  settings: BetGameSetting;
  gold: number;
  openRound: RocketRound | null;
  growth: number;
  maxMultiplier: number;
  recent: BetRound[];
  onBack: () => void;
  onChanged: () => Promise<void> | void;
}) {
  const chips = betChips(settings.minBet, settings.maxBet);
  const [bet, setBet] = useState(chips[0] ?? settings.minBet);
  const [round, setRound] = useState<RocketRound | null>(openRound?.status === 'playing' ? openRound : null);
  const [status, setStatus] = useState<Status>(openRound?.status === 'playing' ? 'flying' : 'idle');
  const [live, setLive] = useState(openRound?.liveMultiplier ?? 1);
  const [crash, setCrash] = useState<number | null>(null);
  const [payout, setPayout] = useState(0);
  const [balance, setBalance] = useState(gold);
  const [error, setError] = useState('');
  const offset = useRef(0);

  useEffect(() => {
    if (openRound?.status === 'playing') {
      offset.current = Date.parse(openRound.serverNow) - Date.now();
    }
  }, [openRound]);

  useEffect(() => {
    if (status !== 'flying' || !round) return undefined;
    let frame = 0;
    const tick = () => {
      const elapsed = (Date.now() + offset.current - Date.parse(round.startedAt)) / 1000;
      setLive(rocketMultiplierAt(elapsed, growth, maxMultiplier));
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [status, round, growth, maxMultiplier]);

  useEffect(() => {
    if (status !== 'flying' || !round) return undefined;
    const id = window.setInterval(async () => {
      try {
        const state = await api<RocketRound>(`/bet-games/rocket/${round.id}`, { fresh: true });
        if (state.status !== 'playing') {
          setRound(state);
          setLive(state.liveMultiplier);
          setCrash(state.crash ?? state.liveMultiplier);
          setStatus('crashed');
          await onChanged();
        }
      } catch {
        /* keep flying; the next poll or the cashout settles it */
      }
    }, 900);
    return () => window.clearInterval(id);
  }, [status, round?.id]);

  const start = async () => {
    setError('');
    setCrash(null);
    setPayout(0);
    try {
      const state = await api<RocketRound & { gold: number }>('/bet-games/rocket/start', {
        method: 'POST',
        body: { bet, requestId: newRequestId() },
      });
      offset.current = Date.parse(state.serverNow) - Date.now();
      setRound(state);
      setBalance(state.gold);
      setLive(1);
      setStatus('flying');
      await onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const cashout = async () => {
    if (status !== 'flying' || !round) return;
    try {
      const result = await api<CashoutResult>(`/bet-games/rocket/${round.id}/cashout`, { method: 'POST' });
      setRound(result);
      setBalance(result.gold);
      setLive(result.liveMultiplier);
      if (result.crashed) {
        setCrash(result.crash ?? result.liveMultiplier);
        setStatus('crashed');
      } else {
        setPayout(result.payout);
        setStatus('cashed');
      }
      await onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const rocketHistory = recent.filter((item) => item.game === 'rocket').slice(0, 12);
  const climb = Math.min(84, Math.max(3, ((Math.max(1, live) - 1) / (Math.max(2, maxMultiplier) - 1)) * 84));

  return createPortal(
    <div className="bg-screen" dir="rtl">
      <div className="bg-head">
        <button type="button" className="bg-round-btn" onClick={onBack} aria-label="رجوع">
          ‹
        </button>
        <span className="bg-head-title">الصاروخ</span>
        <span className="bg-gold-chip">
          🪙 <b>{formatCoins(balance)}</b>
        </span>
      </div>

      <div className="bg-rocket-stage">
        <div
          className="bg-rocket-trail"
          style={{ bottom: 0, height: `${climb}%`, opacity: status === 'crashed' ? 0 : 1 }}
        />
        <div className="bg-rocket-body" style={{ bottom: `${climb}%` }}>
          {status === 'crashed' ? '💥' : '🚀'}
        </div>
        <div className={`bg-rocket-mult ${status === 'crashed' ? 'is-crashed' : ''}`}>
          {status === 'crashed' ? `${(crash ?? live).toFixed(2)}x` : `${live.toFixed(2)}x`}
        </div>
      </div>

      {status === 'crashed' ? (
        <div className="bg-result lose">انفجر الصاروخ عند ×{(crash ?? live).toFixed(2)} — خرجت متأخراً</div>
      ) : status === 'cashed' ? (
        <div className="bg-result win">سحبت عند ×{live.toFixed(2)} · ربحت {formatCoins(payout)} ذهب</div>
      ) : (
        <div className="bg-note">
          {status === 'flying' ? 'المعامل يرتفع… اسحب قبل الانفجار' : 'اختر المشاركة ثم أطلق الصاروخ'}
        </div>
      )}

      {error ? <div className="bg-error">{error}</div> : null}

      {status === 'flying' ? (
        <button type="button" className="bg-action is-cash" onClick={() => void cashout()}>
          اسحب الآن · {formatCoins(Math.floor(bet * Math.max(1, live)))} 🪙
        </button>
      ) : (
        <>
          <div className="bg-bets">
            {chips.map((value) => (
              <button
                key={value}
                type="button"
                className={`bg-bet ${bet === value ? 'is-active' : ''}`}
                onClick={() => setBet(value)}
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
              onChange={(event) => setBet(Number(event.target.value))}
              aria-label="قيمة المشاركة"
            />
          </div>
          <button
            type="button"
            className="bg-action"
            onClick={() => void start()}
            disabled={!settings.enabled || bet < settings.minBet || bet > settings.maxBet}
          >
            أطلق الصاروخ · {formatCoins(bet)} 🪙
          </button>
        </>
      )}

      <div className="bg-sheet-head" style={{ marginTop: 6 }}>
        <b>جولاتك السابقة</b>
      </div>
      <div className="bg-history-chips">
        {rocketHistory.length ? (
          rocketHistory.map((item) => (
            <span key={item.id} className={`bg-history-chip ${item.payout > item.bet ? 'won' : 'lost'}`}>
              {item.status === 'lost'
                ? `💥 ${Number(item.result.crash ?? item.multiplier).toFixed(2)}x`
                : `×${item.multiplier.toFixed(2)}`}
            </span>
          ))
        ) : (
          <span className="bg-note">لا جولات بعد</span>
        )}
      </div>

      <p className="bg-note">
        نقطة الانفجار تُسحب على السيرفر قبل الإقلاع ولا تُرسل للتطبيق، والسحب يُحسب بوقت السيرفر — لا يمكن للعميل
        تمديد الجولة أو تغيير النتيجة.
      </p>
    </div>,
    document.body
  );
}
