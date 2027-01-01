import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/realtime';
import { Avatar, formatCoins, formatCoinsCompact, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { CurrencyIcon } from '../components/CurrencyIcon';
import { LudoShop } from '../components/ludo/LudoShop';
import { GameProgressPanel } from '../components/game/GameProgressPanel';
import { LudoLogo } from '../components/ludo/LudoLogo';
import { LudoMatchmaking } from '../components/ludo/LudoMatchmaking';
import { useLudoEffects } from '../lib/ludoFx';
import type { LudoLobby } from '../lib/ludoTypes';

/**
 * Table presets of the selection screen. Each one really shapes the table it
 * opens — the seat count and the entry coins sent to the server.
 */
const MODES = [
  { key: 'arrow', name: 'السهم', desc: 'طاولة سريعة للثنائي', icon: 'arrowRight', players: 2, bet: 1, hot: true },
  { key: 'classic', name: 'الكلاسيكي', desc: 'الطاولة الكاملة', icon: 'game', players: 4, bet: 1, hot: false },
  { key: 'master', name: 'الماستر', desc: 'رهان أعلى وجائزة أكبر', icon: 'star', players: 4, bet: 5, hot: false },
  { key: 'speed', name: 'السريع', desc: 'جولة خاطفة', icon: 'sparkle', players: 2, bet: 2, hot: false },
] as const;

type ModeKey = (typeof MODES)[number]['key'];

/** TON LUDO GOLD lobby — real players only, 2 to 4 seats per table. */
export default function Ludo() {
  const { me } = useAuth();
  const { on } = useRealtime();
  const toast = useToast();
  const navigate = useNavigate();

  const [data, setData] = useState<LudoLobby | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [players, setPlayers] = useState(4);
  const [mode, setMode] = useState<ModeKey>('classic');
  const [fee, setFee] = useState(0);
  const [joinOpen, setJoinOpen] = useState(false);
  const [search, setSearch] = useState<{ maxPlayers: number; fee: number } | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [shopOpen, setShopOpen] = useState(false);
  const [fxOn, setFxOn] = useLudoEffects();

  const load = useCallback(async () => {
    try {
      const snapshot = await api<LudoLobby>('/ludo');
      setData(snapshot);
      setFee((current) => {
        if (current < snapshot.settings.minEntry || current > snapshot.settings.maxEntry) {
          return snapshot.settings.entryFee;
        }
        return current;
      });
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const off = on('ludo:update', () => {
      void load();
    });
    return () => off();
  }, [on, load]);

  const settings = data?.settings;
  const gold = data?.gold ?? 0;
  const prize = useMemo(() => {
    if (!settings) return 0;
    const pot = fee * players;
    return pot - Math.floor((pot * settings.appPercent) / 100);
  }, [fee, players, settings]);

  const step = settings ? Math.max(10, Math.round((settings.maxEntry - settings.minEntry) / 10) || 10) : 50;

  const go = async (request: () => Promise<{ matchId: string }>) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await request();
      navigate(`/ludo/${result.matchId}`);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  /** A preset only changes the real table parameters: seat count and entry coins. */
  const pickMode = (next: ModeKey) => {
    const preset = MODES.find((entry) => entry.key === next);
    if (!preset || !settings) return;
    setMode(next);
    setPlayers(preset.players);
    setFee(Math.min(settings.maxEntry, Math.max(settings.minEntry, settings.entryFee * preset.bet)));
  };

  /** «العب الآن»: real-time matchmaking with the other members searching now. */
  const startSearch = () => {
    if (gold < fee) {
      toast.push('رصيد الذهب لا يكفي لرسوم الدخول', 'error');
      return;
    }
    setSearch({ maxPlayers: players, fee });
  };

  const matched = useCallback(
    (matchId: string) => {
      setSearch(null);
      navigate(`/ludo/${matchId}`);
    },
    [navigate]
  );

  /** Members searching for a table of this size right now. */
  const waitingFor = (size: number) => data?.matchmaking?.waiting?.[String(size)] ?? 0;

  /** Free practice table with the computer player on the yellow base. */
  const playBot = () => {
    void go(() => api('/ludo/bot', { method: 'POST', body: { maxPlayers: players } }));
  };

  const createRoom = (kind: 'public' | 'private') => {
    if (gold < fee) {
      toast.push('رصيد الذهب لا يكفي لرسوم الدخول', 'error');
      return;
    }
    void go(() => api('/ludo/rooms', { method: 'POST', body: { mode: kind, maxPlayers: players, fee } }));
  };

  const joinByCode = () => {
    const code = joinCode.trim();
    if (!code) return;
    setJoinOpen(false);
    setJoinCode('');
    void go(() => api('/ludo/rooms/join', { method: 'POST', body: { code } }));
  };

  const joinRoom = (id: string) => {
    void go(() => api(`/ludo/rooms/${id}/join`, { method: 'POST' }));
  };

  return (
    <AppShell title="TON LUDO GOLD" subtitle="لودو أونلاين مع لاعبين حقيقيين" active="games">
      <div className="page ludo-page lg-splash" dir="rtl">
        <section className="lg-sheet">
          <div className="lg-sheet-top">
            <span className="lg-wallet-mini">
              <CurrencyIcon code="GOLD" size={15} />
              <b>{formatCoinsCompact(gold)}</b>
            </span>
            <LudoLogo className="lg-sheet-logo" />
            <button type="button" className="lg-close" onClick={() => navigate('/games')} aria-label="إغلاق">
              <Icon name="x" size={18} />
            </button>
          </div>

          {loading && !data ? (
            <Spinner label="جاري تحميل ساحة اللودو…" />
          ) : !settings?.enabled ? (
            <div className="lg-panel">
              <p className="ludo-offline">لعبة اللودو متوقفة مؤقتاً من الإدارة — عاود المحاولة لاحقاً.</p>
            </div>
          ) : (
            <>
              <GameProgressPanel game="ludo" />

              {/* 4 players / 1 vs 1 */}
              <div className="lg-size" role="group" aria-label="عدد اللاعبين">
                <button
                  type="button"
                  className={players === 4 ? 'on' : ''}
                  onClick={() => {
                    setPlayers(4);
                    setMode((current) => (MODES.find((entry) => entry.key === current)?.players === 4 ? current : 'classic'));
                  }}
                >
                  <i>4</i> أربعة لاعبين
                  {waitingFor(4) ? <em className="lg-size-wait">{waitingFor(4)}</em> : null}
                </button>
                <button
                  type="button"
                  className={players === 3 ? 'on' : ''}
                  onClick={() => setPlayers(3)}
                >
                  <i>3</i> ثلاثة
                  {waitingFor(3) ? <em className="lg-size-wait">{waitingFor(3)}</em> : null}
                </button>
                <button
                  type="button"
                  className={players === 2 ? 'on' : ''}
                  onClick={() => {
                    setPlayers(2);
                    setMode((current) => (MODES.find((entry) => entry.key === current)?.players === 2 ? current : 'arrow'));
                  }}
                >
                  <i>2</i> 1 ضد 1
                  {waitingFor(2) ? <em className="lg-size-wait">{waitingFor(2)}</em> : null}
                </button>
              </div>

              <p className="lg-find-note">
                <Icon name="search" size={13} />
                {data?.matchmaking?.total
                  ? `${data.matchmaking.total} لاعب يبحثون عن طاولة الآن`
                  : 'لا أحد يبحث الآن — كن أول المنتظرين'}
              </p>

              <div className="lg-block">
                <div className="lg-block-head">
                  <b>نمط اللعب</b>
                  <span>النمط يحدّد المقاعد ورسوم الدخول</span>
                </div>
                <div className="lg-modes">
                  {MODES.map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      className={`lg-mode ${mode === preset.key ? 'on' : ''}`}
                      onClick={() => pickMode(preset.key)}
                    >
                      <span className="lg-mode-art">
                        <Icon name={preset.icon} size={17} />
                      </span>
                      <span className="lg-mode-copy">
                        <b>{preset.name}</b>
                        <span>{preset.desc}</span>
                      </span>
                      {preset.hot ? <span className="lg-hot">Hot 🔥</span> : null}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lg-magic">
                <span className="lg-magic-art">
                  <Icon name="sparkle" size={17} />
                </span>
                <span className="lg-magic-copy">
                  <b>أدوات سحرية</b>
                  <span>مؤثرات وأصوات الطاولة (إضاءة، رمي النرد، الاحتفالات)</span>
                </span>
                <button
                  type="button"
                  className={`lg-switch ${fxOn ? 'on' : ''}`}
                  onClick={() => setFxOn(!fxOn)}
                  aria-pressed={fxOn}
                  aria-label="تشغيل المؤثرات"
                />
              </div>

              <div className="lg-bet">
                <button
                  type="button"
                  className="lg-bet-step"
                  onClick={() => setFee((value) => Math.max(settings.minEntry, value - step))}
                  disabled={fee <= settings.minEntry}
                  aria-label="تقليل عملات الدخول"
                >
                  −
                </button>
                <span className="lg-bet-value">
                  <b>
                    <CurrencyIcon code="GOLD" size={20} /> {fee > 0 ? formatCoins(fee) : 'مجاناً'}
                  </b>
                  <span>عملات الدخول</span>
                </span>
                <button
                  type="button"
                  className="lg-bet-step"
                  onClick={() => setFee((value) => Math.min(settings.maxEntry, value + step))}
                  disabled={fee >= settings.maxEntry}
                  aria-label="زيادة عملات الدخول"
                >
                  +
                </button>
              </div>

              <span className="lg-bet-prize">
                الجائزة للفائز: {formatCoins(prize)} ذهب • نسبة التطبيق {settings.appPercent}%
              </span>

              <div className="lg-sheet-actions">
                <button type="button" className="lg-gold-btn" onClick={startSearch}>
                  العب الآن
                </button>
                <div className="lg-quick">
                  <button type="button" onClick={playBot} disabled={busy}>
                    <Icon name="sparkle" size={16} /> لاعب آلي
                  </button>
                  <button type="button" onClick={() => createRoom('public')} disabled={busy}>
                    <Icon name="users" size={16} /> غرفة عامة
                  </button>
                  <button type="button" onClick={() => createRoom('private')} disabled={busy}>
                    <Icon name="lock" size={16} /> غرفة خاصة
                  </button>
                  <button type="button" onClick={() => setJoinOpen(true)}>
                    <Icon name="plus" size={16} /> كود غرفة
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        {data?.active ? (
          <section className="lg-panel lg-resume">
            <div>
              <b>{data.active.status === 'playing' ? 'لديك مباراة جارية' : 'غرفة بانتظار اللاعبين'}</b>
              <span className="tiny muted" style={{ display: 'block' }}>
                {data.active.mode === 'private' ? 'غرفة خاصة' : 'غرفة عامة'} • {data.active.maxPlayers} لاعبين •{' '}
                {data.active.fee > 0 ? `${formatCoins(data.active.fee)} ذهب` : 'مجاناً'}
              </span>
            </div>
            <button type="button" className="btn btn-gold" onClick={() => navigate(`/ludo/${data.active!.matchId}`)}>
              متابعة
            </button>
          </section>
        ) : null}

        <section className="lg-strip">
          <div className="lg-stat">
            <b>
              <CurrencyIcon code="GOLD" size={16} /> {formatCoinsCompact(gold)}
            </b>
            <span>ذهب</span>
          </div>
          <div className="lg-stat">
            <b>
              <CurrencyIcon code="DIAMOND" size={16} /> {formatCoinsCompact(data?.diamonds ?? 0)}
            </b>
            <span>ماس</span>
          </div>
          <div className="lg-stat">
            <b>
              <Icon name="star" size={14} /> {data?.stats.wins ?? 0}
            </b>
            <span>فوز من {data?.stats.played ?? 0}</span>
          </div>
        </section>

        <section className="lg-panel">
          <div className="lg-quick">
            <button type="button" onClick={() => setShopOpen(true)}>
              <Icon name="package" size={16} /> متجر المظاهر
            </button>
            <button type="button" onClick={() => setFxOn(!fxOn)}>
              <Icon name={fxOn ? 'volume' : 'volumeOff'} size={16} /> المؤثرات {fxOn ? 'مفعّلة' : 'متوقفة'}
            </button>
            <button type="button" onClick={() => navigate('/leaderboards')}>
              <Icon name="chart" size={16} /> الترتيب
            </button>
            <button type="button" onClick={() => navigate('/games')}>
              <Icon name="game" size={16} /> كل الألعاب
            </button>
          </div>
        </section>

        {data?.openRooms.length ? (
          <section className="lg-panel">
            <h3>
              <Icon name="users" size={15} /> طاولات بانتظار لاعبين
            </h3>
            <ul>
              {data.openRooms.map((room) => (
                <li key={room.id}>
                  <Avatar user={{ displayName: room.hostName, avatarUrl: room.hostAvatar }} size={34} />
                  <span className="ludo-room-main">
                    <b>{room.hostName}</b>
                    <span className="tiny muted">
                      {room.players}/{room.maxPlayers} لاعبين •{' '}
                      {room.entryFee > 0 ? `${formatCoins(room.entryFee)} ذهب` : 'مجاناً'}
                    </span>
                  </span>
                  <button type="button" className="btn btn-gold btn-sm" onClick={() => joinRoom(room.id)}>
                    انضم
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="lg-panel">
          <h3>
            <Icon name="clock" size={15} /> سجل مبارياتي
          </h3>
          {data?.history.length ? (
            <ul>
              {data.history.map((match) => (
                <li key={match.id}>
                  <span className={`ludo-history-badge ${match.won ? 'won' : 'lost'}`}>
                    {match.won ? 'فوز' : 'خسارة'}
                  </span>
                  <span className="ludo-room-main">
                    <b>{match.players} لاعبين</b>
                    <span className="tiny muted">
                      {match.endedAt ? new Date(match.endedAt).toLocaleDateString('ar-IQ') : ''}
                    </span>
                  </span>
                  <span className={`ludo-history-gold ${match.won ? 'won' : ''}`}>
                    {match.won ? `+${formatCoins(match.prize)}` : match.entryFee ? `-${formatCoins(match.entryFee)}` : '—'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="tiny muted">لا مباريات بعد — افتح أول طاولة لتدخل السجل.</p>
          )}
        </section>

        <section className="lg-panel">
          <h3>
            <Icon name="star" size={15} /> أفضل لاعبي اللودو
          </h3>
          {data?.leaderboard.length ? (
            <ul>
              {data.leaderboard.map((entry) => (
                <li key={entry.userId}>
                  <span className="ludo-rank">{entry.rank}</span>
                  <Avatar user={entry} size={30} />
                  <span className="ludo-room-main">
                    <b>{entry.displayName}</b>
                    <span className="tiny muted">{entry.played} مباراة</span>
                  </span>
                  <span className="ludo-wins">{entry.wins} فوز</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="tiny muted">الترتيب يُفتح مع أول مباراة منتهية.</p>
          )}
        </section>

        <p className="ludo-me">
          حسابك: <b>{me?.user?.displayName}</b> • الآي دي {me?.user?.username ?? '—'}
        </p>
      </div>

      <Sheet open={joinOpen} onClose={() => setJoinOpen(false)} title="الانضمام بكود الغرفة">
        <div className="ludo-join" dir="rtl">
          <input
            className="input"
            inputMode="numeric"
            maxLength={6}
            value={joinCode}
            onChange={(event) => setJoinCode(event.target.value.replace(/\D/g, ''))}
            placeholder="كود من 6 أرقام"
          />
          <button type="button" className="btn btn-gold" disabled={joinCode.length !== 6} onClick={joinByCode}>
            دخول الغرفة
          </button>
        </div>
      </Sheet>

      <LudoMatchmaking
        open={Boolean(search)}
        maxPlayers={search?.maxPlayers ?? players}
        fee={search?.fee ?? fee}
        onClose={() => setSearch(null)}
        onMatched={matched}
      />

      <LudoShop
        open={shopOpen}
        onClose={() => setShopOpen(false)}
        cosmetics={data?.shop.cosmetics ?? []}
        diamonds={data?.shop.diamonds ?? 0}
        gold={data?.shop.gold ?? 0}
        onChanged={() => void load()}
      />
    </AppShell>
  );
}
