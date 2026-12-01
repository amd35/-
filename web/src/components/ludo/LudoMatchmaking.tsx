import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { useRealtime } from '../../lib/realtime';
import { visibleInterval } from '../../lib/timers';
import { Icon, Sheet } from '../../lib/ui';
import type { LudoQueueStatus } from '../../lib/ludoTypes';

/**
 * «العب الآن» search sheet.
 *
 * It takes the member's real place in the server queue, polls the status every two
 * seconds — that poll is the heartbeat that keeps the place — and opens the table the
 * matchmaker builds the moment it is full. Closing the sheet leaves the queue, so a
 * closed search never holds a seat.
 */
export function LudoMatchmaking({
  open,
  maxPlayers,
  fee,
  onClose,
  onMatched,
}: {
  open: boolean;
  maxPlayers: number;
  fee: number;
  onClose: () => void;
  onMatched: (matchId: string) => void;
}) {
  const { on } = useRealtime();
  const [status, setStatus] = useState<LudoQueueStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const startedAt = useRef(Date.now());
  const done = useRef(false);
  const cancelled = useRef(false);
  const rejoinAt = useRef(0);

  const settle = useCallback(
    (matchId: string) => {
      if (done.current || !matchId) return;
      done.current = true;
      onMatched(matchId);
    },
    [onMatched]
  );

  // 1: take a place in the queue as soon as the sheet opens.
  useEffect(() => {
    if (!open) return;
    done.current = false;
    cancelled.current = false;
    rejoinAt.current = 0;
    startedAt.current = Date.now();
    setElapsed(0);
    setError(null);
    setStatus(null);
    let alive = true;
    api<LudoQueueStatus>('/ludo/queue', { method: 'POST', body: { maxPlayers, fee } })
      .then((next) => {
        if (!alive) return;
        setStatus(next);
        if (next.matched && next.matchId) settle(next.matchId);
      })
      .catch((err) => {
        if (alive) setError((err as Error).message);
      });
    return () => {
      alive = false;
    };
  }, [open, maxPlayers, fee, settle]);

  // 2: heartbeat + status every two seconds while the search is open.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const stop = visibleInterval(() => {
      void (async () => {
        try {
          const next = await api<LudoQueueStatus>('/ludo/queue');
          if (!alive || cancelled.current) return;
          setStatus(next);
          setError(null);
          if (next.matched && next.matchId) {
            settle(next.matchId);
            return;
          }
          // The seat expires while the app is in the background; take it again.
          if (!next.searching && Date.now() - rejoinAt.current > 4000) {
            rejoinAt.current = Date.now();
            const again = await api<LudoQueueStatus>('/ludo/queue', {
              method: 'POST',
              body: { maxPlayers, fee },
            });
            if (!alive || cancelled.current) return;
            setStatus(again);
            if (again.matched && again.matchId) settle(again.matchId);
          }
        } catch (err) {
          if (alive && !cancelled.current) setError((err as Error).message);
        }
      })();
    }, 2000);
    return () => {
      alive = false;
      stop();
    };
  }, [open, maxPlayers, fee, settle]);

  // 3: the matchmaker's own event opens the table without waiting for the poll.
  useEffect(() => {
    if (!open) return;
    const off = on('ludo:matched', (data) => settle(String(data.matchId || '')));
    return () => off();
  }, [open, on, settle]);

  // 4: elapsed seconds, so a long search is visible to the member.
  useEffect(() => {
    if (!open) return;
    return visibleInterval(() => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 1000);
  }, [open]);

  const cancel = async () => {
    cancelled.current = true;
    try {
      await api('/ludo/queue', { method: 'DELETE' });
    } catch {
      // Leaving the queue is best effort — the heartbeat timeout clears it anyway.
    }
    onClose();
  };

  const waiting = status?.waiting ?? 0;
  const seats = status?.maxPlayers || maxPlayers;
  const needed = status ? status.needed : seats;
  const total = status?.total ?? 0;

  return (
    <Sheet open={open} onClose={cancel} title="البحث عن منافسين">
      <div className="lg-find" dir="rtl">
        <div className="lg-find-radar" aria-hidden="true">
          <span />
          <span />
          <Icon name="search" size={26} />
        </div>

        <p className="lg-find-title">نبحث عن لاعبين حقيقيين…</p>
        <p className="lg-find-sub">
          {status
            ? `${waiting} من ${seats} لاعبين في الطابور${needed > 0 ? ` — بانتظار ${needed}` : ''}`
            : 'جارٍ الاتصال بالخادم…'}
        </p>

        <div className="lg-find-seats" aria-hidden="true">
          {Array.from({ length: seats }).map((_, index) => (
            <i key={index} className={index < waiting ? 'on' : ''}>
              <Icon name="user" size={15} />
            </i>
          ))}
        </div>

        <div className="lg-find-stats">
          <span>
            <b>{total}</b> يبحثون الآن
          </span>
          <span>
            <b>{elapsed}</b> ثانية
          </span>
          <span>
            <b>{status?.fee ? status.fee : 'مجاناً'}</b> الدخول
          </span>
        </div>

        {needed > 0 && !status?.fee && elapsed >= 3 ? (
          <p className="lg-find-hint">المقاعد الفارغة تُكمل بالحسابات الجاهزة خلال ثوانٍ إذا لم يصل لاعبون.</p>
        ) : null}

        {needed > 0 && Boolean(status?.fee) && elapsed > 15 ? (
          <p className="lg-find-hint">
            لا يوجد لاعبون متاحون الآن — يمكنك ترك البحث وفتح غرفة عامة أو اللعب مع اللاعب الآلي.
          </p>
        ) : null}

        {error ? <p className="lg-find-error">{error}</p> : null}

        <button type="button" className="lg-find-cancel" onClick={cancel}>
          <Icon name="x" size={16} /> إلغاء البحث
        </button>
      </div>
    </Sheet>
  );
}
