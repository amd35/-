import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useRealtime } from '../../lib/realtime';
import { Avatar, Icon, useToast } from '../../lib/ui';
import {
  BALL_COLORS,
  CUE_ID,
  POCKETS,
  POCKET_RADIUS,
  TABLE_HEIGHT,
  TABLE_WIDTH,
  isStriped,
  simulateShot,
  type BallState,
  type MatchState,
} from '../../lib/billiards';

/**
 * «غرفة البليارد» — a real 1 ضد 1 table inside the room.
 *
 * Two seated players take turns; the white ball is aimed by dragging on the felt
 * and the shot is simulated with real rolling and collisions. Everyone else in
 * the room watches the same table live, and the finished layout is what the
 * server stores, so a reconnect or a spectator never sees a different match.
 */

export interface BilliardsPlayer {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface BilliardsMatch {
  id: string;
  roomId: string;
  status: 'pending' | 'playing' | 'finished' | 'declined' | 'cancelled';
  challenger: BilliardsPlayer;
  opponent: BilliardsPlayer;
  turnUserId: string | null;
  state: MatchState;
  winnerId: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export function RoomBilliards({
  roomId,
  players,
  canManage,
  onClose,
}: {
  roomId: string;
  /** Everyone present in the room, for the challenge list. */
  players: BilliardsPlayer[];
  canManage: boolean;
  onClose: () => void;
}) {
  const { me } = useAuth();
  const toast = useToast();
  const { on } = useRealtime();
  const myId = me?.user.id ?? '';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [match, setMatch] = useState<BilliardsMatch | null>(null);
  const [history, setHistory] = useState<BilliardsMatch[]>([]);
  const [balls, setBalls] = useState<BallState[]>([]);
  const [aim, setAim] = useState<{ angle: number; power: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [shooting, setShooting] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const animation = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ match: BilliardsMatch | null; history: BilliardsMatch[] }>(
        `/rooms/${roomId}/billiards`,
        { fresh: true }
      );
      setMatch(data.match);
      setHistory(data.history ?? []);
      setBalls(data.match?.state?.balls ?? []);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  }, [roomId, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  // The other player's shot, the accept/decline and the rematch arrive live.
  useEffect(() => {
    const off = on('room_billiards', (data) => {
      if (data.roomId !== roomId) return;
      const next = data.match as BilliardsMatch | null;
      if (!next) return;
      const shot = (data as { shot?: { angle: number; power: number } | null }).shot ?? null;
      setMatch(next);
      if (shot && next.status === 'playing' && next.turnUserId !== myId) {
        void animateOpponent(next, shot);
        return;
      }
      setBalls(next.state?.balls ?? []);
      if (next.status === 'finished') void load();
    });
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, roomId, myId, load]);

  const stopAnimation = () => {
    if (animation.current != null) cancelAnimationFrame(animation.current);
    animation.current = null;
  };

  useEffect(() => stopAnimation, []);

  /** Plays a shot locally, then snaps to the layout the server stored. */
  const animateOpponent = async (
    next: BilliardsMatch,
    shot: { angle: number; power: number }
  ) => {
    const from = balls.length ? balls : next.state.balls;
    const result = simulateShot(from, shot.angle, shot.power);
    await new Promise<void>((resolve) => {
      let index = 0;
      const tick = () => {
        index += 1;
        setBalls(result.frames[Math.min(index, result.frames.length - 1)]);
        if (index >= result.frames.length) {
          setBalls(next.state.balls);
          resolve();
          return;
        }
        animation.current = requestAnimationFrame(tick);
      };
      animation.current = requestAnimationFrame(tick);
    });
  };

  const isPlayer = Boolean(match && (match.challenger.id === myId || match.opponent.id === myId));
  const myTurn = Boolean(
    match && match.status === 'playing' && match.turnUserId === myId && isPlayer && !shooting
  );
  const cueBall = balls.find((ball) => ball.id === CUE_ID) ?? null;
  const remaining = balls.filter((ball) => ball.id !== CUE_ID).length;

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = canvas.clientWidth;
    const height = (width * TABLE_HEIGHT) / TABLE_WIDTH;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const scale = (width * ratio) / TABLE_WIDTH;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);

    // Wooden rails
    const rail = ctx.createLinearGradient(0, 0, 0, TABLE_HEIGHT);
    rail.addColorStop(0, '#284458');
    rail.addColorStop(0.5, '#152632');
    rail.addColorStop(1, '#284458');
    ctx.fillStyle = rail;
    ctx.beginPath();
    ctx.roundRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT, 18);
    ctx.fill();

    // Felt
    const felt = ctx.createRadialGradient(TABLE_WIDTH / 2, TABLE_HEIGHT / 2, 40, TABLE_WIDTH / 2, TABLE_HEIGHT / 2, 620);
    felt.addColorStop(0, '#2b6689');
    felt.addColorStop(0.65, '#1d4c67');
    felt.addColorStop(1, '#123042');
    ctx.fillStyle = felt;
    ctx.beginPath();
    ctx.roundRect(20, 20, TABLE_WIDTH - 40, TABLE_HEIGHT - 40, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(143, 189, 222, 0.55)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Pockets
    for (const pocket of POCKETS) {
      const x = Math.max(18, Math.min(TABLE_WIDTH - 18, pocket.x));
      const y = Math.max(18, Math.min(TABLE_HEIGHT - 18, pocket.y));
      const hole = ctx.createRadialGradient(x, y, 4, x, y, POCKET_RADIUS);
      hole.addColorStop(0, '#000');
      hole.addColorStop(1, '#1a1a1a');
      ctx.fillStyle = hole;
      ctx.beginPath();
      ctx.arc(x, y, POCKET_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(143, 189, 222, 0.65)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Aim guide + cue stick
    if (aim && cueBall && myTurn) {
      const length = 150 + aim.power * 260;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(cueBall.x, cueBall.y);
      ctx.lineTo(cueBall.x + Math.cos(aim.angle) * length, cueBall.y + Math.sin(aim.angle) * length);
      ctx.stroke();
      ctx.setLineDash([]);

      const stickLength = 210;
      const backX = cueBall.x - Math.cos(aim.angle) * (26 + aim.power * 60);
      const backY = cueBall.y - Math.sin(aim.angle) * (26 + aim.power * 60);
      const tip = ctx.createLinearGradient(backX, backY, backX - Math.cos(aim.angle) * stickLength, backY - Math.sin(aim.angle) * stickLength);
      tip.addColorStop(0, '#cedeea');
      tip.addColorStop(0.12, '#6d93ae');
      tip.addColorStop(1, '#1b2e3c');
      ctx.strokeStyle = tip;
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(backX, backY);
      ctx.lineTo(backX - Math.cos(aim.angle) * stickLength, backY - Math.sin(aim.angle) * stickLength);
      ctx.stroke();
      ctx.restore();
    }

    // Balls
    for (const ball of balls) {
      const color = BALL_COLORS[ball.id] ?? '#ddd';
      ctx.save();
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, 12, 0, Math.PI * 2);
      if (isStriped(ball.id)) {
        ctx.fillStyle = '#eaeef0';
        ctx.fill();
        ctx.save();
        ctx.beginPath();
        ctx.arc(ball.x, ball.y, 12, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = color;
        ctx.fillRect(ball.x - 12, ball.y - 6.5, 24, 13);
        ctx.restore();
      } else {
        ctx.fillStyle = color;
        ctx.fill();
      }
      const shine = ctx.createRadialGradient(ball.x - 4, ball.y - 5, 1, ball.x, ball.y, 13);
      shine.addColorStop(0, 'rgba(255,255,255,0.85)');
      shine.addColorStop(0.35, 'rgba(255,255,255,0.12)');
      shine.addColorStop(1, 'rgba(0,0,0,0.35)');
      ctx.fillStyle = shine;
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, 12, 0, Math.PI * 2);
      ctx.fill();
      if (ball.id !== CUE_ID) {
        ctx.fillStyle = '#eaeef1';
        ctx.beginPath();
        ctx.arc(ball.x, ball.y, 6.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#141414';
        ctx.font = 'bold 8px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(ball.id), ball.x, ball.y + 0.5);
      }
      ctx.restore();
    }
  }, [balls, aim, myTurn, cueBall]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const onResize = () => draw();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [draw]);

  const pointFromEvent = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * TABLE_WIDTH,
      y: ((event.clientY - rect.top) / rect.height) * TABLE_HEIGHT,
    };
  };

  const shoot = async (angle: number, power: number) => {
    if (!match || !cueBall || !myTurn || shooting) return;
    setShooting(true);
    setAim(null);
    const result = simulateShot(balls, angle, power);
    await new Promise<void>((resolve) => {
      let index = 0;
      const tick = () => {
        index += 1;
        setBalls(result.frames[Math.min(index, result.frames.length - 1)]);
        if (index >= result.frames.length) {
          resolve();
          return;
        }
        animation.current = requestAnimationFrame(tick);
      };
      animation.current = requestAnimationFrame(tick);
    });

    const iAmChallenger = match.challenger.id === myId;
    const scored = Math.max(0, result.scored - (result.cuePotted ? 1 : 0));
    const scores = {
      challenger: match.state.scores.challenger + (iAmChallenger ? scored : 0),
      opponent: match.state.scores.opponent + (iAmChallenger ? 0 : scored),
    };
    const keepTurn = result.pocketed.length > 0 && !result.cuePotted;
    const turnUserId = keepTurn
      ? myId
      : match.turnUserId === match.challenger.id
        ? match.opponent.id
        : match.challenger.id;
    const left = result.balls.filter((ball) => ball.id !== CUE_ID).length;
    let winnerId: string | null = null;
    if (left === 0) {
      if (scores.challenger === scores.opponent) winnerId = myId;
      else winnerId = scores.challenger > scores.opponent ? match.challenger.id : match.opponent.id;
    }

    const nextState: MatchState = { balls: result.balls, pocketed: [...match.state.pocketed, ...result.pocketed], scores };
    setBalls(result.balls);
    setMatch({ ...match, state: nextState, turnUserId, winnerId });
    try {
      const response = await api<{ match: BilliardsMatch }>(
        `/rooms/${roomId}/billiards/${match.id}/shot`,
        {
          method: 'POST',
          body: { state: nextState, turnUserId, winnerId, shot: { angle, power } },
        }
      );
      setMatch(response.match);
      setBalls(response.match.state.balls);
      if (response.match.status === 'finished') void load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
      void load();
    } finally {
      setShooting(false);
    }
  };

  const challenge = async (opponentId: string) => {
    setBusy(true);
    try {
      const response = await api<{ match: BilliardsMatch }>(`/rooms/${roomId}/billiards/challenge`, {
        method: 'POST',
        body: { opponentId },
      });
      setMatch(response.match);
      setBalls(response.match.state.balls);
      setInviteOpen(false);
      toast.push('أُرسل التحدي — بانتظار قبول اللاعب', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const respond = async (accept: boolean) => {
    if (!match) return;
    setBusy(true);
    try {
      const response = await api<{ match: BilliardsMatch }>(
        `/rooms/${roomId}/billiards/${match.id}/respond`,
        { method: 'POST', body: { accept } }
      );
      setMatch(response.match);
      setBalls(response.match.state.balls);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const rematch = async () => {
    if (!match) return;
    setBusy(true);
    try {
      const response = await api<{ match: BilliardsMatch }>(
        `/rooms/${roomId}/billiards/${match.id}/rematch`,
        { method: 'POST' }
      );
      setMatch(response.match);
      setBalls(response.match.state.balls);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const leaveTable = async () => {
    if (!match) return;
    setBusy(true);
    try {
      await api(`/rooms/${roomId}/billiards/${match.id}/cancel`, { method: 'POST' });
    } catch {
      // Leaving is best effort; the table reloads either way.
    } finally {
      setBusy(false);
      setMatch(null);
      setInviteOpen(false);
      void load();
    }
  };

  const others = useMemo(
    () => players.filter((player) => player.id !== myId),
    [players, myId]
  );
  const waitingForMe = Boolean(match && match.status === 'pending' && match.opponent.id === myId);
  const awaitingAnswer = Boolean(match && match.status === 'pending' && match.challenger.id === myId);

  return (
    <section className="bl-shell" aria-label="غرفة البليارد">
      <header className="bl-head">
        <span className="bl-title">
          <Icon name="game" size={16} /> البليارد — 1 ضد 1
        </span>
        <button type="button" className="bl-close" onClick={onClose} aria-label="إغلاق">
          <Icon name="x" size={16} />
        </button>
      </header>

      <div className="bl-body">
        {match && match.status !== 'declined' && match.status !== 'cancelled' ? (
          <>
            <div className="bl-score">
              <div className={`bl-player${match.turnUserId === match.challenger.id ? ' turn' : ''}`}>
                <Avatar user={{ displayName: match.challenger.displayName, avatarUrl: match.challenger.avatarUrl }} size={34} />
                <span className="bl-name">{match.challenger.displayName}</span>
                <span className="bl-points">{match.state.scores.challenger}</span>
              </div>
              <span className="bl-vs">VS</span>
              <div className={`bl-player${match.turnUserId === match.opponent.id ? ' turn' : ''}`}>
                <Avatar user={{ displayName: match.opponent.displayName, avatarUrl: match.opponent.avatarUrl }} size={34} />
                <span className="bl-name">{match.opponent.displayName}</span>
                <span className="bl-points">{match.state.scores.opponent}</span>
              </div>
            </div>

            <div className="bl-table-wrap">
              <canvas
                ref={canvasRef}
                className={`bl-canvas${myTurn ? ' my-turn' : ''}`}
                onPointerDown={(event) => {
                  if (!myTurn || !cueBall) return;
                  const point = pointFromEvent(event);
                  if (!point) return;
                  setAim({
                    angle: Math.atan2(point.y - cueBall.y, point.x - cueBall.x),
                    power: Math.min(1, Math.hypot(point.x - cueBall.x, point.y - cueBall.y) / 380),
                  });
                  try {
                    (event.target as HTMLCanvasElement).setPointerCapture(event.pointerId);
                  } catch {
                    // A pointer the browser no longer tracks: aiming still works.
                  }
                }}
                onPointerMove={(event) => {
                  if (!aim || !cueBall) return;
                  const point = pointFromEvent(event);
                  if (!point) return;
                  setAim({
                    angle: Math.atan2(point.y - cueBall.y, point.x - cueBall.x),
                    power: Math.min(1, Math.hypot(point.x - cueBall.x, point.y - cueBall.y) / 380),
                  });
                }}
                onPointerUp={() => {
                  if (!aim) return;
                  const shot = aim;
                  setAim(null);
                  void shoot(shot.angle, shot.power);
                }}
                onPointerCancel={() => setAim(null)}
              />
              {myTurn ? <span className="bl-hint">اسحب على الطاولة لتحديد الاتجاه والقوة ثم اترك</span> : null}
            </div>

            <p className="bl-status">
              {match.status === 'pending'
                ? awaitingAnswer
                  ? `بانتظار قبول ${match.opponent.displayName}`
                  : `${match.challenger.displayName} يتحداك — هل تقبل؟`
                : match.status === 'finished'
                  ? `انتهت المباراة — الفائز ${match.winnerId === match.challenger.id ? match.challenger.displayName : match.opponent.displayName}`
                  : myTurn
                    ? 'دورك الآن'
                    : `دور ${match.turnUserId === match.challenger.id ? match.challenger.displayName : match.opponent.displayName}`}
              {match.status === 'playing' ? ` • الكرات المتبقية ${remaining}` : ''}
            </p>

            <div className="bl-actions">
              {waitingForMe ? (
                <>
                  <button type="button" className="bl-btn gold" disabled={busy} onClick={() => void respond(true)}>
                    قبول التحدي
                  </button>
                  <button type="button" className="bl-btn" disabled={busy} onClick={() => void respond(false)}>
                    رفض
                  </button>
                </>
              ) : null}
              {match.status === 'finished' ? (
                <>
                  <button type="button" className="bl-btn gold" disabled={busy} onClick={() => void rematch()}>
                    إعادة المباراة
                  </button>
                  <button type="button" className="bl-btn" disabled={busy} onClick={() => setInviteOpen(true)}>
                    تحدي لاعب آخر
                  </button>
                </>
              ) : null}
              {match.status === 'playing' || match.status === 'pending' ? (
                <button type="button" className="bl-btn" disabled={busy} onClick={() => void leaveTable()}>
                  مغادرة الطاولة
                </button>
              ) : null}
            </div>
          </>
        ) : (
          <div className="bl-empty">
            <span className="bl-empty-icon" aria-hidden="true">
              🎱
            </span>
            <p>طاولة فارغة — تحدَّ لاعباً من أعضاء الغرفة وابدأ مباراة 1 ضد 1.</p>
            <button type="button" className="bl-btn gold" onClick={() => setInviteOpen(true)}>
              تحدي لاعب
            </button>
          </div>
        )}

        {inviteOpen ? (
          <div className="bl-invite" role="dialog" aria-label="اختر لاعباً">
            <div className="bl-invite-head">
              <span>اختر لاعباً من الغرفة</span>
              <button type="button" className="bl-close" onClick={() => setInviteOpen(false)} aria-label="إغلاق">
                <Icon name="x" size={14} />
              </button>
            </div>
            {others.length ? (
              <div className="bl-invite-list">
                {others.map((player) => (
                  <button
                    key={player.id}
                    type="button"
                    className="bl-invite-row"
                    disabled={busy}
                    onClick={() => void challenge(player.id)}
                  >
                    <Avatar user={{ displayName: player.displayName, avatarUrl: player.avatarUrl }} size={30} />
                    <span>{player.displayName}</span>
                    <Icon name="plus" size={14} />
                  </button>
                ))}
              </div>
            ) : (
              <p className="bl-invite-empty">لا يوجد أعضاء آخرون في الغرفة الآن.</p>
            )}
          </div>
        ) : null}

        {history.length ? (
          <div className="bl-history">
            <span className="bl-history-title">سجل المباريات</span>
            {history.slice(0, 5).map((item) => (
              <div key={item.id} className="bl-history-row">
                <span>{item.challenger.displayName}</span>
                <b>{item.state.scores.challenger}</b>
                <span className="bl-history-sep">—</span>
                <b>{item.state.scores.opponent}</b>
                <span>{item.opponent.displayName}</span>
                <em>{item.winnerId === item.challenger.id ? 'فاز' : 'خسر'}</em>
              </div>
            ))}
          </div>
        ) : null}
        {!canManage ? null : null}
      </div>
    </section>
  );
}

export default RoomBilliards;
