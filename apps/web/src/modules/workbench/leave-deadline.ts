import type { WorkbenchRequestItemV1 } from '@nora/contracts';
export function leaveCutoff(from: string) {
  return new Date(from + 'T00:00:00+03:30');
}
export function requestActionDeadline(row: WorkbenchRequestItemV1): string {
  if (!row.leave) return row.nextActionAt;
  const cutoff = leaveCutoff(row.leave.from);
  return Number.isFinite(+cutoff) ? new Date(+cutoff - 1).toISOString() : '';
}
