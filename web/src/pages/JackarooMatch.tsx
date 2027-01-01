import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/realtime';
import { visibleInterval } from '../lib/timers';
import { Avatar, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { JackarooBoard } from '../components/jackaroo/JackarooBoard';
import { CardBack, PlayingCard } from '../components/jackaroo/PlayingCard';
import { AutoPlayBadge } from '../components/game/AutoPlayBadge';
import { RoyalCrown } from '../components/RoyalCrown';
import { RoyalCrownSheet } from '../components/RoyalCrownSheet';
import { useSmartAutoPlay } from '../lib/smartAutoPlay';
import { playCapture, playMove, playWin } from '../lib/ludoSound';
import { appLink, copyInvite } from '../lib/invite';
import {
  CARD_STEPS,
  JACKAROO_COLOR_HEX,
  JACKAROO_COLOR_NAME,
  legalMarbles,
  teamLabel,
  type JackarooCard,
  type JackarooColor,
  type JackarooDetail,
  type JackarooPlayer,
  type JackarooState,
} from '../lib/jackarooTypes';

const RULES: { title: string; body: string }[] = [
  { title: 'الهدف', body: 'أوصل قطعك الأربع إلى البيت قبل الفريق الآخر. الفريقان: الأزرق مع الأخضر، والأصفر مع الأحمر.' },
  { title: 'الورقة والخروج', body: 'الآس والملك يُخرجان قطعة من منطقتك. الملك يحرّك أيضاً 13 خطوة.' },
  { title: 'خطوات الأوراق', body: 'من 2 إلى 10 تحرّك بعددها، والولد 11، والملكة 12، والآس 1.' },
  { title: 'الإخراج', body: 'عندما تنزل على قطعة خصم تُرجعها إلى منطقتها. قطعة على خانة بدايتها آمنة، ولا تُخرج قطع شريكك.' },
  { title: 'البيت', body: 'الخانة الأخيرة تحتاج رقماً مضبوطاً؛ الزيادة غير مسموحة. من يكمل قطع فريقه الثماني يفوز.' },
  { title: 'التمرير', body: 'إن لم تحرّك أي ورقة في يدك، مرّر الدور بورقة واحدة واسحب بدلاً منها.' },
];

/**
 * The play table: the reference screen (dark green velvet, beige clover table, cards at
 * the bottom, opponents top-right, me bottom-left). Every card, marble and button is a
 * real move the server validates.
 */
export default function JackarooMatch() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { me } = useAuth();
  const { on } = useRealtime();
  const toast = useToast();

  const [detail, setDetail] = useState<JackarooDetail | null>(null);
  const [state, setState] = useState<JackarooState | null>(null);
  const [busy, setBusy] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  /** The crown panel opened from a player's crown (null = closed). */
  const [crownTier, setCrownTier] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [ended, setEnded] = useState(false);

  const load = useCallback(async () => {
    try {
      const payload = await api<JackarooDetail>(`/jackaroo/matches/${id}`);
      setDetail(payload);
      setState(payload.state);
      if (payload.match.status === 'finished') setEnded(true);
    } catch (error) {
      if ((error as { code?: string }).code !== 'not_a_player') {
        toast.push((error as Error).message, 'error');
      }
      navigate('/jackaroo');
    }
  }, [id, toast, navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(
    () =>
      on('jackaroo:update', (event) => {
        if (String(event.matchId) !== id) return;
        void load();
      }),
    [on, id, load]
  );

  useEffect(
    () =>
      on('jackaroo:ended', (event) => {
        if (String(event.matchId) !== id) return;
        setEnded(true);
        void load();
      }),
    [on, id, load]
  );

  // Safety net for a dropped socket: the table re-reads itself while a round is live.
  useEffect(() => {
    if (detail?.match.status !== 'playing') return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [detail?.match.status, load]);

  useEffect(() => visibleInterval(() => setNow(Date.now()), 1000), []);

  const myColor = detail?.myColor ?? null;
  const players = detail?.players ?? [];
  const myPlayer = players.find((player) => player.color === myColor) ?? null;
  const opponents = players.filter((player) => player.color !== myColor);
  const myTurn = Boolean(detail?.match.status === 'playing' && state && myColor && state.turn === myColor);

  // «اللعب الآلي الذكي»: the server plays my turns while I am away from the table.
  const autoPlay = useSmartAutoPlay({
    game: 'jackaroo',
    matchId: id,
    active: Boolean(detail?.match.status === 'playing' && myPlayer),
  });
  const pendingCard = state?.pending && state.pending.color === myColor ? state.pending.card : null;
  const legal = useMemo(
    () => (pendingCard && state && myColor ? legalMarbles(state.marbles, myColor, pendingCard) : []),
    [pendingCard, state, myColor]
  );
  const playableCards = useMemo(
    () => (state && myColor ? state.hand.filter((card) => legalMarbles(state.marbles, myColor, card).length > 0) : []),
    [state, myColor]
  );
  const turnPlayer = players.find((player) => player.color === state?.turn) ?? null;
  const deadline = detail?.match.turnDeadline ? new Date(detail.match.turnDeadline).getTime() : null;
  const secondsLeft = deadline ? Math.max(0, Math.round((deadline - now) / 1000)) : null;
  const winner = state?.winnerTeam ?? detail?.match.winnerTeam ?? null;

  const playCard = async (card: JackarooCard) => {
    if (busy || !myTurn || pendingCard || !state || !myColor) return;
    if (!legalMarbles(state.marbles, myColor, card).length) {
      toast.push('هذه الورقة لا تحرّك أي قطعة الآن', 'error');
      return;
    }
    setBusy(true);
    playMove();
    try {
      await api(`/jackaroo/matches/${id}/play`, { method: 'POST', body: { cardId: card.id } });
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const moveMarble = async (marble: number) => {
    if (busy || !pendingCard) return;
    setBusy(true);
    try {
      const result = await api<{ finished: boolean; captured: { color: JackarooColor }[]; last: JackarooState['last'] }>(
        `/jackaroo/matches/${id}/move`,
        { method: 'POST', body: { marble } }
      );
      if (result.captured?.length) playCapture();
      else if (result.last?.to === 65) playWin();
      else playMove();
      if (result.finished) {
        playWin();
        setEnded(true);
      }
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const passTurn = async () => {
    if (busy || !myTurn) return;
    setBusy(true);
    try {
      await api(`/jackaroo/matches/${id}/pass`, { method: 'POST', body: {} });
      toast.push('مرّرت الدور — لا ورقة تحرّك قطعة', 'info');
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    const live = detail?.match.status === 'playing';
    const prompt = live ? 'مغادرة المباراة؟ ستُحسب خسارة لفريقك.' : 'إغلاق الغرفة والعودة إلى جاكارو؟';
    if (!window.confirm(prompt)) return;
    try {
      await api(`/jackaroo/matches/${id}/leave`, { method: 'POST' });
    } catch {
      /* a finished table is fine to leave */
    }
    navigate('/jackaroo');
  };

  const invite = async () => {
    const code = detail?.match.code;
    const text = code
      ? `انضم إلى طاولة جاكارو — الرمز ${code}\n${appLink(`/jackaroo/${id}`)}`
      : `انضم إلى طاولتي في جاكارو\n${appLink(`/jackaroo/${id}`)}`;
    const copied = await copyInvite(text);
    toast.push(copied ? 'تم نسخ دعوة الطاولة' : text, copied ? 'success' : 'info');
  };

  const playerChip = (player: JackarooPlayer, mine: boolean) => {
    const active = state?.turn === player.color && detail?.match.status === 'playing';
    return (
      <div
        key={player.userId}
        className={`jkr-seat ${active ? 'is-active' : ''} ${mine ? 'is-mine' : ''}`}
        style={{ ['--seat' as string]: JACKAROO_COLOR_HEX[player.color] }}
      >
        <span className="jkr-seat-avatar">
          <Avatar user={{ displayName: player.displayName, avatarUrl: player.avatarUrl }} size={mine ? 54 : 40} />
          {player.royalTier ? (
            <RoyalCrown
              tier={player.royalTier}
              onClick={() => setCrownTier(player.royalTier ?? null)}
              label={`تاج ${player.displayName}`}
            />
          ) : null}
          {active ? <span className="jkr-seat-ring" aria-hidden="true" /> : null}
        </span>
        <span className="jkr-seat-info">
          <b>{mine ? 'أنت' : player.displayName}</b>
          <i>
            {JACKAROO_COLOR_NAME[player.color]} · {player.home}/4 في البيت
          </i>
        </span>
        {player.home > 0 ? (
          <span className="jkr-seat-home" aria-label={`${player.home} في البيت`}>
            <Icon name="crown" size={11} />
            {player.home}
          </span>
        ) : null}
      </div>
    );
  };

  if (!detail) {
    return (
      <div className="jkr-screen jkr-loading">
        <Spinner />
      </div>
    );
  }

  const waiting = detail.match.status === 'waiting';

  return (
    <div className="jkr-screen">
      <AutoPlayBadge auto={autoPlay.auto} restored={autoPlay.restored} />

      <header className="jkr-top">
        <button type="button" className="jkr-icon-btn" onClick={() => navigate('/jackaroo')} aria-label="رجوع">
          <Icon name="arrowRight" size={18} />
        </button>
        <span className="jkr-pill">
          <Icon name="eye" size={14} />
          <b>{players.length}</b>
          <span>لاعبون</span>
        </span>
        <button type="button" className="jkr-icon-btn" onClick={() => setRulesOpen(true)} aria-label="قواعد اللعبة">
          <Icon name="trophy" size={18} />
        </button>
        <button type="button" className="jkr-icon-btn" onClick={() => void leave()} aria-label="إعدادات الطاولة">
          <Icon name="settings" size={18} />
        </button>
      </header>

      <div className="jkr-opponents">{opponents.map((player) => playerChip(player, false))}</div>

      <div className="jkr-table">
        <JackarooBoard
          board={detail.board}
          state={state}
          players={players}
          myColor={myColor}
          legal={legal}
          onMarble={(marble) => void moveMarble(marble)}
          busy={busy}
        />
        {pendingCard ? (
          <div className="jkr-hint">
            اختر القطعة المضيئة لتحريكها بـ <b>{pendingCard.rank}</b>
          </div>
        ) : myTurn ? (
          <div className="jkr-hint">دورك — اختر ورقة</div>
        ) : (
          <div className="jkr-hint">
            دور {turnPlayer ? JACKAROO_COLOR_NAME[turnPlayer.color] : '—'}
            {turnPlayer && !turnPlayer.isBot ? ` · ${turnPlayer.displayName}` : ''}
          </div>
        )}
      </div>

      <div className="jkr-me-row">
        {myPlayer ? playerChip(myPlayer, true) : null}
        <div className="jkr-piles">
          <span className="jkr-pile">
            <CardBack count={state?.deckCount ?? 0} />
            <i>الحزمة</i>
          </span>
          <span className="jkr-pile">
            {state?.discardTop ? (
              <PlayingCard card={state.discardTop} size="sm" disabled />
            ) : (
              <span className="jkr-empty-pile" aria-hidden="true" />
            )}
            <i>المرمى</i>
          </span>
        </div>
      </div>

      <div className="jkr-hand">
        {(state?.hand ?? []).map((card) => (
          <PlayingCard
            key={card.id}
            card={card}
            selected={pendingCard?.id === card.id}
            dimmed={Boolean(myTurn && !pendingCard && !playableCards.some((item) => item.id === card.id))}
            disabled={!myTurn || Boolean(pendingCard) || busy}
            onClick={() => void playCard(card)}
          />
        ))}
        {!state?.hand.length ? <span className="jkr-hand-empty">لا أوراق — انتظر الدور</span> : null}
      </div>

      <div className="jkr-dock">
        <button type="button" className="jkr-dock-btn" onClick={() => toast.push('الصوت داخل الطاولة قريباً', 'info')} aria-label="المايك">
          <Icon name="micOff" size={18} />
        </button>
        <button type="button" className="jkr-dock-btn" onClick={() => toast.push('😀', 'info')} aria-label="ابتسامة">
          <Icon name="sparkle" size={18} />
        </button>
        <button type="button" className="jkr-dock-btn" onClick={() => void invite()} aria-label="دعوة صديق">
          <Icon name="chat" size={18} />
        </button>
        <span className="jkr-dock-spacer" />
        {myTurn && !pendingCard && !playableCards.length ? (
          <button type="button" className="jkr-pass" onClick={() => void passTurn()} disabled={busy}>
            تمرير الدور
          </button>
        ) : null}
        <span className={`jkr-timer ${secondsLeft !== null && secondsLeft <= 10 ? 'is-low' : ''}`}>
          <Icon name="clock" size={14} />
          <b>{secondsLeft === null ? '—' : `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}`}</b>
          <i>{myTurn ? 'دورك' : 'تخطي'}</i>
        </span>
      </div>

      {waiting ? (
        <div className="jkr-overlay">
          <div className="jkr-overlay-card">
            <h3>بانتظار اللاعبين</h3>
            <p>{players.length} من 4 لاعبين على الطاولة</p>
            {detail.match.code ? (
              <div className="jkr-code">
                <span>رمز الغرفة</span>
                <b>{detail.match.code}</b>
              </div>
            ) : null}
            <button type="button" className="jkr-primary" onClick={() => void invite()}>
              نسخ دعوة الطاولة
            </button>
            <button type="button" className="jkr-ghost" onClick={() => void leave()}>
              إغلاق الغرفة
            </button>
          </div>
        </div>
      ) : null}

      {ended && winner !== null && detail.match.status === 'finished' ? (
        <div className="jkr-overlay">
          <div className="jkr-overlay-card is-win">
            <Icon name="crown" size={34} />
            <h3>{myPlayer && myPlayer.team === winner ? 'فاز فريقك 🏆' : 'انتهت المباراة'}</h3>
            <p>{teamLabel(winner)}</p>
            <button type="button" className="jkr-primary" onClick={() => navigate('/jackaroo')}>
              العودة إلى جاكارو
            </button>
          </div>
        </div>
      ) : null}

      <Sheet open={rulesOpen} onClose={() => setRulesOpen(false)} title="قواعد جاكارو">
        <div className="jkr-rules">
          {RULES.map((rule) => (
            <div key={rule.title} className="jkr-rule">
              <b>{rule.title}</b>
              <p>{rule.body}</p>
            </div>
          ))}
          <div className="jkr-rule">
            <b>خطوات الأوراق</b>
            <p>
              {Object.entries(CARD_STEPS)
                .map(([rank, steps]) => `${rank} = ${steps}`)
                .join(' · ')}
            </p>
          </div>
        </div>
      </Sheet>

      <RoyalCrownSheet tier={crownTier} onClose={() => setCrownTier(null)} />
    </div>
  );
}
