import { afterEach, expect, it, vi } from 'vitest';
import { subscribeVisibleNotificationPoll } from './visible-notification-poll';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('pauses background polling and immediately refreshes visible tabs without changing the interval', () => {
  vi.useFakeTimers();
  const win = Object.assign(new EventTarget(), {
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  });
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  const refresh = vi.fn();
  const dispose = subscribeVisibleNotificationPoll(refresh, 30000);
  vi.advanceTimersByTime(0);
  expect(refresh).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(30000);
  expect(refresh).toHaveBeenCalledTimes(2);
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(120000);
  expect(refresh).toHaveBeenCalledTimes(2);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  expect(refresh).toHaveBeenCalledTimes(3);
  win.dispatchEvent(new Event('focus'));
  expect(refresh).toHaveBeenCalledTimes(4);
  dispose();
  vi.advanceTimersByTime(60000);
  win.dispatchEvent(new Event('focus'));
  doc.dispatchEvent(new Event('visibilitychange'));
  expect(refresh).toHaveBeenCalledTimes(4);
});

it('does not make the initial request from a hidden tab', () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), {
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    }),
  );
  const doc = Object.assign(new EventTarget(), { visibilityState: 'hidden' });
  vi.stubGlobal('document', doc);
  const refresh = vi.fn();
  const dispose = subscribeVisibleNotificationPoll(refresh, 45000);
  vi.advanceTimersByTime(90000);
  expect(refresh).not.toHaveBeenCalled();
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  expect(refresh).toHaveBeenCalledOnce();
  dispose();
});
