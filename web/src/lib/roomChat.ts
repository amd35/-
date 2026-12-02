import { useEffect, useState } from 'react';
import { visibleInterval } from './timers';

/** How long a «دخل الغرفة» line stays on screen after the member walks in. */
export const JOIN_LINE_TTL_MS = 60_000;

/** True while a join line is still inside its one-minute window. */
export function joinLineFresh(createdAt: string, now: number): boolean {
  const at = new Date(createdAt).getTime();
  return Number.isFinite(at) && now - at < JOIN_LINE_TTL_MS;
}

/**
 * A slow clock so an expired «دخل الغرفة» line removes itself: the chat list
 * re-renders every 15 s (and stops while the app is in the background).
 */
export function useJoinLineClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => visibleInterval(() => setNow(Date.now()), 15000), []);
  return now;
}
