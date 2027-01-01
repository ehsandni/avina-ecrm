import type { DocumentScanStatusCode } from '../documents';

export interface WorkbenchDailyPackageV1 {
  id: string;
  title: string;
  branchId: string;
  authorName: string;
  createdAt: string;
  scanStatus: DocumentScanStatusCode;
}

export interface WorkbenchDailyPackagesResponseV1 {
  data: WorkbenchDailyPackageV1[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export interface WorkbenchDailyPackageOptionsV1 {
  data: { id: string; name: string }[];
}

/** Inclusive lower bound, clamped for shorter calendar months. */
export function dailyPackageHistoryStart(today: string) {
  const day = new Date(today);
  const target = day.getUTCDate();
  day.setUTCDate(0);
  day.setUTCDate(Math.min(target, day.getUTCDate()));
  return day.toISOString().slice(0, 10);
}
