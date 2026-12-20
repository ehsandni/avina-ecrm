/** Periodic reads only while visible; returning to the tab refreshes immediately. */
export function subscribeVisibleNotificationPoll(
  refresh: () => void,
  intervalMs: number,
) {
  const visibleRefresh = () => {
    if (document.visibilityState === 'visible') refresh();
  };
  const initial = window.setTimeout(visibleRefresh, 0);
  const interval = window.setInterval(visibleRefresh, intervalMs);
  window.addEventListener('focus', visibleRefresh);
  document.addEventListener('visibilitychange', visibleRefresh);
  return () => {
    window.clearTimeout(initial);
    window.clearInterval(interval);
    window.removeEventListener('focus', visibleRefresh);
    document.removeEventListener('visibilitychange', visibleRefresh);
  };
}
