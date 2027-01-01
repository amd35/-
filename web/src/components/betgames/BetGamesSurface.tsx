import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { Spinner, formatCoins } from '../../lib/ui';
import { JackpotGame } from './JackpotGame';
import { RouletteGame } from './RouletteGame';
import { RocketGame } from './RocketGame';
import type { BetGameKey, BetSnapshot } from './types';

/**
 * «ألعاب الرهان» — the gold betting stage itself, without any page chrome, so it
 * can open inside a room or on its own route. The room owns the exit button.
 */

/* ------------------------------- artwork ------------------------------- */

function SlotArt() {
  return (
    <svg viewBox="0 0 200 132" aria-hidden="true">
      <defs>
        <linearGradient id="bgSlotGold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#bcd7eb" />
          <stop offset="55%" stopColor="#5797c4" />
          <stop offset="100%" stopColor="#244e6c" />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="120" rx="66" ry="8" fill="rgba(104, 166, 211, 0.18)" />
      <rect x="34" y="16" width="118" height="98" rx="16" fill="url(#bgSlotGold)" stroke="#1f4560" strokeWidth="2" />
      <rect x="44" y="32" width="98" height="52" rx="9" fill="#0d1c26" stroke="#1f4560" />
      {[0, 1, 2].map((index) => (
        <g key={index}>
          <rect x={50 + index * 30} y="37" width="26" height="42" rx="6" fill="#e6f0f8" />
          <text
            x={63 + index * 30}
            y="66"
            textAnchor="middle"
            fontSize="24"
            fontWeight="900"
            fill="#b0293b"
            fontFamily="Arial, sans-serif"
          >
            7
          </text>
        </g>
      ))}
      <rect x="44" y="90" width="98" height="14" rx="7" fill="#1f4560" opacity="0.55" />
      <rect x="150" y="42" width="7" height="34" rx="3.5" fill="#d8dce4" />
      <circle cx="153" cy="38" r="9" fill="url(#bgSlotGold)" stroke="#1f4560" strokeWidth="1.5" />
      <text x="100" y="14" textAnchor="middle" fontSize="13" fill="#bcd7eb">
        👑
      </text>
    </svg>
  );
}

function WheelArt() {
  const segments = 12;
  return (
    <svg viewBox="0 0 200 132" aria-hidden="true">
      <ellipse cx="100" cy="122" rx="62" ry="7" fill="rgba(104, 166, 211, 0.16)" />
      <circle cx="100" cy="68" r="52" fill="#0f222f" stroke="#8abbd3" strokeWidth="4" />
      {Array.from({ length: segments }, (_, index) => {
        const a0 = ((index * 360) / segments - 90) * (Math.PI / 180);
        const a1 = (((index + 1) * 360) / segments - 90) * (Math.PI / 180);
        const r = 46;
        return (
          <path
            key={index}
            d={`M 100 68 L ${100 + r * Math.cos(a0)} ${68 + r * Math.sin(a0)} A ${r} ${r} 0 0 1 ${
              100 + r * Math.cos(a1)
            } ${68 + r * Math.sin(a1)} Z`}
            fill={index % 2 === 0 ? '#a82839' : '#0f1a21'}
            stroke="rgba(138, 187, 211, 0.5)"
            strokeWidth="0.8"
          />
        );
      })}
      <circle cx="100" cy="68" r="15" fill="#bcd7eb" stroke="#336a92" strokeWidth="2" />
      <circle cx="100" cy="22" r="4" fill="#fff" />
    </svg>
  );
}

function RocketArt() {
  return (
    <svg viewBox="0 0 200 132" aria-hidden="true">
      <defs>
        <linearGradient id="bgRocketFlame" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8abbd3" />
          <stop offset="100%" stopColor="#cf3046" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M24 108 L60 96 L92 74 L126 52 L170 24" stroke="#62b5e6" strokeWidth="2.5" fill="none" />
      {[60, 92, 126, 170].map((x, index) => (
        <circle key={x} cx={x} cy={[96, 74, 52, 24][index]} r="3" fill="#62b5e6" />
      ))}
      <g transform="rotate(38 118 62)">
        <path d="M118 26 C132 40 134 62 126 82 L110 82 C102 62 104 40 118 26 Z" fill="#f4f8ff" stroke="#c9d3e8" />
        <circle cx="118" cy="52" r="7" fill="#3b82f6" stroke="#93c5fd" strokeWidth="2" />
        <path d="M110 82 L118 100 L126 82 Z" fill="url(#bgRocketFlame)" />
        <path d="M104 70 L96 84 L110 78 Z" fill="#a82839" />
        <path d="M132 70 L140 84 L126 78 Z" fill="#a82839" />
      </g>
      <rect x="118" y="14" width="66" height="24" rx="12" fill="rgba(44, 116, 157, 0.25)" stroke="#4f92b8" />
      <text x="151" y="31" textAnchor="middle" fontSize="13" fontWeight="800" fill="#82b5d3">
        x12.45
      </text>
    </svg>
  );
}

export function BetGamesSurface({ onExit }: { onExit: () => void }) {
  const navigate = useNavigate();
  const { dir } = useI18n();
  const { me } = useAuth();
  const [data, setData] = useState<BetSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<BetGameKey | null>(null);
  const [sheet, setSheet] = useState<'history' | 'rules' | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<BetSnapshot>('/bet-games', { fresh: true }));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const game = (key: BetGameKey) => data?.games.find((item) => item.key === key) ?? null;
  const diamonds = Number((me as { wallet?: { balance?: number } } | null)?.wallet?.balance ?? 0);

  const cards: { key: BetGameKey; name: string; sub: string; art: JSX.Element }[] = [
    { key: 'jackpot', name: 'مكينة الحظ', sub: 'أدر البكرات واربح الجوائز الكبرى', art: <SlotArt /> },
    { key: 'roulette', name: 'روليت الحظ', sub: 'راهن على الرقم أو اللون', art: <WheelArt /> },
    { key: 'rocket', name: 'الصاروخ', sub: 'راهن قبل الانفجار وحقّق أرباحاً كبيرة', art: <RocketArt /> },
  ];

  const jackpot = game('jackpot');
  const roulette = game('roulette');
  const rocket = game('rocket');

  return (
    <>
        <div className="page" dir={dir}>
          <div className="bg-page">
            <div className="bg-top">
              <button type="button" className="bg-round-btn" onClick={() => onExit()} aria-label="رجوع">
                ‹
              </button>
              <span className="bg-chip">
                💎 <b>{formatCoins(diamonds)}</b>
                <button type="button" className="bg-chip-plus" onClick={() => navigate('/wallet')} aria-label="المحفظة">
                  +
                </button>
              </span>
              <span className="bg-chip">
                🪙 <b>{formatCoins(data?.gold ?? 0)}</b>
                <button type="button" className="bg-chip-plus" onClick={() => navigate('/agents')} aria-label="شحن الذهب">
                  +
                </button>
              </span>
              <div className="bg-top-actions">
                <button type="button" className="bg-top-action" onClick={() => setSheet('history')}>
                  <span>🏆</span>
                  <span>سجل اللعب</span>
                </button>
                <button type="button" className="bg-top-action" onClick={() => setSheet('rules')}>
                  <span>❓</span>
                  <span>تعليمات</span>
                </button>
              </div>
            </div>
  
            <div className="bg-title">
              <span className="bg-crown" aria-hidden="true">
                👑
              </span>
              ألعاب الرهان
            </div>
  
            {loading && !data ? (
              <Spinner />
            ) : (
              <>
                <div className="bg-cards">
                  {cards.map((card) => {
                    const setting = game(card.key);
                    const enabled = setting?.enabled ?? false;
                    return (
                      <button
                        key={card.key}
                        type="button"
                        className={`bg-card ${enabled ? '' : 'is-off'}`}
                        onClick={() => enabled && setOpen(card.key)}
                      >
                        <span className="bg-art">{card.art}</span>
                        <span className="bg-card-name">{card.name}</span>
                        <span className="bg-card-sub">{card.sub}</span>
                        <span className="bg-play" aria-hidden="true">
                          {enabled ? '▶ العب الآن' : 'متوقفة حالياً'}
                        </span>
                      </button>
                    );
                  })}
                </div>
  
                <div className="bg-stats">
                  <div className="bg-stat">
                    <b>{formatCoins(data?.stats.rounds ?? 0)}</b>
                    <span>جولات لعبتها</span>
                  </div>
                  <div className="bg-stat">
                    <b>{formatCoins(data?.stats.wins ?? 0)}</b>
                    <span>جولات رابحة</span>
                  </div>
                  <div className="bg-stat">
                    <b>{formatCoins((data?.stats.paid ?? 0) - (data?.stats.staked ?? 0))}</b>
                    <span>صافي الذهب</span>
                  </div>
                </div>
  
                <p className="bg-note" style={{ marginTop: 12 }}>
                  الرصيد المستخدم هو ذهب يلا فون الداخلي فقط — لا إيداع ولا سحب أموال حقيقية، ولا تُفعّل أي مدفوعات
                  نقدية داخل الألعاب.
                </p>
              </>
            )}
          </div>
        </div>
  
        {open === 'jackpot' && jackpot ? (
          <JackpotGame
            settings={jackpot}
            gold={data?.gold ?? 0}
            onBack={() => setOpen(null)}
            onChanged={load}
          />
        ) : null}
  
        {open === 'roulette' && roulette ? (
          <RouletteGame
            settings={roulette}
            gold={data?.gold ?? 0}
            onBack={() => setOpen(null)}
            onChanged={load}
          />
        ) : null}
  
        {open === 'rocket' && rocket ? (
          <RocketGame
            settings={rocket}
            gold={data?.gold ?? 0}
            openRound={data?.openRound ?? null}
            growth={data?.rocket.growth ?? 0.14}
            maxMultiplier={data?.rocket.maxMultiplier ?? 100}
            recent={data?.recent ?? []}
            onBack={() => setOpen(null)}
            onChanged={load}
          />
        ) : null}
  
        {sheet ? (
          <div className="bg-sheet-layer" onClick={() => setSheet(null)}>
            <div className="bg-sheet" onClick={(event) => event.stopPropagation()}>
              <div className="bg-sheet-head">
                <b>{sheet === 'history' ? 'سجل اللعب' : 'تعليمات وقواعد الجوائز'}</b>
                <button type="button" className="bg-sheet-close" onClick={() => setSheet(null)} aria-label="إغلاق">
                  ✕
                </button>
              </div>
  
              {sheet === 'history' ? (
                (data?.recent ?? []).length ? (
                  data?.recent.map((round) => (
                    <div key={round.id} className="bg-history-row">
                      <span>{round.game === 'jackpot' ? '🎰' : round.game === 'roulette' ? '🎡' : '🚀'}</span>
                      <span>{formatCoins(round.bet)} 🪙</span>
                      <b className={round.payout > round.bet ? 'up' : 'down'}>
                        {round.payout > round.bet ? `+${formatCoins(round.payout - round.bet)}` : `−${formatCoins(round.bet)}`}
                      </b>
                    </div>
                  ))
                ) : (
                  <p className="bg-note">لا جولات بعد — ابدأ من إحدى الألعاب.</p>
                )
              ) : (
                <ul className="bg-rules">
                  <li>كل الألعاب تُسحب على السيرفر بمولّد أرقام آمن (crypto) — الواجهة لا تقرر أي نتيجة.</li>
                  <li>المشاركة تُخصم من رصيد الذهب مرة واحدة لكل جولة، والجائزة تُضاف فوراً لنفس المحفظة.</li>
                  <li>معرّف كل طلب يمنع التكرار: إعادة إرسال نفس الطلب لا تخصم ولا تدفع مرتين.</li>
                  <li>
                    مكينة الحظ: ثلاثة رموز متطابقة تدفع حسب الجدول المنشور (حتى ×{jackpot?.odds?.[0]?.triple ?? 300})،
                    ورمزان من الرموز المميزة يدفعان جائزة صغيرة.
                  </li>
                  <li>
                    روليت: عجلة أوروبية 37 خانة — رقم واحد ×{roulette?.config.payouts?.number ?? 36}، لون أو زوجي/فردي ×
                    {roulette?.config.payouts?.red ?? 2}، عشرات ×{roulette?.config.payouts?.dozen ?? 3}.
                  </li>
                  <li>الصاروخ: نقطة الانفجار تُسحب قبل الإقلاع ولا تُرسل للتطبيق، والسحب يُحسب بوقت السيرفر.</li>
                  <li>الحدود الحالية: مكينة {formatCoins(jackpot?.minBet ?? 0)}–{formatCoins(jackpot?.maxBet ?? 0)} · روليت{' '}
                    {formatCoins(roulette?.minBet ?? 0)}–{formatCoins(roulette?.maxBet ?? 0)} · صاروخ{' '}
                    {formatCoins(rocket?.minBet ?? 0)}–{formatCoins(rocket?.maxBet ?? 0)} ذهب.</li>
                  <li>الإدارة تتحكم بالتشغيل والحدود والاحتمالات فقط، ولا تستطيع تعديل جولة بدأت.</li>
                </ul>
              )}
            </div>
          </div>
        ) : null}
    </>
  );
}
