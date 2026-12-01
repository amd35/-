import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/realtime';
import { Avatar, formatCoins, formatCoinsCompact, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { CurrencyIcon } from '../components/CurrencyIcon';
import { LudoShop } from '../components/ludo/LudoShop';
import { LudoLogo } from '../components/ludo/LudoLogo';
import { useLudoEffects } from '../lib/ludoFx';
import type { LudoLobby } from '../lib/ludoTypes';

/** TON LUDO GOLD lobby — real players only, 2 to 4 seats per table. */
export default function Ludo() {
  const { me } = useAuth();
  const { on } = useRealtime();
  const toast = useToast();
  const navigate = useNavigate();

  const [data, setData] = useState<LudoLobby | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [players, setPlayers] = useState(2);
  const [fee, setFee] = useState(0);
  const [joinOpen, setJoinOpen] = useState(false);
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

  const quick = () => {
    if (gold < fee) {
      toast.push('رصيد الذهب لا يكفي لرسوم الدخول', 'error');
      return;
    }
    void go(() => api('/ludo/quick', { method: 'POST', body: { maxPlayers: players, fee } }));
  };

  /** Free practice table with the computer player on the yellow base. */
  const playBot = () => {
    void go(() => api('/ludo/bot', { method: 'POST', body: { maxPlayers: players } }));
  };

  const createRoom = (mode: 'public' | 'private') => {
    if (gold < fee) {
      toast.push('رصيد الذهب لا يكفي لرسوم الدخول', 'error');
      return;
    }
    void go(() => api('/ludo/rooms', { method: 'POST', body: { mode, maxPlayers: players, fee } }));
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
      <div className="page ludo-page" dir="rtl">
        <section className={`ludo-hero ludo-hero-splash ${fxOn ? '' : 'calm'}`}>
          <LudoLogo />
          <p>لودو فاخر بغرفة انتظار حقيقية — من 2 إلى 4 لاعبين، أو طاولة تدريب مجانية ضد لاعب آلي.</p>
          <span className="ludo-online">
            <span className="ludo-online-dot" aria-hidden="true" />
            {data?.online ?? 0} لاعب داخل غرف اللودو الآن
          </span>
        </section>

        {loading && !data ? (
          <Spinner label="جاري تحميل ساحة اللودو…" />
        ) : !settings?.enabled ? (
          <section className="ludo-panel">
            <p className="ludo-offline">لعبة اللودو متوقفة مؤقتاً من الإدارة — عاود المحاولة لاحقاً.</p>
          </section>
        ) : (
          <>
            <section className="ludo-wallets">
              <div className="ludo-wallet">
                <CurrencyIcon code="GOLD" size={20} />
                <b>{formatCoinsCompact(gold)}</b>
                <span>ذهب</span>
              </div>
              <div className="ludo-wallet">
                <CurrencyIcon code="DIAMOND" size={20} />
                <b>{formatCoinsCompact(data?.diamonds ?? 0)}</b>
                <span>ماس</span>
              </div>
              <div className="ludo-wallet">
                <b>{data?.stats.wins ?? 0}</b>
                <span>فوز من {data?.stats.played ?? 0}</span>
              </div>
              <button type="button" className="ludo-shop-btn" onClick={() => setShopOpen(true)}>
                <Icon name="sparkle" size={16} /> متجر المظاهر والمؤثرات
              </button>
              <button
                type="button"
                className={`ludo-fx-toggle ${fxOn ? 'on' : ''}`}
                onClick={() => setFxOn(!fxOn)}
                aria-pressed={fxOn}
              >
                <Icon name={fxOn ? 'volume' : 'volumeOff'} size={15} /> المؤثرات {fxOn ? 'مفعّلة' : 'متوقفة'}
              </button>
            </section>

            {data?.active ? (
              <section className="ludo-panel ludo-resume">
                <div>
                  <b>
                    لديك {data.active.status === 'playing' ? 'مباراة جارية' : 'غرفة بانتظار اللاعبين'}
                  </b>
                  <span className="tiny muted">
                    {data.active.mode === 'private' ? 'غرفة خاصة' : 'غرفة عامة'} • {data.active.maxPlayers}{' '}
                    لاعبين • {data.active.fee > 0 ? `${formatCoins(data.active.fee)} ذهب` : 'مجاناً'}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-gold"
                  onClick={() => navigate(`/ludo/${data.active!.matchId}`)}
                >
                  متابعة
                </button>
              </section>
            ) : null}

            <section className="ludo-panel">
              <h3 className="ludo-panel-title">طاولة جديدة</h3>

              <div className="ludo-seats">
                <span className="ludo-field-label">عدد اللاعبين</span>
                <div className="ludo-seat-options">
                  {[2, 3, 4].map((count) => (
                    <button
                      key={count}
                      type="button"
                      className={`ludo-seat-option ${players === count ? 'on' : ''}`}
                      onClick={() => setPlayers(count)}
                    >
                      {count}
                      <span>لاعبين</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="ludo-fee-row">
                <span className="ludo-field-label">رسوم الدخول (ذهب)</span>
                <div className="ludo-fee">
                  <button
                    type="button"
                    onClick={() => setFee((value) => Math.max(settings.minEntry, value - step))}
                    aria-label="تقليل الرسوم"
                  >
                    −
                  </button>
                  <span className="ludo-fee-value">
                    {fee > 0 ? (
                      <>
                        <CurrencyIcon code="GOLD" size={17} /> {formatCoins(fee)}
                      </>
                    ) : (
                      'مجاناً'
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setFee((value) => Math.min(settings.maxEntry, value + step))}
                    aria-label="زيادة الرسوم"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="ludo-prize">
                <span>الجائزة للفائز</span>
                <b>
                  <CurrencyIcon code="GOLD" size={15} /> {formatCoins(prize)}
                </b>
              </div>
              <p className="tiny muted">
                تُخصم الرسوم من الذهب عند اكتمال الطاولة فقط • نسبة التطبيق {settings.appPercent}%
              </p>

              <button type="button" className="ludo-play-btn" disabled={busy} onClick={quick}>
                ابحث عن طاولة ▶
              </button>
              <div className="ludo-actions">
                <button type="button" onClick={playBot} disabled={busy}>
                  <Icon name="sparkle" size={15} /> لاعب آلي
                </button>
                <button type="button" onClick={() => createRoom('public')} disabled={busy}>
                  <Icon name="users" size={15} /> غرفة عامة
                </button>
                <button type="button" onClick={() => createRoom('private')} disabled={busy}>
                  <Icon name="lock" size={15} /> غرفة خاصة
                </button>
                <button type="button" onClick={() => setJoinOpen(true)}>
                  <Icon name="plus" size={15} /> الانضمام بكود
                </button>
              </div>
            </section>

            {data?.openRooms.length ? (
              <section className="ludo-panel">
                <h3 className="ludo-panel-title">طاولات بانتظار لاعبين</h3>
                <ul className="ludo-rooms">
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

            <section className="ludo-panel">
              <h3 className="ludo-panel-title">سجل مبارياتي</h3>
              {data?.history.length ? (
                <ul className="ludo-history">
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

            <section className="ludo-panel">
              <h3 className="ludo-panel-title">أفضل لاعبي اللودو</h3>
              {data?.leaderboard.length ? (
                <ul className="ludo-leaderboard">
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
          </>
        )}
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
