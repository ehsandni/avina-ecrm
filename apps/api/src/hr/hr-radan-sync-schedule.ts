/** Next 15-second boundary; callers schedule only after the previous pull completes. */
export function nextRadanSyncAt(now: Date): Date {
  if (!Number.isFinite(now.getTime()))
    throw new Error('Invalid synchronization time');
  return new Date((Math.floor(now.getTime() / 15000) + 1) * 15000);
}
