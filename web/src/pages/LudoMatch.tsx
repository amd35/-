import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/realtime';
import { visibleInterval } from '../lib/timers';
import { Avatar, formatCoins, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { CurrencyIcon } from '../components/CurrencyIcon';
import { LudoBoard } from '../components/ludo/LudoBoard';
import { LudoDice3D } from '../components/ludo/LudoDice3D';
import { LudoVsScreen } from '../components/ludo/LudoVsScreen';
import { LudoWinEffects } from '../components/ludo/LudoWinEffects';
import type { LudoFxEvent } from '../components/ludo/LudoFxLayer';
import { LudoReactionLayer, LUDO_REACTIONS, type LudoReaction } from '../components/ludo/LudoReactions';
import { useLudoEffects } from '../lib/ludoFx';
import { appLink, copyInvite } from '../lib/invite';
import { useLudoVoice } from '../lib/ludoVoice';
import { playCapture, playDiceLand, playDiceRoll, playHome, playMove, playWin } from '../lib/ludoSound';
import {
  cellFor,
  LUDO_COLOR_HEX,
  LUDO_COLOR_NAME,
  LUDO_HOME_SPOT,
  type LudoColor,
  type LudoMatchDetail,
  type LudoMessage,
  type LudoPlayer,
  type LudoState,
} from '../lib/ludoTypes';

/**
 * Turn the board so the viewer's own base sits in the bottom-left corner (the seat
 * the blue base occupies on the untouched board), with the opponents around it.
 */
const BOARD_ROTATION: Record<LudoColor, number> = { green: -90, blue: 90, red: 180, yellow: 0 };

/** Screen corners, clockwise from the top-left. */
const CORNERS = ['tl', 'tr', 'br', 'bl'] as const;
type Corner = (typeof CORNERS)[number];

/** Base corner of each colour on the untouched board (green TL, red TR, blue BR, yellow BL). */
const BASE_CORNER: Record<LudoColor, number> = { green: 0, red: 1, blue: 2, yellow: 3 };

/**
 * The corner a colour's player card belongs to on screen. The board is turned so the
 * viewer's own base is bottom-left, so every card sits over its own base on every
 * device instead of a fixed slot that can show a player in the wrong seat.
 */
function cornerFor(color: LudoColor, myColor: LudoColor | null): Corner {
  const rotate = myColor ? BOARD_ROTATION[myColor] / 90 : 0;
  return CORNERS[(BASE_CORNER[color] + rotate + 4) % 4];
}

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

export default function LudoMatch() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { me } = useAuth();
  const { on, send, connected } = useRealtime();
  const toast = useToast();

  const [detail, setDetail] = useState<LudoMatchDetail | null>(null);
  const [state, setState] = useState<LudoState | null>(null);
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<LudoMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);
  const [rankOpen, setRankOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profilePlayer, setProfilePlayer] = useState<LudoPlayer | null>(null);
  const [draft, setDraft] = useState('');
  const [unread, setUnread] = useState(0);
  const [watchers, setWatchers] = useState(0);
  const [trayOpen, setTrayOpen] = useState(false);
  const [reactions, setReactions] = useState<LudoReaction[]>([]);
  const [now, setNow] = useState(Date.now());
  const [deadline, setDeadline] = useState<number | null>(null);
  const chatOpenRef = useRef(false);
  const lastRefresh = useRef(0);
  const statusRef = useRef<string>('');
  const turnSecondsRef = useRef(25);

  const [fxOn, setFxOn] = useLudoEffects();
  const [rolling, setRolling] = useState(false);
  const [diceFace, setDiceFace] = useState<number | null>(null);
  const [fx, setFx] = useState<LudoFxEvent[]>([]);
  const fxId = useRef(0);
  const playersRef = useRef<LudoPlayer[]>([]);
  const reactionId = useRef(0);
  const fxKey = useRef('');
  const fxSeen = useRef(false);
  const shownDice = useRef(0);
  const lastMoveKey = useRef('');
  const rollTimer = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const payload = await api<LudoMatchDetail>(`/ludo/matches/${id}`);
      setDetail(payload);
      setMessages(payload.messages);
      setWatchers(Number(payload.watchers) || 0);
      const next = payload.match.state as LudoState;
      if (next && Array.isArray(next.pieces?.green)) setState(next);
      if (payload.match.status === 'waiting') setState(null);
      statusRef.current = payload.match.status;
      turnSecondsRef.current = payload.match.turnSeconds || 25;
      setDeadline(payload.match.turnDeadline ? new Date(payload.match.turnDeadline).getTime() : null);
    } catch (error) {
      // A table that was just closed under us is not an error worth a red toast.
      if ((error as { code?: string }).code !== 'not_a_player') {
        toast.push((error as Error).message, 'error');
      }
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
    return visibleInterval(() => setNow(Date.now()), 1000);
  }, []);

  // The die always settles on the number the server rolled — never a client guess.
  // A roll and the move that follows can arrive in the same batch (the server's own
  // turn loop does exactly that), so the value is read from the pending dice first
  // and from the last server move otherwise.
  useEffect(() => {
    const move = state?.last;
    const moveKey = move ? `${move.color}-${move.piece}-${move.from}-${move.to}-${move.dice}` : '';
    const isNewMove = moveKey !== lastMoveKey.current;
    lastMoveKey.current = moveKey;

    const rolled = state?.dice ?? (isNewMove ? move?.dice ?? null : null);
    if (rolled === null || rolled === shownDice.current) return;
    shownDice.current = rolled;
    setDiceFace(rolled);
    if (rolling) return;
    setRolling(true);
    // The settle timer lives in a ref: a later render must not cancel it, or the
    // die would keep tumbling and never show its number.
    if (rollTimer.current) window.clearTimeout(rollTimer.current);
    rollTimer.current = window.setTimeout(() => setRolling(false), 620);
  }, [state?.dice, state?.last, rolling]);

  useEffect(
    () => () => {
      if (rollTimer.current) window.clearTimeout(rollTimer.current);
    },
    []
  );

  // Capture explosions and home-entry light, for my move and the opponents'.
  useEffect(() => {
    const last = state?.last;
    const board = detail?.board;
    if (!board) return;
    const key = last ? `${state?.v}-${last.color}-${last.piece}-${last.to}-${last.dice}` : '';
    // Opening a table mid-round must not replay the last capture as if it just happened.
    if (!fxSeen.current) {
      fxSeen.current = true;
      fxKey.current = key;
      return;
    }
    if (!last || fxKey.current === key) return;
    fxKey.current = key;
    // Every move clacks, whoever played it; bursts and chimes follow below.
    playMove();
    if (!fxOn) return;

    const events: LudoFxEvent[] = [];
    const destination = last.to >= 56 ? LUDO_HOME_SPOT[last.color] : cellFor(board, last.color, last.to);
    if (last.captured.length && destination) {
      fxId.current += 1;
      events.push({
        id: fxId.current,
        kind: 'capture',
        x: destination[0] + 0.5,
        y: destination[1] + 0.5,
        color: LUDO_COLOR_HEX[last.color],
      });
      playCapture();
    }
    if (last.to >= 56) {
      fxId.current += 1;
      const [hx, hy] = LUDO_HOME_SPOT[last.color];
      events.push({ id: fxId.current, kind: 'home', x: hx, y: hy, color: LUDO_COLOR_HEX[last.color] });
      playHome();
    }
    // A piece stepping out of its base gets the mover's own «دخول القطع» effect.
    if (last.from < 0 && last.to >= 0 && destination) {
      const entry = playersRef.current.find((player) => player.color === last.color)?.skin.entry;
      fxId.current += 1;
      events.push({
        id: fxId.current,
        kind: 'entry',
        x: destination[0] + 0.5,
        y: destination[1] + 0.5,
        color: entry?.glow ?? LUDO_COLOR_HEX[last.color],
      });
    }
    if (!events.length) return;
    const ids = new Set(events.map((event) => event.id));
    setFx((list) => [...list, ...events]);
    window.setTimeout(() => setFx((list) => list.filter((event) => !ids.has(event.id))), 1500);
  }, [state?.last, state?.v, detail?.board, fxOn]);

  useEffect(() => {
    if (detail?.match.status === 'finished') playWin();
  }, [detail?.match.status]);

  /** Throws one emoji on screen and forgets it once its flight is over. */
  const pushReaction = useCallback((emoji: string, name: string, mine: boolean) => {
    reactionId.current += 1;
    const item: LudoReaction = { id: reactionId.current, emoji, name, mine };
    setReactions((list) => [...list.slice(-9), item]);
    window.setTimeout(
      () => setReactions((list) => list.filter((entry) => entry.id !== item.id)),
      2200
    );
  }, []);

  const throwReaction = (emoji: string) => {
    pushReaction(emoji, me?.user.displayName ?? 'أنت', true);
    send('ludo:reaction', { matchId: id, emoji });
  };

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
    const offReaction = on('ludo:reaction', (event) => {
      if (String(event.matchId) !== id) return;
      const emoji = String(event.emoji || '');
      if (!emoji) return;
      pushReaction(emoji, String(event.name || 'لاعب'), false);
    });
    return () => {
      offUpdate();
      offEnd();
      offMessage();
      offReaction();
    };
  }, [on, id, load, me?.user.id, pushReaction]);

  // Live viewer counter: the table registers this socket as a viewer while it is
  // open, and the server pushes the new count to everyone watching the match.
  useEffect(() => {
    const offWatchers = on('ludo:watchers', (event) => {
      if (String(event.matchId) !== id) return;
      setWatchers(Number(event.count) || 0);
    });
    return offWatchers;
  }, [on, id]);

  useEffect(() => {
    if (!connected) return undefined;
    send('ludo:watch', { matchId: id });
    return () => send('ludo:unwatch', { matchId: id });
  }, [connected, id, send]);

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

  // The turn colour is the board's own truth, so the indicator can never point at a
  // different player than the one the server is waiting for.
  const turnColor = isPlaying ? state?.turn ?? null : null;
  const turnPlayer =
    players.find((player) => player.color === turnColor) ??
    players.find((player) => player.userId === detail?.match.turnUserId) ??
    null;
  const winner = players.find((player) => player.userId === detail?.match.winnerId) ?? null;
  const myPlayer = players.find((player) => player.userId === me?.user.id) ?? null;

  /**
   * One card per real seat, each in the corner of its own base. A repeated account
   * or a colour claimed twice is dropped, and an empty seat renders no card at all.
   */
  const seats = useMemo(() => {
    const seenUser = new Set<string>();
    const seenColor = new Set<LudoColor>();
    return players
      .filter((player) => {
        if (seenUser.has(player.userId) || seenColor.has(player.color)) return false;
        seenUser.add(player.userId);
        seenColor.add(player.color);
        return true;
      })
      .map((player) => ({ player, corner: cornerFor(player.color, myColor) }));
  }, [players, myColor]);
  const mySkin = myPlayer?.skin ?? {};
  playersRef.current = players;
  // The equipped «خلفية الطاولة» is a real artwork behind the board, per member.
  const tableStyle = mySkin.table?.image
    ? ({ ['--ludo-table' as string]: `url(${mySkin.table.image})` } as React.CSSProperties)
    : undefined;
  const opponents = players.filter((player) => player.userId !== me?.user.id);
  const rerollCost = detail?.match.rerollCost ?? 2;
  const rerollSpent = detail?.match.rerollSpent ?? 0;
  const rerollCap = detail?.match.rerollCap ?? 100;
  const rerollLeft = Math.max(0, rerollCap - rerollSpent);
  const rerollLocked = rerollSpent + rerollCost > rerollCap;

  const voice = useLudoVoice({
    matchId: id,
    meId: me?.user.id ?? null,
    peers: opponents.map((player) => player.userId),
    send,
    on,
  });

  useEffect(() => {
    if (voice.error) toast.push(voice.error, 'error');
  }, [voice.error, toast]);

  // Safety net for a dropped socket: while a round is live the board re-reads the
  // server every few seconds, so a missed event never leaves the table frozen.
  useEffect(() => {
    if (!isPlaying) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [isPlaying, load]);

  const roll = async () => {
    if (busy || !myTurn || dice !== null) return;
    setBusy(true);
    setRolling(true);
    playDiceRoll();
    const startedAt = performance.now();
    try {
      const result = await api<{ state: LudoState; passed: boolean; dice?: number }>(
        `/ludo/matches/${id}/roll`,
        { method: 'POST' }
      );
      setState(result.state);
      const landed = result.dice ?? result.state.dice ?? null;
      if (landed) {
        shownDice.current = landed;
        setDiceFace(landed);
        const wait = Math.max(0, 640 - (performance.now() - startedAt));
        window.setTimeout(() => playDiceLand(landed), wait);
      }
      if (result.passed) toast.push('لا توجد حركة بهذا الرقم — انتقل الدور', 'info');
    } catch (error) {
      toast.push((error as Error).message, 'error');
      // The server refused (turn already passed or a dice was still pending):
      // pull the real board so the die never stays stuck on a dead turn.
      void load();
    } finally {
      setBusy(false);
      setRolling(false);
    }
  };

  /** Paid re-roll: swaps the dice on the table for a fresh one for a few diamonds. */
  const reroll = async () => {
    if (busy || !myTurn || dice === null) return;
    setBusy(true);
    setRolling(true);
    playDiceRoll();
    try {
      const result = await api<{
        state: LudoState;
        passed: boolean;
        dice?: number;
        diamonds?: number;
        rerollSpent?: number;
      }>(`/ludo/matches/${id}/reroll`, { method: 'POST' });
      setState(result.state);
      const landed = result.dice ?? result.state.dice ?? null;
      if (landed) {
        shownDice.current = landed;
        setDiceFace(landed);
      }
      setDetail((current) =>
        current
          ? {
              ...current,
              diamonds: typeof result.diamonds === 'number' ? result.diamonds : current.diamonds,
              match: {
                ...current.match,
                rerollSpent: result.rerollSpent ?? current.match.rerollSpent,
              },
            }
          : current
      );
      if (result.passed) toast.push('لا توجد حركة بهذا الرقم — انتقل الدور', 'info');
    } catch (error) {
      toast.push((error as Error).message, 'error');
      void load();
    } finally {
      setBusy(false);
      setRolling(false);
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
      void load();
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
    if (await copyInvite(code)) toast.push('تم نسخ كود الغرفة', 'success');
    else toast.push(`كود الغرفة: ${code}`, 'info');
  };

  /**
   * The invite is copied and stays in the app: `navigator.share()` would hand it to
   * the Android chooser («فتح باستخدام») and pull the player out of the table.
   */
  const shareInvite = async () => {
    const code = detail?.match.code;
    const link = appLink('/ludo');
    const text = code ? `كود غرفتي ${code} — تعال نلعب لودو! ${link}` : `تعال نلعب TON LUDO GOLD! ${link}`;
    if (await copyInvite(text)) {
      toast.push(code ? 'تم نسخ الدعوة — الصقها في دردشة صديقك' : 'تم نسخ رابط اللعبة', 'success');
    } else {
      toast.push(code ? `كود الغرفة: ${code}` : link, 'info');
    }
  };

  const addFriend = async (userId: string) => {
    try {
      const result = await api<{ status: string }>(`/users/${userId}/friend`, { method: 'POST' });
      toast.push(result.status === 'accepted' ? 'تمت الصداقة ✅' : 'أُرسل طلب الصداقة ✅', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  /** Seats the computer player in the free seats and starts the table. */
  const addBot = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api(`/ludo/matches/${id}/bot`, { method: 'POST' });
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!detail) {
    return (
      <div className="ludo-match-screen lg-table">
        <Spinner label="جاري فتح الطاولة…" />
      </div>
    );
  }

  const diceSkin = turnPlayer?.skin.dice ?? mySkin.dice ?? {};
  const ranking = [...players].sort(
    (a, b) =>
      (state?.pieces?.[b.color]?.filter((pos) => pos >= 56).length ?? 0) -
      (state?.pieces?.[a.color]?.filter((pos) => pos >= 56).length ?? 0)
  );

  /** One player's card, pinned over the corner its own base sits in. */
  const seatCard = (player: LudoPlayer, corner: Corner) => {
    const live = isPlaying && turnColor === player.color;
    const mine = player.userId === me?.user.id;
    const home = state?.pieces?.[player.color]?.filter((pos) => pos >= 56).length ?? 0;
    return (
      <div key={player.userId} className={`lm-slot lm-slot-${corner}`}>
        {live ? (
          <span className="lm-turn-pin" role="status" aria-live="polite">
            <i aria-hidden="true" />
            {mine ? 'دورك' : `دور ${player.displayName}`}
            <b>{remaining}s</b>
          </span>
        ) : null}
        <div
          className={`lm-seat ${live ? 'live' : ''} ${player.userId === me?.user.id ? 'mine' : ''}`}
          style={{ ['--seat' as string]: LUDO_COLOR_HEX[player.color] }}
        >
          <button
            type="button"
            className="lm-seat-avatar"
            onClick={() => (player.isBot ? undefined : setProfilePlayer(player))}
            disabled={player.isBot}
            aria-label={`بيانات ${player.displayName}`}
          >
            <Avatar user={{ displayName: player.displayName, avatarUrl: player.avatarUrl }} size={30} />
          </button>
          <span className="lm-seat-copy">
            <b>
              {player.displayName}
              {player.userId === me?.user.id ? ' (أنت)' : ''}
            </b>
            <span>
              {player.isBot ? 'آلي · ' : ''}
              {LUDO_COLOR_NAME[player.color]} • {home}/4
            </span>
          </span>
          <span className="lm-seat-die">
            <LudoDice3D
              mini
              value={player.color === turnColor ? diceFace : null}
              art={player.skin.dice}
              seatColor={LUDO_COLOR_HEX[player.color]}
              size={22}
            />
          </span>
          {voice.theirMute[player.userId] || voice.blocked[player.userId] ? (
            <span className="lm-player-mute" title="المايك مكتوم">
              <Icon name="volumeOff" size={12} />
            </span>
          ) : null}
        </div>
      </div>
    );
  };

  const turnText = isWaiting
    ? 'بانتظار اللاعبين'
    : isCancelled
      ? 'أُغلقت الغرفة'
      : isFinished
        ? 'انتهت المباراة'
        : myTurn
          ? dice === null
            ? 'دورك — ارمِ النرد'
            : 'دورك — حرّك حجراً'
          : `دور ${turnPlayer?.displayName ?? 'الخصم'}`;

  return (
    <div className={`ludo-match-screen lg-table ${mySkin.table?.image ? 'has-table-art' : ''}`} dir="rtl" style={tableStyle}>
      <LudoReactionLayer items={reactions} />

      <header className="lm-top">
        <div className="lm-top-actions">
          <button type="button" className="lm-icon-btn" onClick={() => setRankOpen(true)} aria-label="الترتيب">
            <Icon name="star" size={16} />
          </button>
          <button type="button" className="lm-icon-btn" onClick={() => setSettingsOpen(true)} aria-label="إعدادات الطاولة">
            <Icon name="settings" size={16} />
          </button>
          {myPlayer ? (
            <button
              type="button"
              className="lm-me-avatar"
              style={{ ['--seat' as string]: LUDO_COLOR_HEX[myPlayer.color] }}
              onClick={() => setProfilePlayer(myPlayer)}
              aria-label="ملفي في الطاولة"
            >
              <Avatar user={{ displayName: myPlayer.displayName, avatarUrl: myPlayer.avatarUrl }} size={30} />
              <span
                className="lm-gift-badge"
                role="button"
                tabIndex={0}
                aria-label="الاسمايلات"
                onClick={(event) => {
                  event.stopPropagation();
                  setTrayOpen((open) => !open);
                }}
              >
                <Icon name="gift" size={9} />
              </span>
            </button>
          ) : null}
        </div>

        <div className="lm-center">
          <button
            type="button"
            className="lm-eye"
            onClick={() => setTableOpen(true)}
            aria-label={`الأشخاص على الطاولة — عدد المشاهدين الآن: ${watchers}`}
          >
            <Icon name="eye" size={12} />
            <span className="lm-eye-live">
              <i aria-hidden="true" />
              {watchers}
            </span>
            <span className="lm-eye-sep" aria-hidden="true">
              •
            </span>
            <span>{players.length} على الطاولة</span>
          </button>
          <span className={`lm-turn ${myTurn ? 'mine' : ''}`}>{turnText}</span>
          {isPlaying ? <span className="lm-clock">{remaining}s</span> : null}
        </div>

        <button type="button" className="lm-icon-btn" onClick={() => void leave()} aria-label="رجوع">
          <Icon name="arrowLeft" size={16} />
        </button>
      </header>

      {isWaiting || isCancelled ? (
        <LudoVsScreen
          players={players}
          maxPlayers={detail.match.maxPlayers}
          meId={me?.user.id ?? null}
          code={detail.match.code ?? null}
          entryFee={detail.match.entryFee}
          prize={detail.match.prize}
          isHost={Boolean(myPlayer?.isHost)}
          busy={busy}
          onAddBot={() => void addBot()}
          onShare={() => void shareInvite()}
          onCopy={() => void copyCode()}
          onLeave={() => void leave()}
          onPlayer={(player) => setProfilePlayer(player)}
        />
      ) : (
        <>
          {/* One card per seat, pinned over the corner its own base occupies; an
              empty seat renders nothing, so no name can land on the wrong corner. */}
          <div className="lm-stage" dir="ltr">
            {seats.map(({ player, corner }) => seatCard(player, corner))}
            <div className="lm-board-wrap">
              <LudoBoard
                board={detail.board}
                state={state}
                players={players}
                myColor={myColor}
                movable={movable}
                onPiece={(piece) => void move(piece)}
                preview={!isPlaying}
                fx={fx}
                rotate={myColor ? BOARD_ROTATION[myColor] : 0}
                cover={mySkin.board}
              />
            </div>
          </div>

          {isPlaying ? (
            <section className="lm-controls">
              <div className="lm-dice-row">
                <LudoDice3D
                  value={diceFace}
                  rolling={rolling}
                  art={diceSkin}
                  rollArt={turnPlayer?.skin.roll ?? mySkin.roll}
                  seatColor={LUDO_COLOR_HEX[turnPlayer?.color ?? myColor ?? 'green']}
                  size={62}
                  ready={myTurn && dice === null}
                  disabled={!myTurn || dice !== null || busy}
                  onClick={() => void roll()}
                />
                <button
                  type="button"
                  className="lm-reroll"
                  onClick={() => void reroll()}
                  disabled={!myTurn || dice === null || busy || rerollLocked}
                >
                  <Icon name="refresh" size={14} />
                  <span>{rerollLocked ? 'انتهى حد الرمي' : 'إعادة الرمي'}</span>
                  <b>
                    {rerollCost} <CurrencyIcon code="DIAMOND" size={12} />
                  </b>
                  <span className="lm-reroll-left">متبقي {rerollLeft}</span>
                </button>
              </div>
              <span className="lm-dice-hint">
                {myTurn
                  ? dice === null
                    ? 'اضغط النرد لترمي'
                    : movable.length
                      ? 'اختر حجراً مضيئاً'
                      : 'لا حركة متاحة'
                  : `بانتظار ${turnPlayer?.displayName ?? 'الخصم'}`}
              </span>
            </section>
          ) : null}

          {myPlayer && !isCancelled ? (
            <div className="lm-actions">
              {trayOpen ? (
                <div className="lm-react-tray" role="group" aria-label="الاسمايلات">
                  {LUDO_REACTIONS.map((item) => (
                    <button
                      key={item.emoji}
                      type="button"
                      className="lm-react-chip"
                      onClick={() => throwReaction(item.emoji)}
                      aria-label={item.label}
                      title={item.label}
                    >
                      <span aria-hidden="true">{item.emoji}</span>
                    </button>
                  ))}
                </div>
              ) : null}
              {isPlaying ? (
                <button
                  type="button"
                  className={`lm-act ${voice.active ? (voice.micOn ? 'mic-on' : 'mic-off') : ''}`}
                  onClick={() => (voice.active ? voice.toggleMic() : void voice.start())}
                  aria-pressed={voice.active && voice.micOn}
                  aria-label="المايك"
                  title={voice.active ? (voice.micOn ? 'المايك يعمل' : 'المايك مكتوم') : 'تشغيل المايك'}
                >
                  <Icon name={voice.active && !voice.micOn ? 'micOff' : 'mic'} size={17} />
                </button>
              ) : null}
              <button type="button" className="lm-act" onClick={() => setChatOpen(true)} aria-label="الدردشة">
                <Icon name="chat" size={17} />
                {unread > 0 ? <span className="lm-badge">{unread > 9 ? '9+' : unread}</span> : null}
              </button>
              <button
                type="button"
                className={`lm-act ${trayOpen ? 'on' : ''}`}
                onClick={() => setTrayOpen((open) => !open)}
                aria-pressed={trayOpen}
                aria-label="الاسمايلات"
                title="اسمايلات"
              >
                <span className="lm-act-emoji" aria-hidden="true">
                  😀
                </span>
              </button>
            </div>
          ) : null}
        </>
      )}

      {isFinished ? (
        <section className="lm-result win">
          {fxOn ? <LudoWinEffects art={mySkin.effect} /> : null}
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

      <Sheet open={rankOpen} onClose={() => setRankOpen(false)} title="الترتيب على الطاولة">
        <div className="lm-watchers" dir="rtl">
          <p className="tiny muted">
            الجائزة {detail.match.prize > 0 ? `${formatCoins(detail.match.prize)} ذهب` : 'مجاناً'} • عملات الدخول{' '}
            {detail.match.entryFee > 0 ? `${formatCoins(detail.match.entryFee)} ذهب` : 'مجاناً'}
          </p>
          {ranking.map((player, index) => (
            <button
              key={player.userId}
              type="button"
              className="lm-watcher"
              onClick={() => {
                if (player.isBot) return;
                setRankOpen(false);
                setProfilePlayer(player);
              }}
            >
              <span className="ludo-rank">{index + 1}</span>
              <Avatar user={{ displayName: player.displayName, avatarUrl: player.avatarUrl }} size={32} />
              <span className="lm-watcher-main">
                <b>
                  {player.displayName}
                  {player.userId === me?.user.id ? ' (أنت)' : ''}
                </b>
                <span className="tiny muted">
                  {LUDO_COLOR_NAME[player.color]} •{' '}
                  {state?.pieces?.[player.color]?.filter((pos) => pos >= 56).length ?? 0}/4 في البيت
                </span>
              </span>
              {player.isBot ? <span className="lm-watcher-tag">آلي</span> : null}
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title="إعدادات الطاولة">
        <div className="lm-profile" dir="rtl" style={{ alignItems: 'stretch', textAlign: 'start' }}>
          <p className="tiny muted">
            {detail.match.mode === 'private' ? 'غرفة خاصة' : 'غرفة عامة'} • {detail.match.maxPlayers} لاعبين •{' '}
            {detail.match.entryFee > 0 ? `${formatCoins(detail.match.entryFee)} ذهب للدخول` : 'دخول مجاني'}
            {detail.match.code ? ` • الكود ${detail.match.code}` : ''}
          </p>
          <button type="button" className="btn btn-ghost" onClick={() => setFxOn(!fxOn)} aria-pressed={fxOn}>
            <Icon name={fxOn ? 'volume' : 'volumeOff'} size={15} /> المؤثرات {fxOn ? 'مفعّلة' : 'متوقفة'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setTableOpen(true)}>
            <Icon name="eye" size={15} /> الأشخاص على الطاولة ({watchers} مشاهد)
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => void shareInvite()}>
            <Icon name="copy" size={15} /> نسخ دعوة صديق
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => void leave()}>
            <Icon name="logout" size={15} /> {isPlaying ? 'مغادرة (خسارة)' : 'إغلاق الغرفة'}
          </button>
        </div>
      </Sheet>

      <Sheet open={Boolean(profilePlayer)} onClose={() => setProfilePlayer(null)} title="بيانات اللاعب">
        {profilePlayer ? (
          <div className="lm-profile" dir="rtl">
            <Avatar user={{ displayName: profilePlayer.displayName, avatarUrl: profilePlayer.avatarUrl }} size={76} />
            <b>{profilePlayer.displayName}</b>
            <span className="tiny muted">
              {LUDO_COLOR_NAME[profilePlayer.color]} •{' '}
              {state?.pieces?.[profilePlayer.color]?.filter((pos) => pos >= 56).length ?? 0}/4
            </span>
            <div className="lm-profile-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => navigate(`/u/${profilePlayer.userId}`)}
              >
                <Icon name="user" size={15} /> الملف الشخصي
              </button>
              <button type="button" className="btn btn-gold" onClick={() => void addFriend(profilePlayer.userId)}>
                <Icon name="users" size={15} /> إضافة صديق
              </button>
              <button
                type="button"
                className={`btn btn-ghost ${voice.blocked[profilePlayer.userId] ? 'on' : ''}`}
                disabled={!voice.active}
                onClick={() => voice.toggleBlock(profilePlayer.userId)}
              >
                <Icon name={voice.blocked[profilePlayer.userId] ? 'volume' : 'volumeOff'} size={15} />
                {voice.blocked[profilePlayer.userId] ? 'إلغاء كتم الصوت' : 'كتم الصوت'}
              </button>
            </div>
          </div>
        ) : null}
      </Sheet>

      <Sheet open={tableOpen} onClose={() => setTableOpen(false)} title="الأشخاص على الطاولة">
        <div className="lm-watchers" dir="rtl">
          <p className="tiny muted">
            {detail.match.mode === 'private'
              ? 'طاولة خاصة — من يملك الكود فقط يمكنه مشاهدتها.'
              : 'طاولة عامة — يمكن لأي لاعب مشاهدتها من ساحة اللودو.'}
          </p>
          {players.map((player) => (
            <button
              key={player.userId}
              type="button"
              className="lm-watcher"
              onClick={() => {
                if (player.isBot) return;
                setTableOpen(false);
                setProfilePlayer(player);
              }}
            >
              <Avatar user={{ displayName: player.displayName, avatarUrl: player.avatarUrl }} size={34} />
              <span className="lm-watcher-main">
                <b>
                  {player.displayName}
                  {player.userId === me?.user.id ? ' (أنت)' : ''}
                </b>
                <span className="tiny muted">
                  {LUDO_COLOR_NAME[player.color]} •{' '}
                  {state?.pieces?.[player.color]?.filter((pos) => pos >= 56).length ?? 0}/4
                </span>
              </span>
              {player.isBot ? <span className="lm-watcher-tag">آلي</span> : null}
              {player.isHost ? <span className="lm-watcher-tag">المضيف</span> : null}
              <Icon name="arrowLeft" size={15} />
            </button>
          ))}
        </div>
      </Sheet>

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
