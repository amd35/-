import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api, assetUrl } from '../../lib/api';
import { useRealtime } from '../../lib/realtime';
import { visibleInterval } from '../../lib/timers';
import { Icon, Sheet, Spinner, formatCoins, useToast } from '../../lib/ui';

/**
 * «ألعاب الرهن» — the room's group betting games.
 *
 * The server owns the round: it charges the bet when the player joins, keeps the
 * table open for a few seconds so other room members can join, then draws the
 * result and pays the winners. This sheet only shows that state and sends the
 * player's pick — it never decides a result.
 */

export interface GameSetting {
  key: string;
  nameAr: string;
  nameEn: string;
  subtitleAr: string;
  minBet: number;
  maxBet: number;
  multiplier: number;
  isActive: boolean;
}

interface RoundPlayer {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  bet: number;
  pick: string;
  outcome: 'pending' | 'win' | 'lose';
  payout: number;
}

interface RoundSnapshot {
  id: string;
  roomId: string;
  game: string;
  status: 'open' | 'settled';
  result: Record<string, unknown>;
  settlesAt: string;
  players: RoundPlayer[];
  totalBet: number;
  totalPaid: number;
}

interface GameState {
  games: GameSetting[];
  openRounds: RoundSnapshot[];
  history: { id: string; game: string; result: Record<string, unknown>; settledAt: string }[];
  balance: number;
  member: boolean;
}

interface MyBet {
  id: string;
  game: string;
  bet: number;
  pick: string;
  outcome: string;
  payout: number;
  createdAt: string;
}

export const GAME_ART: Record<string, { art: string; glow: string }> = {
  jackpot: { art: '🎰', glow: 'rgba(124, 178, 205, 0.4)' },
  roulette: { art: '🎡', glow: 'rgba(51, 146, 214, 0.4)' },
  dice: { art: '🎲', glow: 'rgba(92, 143, 246, 0.4)' },
  lucky_box: { art: '🎁', glow: 'rgba(61, 130, 170, 0.35)' },
  cards: { art: '🃏', glow: 'rgba(70, 123, 229, 0.4)' },
};

const JACKPOT_SYMBOLS = ['🍒', '🍋', '🔔', '⭐', '💎', '7️⃣'];
const WHEEL_MULTIPLIERS = [0, 2, 0, 3, 0, 2, 0, 5];

function pickOptions(game: string): { value: string; label: string; hint?: string }[] {
  if (game === 'jackpot') return JACKPOT_SYMBOLS.map((symbol) => ({ value: symbol, label: symbol }));
  if (game === 'roulette')
    return WHEEL_MULTIPLIERS.map((multiplier, index) => ({
      value: String(index + 1),
      label: String(index + 1),
      hint: multiplier ? `×${multiplier}` : 'خسارة',
    }));
  if (game === 'dice')
    return [
      { value: 'low', label: 'صغير', hint: '2-6 ×2' },
      { value: 'seven', label: 'سبعة', hint: '×5' },
      { value: 'high', label: 'كبير', hint: '8-12 ×2' },
    ];
  if (game === 'lucky_box') return [1, 2, 3].map((box) => ({ value: String(box), label: `صندوق ${box}` }));
  return [
    { value: 'red', label: 'أحمر ♥♦', hint: '×2' },
    { value: 'black', label: 'أسود ♠♣', hint: '×2' },
  ];
}

function pickLabel(game: string, pick: string): string {
  return pickOptions(game).find((item) => item.value === pick)?.label ?? pick;
}

function resultLine(game: string, result: Record<string, unknown>): string {
  if (game === 'jackpot') return ((result.reels as string[]) ?? []).join(' ');
  if (game === 'roulette') return `المؤشر على ${result.segment ?? '—'} (×${result.multiplier ?? 0})`;
  if (game === 'dice') {
    const dice = (result.dice as number[]) ?? [];
    return `${dice.join(' + ')} = ${result.total ?? '—'}`;
  }
  if (game === 'lucky_box') {
    const prizes = (result.prizes as number[]) ?? [];
    return prizes.map((prize, index) => `صندوق ${index + 1}: ${prize ? `×${prize}` : 'فارغ'}`).join(' • ');
  }
  const card = (result.card as { rank?: string; symbol?: string } | undefined) ?? {};
  return `${card.rank ?? ''}${card.symbol ?? ''}`;
}

export function RoomBettingGames({
  open,
  onClose,
  roomId,
  initialGame = null,
}: {
  open: boolean;
  onClose: () => void;
  roomId: string;
  /** Opens straight on this game instead of the games grid. */
  initialGame?: string | null;
}) {
  const toast = useToast();
  const { on } = useRealtime();
  const [state, setState] = useState<GameState | null>(null);
  const [loading, setLoading] = useState(true);
  const [game, setGame] = useState<string | null>(null);
  const [pick, setPick] = useState('');
  const [bet, setBet] = useState('');
  const [busy, setBusy] = useState(false);
  const [joining, setJoining] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [history, setHistory] = useState<MyBet[]>([]);
  const settledSeen = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const response = await api<GameState>(`/room-games/${roomId}`);
      setState(response);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [roomId, toast]);

  const loadHistory = useCallback(async () => {
    try {
      const response = await api<{ bets: MyBet[] }>(`/room-games/${roomId}/history`);
      setHistory(response.bets);
    } catch {
      /* history is a nice-to-have */
    }
  }, [roomId]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setGame(initialGame);
    setPick('');
    void load();
    void loadHistory();
  }, [initialGame, load, loadHistory, open]);

  /** A game opened from the room's grid arrives with no amount typed. */
  useEffect(() => {
    if (!open || !game || bet) return;
    const item = state?.games.find((gameItem) => gameItem.key === game);
    if (item) setBet(String(item.minBet));
  }, [bet, game, open, state]);

  useEffect(() => {
    if (!open) return;
    const off = on('room_game', (data) => {
      if (String(data.roomId) !== roomId) return;
      const round = data.round as RoundSnapshot | undefined;
      if (!round) return;
      setState((current) => {
        if (!current) return current;
        const others = current.openRounds.filter((item) => item.id !== round.id);
        return { ...current, openRounds: round.status === 'open' ? [round, ...others] : others };
      });
      if (round.status === 'settled' && !settledSeen.current.has(round.id)) {
        settledSeen.current.add(round.id);
        const won = round.players.reduce((sum, player) => sum + player.payout, 0);
        if (won > 0) toast.push(`النتيجة: ${resultLine(round.game, round.result)} — جوائز ${formatCoins(won)} ماسة`, 'success');
        void load();
        void loadHistory();
      }
    });
    return off;
  }, [load, loadHistory, on, roomId, toast]);

  useEffect(() => {
    if (!open) return;
    return visibleInterval(() => setNow(Date.now()), 1000);
  }, [open]);

  const activeRound = useMemo(
    () => (game && state ? state.openRounds.find((round) => round.game === game) ?? null : null),
    [game, state]
  );
  const selected = state?.games.find((item) => item.key === game) ?? null;
  const secondsLeft = activeRound
    ? Math.max(0, Math.ceil((new Date(activeRound.settlesAt).getTime() - now) / 1000))
    : 0;

  const joinRoom = async () => {
    if (joining) return;
    setJoining(true);
    try {
      await api(`/rooms/${roomId}/members/join`, { method: 'POST' });
      await load();
      toast.push('أصبحت عضواً في الغرفة', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setJoining(false);
    }
  };

  const play = async () => {
    if (!game || !selected || busy) return;
    const amount = Math.trunc(Number(bet));
    if (!Number.isFinite(amount) || amount < selected.minBet) {
      toast.push(`أقل رهان ${formatCoins(selected.minBet)} ماسة`, 'error');
      return;
    }
    if (amount > selected.maxBet) {
      toast.push(`أعلى رهان ${formatCoins(selected.maxBet)} ماسة`, 'error');
      return;
    }
    if (!pick) {
      toast.push('اختر خيارك أولاً', 'error');
      return;
    }
    setBusy(true);
    try {
      const response = await api<{ round: RoundSnapshot | null }>(`/room-games/${roomId}/${game}/play`, {
        method: 'POST',
        body: { bet: amount, pick },
      });
      if (response.round) {
        const round = response.round;
        setState((current) => {
          if (!current) return current;
          const others = current.openRounds.filter((item) => item.id !== round.id);
          return { ...current, openRounds: [round, ...others], balance: current.balance - amount };
        });
      }
      toast.push('تم تسجيل مشاركتك — بانتظار نتيجة الجولة', 'success');
      setPick('');
      void loadHistory();
    } catch (error) {
      toast.push((error as Error).message, 'error');
      void load();
    } finally {
      setBusy(false);
    }
  };

  const quickBets = selected ? [selected.minBet, selected.minBet * 10, selected.minBet * 100] : [];

  return (
    <Sheet open={open} onClose={onClose} title="ألعاب الرهن">
      {loading || !state ? (
        <Spinner label="جارٍ تحميل الألعاب" />
      ) : !state.member ? (
        <div className="lb-empty">
          <Icon name="lock" size={22} />
          <span>الألعاب لأعضاء الغرفة — انضم أولاً لتشارك في الطاولة</span>
          <button type="button" className="btn btn-primary btn-xs" onClick={() => void joinRoom()} disabled={joining}>
            {joining ? 'جارٍ الانضمام' : 'انضم لعضوية الغرفة'}
          </button>
        </div>
      ) : (
        <div className="bet-wrap">
          <div className="bet-top">
            <span className="bet-balance">
              <Icon name="wallet" size={14} /> {formatCoins(state.balance)} ماسة
            </span>
            {game ? (
              <button type="button" className="bet-back" onClick={() => setGame(null)}>
                كل الألعاب
              </button>
            ) : (
              <span className="tiny muted">كل الألعاب تعمل برصيد الماس فقط</span>
            )}
          </div>

          {game === null ? (
            <div className="bet-grid">
              {state.games.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`bet-card${item.isActive ? '' : ' paused'}`}
                  onClick={() => {
                    if (!item.isActive) return;
                    setGame(item.key);
                    setBet(String(item.minBet));
                    setPick('');
                  }}
                  style={{ '--bet-glow': GAME_ART[item.key]?.glow ?? 'rgba(92, 143, 246, 0.4)' } as CSSProperties}
                >
                  <span className="bet-art">{GAME_ART[item.key]?.art ?? '🎮'}</span>
                  <span className="bet-card-name">{item.nameAr}</span>
                  <span className="bet-card-sub">{item.subtitleAr}</span>
                  <span className="bet-enter">
                    {item.isActive ? 'دخول' : 'متوقفة'} <Icon name="arrowLeft" size={12} />
                  </span>
                </button>
              ))}
            </div>
          ) : selected ? (
            <>
              <div className="bet-table">
                <div className="bet-table-head">
                  <b>
                    {GAME_ART[selected.key]?.art} {selected.nameAr}
                  </b>
                  <span className="tiny muted">{selected.subtitleAr}</span>
                </div>

                {activeRound ? (
                  <div className="bet-round">
                    <div className="bet-round-head">
                      <span>جولة مفتوحة • {activeRound.players.length} لاعب</span>
                      <b className={secondsLeft <= 3 ? 'hot' : ''}>{secondsLeft} ثانية</b>
                    </div>
                    <div className="bet-players">
                      {activeRound.players.map((player) => (
                        <span key={player.id} className="bet-player">
                          <span className="bet-player-avatar">
                            {player.avatarUrl ? (
                              <img src={assetUrl(player.avatarUrl)} alt={player.displayName} />
                            ) : (
                              player.displayName.slice(0, 1)
                            )}
                          </span>
                          <span className="bet-player-name">{player.displayName}</span>
                          <span className="bet-player-bet">{formatCoins(player.bet)}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="bet-picks">
                  {pickOptions(game).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`bet-pick${pick === option.value ? ' on' : ''}`}
                      onClick={() => setPick(option.value)}
                    >
                      <span>{option.label}</span>
                      {option.hint ? <small>{option.hint}</small> : null}
                    </button>
                  ))}
                </div>

                <div className="bet-amount">
                  <input
                    className="input"
                    type="number"
                    inputMode="numeric"
                    value={bet}
                    min={selected.minBet}
                    max={selected.maxBet}
                    onChange={(event) => setBet(event.target.value)}
                    dir="ltr"
                  />
                  <div className="bet-chips">
                    {quickBets.map((amount) => (
                      <button key={amount} type="button" onClick={() => setBet(String(amount))}>
                        {formatCoins(amount)}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-primary btn-block bet-play"
                  onClick={() => void play()}
                  disabled={busy || !selected.isActive}
                >
                  <Icon name="game" size={16} /> {activeRound ? 'انضم للجولة بالرهان' : 'افتح جولة بالرهان'}
                </button>
                <p className="tiny muted center">
                  الرهان بين {formatCoins(selected.minBet)} و {formatCoins(selected.maxBet)} ماسة — النتيجة من الخادم.
                </p>
              </div>

              {state.history.length ? (
                <div className="bet-history">
                  <div className="section-head">
                    <h3 style={{ fontSize: 13 }}>آخر نتائج الغرفة</h3>
                  </div>
                  {state.history.slice(0, 5).map((round) => {
                    const winners = (round.result?.winners as { payout: number }[] | undefined) ?? [];
                    return (
                      <div key={round.id} className="bet-history-row">
                        <span className="bet-history-game">{GAME_ART[round.game]?.art ?? '🎮'}</span>
                        <span className="bet-history-line">{resultLine(round.game, round.result)}</span>
                        <span className="tiny muted">
                          {winners.length
                            ? `${formatCoins(winners.reduce((sum, winner) => sum + Number(winner.payout || 0), 0))} ماسة`
                            : 'لا فائز'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {history.length ? (
                <div className="bet-history">
                  <div className="section-head">
                    <h3 style={{ fontSize: 13 }}>مشاركاتي</h3>
                  </div>
                  {history.slice(0, 6).map((entry) => (
                    <div key={entry.id} className="bet-history-row">
                      <span className="bet-history-game">{GAME_ART[entry.game]?.art ?? '🎮'}</span>
                      <span className="bet-history-line">
                        {pickLabel(entry.game, entry.pick)} • {formatCoins(entry.bet)} ماسة
                      </span>
                      <span className={`bet-outcome ${entry.outcome}`}>
                        {entry.outcome === 'win'
                          ? `+${formatCoins(entry.payout)}`
                          : entry.outcome === 'pending'
                            ? 'بانتظار النتيجة'
                            : 'خسارة'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      )}
    </Sheet>
  );
}
