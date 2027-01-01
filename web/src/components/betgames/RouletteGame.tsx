import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';
import { formatCoins } from '../../lib/ui';
import { betChips, newRequestId, type BetGameSetting, type BetRound } from './types';

interface SpinResult extends BetRound {
  gold: number;
}

const SEG = 360 / 37;
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

function colorOf(n: number): 'red' | 'black' | 'green' {
  if (n === 0) return 'green';
  return RED.has(n) ? 'red' : 'black';
}

const BET_TYPES: { key: string; label: string }[] = [
  { key: 'red', label: 'أحمر' },
  { key: 'black', label: 'أسود' },
  { key: 'green', label: 'الصفر 0' },
  { key: 'even', label: 'زوجي' },
  { key: 'odd', label: 'فردي' },
  { key: 'low', label: '1 – 18' },
  { key: 'high', label: '19 – 36' },
  { key: 'dozen1', label: '1 – 12' },
  { key: 'dozen2', label: '13 – 24' },
  { key: 'dozen3', label: '25 – 36' },
  { key: 'number', label: 'رقم محدد' },
];

function Wheel({ rotation }: { rotation: number }) {
  const segments = useMemo(
    () =>
      Array.from({ length: 37 }, (_, i) => {
        const a0 = ((i * SEG - SEG / 2 - 90) * Math.PI) / 180;
        const a1 = ((i * SEG + SEG / 2 - 90) * Math.PI) / 180;
        const cx = 110;
        const cy = 110;
        const r = 100;
        const x0 = cx + r * Math.cos(a0);
        const y0 = cy + r * Math.sin(a0);
        const x1 = cx + r * Math.cos(a1);
        const y1 = cy + r * Math.sin(a1);
        const mid = ((i * SEG - 90) * Math.PI) / 180;
        return {
          number: i,
          path: `M ${cx} ${cy} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`,
          tx: cx + r * 0.8 * Math.cos(mid),
          ty: cy + r * 0.8 * Math.sin(mid),
          color: colorOf(i),
        };
      }),
    []
  );

  return (
    <svg className="bg-wheel" viewBox="0 0 220 220" style={{ transform: `rotate(${rotation}deg)` }}>
      <circle cx="110" cy="110" r="106" fill="#0d202e" stroke="#8abbd3" strokeWidth="3" />
      {segments.map((segment) => (
        <g key={segment.number}>
          <path
            d={segment.path}
            fill={segment.color === 'red' ? '#a82839' : segment.color === 'black' ? '#0d181f' : '#214e68'}
            stroke="rgba(138, 187, 211, 0.35)"
            strokeWidth="0.5"
          />
          <text
            x={segment.tx}
            y={segment.ty}
            fill="#e5f0f7"
            fontSize="7"
            fontWeight="700"
            textAnchor="middle"
            dominantBaseline="middle"
          >
            {segment.number}
          </text>
        </g>
      ))}
      <circle cx="110" cy="110" r="24" fill="url(#bg-hub)" stroke="#8abbd3" strokeWidth="2" />
      <defs>
        <radialGradient id="bg-hub" cx="35%" cy="30%">
          <stop offset="0%" stopColor="#d4e6ef" />
          <stop offset="100%" stopColor="#336a92" />
        </radialGradient>
      </defs>
    </svg>
  );
}

/** «روليت الحظ» — the wheel spins on the client, the number comes from the server. */
export function RouletteGame({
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
  const chips = betChips(settings.minBet, settings.maxBet);
  const [bet, setBet] = useState(chips[0] ?? settings.minBet);
  const [betType, setBetType] = useState('red');
  const [picked, setPicked] = useState(7);
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<SpinResult | null>(null);
  const [error, setError] = useState('');
  const turns = useRef(0);

  const spin = async () => {
    if (spinning) return;
    setSpinning(true);
    setError('');
    setResult(null);
    try {
      const response = await api<SpinResult>('/bet-games/roulette/spin', {
        method: 'POST',
        body: {
          bet,
          betType,
          number: betType === 'number' ? picked : undefined,
          requestId: newRequestId(),
        },
      });
      const number = Number(response.result.number ?? 0);
      turns.current += 1;
      setRotation(turns.current * 360 * 6 - number * SEG);
      await new Promise((resolve) => window.setTimeout(resolve, 4300));
      setResult(response);
      await onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSpinning(false);
    }
  };

  const spinNumber = result ? Number(result.result.number ?? 0) : null;
  const spinColor = result ? (result.result.color as string) : null;

  return createPortal(
    <div className="bg-screen" dir="rtl">
      <div className="bg-head">
        <button type="button" className="bg-round-btn" onClick={onBack} aria-label="رجوع">
          ‹
        </button>
        <span className="bg-head-title">روليت الحظ</span>
        <span className="bg-gold-chip">
          🪙 <b>{formatCoins(result?.gold ?? gold)}</b>
        </span>
      </div>

      <div className="bg-wheel-wrap">
        <div className="bg-wheel-pointer" />
        <Wheel rotation={rotation} />
      </div>

      {result ? (
        <div className="bg-result" style={{ display: 'grid', gap: 8 }}>
          <div className="bg-spin-result">
            <span className={`bg-spin-number ${spinColor}`}>{spinNumber}</span>
            <span>
              {spinColor === 'red' ? 'أحمر' : spinColor === 'black' ? 'أسود' : 'أخضر'} ·{' '}
              {result.multiplier > 0 ? `ربحت ${formatCoins(result.payout)} ذهب` : 'لا فوز'}
            </span>
          </div>
          {result.multiplier > 0 ? <span style={{ color: '#bbdbed' }}>×{result.multiplier}</span> : null}
        </div>
      ) : (
        <div className="bg-note">
          {spinning ? 'العجلة تدور… الرقم يُسحب على السيرفر' : 'اختر نوع الرهان والمشاركة ثم أدر العجلة'}
        </div>
      )}

      {error ? <div className="bg-error">{error}</div> : null}

      <div className="bg-bets">
        {BET_TYPES.map((type) => (
          <button
            key={type.key}
            type="button"
            className={`bg-bet ${betType === type.key ? 'is-active' : ''}`}
            onClick={() => setBetType(type.key)}
            disabled={spinning}
          >
            {type.label}
          </button>
        ))}
      </div>

      {betType === 'number' ? (
        <div className="bg-number-grid">
          {Array.from({ length: 37 }, (_, n) => (
            <button
              key={n}
              type="button"
              className={`bg-number ${colorOf(n)} ${picked === n ? 'is-active' : ''}`}
              onClick={() => setPicked(n)}
              disabled={spinning}
            >
              {n}
            </button>
          ))}
        </div>
      ) : null}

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
        {spinning ? 'تدور…' : `أدر العجلة · ${formatCoins(bet)} 🪙`}
      </button>

      <p className="bg-note">
        الرهان على رقم واحد يدفع ×{settings.config.payouts?.number ?? 36} · الأحمر/الأسود/الزوجي/الفردي ×
        {settings.config.payouts?.red ?? 2} · الثلاثة عشرات ×{settings.config.payouts?.dozen ?? 3} · العجلة أوروبية
        (37 خانة).
      </p>
    </div>,
    document.body
  );
}
