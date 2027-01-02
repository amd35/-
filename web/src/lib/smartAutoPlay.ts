import { useEffect, useRef, useState } from 'react';
import { api } from './api';

/**
 * «اللعب الآلي الذكي» — the client half of the smart auto player.
 *
 * The server plays the member's turn while the flag is on; the client only ever
 * flips the flag. The rule is the member's own behaviour: five seconds without a
 * touch/key press, or leaving the screen (hidden tab, another app, a lost focus)
 * means «he is not playing» → the bot takes over. The first real touch (or coming
 * back to the page) hands control straight back, with no extra button.
 *
 * The flag is left ON when the screen unmounts on purpose: walking out of the
 * table must keep the bot playing that match.
 */
export type AutoPlayGame = 'ludo' | 'jackaroo' | 'carrom';

export interface SmartAutoPlayOptions {
  game: AutoPlayGame;
  matchId: string | null | undefined;
  /** The table is live and mine (`status === 'playing'` and I am a player). */
  active: boolean;
}

export interface SmartAutoPlayState {
  /** The bot is playing my turns in this match. */
  auto: boolean;
  /** Control was just handed back — show «تم استعادة التحكم» for a moment. */
  restored: boolean;
}

/** No touch for this long means the member stepped away from the table. */
const IDLE_MS = 5000;
/** How long «تم استعادة التحكم» stays on screen. */
const RESTORED_MS = 2500;

interface AutoPlayAnswer {
  enabled?: boolean;
}

/** Fire-and-forget flag write: a network error must never surface to the member. */
function writeFlag(path: string, enabled: boolean): Promise<void> {
  return api<AutoPlayAnswer>(path, { method: 'POST', body: { enabled } }).then(
    () => undefined,
    () => undefined
  );
}

export function useSmartAutoPlay({ game, matchId, active }: SmartAutoPlayOptions): SmartAutoPlayState {
  const [auto, setAuto] = useState(false);
  const [restored, setRestored] = useState(false);

  /** Current local value, readable from the event handlers without a re-render. */
  const autoRef = useRef(false);
  /** Last value we asked the server for — the duplicate-request guard. */
  const sentRef = useRef<boolean | null>(null);
  /** A flag write is on the wire; never start a second one. */
  const inFlightRef = useRef<Promise<void> | null>(null);
  /** API path of the live table, so unmount can still reach it. */
  const pathRef = useRef<string | null>(null);

  useEffect(() => {
    if (!active || !matchId) {
      pathRef.current = null;
      return undefined;
    }

    /** One flag for this table's lifetime: an unmounted hook never sets state. */
    let alive = true;
    let localWrites = 0;
    let idleTimer: number | null = null;
    let restoredTimer: number | null = null;
    const path = `/auto-play/${game}/${matchId}`;
    pathRef.current = path;

    const setLocal = (value: boolean) => {
      autoRef.current = value;
      if (alive) setAuto(value);
    };

    const clearIdle = () => {
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
        idleTimer = null;
      }
    };

    const showRestored = () => {
      if (!alive) return;
      setRestored(true);
      if (restoredTimer !== null) window.clearTimeout(restoredTimer);
      restoredTimer = window.setTimeout(() => {
        restoredTimer = null;
        if (alive) setRestored(false);
      }, RESTORED_MS);
    };

    /** One write at a time: a newer value waits for the one on the wire. */
    const post = (enabled: boolean) => {
      if (!alive) return;
      if (sentRef.current === enabled && !inFlightRef.current) return;
      setLocal(enabled);
      const run = (async () => {
        const pending = inFlightRef.current;
        if (pending) await pending;
        if (!alive || sentRef.current === enabled) return;
        sentRef.current = enabled;
        localWrites += 1;
        try {
          const answer = await api<AutoPlayAnswer>(path, { method: 'POST', body: { enabled } });
          if (!alive || !answer || typeof answer.enabled !== 'boolean') return;
          // The server is the truth: adopt whatever it stored.
          if (answer.enabled !== enabled) setLocal(answer.enabled);
          sentRef.current = answer.enabled;
        } catch {
          // Ignore the failure silently; the next interaction may retry it.
          if (sentRef.current === enabled) sentRef.current = null;
          if (alive) setLocal(!enabled);
        }
      })();
      inFlightRef.current = run;
      void run.then(() => {
        if (inFlightRef.current === run) inFlightRef.current = null;
      });
    };

    const armIdle = () => {
      clearIdle();
      idleTimer = window.setTimeout(() => {
        idleTimer = null;
        post(true);
      }, IDLE_MS);
    };

    /** The member is here and doing something: the bot must let go at once. */
    const takeOver = () => {
      if (!alive) return;
      armIdle();
      if (!autoRef.current) return;
      post(false);
      showRestored();
    };

    /** The member left the screen/app: the bot takes the table immediately. */
    const leaveScreen = () => {
      if (!alive) return;
      clearIdle();
      post(true);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') leaveScreen();
      else takeOver();
    };

    // A wheel/scroll is not «taking control back», it only keeps the idle clock alive.
    const onScroll = () => armIdle();

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', leaveScreen);
    window.addEventListener('pointerdown', takeOver, true);
    window.addEventListener('keydown', takeOver, true);
    window.addEventListener('touchstart', takeOver, { capture: true, passive: true });
    window.addEventListener('wheel', onScroll, { capture: true, passive: true });
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });

    // Adopt the stored state: a reconnect must neither lose nor invent the flag.
    void api<AutoPlayAnswer>(path).then(
      (answer) => {
        if (!alive || localWrites > 0) return;
        if (!answer || typeof answer.enabled !== 'boolean') return;
        sentRef.current = answer.enabled;
        setLocal(answer.enabled);
      },
      () => undefined
    );

    if (document.visibilityState === 'hidden') leaveScreen();
    else armIdle();

    return () => {
      alive = false;
      clearIdle();
      if (restoredTimer !== null) {
        window.clearTimeout(restoredTimer);
        restoredTimer = null;
      }
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', leaveScreen);
      window.removeEventListener('pointerdown', takeOver, true);
      window.removeEventListener('keydown', takeOver, true);
      window.removeEventListener('touchstart', takeOver, true);
      window.removeEventListener('wheel', onScroll, true);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [game, matchId, active]);

  // Leaving the table leaves the bot playing it — that is the whole point of the
  // feature. Sent once, after any write still on the wire, and errors are ignored.
  useEffect(
    () => () => {
      const path = pathRef.current;
      pathRef.current = null;
      if (!path || sentRef.current === true) return;
      const finish = () => {
        if (sentRef.current === true) return;
        sentRef.current = true;
        void writeFlag(path, true);
      };
      const pending = inFlightRef.current;
      if (pending) void pending.then(finish, finish);
      else finish();
    },
    []
  );

  return { auto, restored };
}
