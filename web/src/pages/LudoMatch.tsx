import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/realtime';
import { visibleInterval } from '../lib/timers';
import { Avatar, formatCoins, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { LudoBoard } from '../components/ludo/LudoBoard';
import { LudoDice3D } from '../components/ludo/LudoDice3D';
import { RoyalDiceSix } from '../components/ludo/RoyalDiceSix';
import { LudoVsScreen } from '../components/ludo/LudoVsScreen';
import { LudoWinEffects } from '../components/ludo/LudoWinEffects';
import type { LudoFxEvent } from '../components/ludo/LudoFxLayer';
import { LudoReactionLayer, LUDO_REACTIONS, type LudoReaction } from '../components/ludo/LudoReactions';
import { useLudoEffects } from '../lib/ludoFx';
import { useSmartAutoPlay } from '../lib/smartAutoPlay';
import { AutoPlayBadge } from '../components/game/AutoPlayBadge';
import { RoyalCrown } from '../components/RoyalCrown';
import { RoyalCrownSheet } from '../components/RoyalCrownSheet';
import { appLink, copyInvite } from '../lib/invite';
import { useLudoVoice } from '../lib/ludoVoice';
import { playCapture, playDiceLand, playDiceRoll, playHome, playMove, playWin } from '../lib/ludoSound';
import { playRoyalDiceSound, royalDiceSize, useRoyalDice } from '../lib/royalDice';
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
 * Every player sees the table from their own seat: the board is turned by a quarter
 * turn until the viewer's own base sits at the **bottom-left**, right above their own
 * card, and the opponents fill the three remaining corners in turn order.
 *
 * The reference board is green TL, yellow TR, blue BR, red BL, and the ring runs
 * clockwise (green → yellow → blue → red), so the degrees below are the quarter turns
 * that bring each colour to the bottom-left corner. Only the *view* turns: seats,
 * colours, paths and every rule stay exactly what the server holds.
 */
const BOARD_ROTATION: Record<LudoColor, number> = { red: 0, blue: 90, yellow: 180, green: 270 };

/** Clockwise order of the four bases — the order a turn travels around the board. */
const BOARD_CYCLE: LudoColor[] = ['green', 'yellow', 'blue', 'red'];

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
  /** The crown panel opened from a player's crown (null = closed). */
  const [crownTier, setCrownTier] = useState<number | null>(null);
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
  /** server clock − device clock, so every countdown is the server's own second. */
  const clockSkew = useRef(0);

  const [fxOn, setFxOn] = useLudoEffects();
  const [rolling, setRolling] = useState(false);
  /** Each colour's own last throw, so a die never shows another player's number. */
  const [faces, setFaces] = useState<Partial<Record<LudoColor, number>>>({});
  const [rollingColor, setRollingColor] = useState<LudoColor | null>(null);
  /** A piece that several thrown numbers could move: which number should it walk with? */
  const [valuePick, setValuePick] = useState<{ piece: number; values: number[] } | null>(null);
  const [fx, setFx] = useState<LudoFxEvent[]>([]);
  /**
   * ROYAL DICE: the published look the administration controls. It is only a skin —
   * every number still comes from the server's own throw below.
   */
  const royalDice = useRoyalDice();
  /** A real 6 opens the royal celebration once; its id is what keeps it from repeating. */
  const [sixEvent, setSixEvent] = useState<number | null>(null);
  const sixId = useRef(0);
  const fxId = useRef(0);
  const playersRef = useRef<LudoPlayer[]>([]);
  const reactionId = useRef(0);
  const fxKey = useRef('');
  const fxSeen = useRef(false);
  const seenRoll = useRef(0);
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
      // Countdowns follow the server's clock, never the phone's own time.
      clockSkew.current = (Number(payload.match.serverNow) || Date.now()) - Date.now();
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
  // `state.rolls`/`state.rollBy` say who threw and how many times the table threw, so a
  // repeated number (6 then 6 again) still tumbles, and each seat's die only ever shows
  // its own throw instead of leaving the opponent's number sitting on it.
  useEffect(() => {
    const rolls = state?.rolls ?? 0;
    const rollBy = state?.rollBy ?? null;
    if (!rollBy || !rolls || rolls === seenRoll.current) return;
    const first = seenRoll.current === 0;
    seenRoll.current = rolls;
    const value = state?.dice ?? state?.last?.dice ?? null;
    if (value === null) return;
    setFaces((current) => ({ ...current, [rollBy]: value }));
    if (first) return;
    setRollingColor(rollBy);
    // Only a real 6 celebrates, and only once per throw: `rolls` is the server's own
    // counter, so re-reading the board or a re-render can never replay the celebration.
    if (value === 6 && royalDice.enabled) {
      sixId.current += 1;
      setSixEvent(sixId.current);
    }
    // The settle timer lives in a ref: a later render must not cancel it, or the
    // die would keep tumbling and never show its number.
    if (rollTimer.current) window.clearTimeout(rollTimer.current);
    rollTimer.current = window.setTimeout(() => setRollingColor(null), 620);
  }, [state?.rolls, state?.rollBy, state?.dice, state?.last?.dice, royalDice.enabled]);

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
      setDeadline(Date.now() + clockSkew.current + turnSecondsRef.current * 1000);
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
  /** The numbers this turn still has to spend: the player chooses which one moves. */
  const pending = useMemo(() => {
    if (!state) return [] as number[];
    if (Array.isArray(state.pending)) return state.pending;
    return dice === null ? [] : [dice];
  }, [state, dice]);
  // A throw is allowed while nothing is in hand, or while the last throw was a six.
  const canRoll = Boolean(myTurn && (pending.length === 0 || dice === 6));
  const movable = useMemo(() => {
    if (!myTurn || !state || !myColor || !pending.length) return [];
    const pieces = new Set<number>();
    for (const value of pending) for (const piece of legalMoves(state, myColor, value)) pieces.add(piece);
    return [...pieces].sort((a, b) => a - b);
  }, [myTurn, state, myColor, pending]);

  // A fresh board (someone moved or threw) closes an open number picker.
  useEffect(() => {
    setValuePick(null);
  }, [state?.v]);

  const remaining = deadline ? Math.max(0, Math.ceil((deadline - (now + clockSkew.current)) / 1000)) : 0;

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
   * One entry per real seat: a repeated account or a colour claimed twice is
   * dropped, and an empty seat renders no card at all.
   */
  const seats = useMemo(() => {
    const seenUser = new Set<string>();
    const seenColor = new Set<LudoColor>();
    return players.filter((player) => {
      if (seenUser.has(player.userId) || seenColor.has(player.color)) return false;
      seenUser.add(player.userId);
      seenColor.add(player.color);
      return true;
    });
  }, [players]);
  const mySkin = myPlayer?.skin ?? {};
  playersRef.current = players;
  // The equipped «خلفية الطاولة» is a real artwork behind the board, per member.
  const tableStyle = mySkin.table?.image
    ? ({ ['--ludo-table' as string]: `url(${mySkin.table.image})` } as React.CSSProperties)
    : undefined;
  const opponents = players.filter((player) => player.userId !== me?.user.id);
  const rerollCost = detail?.match.rerollCost ?? 2;
  const rerollSpent = detail?.match.rerollSpent ?? 0;
  const rerollCap = detail?.match.rerollCap ?? 6;
  // The cap is a diamond budget: 3 paid re-rolls per match (the count is what the player sees).
  const rerollLeft = Math.max(0, Math.round((rerollCap - rerollSpent) / Math.max(1, rerollCost)));
  const rerollLocked = rerollLeft === 0;

  // «اللعب الآلي الذكي»: the server plays my turns while I am away from the table.
  const autoPlay = useSmartAutoPlay({ game: 'ludo', matchId: id, active: Boolean(isPlaying && myPlayer) });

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
    if (busy || !canRoll) return;
    setBusy(true);
    setRolling(true);
    // The admin's own dice sound wins; the synthesised clatter is only the fallback.
    if (royalDice.soundEnabled && !playRoyalDiceSound(royalDice.design?.rollSoundUrl, royalDice.volume)) {
      playDiceRoll();
    }
    const startedAt = performance.now();
    try {
      const result = await api<{
        state: LudoState;
        passed: boolean;
        reason?: 'six_out' | 'no_moves' | null;
        dice?: number;
      }>(`/ludo/matches/${id}/roll`, { method: 'POST' });
      setState(result.state);
      const landed = result.dice ?? result.state.dice ?? null;
      const seat = myColor ?? result.state.rollBy ?? 'green';
      if (landed) {
        setFaces((current) => ({ ...current, [seat]: landed }));
        const wait = Math.max(0, 640 - (performance.now() - startedAt));
        window.setTimeout(() => playDiceLand(landed), wait);
      }
      if (result.reason === 'six_out') {
        toast.push('ثلاث ستات متتالية! انتهى دورك', 'info');
      } else if (result.reason === 'no_moves') {
        toast.push('لا توجد حركة بهذا الرقم — انتقل الدور', 'info');
      } else if (landed === 6) {
        toast.push('٦ — ارمِ مرة أخرى أو اضغط الحجر واختر أي رقم تريد', 'success');
      }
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
    if (busy || !myTurn || !pending.length) return;
    setBusy(true);
    setRolling(true);
    if (royalDice.soundEnabled && !playRoyalDiceSound(royalDice.design?.rollSoundUrl, royalDice.volume)) {
      playDiceRoll();
    }
    try {
      const result = await api<{
        state: LudoState;
        passed: boolean;
        reason?: 'six_out' | 'no_moves' | null;
        dice?: number;
        diamonds?: number;
        rerollSpent?: number;
      }>(`/ludo/matches/${id}/reroll`, { method: 'POST' });
      setState(result.state);
      const landed = result.dice ?? result.state.dice ?? null;
      if (landed) setFaces((current) => ({ ...current, [myColor ?? 'green']: landed }));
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
      if (result.reason === 'six_out') {
        toast.push('ثلاث ستات متتالية! انتهى دورك', 'info');
      } else if (result.reason === 'no_moves') {
        toast.push('لا توجد حركة بهذا الرقم — انتقل الدور', 'info');
      }
    } catch (error) {
      toast.push((error as Error).message, 'error');
      void load();
    } finally {
      setBusy(false);
      setRolling(false);
    }
  };

  /** Tapping a piece: one usable number moves it at once, several ask which one. */
  const move = (piece: number) => {
    if (busy || !myTurn || !state || !myColor || !pending.length) return;
    const usable = pending.filter((value) => legalMoves(state, myColor, value).includes(piece));
    if (!usable.length) return;
    if (usable.length > 1) {
      setValuePick({ piece, values: usable });
      return;
    }
    void sendMove(piece, usable[0]);
  };

  const sendMove = async (piece: number, value: number) => {
    setValuePick(null);
    setBusy(true);
    try {
      const result = await api<{ state: LudoState; finished: boolean }>(`/ludo/matches/${id}/move`, {
        method: 'POST',
        body: { piece, value },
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

  /**
   * Every seated opponent (a spectator sees the whole table here), ordered the way the
   * turn travels clockwise from the viewer's own base: the player after me first (the
   * corner right above mine), then the opposite corner, then the one on my other side.
   */
  const rivals = (() => {
    const others = seats.filter((player) => player.userId !== me?.user.id);
    if (!myColor) return others;
    const origin = BOARD_CYCLE.indexOf(myColor);
    const rank = (color: LudoColor) =>
      (BOARD_CYCLE.indexOf(color) - origin + BOARD_CYCLE.length) % BOARD_CYCLE.length;
    return [...others].sort((a, b) => rank(a.color) - rank(b.color));
  })();

  /** One opponent's card: their die while they play, their picture and result. */
  const rivalCard = (player: LudoPlayer) => {
    const live = isPlaying && turnColor === player.color;
    const muted = Boolean(voice.theirMute[player.userId] || voice.blocked[player.userId]);
    const home = state?.pieces?.[player.color]?.filter((pos) => pos >= 56).length ?? 0;
    return (
      <div key={player.userId} className={`lt-rival ${live ? 'live' : ''}`}>
        {live ? (
          <span className="lt-rival-dice">
            <LudoDice3D
              mini
              value={faces[player.color] ?? null}
              rolling={rollingColor === player.color}
              art={player.skin.dice}
              seatColor={LUDO_COLOR_HEX[player.color]}
              size={royalDice.enabled ? Math.round(royalDiceSize(royalDice) * 0.52) : 30}
              faceImages={royalDice.design?.faces}
              spinMs={royalDice.spinMs}
              flat={!royalDice.threeD}
            />
          </span>
        ) : null}
        <button
          type="button"
          className="lt-avatar"
          style={{ ['--seat' as string]: LUDO_COLOR_HEX[player.color] }}
          onClick={() => (player.isBot ? undefined : setProfilePlayer(player))}
          disabled={player.isBot}
          aria-label={`بيانات ${player.displayName}`}
        >
          <Avatar user={{ displayName: player.displayName, avatarUrl: player.avatarUrl }} size={46} />
          {player.royalTier ? (
            <RoyalCrown
              tier={player.royalTier}
              onClick={() => setCrownTier(player.royalTier ?? null)}
              label={`تاج ${player.displayName}`}
            />
          ) : null}
          {live ? <span className="lt-ring" aria-hidden="true" /> : null}
          {muted ? (
            <span className="lt-mute-badge" title="المايك مكتوم">
              <Icon name="micOff" size={9} />
            </span>
          ) : null}
        </button>
        <span className="lt-rival-copy">
          <b>
            {player.displayName}
            {player.isBot ? ' 🤖' : ''}
          </b>
          <i>{live ? `${remaining}s` : `${home}/4`}</i>
        </span>
        <button
          type="button"
          className="lt-sound"
          onClick={() => setFxOn(!fxOn)}
          aria-label="المؤثرات الصوتية"
          aria-pressed={fxOn}
        >
          <Icon name={fxOn ? 'volume' : 'volumeOff'} size={13} />
        </button>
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
          ? pending.length
            ? `دورك — أرقامك: ${pending.join(' · ')}`
            : 'دورك — ارمِ النرد'
          : `دور ${turnPlayer?.displayName ?? 'الخصم'}`;

  return (
    <div
      className={`ludo-match-screen lg-table lt-screen ${mySkin.table?.image ? 'has-table-art' : ''}`}
      dir="rtl"
      style={tableStyle}
    >
      <LudoReactionLayer items={reactions} />

      <header className="lt-top">
        <button type="button" className="lt-round" onClick={() => setSettingsOpen(true)} aria-label="الإعدادات">
          <Icon name="settings" size={17} />
        </button>
        <button type="button" className="lt-round lt-trophy" onClick={() => setRankOpen(true)} aria-label="الكأس والترتيب">
          <Icon name="trophy" size={17} />
        </button>
        <button
          type="button"
          className="lt-spectators"
          onClick={() => setTableOpen(true)}
          aria-label={`المشاهدون على الطاولة: ${watchers}`}
        >
          <Icon name="eye" size={13} />
          <span>المشاهدون</span>
          <b>{watchers}</b>
        </button>
        <span className="lt-gems" aria-label={`رصيد الجواهر ${detail.diamonds}`}>
          <i className="lt-gem" aria-hidden="true" />
          <b>{formatCoins(detail.diamonds)}</b>
        </span>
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
          <AutoPlayBadge auto={autoPlay.auto} restored={autoPlay.restored} />

          {/* the opponents sit above the table; the die appears beside whoever plays */}
          <div className="lt-rivals" data-count={rivals.length}>
            {rivals.map((player) => rivalCard(player))}
            <button type="button" className="lt-menu" onClick={() => setSettingsOpen(true)} aria-label="قائمة الطاولة">
              <span className="lt-burger" aria-hidden="true" />
            </button>
          </div>

          {/* a capture rattles the table for a beat, like the reference game */}
          <div className={`lt-board ${fx.some((event) => event.kind === 'capture') ? 'shake' : ''}`}>
            <LudoBoard
              board={detail.board}
              state={state}
              players={players}
              myColor={myColor}
              movable={movable}
              onPiece={(piece) => void move(piece)}
              preview={!isPlaying}
              fx={fx}
              cover={mySkin.board}
              rotate={myColor ? BOARD_ROTATION[myColor] : 0}
            />
          </div>

          {/* several thrown numbers can move this piece — which one should it walk with? */}
          {valuePick && myTurn ? (
            <div className="lt-pick" role="group" aria-label="اختر الرقم الذي يمشي به الحجر">
              <span className="lt-pick-title">أي رقم يمشي به الحجر؟</span>
              <div className="lt-pick-row">
                {valuePick.values.map((value, index) => (
                  <button
                    key={`${value}-${index}`}
                    type="button"
                    className="lt-pick-value"
                    disabled={busy}
                    onClick={() => void sendMove(valuePick.piece, value)}
                  >
                    {value}
                  </button>
                ))}
                <button type="button" className="lt-pick-cancel" onClick={() => setValuePick(null)}>
                  إلغاء
                </button>
              </div>
            </div>
          ) : null}

          {myPlayer && !isCancelled ? (
            <section className="lt-me">
              <div className="lt-me-head">
                <b className="lt-me-name">{myPlayer.displayName}</b>
                <span className="lt-me-color" style={{ ['--seat' as string]: LUDO_COLOR_HEX[myPlayer.color] }}>
                  {LUDO_COLOR_NAME[myPlayer.color]}
                </span>
                <span className="lt-turn-note">{turnText}</span>
              </div>
              <div className="lt-me-row">
                <button
                  type="button"
                  className="lt-sound"
                  onClick={() => (voice.active ? voice.toggleMic() : void voice.start())}
                  aria-pressed={voice.active && voice.micOn}
                  aria-label="المايك"
                  title={voice.active ? (voice.micOn ? 'المايك يعمل' : 'المايك مكتوم') : 'تشغيل المايك'}
                >
                  <Icon name={voice.active && !voice.micOn ? 'micOff' : 'volume'} size={13} />
                </button>
                <button type="button" className="lt-menu" onClick={() => setSettingsOpen(true)} aria-label="قائمة الطاولة">
                  <span className="lt-burger" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="lt-avatar mine"
                  style={{ ['--seat' as string]: LUDO_COLOR_HEX[myPlayer.color] }}
                  onClick={() => setProfilePlayer(myPlayer)}
                  aria-label="ملفي في الطاولة"
                >
                  <Avatar user={{ displayName: myPlayer.displayName, avatarUrl: myPlayer.avatarUrl }} size={52} />
                  {myPlayer.royalTier ? (
                    <RoyalCrown
                      tier={myPlayer.royalTier}
                      onClick={() => setCrownTier(myPlayer.royalTier ?? null)}
                      label="تاجك"
                    />
                  ) : null}
                  {myTurn ? <span className="lt-ring" aria-hidden="true" /> : null}
                </button>
                <button type="button" className="lt-crown" onClick={() => setRankOpen(true)} aria-label="تاج الطاولة">
                  <Icon name="crown" size={20} />
                </button>
                <button
                  type="button"
                  className="lt-reroll"
                  onClick={() => void reroll()}
                  disabled={!myTurn || !pending.length || busy || rerollLocked}
                  aria-label={
                    rerollLocked ? 'انتهى حد الرمي' : `إعادة الرمي مقابل ${rerollCost} جواهر — متبقي ${rerollLeft}`
                  }
                  title={
                    rerollLocked
                      ? 'انتهى حد الرمي (3 مرات لكل مباراة)'
                      : `إعادة الرمي — متبقي ${rerollLeft} من 3`
                  }
                >
                  <Icon name="refresh" size={16} />
                  <b>{rerollCost}</b>
                  <i className="lt-gem" aria-hidden="true" />
                </button>
                {isPlaying && myTurn ? (
                  <span className="lt-me-dice">
                    <LudoDice3D
                      value={faces[myColor ?? 'green'] ?? null}
                      rolling={rolling || rollingColor === myColor}
                      art={diceSkin}
                      rollArt={turnPlayer?.skin.roll ?? mySkin.roll}
                      seatColor={LUDO_COLOR_HEX[myColor ?? 'green']}
                      size={royalDice.enabled ? royalDiceSize(royalDice) : 54}
                      faceImages={royalDice.design?.faces}
                      spinMs={royalDice.spinMs}
                      flat={!royalDice.threeD}
                      ready={canRoll}
                      disabled={!canRoll || busy}
                      onClick={() => void roll()}
                    />
                  </span>
                ) : null}
              </div>
            </section>
          ) : null}

          {myPlayer && !isCancelled ? (
            <div className="lt-actions">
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
                  className={`lt-pill ${voice.active ? (voice.micOn ? 'mic-on' : 'on') : ''}`}
                  onClick={() => (voice.active ? voice.toggleMic() : void voice.start())}
                  aria-pressed={voice.active && voice.micOn}
                  aria-label="المايك"
                  title={voice.active ? (voice.micOn ? 'المايك يعمل' : 'المايك مكتوم') : 'تشغيل المايك'}
                >
                  <Icon name={voice.active && !voice.micOn ? 'micOff' : 'mic'} size={19} />
                </button>
              ) : null}
              <button
                type="button"
                className={`lt-pill ${trayOpen ? 'on' : ''}`}
                onClick={() => setTrayOpen((open) => !open)}
                aria-pressed={trayOpen}
                aria-label="الاسمايلات"
                title="اسمايلات"
              >
                <span className="lt-pill-emoji" aria-hidden="true">
                  😀
                </span>
              </button>
              <button type="button" className="lt-pill" onClick={() => setChatOpen(true)} aria-label="الدردشة">
                <Icon name="chat" size={19} />
                {unread > 0 ? <span className="lt-pill-badge">{unread > 9 ? '9+' : unread}</span> : null}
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
              <Icon name="refresh" size={15} /> إعادة اللعب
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

      <RoyalCrownSheet tier={crownTier} onClose={() => setCrownTier(null)} />

      <RoyalDiceSix event={sixEvent} config={royalDice} onDone={() => setSixEvent(null)} />
    </div>
  );
}
