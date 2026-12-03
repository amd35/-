/**
 * A `setInterval` that only runs while the screen is visible.
 *
 * Countdowns (room clocks, game timers, call timers) used to keep re-rendering
 * once a second in the background — burning battery and CPU on phones while the
 * member was in another app. This stops the timer when the page is hidden,
 * refreshes once when it becomes visible again, and cleans up on unmount.
 */
export function visibleInterval(callback: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;

  const start = () => {
    if (timer) return;
    timer = setInterval(callback, ms);
  };
  const stop = () => {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
  };
  const onVisibility = () => {
    if (document.hidden) {
      stop();
    } else {
      callback();
      start();
    }
  };

  if (!document.hidden) start();
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    stop();
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
