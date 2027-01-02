import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/realtime';
import { visibleInterval } from '../lib/timers';
import { Avatar, formatCoins, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { useGameVoice } from '../lib/gameVoice';
import { carromSound } from '../lib/carromSound';
import {
  GAME_EMOJIS,
  type GameMessage,
  type MatchDetail,
  type MatchState,
  type StoneColor,
} from '../lib/gameTypes';
import { AutoPlayBadge } from '../components/game/AutoPlayBadge';
import { useSmartAutoPlay } from '../lib/smartAutoPlay';
import { GameBoard, type BoardAnimation } from '../components/game/GameBoard';
import { GameChat } from '../components/game/GameChat';
import { GameWinner } from '../components/game/GameWinner';
import { CarromLogo } from '../components/game/CarromLogo';
import { CurrencyIcon } from '../components/CurrencyIcon';

function clockText(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

/** «كيرم» table: two seats above, the carrom board in the middle, the wooden power bar and the dock. */
export default function GameMatch() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { me } = useAuth();
  const { on, send } = useRealtime();
  const toast = useToast();

  const [detail, setDetail] = useState<MatchDetail | null>(null);
  const [state, setState] = useState<MatchState | null>(null);
  const stateRef = useRef<MatchState | null>(null);
  const [animation, setAnimation] = useState<BoardAnimation | null>(null);
  const pendingRef = useRef<MatchState | null>(null);
  const [messages, setMessages] = useState<GameMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [ended, setEnded] = useState<{
    winnerId: string | null;
    refunded: boolean;
    scores: Record<StoneColor, number>;
  } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const chatOpenRef = useRef(false);
  const endedSoundRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const payload = await api<MatchDetail>(`/game/matches/${id}`);
      setDetail(payload);
      setMessages(payload.messages);
      const next = payload.match.state as MatchState;
      if (Array.isArray(next?.stones)) {
        setState(next);
        stateRef.current = next;
      }
      if (payload.match.status === 'playing') setEnded(null);
      if (payload.match.status === 'finished') {
        const finalState = payload.match.state as MatchState;
        setEnded({
          winnerId: payload.match.winnerId,
          refunded: false,
          scores: finalState?.scores ?? { white: 0, black: 0 },
        });
      }
    } catch (error) {
      toast.push((error as Error).message, 'error');
      navigate('/game');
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
    const offShot = on('game:shot', (data) => {
      if (String(data.matchId) !== id) return;
      const current = stateRef.current;
      if (!current) return;
      setAnimation({
        frames: data.frames as number[][],
        stones: current.stones,
        striker: current.striker,
        frameMs: Number(data.frameMs) || undefined,
      });
      pendingRef.current = data.state as MatchState;
    });
    const offMessage = on('game:message', (data) => {
      if (String(data.matchId) !== id) return;
      const message = data.message as GameMessage;
      setMessages((list) => [...list, message]);
      if (!chatOpenRef.current && message.userId !== me?.user.id) setUnread((count) => count + 1);
    });
    const offEnd = on('game:ended', (data) => {
      if (String(data.matchId) !== id) return;
      const scores = (data.scores as Record<StoneColor, number> | undefined) ?? stateRef.current?.scores;
      setEnded({
        winnerId: (data.winnerId as string | null) ?? null,
        refunded: Boolean(data.refunded),
        scores: scores ?? { white: 0, black: 0 },
      });
      void load();
    });
    const offMatched = on('game:matched', () => {
      void load();
    });
    return () => {
      offShot();
      offMessage();
      offEnd();
      offMatched();
    };
  }, [on, id, me?.user.id, load]);

  const handleAnimationEnd = useCallback(() => {
    if (pendingRef.current) {
      setState(pendingRef.current);
      stateRef.current = pendingRef.current;
      pendingRef.current = null;
    }
    setAnimation(null);
  }, []);

  useEffect(() => {
    if (!detail?.match.startedAt || detail.match.status !== 'playing') return;
    const started = new Date(detail.match.startedAt).getTime();
    const tick = () => setElapsed(Math.max(0, (Date.now() - started) / 1000));
    tick();
    return visibleInterval(tick, 1000);
  }, [detail?.match.startedAt, detail?.match.status]);

  const players = detail?.players ?? [];
  const myPlayer = players.find((player) => player.userId === me?.user.id) ?? null;
  const opponent = players.find((player) => player.userId !== me?.user.id) ?? null;
  const myColor = detail?.myColor ?? null;
  const myTurn = Boolean(state && myColor && state.turn === myColor && !ended);

  // «اللعب الآلي الذكي»: the server shoots my shots while I am away from the table.
  const autoPlay = useSmartAutoPlay({
    game: 'carrom',
    matchId: id,
    active: Boolean(detail?.match.status === 'playing' && myPlayer),
  });

  const voice = useGameVoice({ matchId: id, opponentId: opponent?.userId ?? null, on, send });

  useEffect(() => {
    if (voice.error) toast.push(voice.error, 'error');
  }, [voice.error, toast]);

  useEffect(() => {
    if (!ended || endedSoundRef.current) return;
    endedSoundRef.current = true;
    if (ended.winnerId && ended.winnerId === me?.user.id) carromSound.win();
    else carromSound.lose();
  }, [ended, me?.user.id]);

  const shoot = async (shot: { x: number; angle: number; power: number }) => {
    if (busy || !myTurn) return;
    setBusy(true);
    try {
      await api(`/game/matches/${id}/shoot`, { method: 'POST', body: shot });
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const sendText = async (body: string) => {
    try {
      await api(`/game/matches/${id}/messages`, { method: 'POST', body: { kind: 'text', body } });
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const sendEmoji = async (emoji: string) => {
    try {
      await api(`/game/matches/${id}/messages`, { method: 'POST', body: { kind: 'emoji', body: emoji } });
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const leave = async () => {
    if (detail?.match.status === 'playing' && !window.confirm('مغادرة المباراة؟ ستُحسب خسارة وتخسر رسوم الدخول.')) {
      return;
    }
    try {
      await api(`/game/matches/${id}/leave`, { method: 'POST' });
    } catch {
      // Leaving an already-finished match is fine.
    }
    voice.stop();
    navigate('/game');
  };

  const report = async () => {
    if (!opponent) return;
    try {
      await api(`/game/matches/${id}/report`, {
        method: 'POST',
        body: { targetId: opponent.userId, reason },
      });
      setReportOpen(false);
      setReason('');
      toast.push('تم إرسال البلاغ إلى الإدارة', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const rematch = async () => {
    try {
      const result = await api<{ matchId: string; status: string }>('/game/queue', {
        method: 'POST',
        body: { fee: detail?.match.entryFee },
      });
      navigate(result.status === 'playing' ? `/game/${result.matchId}` : '/game');
    } catch (error) {
      toast.push((error as Error).message, 'error');
      navigate('/game');
    }
  };

  if (!detail) {
    return (
      <div className="cr-screen">
        <Spinner label="جاري فتح الطاولة…" />
      </div>
    );
  }

  const waiting = detail.match.status === 'waiting';
  const winner = ended?.winnerId ? players.find((player) => player.userId === ended.winnerId) ?? null : null;
  const myScore = state?.scores[myColor ?? 'white'] ?? myPlayer?.score ?? 0;
  const rivalScore = state?.scores[myColor === 'black' ? 'white' : 'black'] ?? opponent?.score ?? 0;
  const queenNote =
    state?.queenState === 'pending' && state.queenPendingBy === myColor
      ? 'الملكة في يدك — غطّها بحجر من لونك الآن'
      : state?.queenState === 'pending'
        ? 'الملكة عند الخصم ولم يغطّها بعد'
        : '';

  return (
    <div className="cr-screen" dir="rtl">
      <span className="cr-glow" aria-hidden="true" />

      <AutoPlayBadge auto={autoPlay.auto} restored={autoPlay.restored} />

      <button type="button" className="cr-back" onClick={() => void leave()} aria-label="رجوع">
        <Icon name="arrowLeft" size={18} />
      </button>

      <header className="cr-hud">
        <div className={`cr-side ${myTurn ? 'live' : ''}`}>
          <span className="cr-face">
            <Avatar user={myPlayer} size={56} />
            <span className="cr-star">
              <Icon name="star" size={11} fill="currentColor" />
              {myPlayer?.level ?? 1}
            </span>
          </span>
          <span className="cr-name">{myPlayer?.displayName ?? 'أنت'}</span>
        </div>

        <div className="cr-coins">
          <span className="cr-coin-stack" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <b>{formatCoins(detail.gold)}</b>
        </div>

        <div className={`cr-side is-right ${!myTurn && !ended ? 'live' : ''}`}>
          <span className="cr-name">{opponent?.displayName ?? 'بانتظار…'}</span>
          <span className="cr-face">
            <Avatar user={opponent} size={56} />
            <span className="cr-star">
              <Icon name="star" size={11} fill="currentColor" />
              {opponent?.level ?? 1}
            </span>
          </span>
        </div>
      </header>

      <div className="cr-scores">
        <span className="cr-score">
          <b>{myScore}</b>
          <i className="cr-pip is-white" aria-hidden="true" />
        </span>
        <span className="cr-clock">{waiting ? 'بانتظار المنافس' : clockText(elapsed)}</span>
        <span className="cr-score is-right">
          <i className="cr-pip is-black" aria-hidden="true" />
          <b>{rivalScore}</b>
        </span>
      </div>

      {waiting ? (
        <div className="cr-waiting">
          <Spinner label="بانتظار انضمام صديقك…" />
          {detail.match.code ? (
            <div className="cr-code">
              <span className="tiny muted">كود الغرفة</span>
              <b>{detail.match.code}</b>
            </div>
          ) : null}
          <p className="tiny muted">تُخصم رسوم الدخول عند بدء المباراة فقط.</p>
        </div>
      ) : state ? (
        <GameBoard
          state={state}
          myColor={myColor}
          disabled={Boolean(ended) || busy}
          animation={animation}
          onAnimationEnd={handleAnimationEnd}
          onShoot={(shot) => void shoot(shot)}
        />
      ) : (
        <Spinner label="جاري تحميل الطاولة…" />
      )}

      {!waiting ? (
        <div className="cr-hint">
          {ended
            ? 'انتهت المباراة'
            : queenNote
              ? queenNote
              : myTurn
                ? 'اسحب القرص على خط الضرب، ثم اسحب على اللوحة لتحديد الاتجاه والقوة'
                : 'بانتظار ضربة الخصم…'}
        </div>
      ) : null}

      <div className="cr-dock">
        <button type="button" className="cr-round" onClick={() => setChatOpen(true)} aria-label="الدردشة">
          <Icon name="chat" size={26} />
          {unread > 0 ? <span className="cr-badge">{unread > 9 ? '9+' : unread}</span> : null}
        </button>

        <CarromLogo />

        <button type="button" className="cr-round" onClick={() => setMenuOpen(true)} aria-label="القائمة">
          <span className="cr-bars" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </button>
      </div>

      {ended ? (
        <GameWinner
          winner={winner}
          meId={me?.user.id ?? ''}
          prize={detail.match.prize}
          refunded={ended.refunded}
          scores={ended.scores}
          onRematch={() => void rematch()}
          onHome={() => navigate('/')}
        />
      ) : null}

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="قائمة الطاولة">
        <div className="cr-menu" dir="rtl">
          <div className="cr-menu-emojis">
            {GAME_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void sendEmoji(emoji);
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`cr-menu-row ${voice.active && !voice.muted ? 'on' : ''}`}
            onClick={() => {
              if (!voice.active) void voice.start();
              else voice.toggleMute();
            }}
            disabled={voice.starting || !opponent}
          >
            <Icon name={voice.active && !voice.muted ? 'mic' : 'micOff'} size={18} />
            {voice.active ? (voice.muted ? 'إلغاء كتم المايك' : 'كتم المايك') : 'تشغيل المايك'}
          </button>
          <button
            type="button"
            className={`cr-menu-row ${voice.remoteMuted ? 'on' : ''}`}
            onClick={() => voice.toggleRemoteMute()}
            disabled={!voice.active}
          >
            <Icon name={voice.remoteMuted ? 'volumeOff' : 'volume'} size={18} />
            {voice.remoteMuted ? 'إلغاء كتم الخصم' : 'كتم الخصم'}
          </button>
          <button
            type="button"
            className="cr-menu-row"
            onClick={() => {
              setMenuOpen(false);
              setReportOpen(true);
            }}
          >
            <Icon name="alert" size={18} /> الإبلاغ عن اللاعب
          </button>
          <button
            type="button"
            className="cr-menu-row danger"
            onClick={() => {
              setMenuOpen(false);
              void leave();
            }}
          >
            <Icon name="logout" size={18} /> مغادرة المباراة
          </button>
          <p className="cr-menu-fee">
            <CurrencyIcon code="GOLD" size={13} /> رسوم {detail.match.entryFee} • الجائزة {detail.match.prize}
          </p>
        </div>
      </Sheet>

      <GameChat
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        messages={messages}
        meId={me?.user.id ?? ''}
        players={players}
        onSendText={sendText}
        onSendEmoji={sendEmoji}
        onReport={() => {
          setChatOpen(false);
          setReportOpen(true);
        }}
      />

      <Sheet open={reportOpen} onClose={() => setReportOpen(false)} title="الإبلاغ عن اللاعب">
        <div className="game-join" dir="rtl">
          <textarea
            className="input"
            rows={3}
            maxLength={300}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="اكتب سبب البلاغ…"
          />
          <button type="button" className="btn btn-gold" disabled={!reason.trim()} onClick={() => void report()}>
            إرسال البلاغ
          </button>
        </div>
      </Sheet>
    </div>
  );
}
