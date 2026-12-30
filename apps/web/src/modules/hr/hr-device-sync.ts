import { hrRequest } from './hr-api';

export type DeviceSyncStatus = {
  state: string;
  error?: string;
  sources?: DeviceSyncStatus[];
  lastSuccessfulSources?: {
    branchId: string;
    at: string;
    created: number;
    updated: number;
  }[];
};

type Range = { from: string; to: string };

// A header refresh never inherits dates or employee filters from the table.
export function syncAttendance(range?: Range) {
  return hrRequest<DeviceSyncStatus>('/attendance/device/sync', {
    method: 'POST',
    // Let the HR proxy finish its 120-second response window before aborting.
    timeoutMs: 125_000,
    ...(range?.from && range.to
      ? {
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ from: range.from, to: range.to }),
        }
      : {}),
  });
}
