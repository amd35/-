import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/realtime';
import { Avatar, formatCoins, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { CurrencyIcon } from '../components/CurrencyIcon';
import { LudoBoard } from '../components/ludo/LudoBoard';
import {
  LUDO_COLOR_HEX,
  LUDO_COLOR_NAME,
  type LudoMatchDetail,
  type LudoMessage,
  type LudoState,
} from '../lib/ludoTypes';

/** Client-side preview of the legal moves; the server is the real judge. */
function legalMoves(state: LudoState, color: keyof LudoState['pieces'], dice: number): number[] {
  const moves: number[] = [];
  state.pieces[color].forEach((pos, index) => {
    if (pos === 56) return;
    if (pos < 0) {
      if (dice === 6) moves.push(index);
      return;
    }
    if (pos + dice <= 56) moves.push(index);
  });
  return moves;
}

const DICE_PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[26, 26], [50, 50], [74, 74]],
  4: [[30, 30], [70, 30], [30, 70], [70, 70]],
  5: [[30, 30], [70, 30], [50, 50], [30, 70], [70, 70]],
  6: [[30, 26], [70, 26], [30, 50], [70, 50], [30, 74], [70, 74]],
};

export default function LudoMatch() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { me } = useAuth();
  const { on } = useRealtime();
  const toast = useToast();

  const [detail, setDetail] = useState<LudoMatchDetail | null>(null);
  const [state, setState] = useState<LudoState | null>(null);
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<LudoMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [unread, setUnread] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [deadline, setDeadline] = useState<number | null>(null);
  const chatOpenRef = useRef(false);
  const lastRefresh = useRef(0);
  const statusRef = useRef<string>('');
  const turnSecondsRef = useRef(25);

  const load = useCallback(async () => {
    try {
      const payload = await api<LudoMatchDetail>(`/ludo/matches/${id}`);
      setDetail(payload);
      setMessages(payload.messages);
      const next = payload.match.state as LudoState;
      if (next && Array.isArray(next.pieces?.green)) setState(next);
      if (payload.match.status === 'waiting') setState(null);
      statusRef.current = payload.match.status;
      turnSecondsRef.current = payload.match.turnSeconds || 25;
      setDeadline(payload.match.turnDeadline ? new Date(payload.match.turnDeadline).getTime() : null);
    } catch (error) {
      toast.push((error as Error).message, 'error');
      navigate('/ludo');
    }
  }, [id, toast, navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    chatOpenRef.current = chatOpen;
    if (chatOpen) setUnread(0);
  }, [chatOpen]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const refresh = () => {
      const stamp = Date.now();
      if (stamp - lastRefresh.current < 400) return;
      lastRefresh.current = stamp;
      void load();
    };
    const offUpdate = on('ludo:update', (event) => {
      if (String(event.matchId) !== id) return;
      const next = event.state as LudoState | null;
      if (next && Array.isArray(next.pieces?.green)) setState(next);
      // Roll/move events carry the whole board, so they only need the local clock
      // restarted. Events without a board are lobby changes (a seat was taken, the
      // round started or ended) and need the players list refetched.
      setDeadline(Date.now() + turnSecondsRef.current * 1000);
      const status = String(event.status || '');
      if (!next || (status && status !== statusRef.current)) {
        if (status) statusRef.current = status;
        refresh();
      }
    });
    const offEnd = on('ludo:ended', (event) => {
      if (String(event.matchId) !== id) return;
      refresh();
    });
    const offMessage = on('ludo:message', (event) => {
      if (String(event.matchId) !== id) return;
      const message = event.message as LudoMessage;
      setMessages((list) => [...list, message]);
      if (!chatOpenRef.current && message.userId !== me?.user.id) setUnread((count) => count + 1);
    });
    return () => {
      offUpdate();
      offEnd();
      offMessage();
    };
  }, [on, id, load, me?.user.id]);

  const players = detail?.players ?? [];
  const myColor = detail?.myColor ?? null;
  const matchStatus = detail?.match.status ?? 'waiting';
  const isPlaying = matchStatus === 'playing';
  const isWaiting = matchStatus === 'waiting';
  const isFinished = matchStatus === 'finished';
  const isCancelled = matchStatus === 'cancelled';
  const myTurn = Boolean(isPlaying && state && myColor && state.turn === myColor);
  const dice = state?.dice ?? null;
  const movable = useMemo(() => {
    if (!myTurn || !state || !myColor || dice === null) return [];
    return legalMoves(state, myColor, dice);
  }, [myTurn, state, myColor, dice]);

  const remaining = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : 0;

  const turnPlayer = players.find((player) => player.userId === detail?.match.turnUserId) ?? null;
  const winner = players.find((player) => player.userId === detail?.match.winnerId) ?? null;
  const myPlayer = players.find((player) => player.userId === me?.user.id) ?? null;
  const mySkin = myPlayer?.skin ?? {};

  const roll = async () => {
    if (busy || !myTurn || dice !== null) return;
    setBusy(true);
    try {
      const result = await api<{ state: LudoState; passed: boolean }>(`/ludo/matches/${id}/roll`, {
        method: 'POST',
      });
      setState(result.state);
      if (result.passed) toast.push('لا توجد حركة بهذا الرقم — انتقل الدور', 'info');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const move = async (piece: number) => {
    if (busy || !myTurn || dice === null) return;
    setBusy(true);
    try {
      const result = await api<{ state: LudoState; finished: boolean }>(`/ludo/matches/${id}/move`, {
        method: 'POST',
        body: { piece },
      });
      setState(result.state);
      if (result.finished) await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    const prompt = isPlaying
      ? 'مغادرة المباراة؟ ستُحسب خسارة وتخسر رسوم الدخول.'
      : 'إغلاق الغرفة والعودة إلى اللودو؟';
    if (!window.confirm(prompt)) return;
    try {
      await api(`/ludo/matches/${id}/leave`, { method: 'POST' });
    } catch {
      // Leaving a finished round is fine.
    }
    navigate('/ludo');
  };

  const sendMessage = async () => {
    const body = draft.trim();
    if (!body) return;
    setDraft('');
    try {
      await api(`/ludo/matches/${id}/messages`, { method: 'POST', body: { kind: 'text', body } });
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const copyCode = async () => {
    const code = detail?.match.code;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      toast.push('تم نسخ كود الغرفة', 'success');
    } catch {
      toast.push(`كود الغرفة: ${code}`, 'info');
    }
  };

  const shareInvite = async () => {
    const code = detail?.match.code;
    const url = `${window.location.origin}/ludo`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'TON LUDO GOLD',
          text: code ? `كود غرفتي ${code} — تعال نلعب لودو!` : 'تعال نلعب TON LUDO GOLD!',
          url,
        });
        return;
      }
      await navigator.clipboard.writeText(code ? `${code} — ${url}` : url);
      toast.push('تم نسخ دعوة اللعب', 'success');
    } catch {
      toast.push(code ? `كود الغرفة: ${code}` : url, 'info');
    }
  };

  if (!detail) {
    return (
      <div className="ludo-match-screen">
        <Spinner label="جاري فتح الطاولة…" />
      </div>
    );
  }

  const diceSkin = mySkin.dice ?? {};
  const seats = Array.from({ length: detail.match.maxPlayers }, (_, index) => {
    return players.find((player) => player.seat === index) ?? null;
  });

  return (
    <div className="ludo-match-screen" dir="rtl">
      <header className="lm-top">
        <button type="button" className="lm-icon-btn" onClick={() => void leave()} aria-label="رجوع">
          <Icon name="arrowLeft" size={17} />
        </button>

        <div className="lm-center">
          <span className="lm-title">TON LUDO GOLD</span>
          <span className={`lm-turn ${myTurn ? 'mine' : ''}`}>
            {isWaiting
              ? 'بانتظار اللاعبين'
              : isCancelled
                ? 'أُغلقت الغرفة'
                : isFinished
                ? 'انتهت المباراة'
                : myTurn
                  ? dice === null
                    ? 'دورك — ارمِ النرد'
                    : 'دورك — حرّك حجراً'
                  : `دور ${turnPlayer?.displayName ?? 'الخصم'}`}
          </span>
          {isPlaying ? <span className="lm-clock">{remaining}s</span> : null}
        </div>

        <button type="button" className="lm-icon-btn" onClick={() => setChatOpen(true)} aria-label="الدردشة">
          <Icon name="chat" size={17} />
          {unread > 0 ? <span className="lm-badge">{unread > 9 ? '9+' : unread}</span> : null}
        </button>
      </header>

      <div className="lm-players">
        {seats.map((player, index) => (
          <div
            key={player?.userId ?? `empty-${index}`}
            className={`lm-player ${player ? '' : 'empty'} ${
              player && detail.match.turnUserId === player.userId && isPlaying ? 'live' : ''
            }`}
            style={player ? { ['--seat' as string]: LUDO_COLOR_HEX[player.color] } : undefined}
          >
            {player ? (
              <>
                <Avatar user={{ displayName: player.displayName, avatarUrl: player.avatarUrl }} size={34} />
                <span className="lm-player-copy">
                  <b>{player.displayName}</b>
                  <span className="lm-player-meta">
                    {LUDO_COLOR_NAME[player.color]} • {state?.pieces?.[player.color]?.filter((pos) => pos >= 56).length ?? 0}/4
                  </span>
                </span>
              </>
            ) : (
              <span className="lm-seat-empty">
                <Icon name="users" size={15} /> مقعد فارغ
              </span>
            )}
          </div>
        ))}
      </div>

      {isWaiting ? (
        <section className="lm-waiting">
          <div className="lm-wait-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <b className="lm-wait-title">
            بانتظار اللاعبين… {players.length}/{detail.match.maxPlayers}
          </b>
          {detail.match.code ? (
            <button type="button" className="lm-code" onClick={() => void copyCode()}>
              <span className="tiny muted">كود الغرفة</span>
              <b>{detail.match.code}</b>
              <Icon name="copy" size={15} />
            </button>
          ) : (
            <p className="tiny muted">غرفة عامة — ستظهر للاعبين في قائمة الطاولات.</p>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => void shareInvite()}>
            <Icon name="send" size={15} /> دعوة صديق
          </button>
          <p className="tiny muted">تبدأ المباراة تلقائياً عند اكتمال المقاعد، وتُخصم الرسوم حينها فقط.</p>
        </section>
      ) : null}

      <div className="lm-board-wrap">
        <LudoBoard
          board={detail.board}
          state={state}
          players={players}
          myColor={myColor}
          movable={movable}
          onPiece={(piece) => void move(piece)}
          preview={!isPlaying}
        />
      </div>

      {isPlaying ? (
        <section className="lm-controls">
          <div className="lm-dice-box">
            <button
              type="button"
              className={`lm-dice ${myTurn && dice === null ? 'ready' : ''}`}
              onClick={() => void roll()}
              disabled={!myTurn || dice !== null || busy}
              aria-label="رمي النرد"
            >
              {dice ? (
                <svg viewBox="0 0 100 100" className="lm-dice-face">
                  <rect
                    x="4"
                    y="4"
                    width="92"
                    height="92"
                    rx="20"
                    fill={diceSkin.light ?? '#fffdf5'}
                    stroke={diceSkin.dark ?? '#c9a227'}
                    strokeWidth="6"
                  />
                  {DICE_PIPS[dice].map(([cx, cy], index) => (
                    <circle key={index} cx={cx} cy={cy} r="8.5" fill={diceSkin.dark ?? '#2a1440'} />
                  ))}
                </svg>
              ) : (
                <span className="lm-dice-idle">
                  <Icon name="sparkle" size={26} />
                </span>
              )}
            </button>
            <span className="lm-dice-hint">
              {myTurn
                ? dice === null
                  ? 'اضغط لرمي النرد'
                  : movable.length
                    ? 'اختر حجراً مضيئاً'
                    : 'لا حركة متاحة'
                : `بانتظار ${turnPlayer?.displayName ?? 'الخصم'}`}
            </span>
          </div>

          <div className="lm-meta">
            <span>
              <CurrencyIcon code="GOLD" size={13} /> رسوم {formatCoins(detail.match.entryFee)} • الجائزة{' '}
              {formatCoins(detail.match.prize)}
            </span>
            <span className="tiny muted">
              {state?.last
                ? `آخر حركة: ${LUDO_COLOR_NAME[state.last.color]} رمى ${state.last.dice}${
                    state.last.captured.length ? ' — أسر حجراً' : ''
                  }`
                : 'المباراة بدأت — دور اللاعب الأول'}
            </span>
          </div>
        </section>
      ) : null}

      {isCancelled ? (
        <section className="lm-result">
          <span className="lm-result-crown" aria-hidden="true">
            🚪
          </span>
          <h2>أُغلقت الغرفة</h2>
          <p className="tiny muted">لم تكتمل المقاعد أو غادر المنظّم — لم تُخصم أي رسوم.</p>
          <div className="lm-result-actions">
            <button type="button" className="btn btn-gold" onClick={() => navigate('/ludo')}>
              العودة إلى اللودو
            </button>
          </div>
        </section>
      ) : null}

      {isFinished ? (
        <section className="lm-result">
          <span className="lm-result-crown" aria-hidden="true">
            🏆
          </span>
          <h2>{winner ? `${winner.displayName} فاز!` : 'انتهت المباراة'}</h2>
          <p className="tiny muted">
            {detail.match.prize > 0
              ? `الجائزة ${formatCoins(detail.match.prize)} ذهب`
              : 'مباراة مجانية — الفوز يُحسب في سجلك وترتيبك'}
          </p>
          <div className="lm-result-actions">
            <button type="button" className="btn btn-gold" onClick={() => navigate('/ludo')}>
              طاولة جديدة
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => navigate('/games')}>
              قسم الألعاب
            </button>
          </div>
        </section>
      ) : null}

      <Sheet open={chatOpen} onClose={() => setChatOpen(false)} title="دردشة الطاولة">
        <div className="lm-chat" dir="rtl">
          <div className="lm-chat-list">
            {messages.length ? (
              messages.map((message) => {
                const author = players.find((player) => player.userId === message.userId);
                const mine = message.userId === me?.user.id;
                return (
                  <div key={message.id} className={`lm-chat-row ${mine ? 'mine' : ''}`}>
                    {!mine ? <Avatar user={author ?? null} size={26} /> : null}
                    <span className="lm-chat-bubble">
                      {!mine ? <b>{author?.displayName ?? 'لاعب'}</b> : null}
                      {message.body}
                    </span>
                  </div>
                );
              })
            ) : (
              <p className="tiny muted">لا رسائل بعد — قل مرحباً للاعبين.</p>
            )}
          </div>
          <div className="lm-chat-input">
            <input
              className="input"
              value={draft}
              maxLength={200}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void sendMessage();
              }}
              placeholder="اكتب رسالة…"
            />
            <button type="button" className="btn btn-gold" disabled={!draft.trim()} onClick={() => void sendMessage()}>
              <Icon name="send" size={16} />
            </button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
