import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { formatCoins, useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Stat, Table, Toggle, useAdminData } from './shared';

interface JackpotSymbol {
  id: string;
  emoji: string;
  weight: number;
  triple: number;
  pair: number;
}

interface GameSettings {
  key: 'jackpot' | 'roulette' | 'rocket';
  label: string;
  enabled: boolean;
  minBet: number;
  maxBet: number;
  config: {
    symbols?: JackpotSymbol[];
    payouts?: Record<string, number>;
    houseEdge?: number;
    growth?: number;
    maxMultiplier?: number;
  };
  odds?: (JackpotSymbol & { tripleChance: number; pairChance: number })[];
}

interface Overview {
  settings: GameSettings[];
  totals: { game: string; label: string; rounds: number; staked: number; paid: number; wins: number; net: number }[];
  recent: {
    id: string;
    game: string;
    bet: number;
    multiplier: number;
    payout: number;
    status: string;
    createdAt: string;
    player: string;
    username: string;
  }[];
  events: { id: string; kind: string; detail: string; game: string | null; player: string; createdAt: string }[];
  openRockets: number;
}

const ROULETTE_KEYS: { key: string; label: string }[] = [
  { key: 'number', label: 'رقم واحد' },
  { key: 'red', label: 'أحمر' },
  { key: 'black', label: 'أسود' },
  { key: 'even', label: 'زوجي' },
  { key: 'odd', label: 'فردي' },
  { key: 'low', label: '1 – 18' },
  { key: 'high', label: '19 – 36' },
  { key: 'dozen', label: 'عشرات' },
];

export default function BetGamesTab() {
  const { data, loading, reload } = useAdminData<Overview>('/admin/bet-games/overview');
  const toast = useToast();
  const [forms, setForms] = useState<Record<string, GameSettings>>({});
  const [saving, setSaving] = useState<string>('');

  useEffect(() => {
    if (!data) return;
    const next: Record<string, GameSettings> = {};
    for (const game of data.settings) next[game.key] = JSON.parse(JSON.stringify(game));
    setForms(next);
  }, [data]);

  const patch = (key: string, change: Partial<GameSettings>) =>
    setForms((current) => ({ ...current, [key]: { ...current[key], ...change } }));

  const save = async (game: GameSettings) => {
    setSaving(game.key);
    try {
      await api(`/admin/bet-games/settings/${game.key}`, {
        method: 'PATCH',
        admin: true,
        body: {
          enabled: game.enabled,
          minBet: game.minBet,
          maxBet: game.maxBet,
          config: game.config,
        },
      });
      toast.push(`تم حفظ إعدادات ${game.label}`, 'success');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaving('');
    }
  };

  if (loading || !data) return <Empty text="جاري تحميل ألعاب الرهان…" />;

  return (
    <div className="stack">
      <AdminCard
        title="ألعاب الرهان 🎰"
        subtitle="الرصيد المستخدم هو ذهب يلا فون الداخلي فقط — لا أموال حقيقية ولا إيداع أو سحب نقدي"
      >
        <p className="tiny muted">
          النتائج تُسحب على السيرفر بمولّد آمن. لا توجد أي شاشة هنا تعدّل نتيجة جولة بدأت — الإدارة تضبط التشغيل
          والحدود والاحتمالات فقط. التغييرات تُطبّق على الجولات الجديدة.
        </p>
        <div className="stat-grid">
          {data.totals.map((row) => (
            <Stat
              key={row.game}
              label={`${row.label} · جولات`}
              value={`${formatCoins(row.rounds)} · صافي ${formatCoins(row.net)}`}
              accent={row.net >= 0 ? '#7ff0b0' : '#ff9d9d'}
            />
          ))}
          <Stat label="جولات صاروخ مفتوحة" value={formatCoins(data.openRockets)} accent="#ffd75e" />
        </div>
      </AdminCard>

      {data.settings.map((original) => {
        const form = forms[original.key];
        if (!form) return null;
        return (
          <AdminCard key={original.key} title={original.label} subtitle={`المعرّف: ${original.key}`}>
            <Toggle
              checked={form.enabled}
              onChange={(value) => patch(original.key, { enabled: value })}
              label="تشغيل اللعبة"
            />
            <div className="grid-2">
              <Field label="الحد الأدنى للمشاركة (ذهب)">
                <input
                  className="input"
                  type="number"
                  min={1}
                  value={form.minBet}
                  onChange={(event) => patch(original.key, { minBet: Number(event.target.value) })}
                />
              </Field>
              <Field label="الحد الأعلى للمشاركة (ذهب)">
                <input
                  className="input"
                  type="number"
                  min={1}
                  value={form.maxBet}
                  onChange={(event) => patch(original.key, { maxBet: Number(event.target.value) })}
                />
              </Field>
            </div>

            {original.key === 'jackpot' ? (
              <div className="stack">
                <p className="tiny muted">
                  الوزن = حصة الرمز في السحب (كلما زاد قلّ ظهوره النادر). ×3 جائزة التطابق الثلاثي، والزوج للرموز
                  المميزة فقط (0 = لا جائزة).
                </p>
                {(form.config.symbols ?? []).map((symbol, index) => (
                  <div key={symbol.id} className="grid-4">
                    <Field label={`الرمز ${index + 1}`}>
                      <input className="input" value={symbol.emoji} readOnly />
                    </Field>
                    <Field label="الوزن">
                      <input
                        className="input"
                        type="number"
                        min={0}
                        value={symbol.weight}
                        onChange={(event) => {
                          const symbols = [...(form.config.symbols ?? [])];
                          symbols[index] = { ...symbol, weight: Number(event.target.value) };
                          patch(original.key, { config: { ...form.config, symbols } });
                        }}
                      />
                    </Field>
                    <Field label="جائزة ×3">
                      <input
                        className="input"
                        type="number"
                        min={0}
                        value={symbol.triple}
                        onChange={(event) => {
                          const symbols = [...(form.config.symbols ?? [])];
                          symbols[index] = { ...symbol, triple: Number(event.target.value) };
                          patch(original.key, { config: { ...form.config, symbols } });
                        }}
                      />
                    </Field>
                    <Field label="جائزة الزوج">
                      <input
                        className="input"
                        type="number"
                        min={0}
                        value={symbol.pair}
                        onChange={(event) => {
                          const symbols = [...(form.config.symbols ?? [])];
                          symbols[index] = { ...symbol, pair: Number(event.target.value) };
                          patch(original.key, { config: { ...form.config, symbols } });
                        }}
                      />
                    </Field>
                  </div>
                ))}
                {original.odds?.length ? (
                  <div className="bg-odds" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
                    {original.odds.map((odd) => (
                      <div key={odd.id} className="tiny">
                        {odd.emoji} ×3 = ×{odd.triple} · {odd.tripleChance}%
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {original.key === 'roulette' ? (
              <div className="grid-2">
                {ROULETTE_KEYS.map((entry) => (
                  <Field key={entry.key} label={`${entry.label} — مضاعف الدفع`}>
                    <input
                      className="input"
                      type="number"
                      min={1}
                      value={form.config.payouts?.[entry.key] ?? 2}
                      onChange={(event) =>
                        patch(original.key, {
                          config: {
                            ...form.config,
                            payouts: { ...(form.config.payouts ?? {}), [entry.key]: Number(event.target.value) },
                          },
                        })
                      }
                    />
                  </Field>
                ))}
              </div>
            ) : null}

            {original.key === 'rocket' ? (
              <div className="grid-2">
                <Field label="نسبة الأرباح المحجوزة للتطبيق" hint="0.05 = 5% — ترفعها تزيد حظ التطبيق">
                  <input
                    className="input"
                    type="number"
                    step="0.01"
                    min={0}
                    max={0.4}
                    value={form.config.houseEdge ?? 0.05}
                    onChange={(event) =>
                      patch(original.key, { config: { ...form.config, houseEdge: Number(event.target.value) } })
                    }
                  />
                </Field>
                <Field label="سرعة ارتفاع المعامل" hint="0.14 ≈ ×2 عند 5 ثوانٍ">
                  <input
                    className="input"
                    type="number"
                    step="0.01"
                    min={0.02}
                    max={0.5}
                    value={form.config.growth ?? 0.14}
                    onChange={(event) =>
                      patch(original.key, { config: { ...form.config, growth: Number(event.target.value) } })
                    }
                  />
                </Field>
                <Field label="أعلى معامل">
                  <input
                    className="input"
                    type="number"
                    min={1.2}
                    max={1000}
                    value={form.config.maxMultiplier ?? 100}
                    onChange={(event) =>
                      patch(original.key, { config: { ...form.config, maxMultiplier: Number(event.target.value) } })
                    }
                  />
                </Field>
              </div>
            ) : null}

            <div className="inline">
              <button
                type="button"
                className="btn btn-gold"
                disabled={saving === original.key}
                onClick={() => void save(form)}
              >
                حفظ {original.label}
              </button>
            </div>
          </AdminCard>
        );
      })}

      <AdminCard title="سجل الجولات" subtitle="آخر 100 جولة — النتيجة محفوظة كما حُسبت على السيرفر">
        {data.recent.length ? (
          <Table head={['اللاعب', 'اللعبة', 'المشاركة', 'المعامل', 'الجائزة', 'الحالة', 'الوقت']}>
            {data.recent.map((round) => (
              <tr key={round.id}>
                <td>
                  {round.player} ({round.username})
                </td>
                <td>{round.game === 'jackpot' ? 'مكينة' : round.game === 'roulette' ? 'روليت' : 'صاروخ'}</td>
                <td>{formatCoins(round.bet)}</td>
                <td>×{Number(round.multiplier).toFixed(2)}</td>
                <td style={{ color: round.payout > round.bet ? '#7ff0b0' : '#ff9d9d' }}>
                  {formatCoins(round.payout)}
                </td>
                <td>{round.status === 'playing' ? 'جارية' : round.status === 'lost' ? 'خسارة' : 'مسوّاة'}</td>
                <td>{new Date(round.createdAt).toLocaleString('ar-IQ')}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty text="لا جولات بعد" />
        )}
      </AdminCard>

      <AdminCard title="مراقبة المحاولات المرفوضة" subtitle="سحب بعد الانفجار أو أي طلب غير صالح يُسجَّل هنا">
        {data.events.length ? (
          <Table head={['اللاعب', 'النوع', 'التفصيل', 'اللعبة', 'الوقت']}>
            {data.events.map((event) => (
              <tr key={event.id}>
                <td>{event.player}</td>
                <td>{event.kind === 'late_cashout' ? 'سحب متأخر' : event.kind}</td>
                <td>{event.detail}</td>
                <td>{event.game ?? '—'}</td>
                <td>{new Date(event.createdAt).toLocaleString('ar-IQ')}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty text="لا محاولات مرفوضة" />
        )}
      </AdminCard>
    </div>
  );
}
