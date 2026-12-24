import { localClockParts } from './hr.validation';

/** Next strict-future Tehran clock slot, selected after the previous pull ends. */
export function nextRadanSyncAt(now: Date): Date {
  const timestamp = now.getTime();
  if (!Number.isFinite(timestamp))
    throw new Error('Invalid synchronization time');

  const { time } = localClockParts(now);
  const hour = Number(time.slice(0, 2));
  const minute = Number(time.slice(3, 5));
  const peak = (hour >= 8 && hour < 10) || (hour >= 16 && hour < 18);
  const intervalMinutes = peak ? 5 : hour >= 10 && hour < 16 ? 30 : 60;
  const elapsedMs = now.getUTCSeconds() * 1000 + now.getUTCMilliseconds();
  const waitMs =
    (intervalMinutes - (minute % intervalMinutes)) * 60_000 - elapsedMs;
  const nightlyWaitMs =
    hour === 23 && minute < 50
      ? (50 - minute) * 60_000 - elapsedMs
      : Number.POSITIVE_INFINITY;

  return new Date(timestamp + Math.min(waitMs, nightlyWaitMs));
}
