import type { FinanceSourceReferencesV1 } from './source-references';
export interface DailyPostingRuleLine {
  accountId: string;
  side: string;
  component: string;
  percent: string;
  description: string;
  details: Record<string, string>;
}
export interface DailyPostingDefinition {
  enabled: boolean;
  noEntry: boolean;
  salesTreatment: string;
  typeId: string | null;
  criteria: Record<string, string>;
  lines: DailyPostingRuleLine[];
}
export interface DailyPostingRule {
  id: string;
  code: string;
  version: number;
  kind: string;
  currency: string;
  effectiveFrom: string;
  definition: DailyPostingDefinition;
}
export interface DailyPostingPolicy {
  version: number;
  enabled: boolean;
  automatic: boolean;
  timeZone: string;
  cutoff: string;
  kinds: string[];
}
export interface DailyPostingItem {
  id: string;
  identity: string;
  version: number;
  state: string;
  sourceVersion: string;
  kind: string;
  category: string;
  periodId: string;
  contractId: string | null;
  contractNumber?: string | null;
  occurredAt: string;
  approvedAt: string;
  targetDate: string;
  postingDate: string;
  amount: string;
  currency: string;
  attempts: number;
  error: string | null;
  lastAttemptAt: string | null;
  rule: { code: string; version: number } | null;
  journal: {
    id: string;
    number: number | null;
    version: number;
    status: string;
  } | null;
  lines: { lineId: string; position: number }[];
  originalId: string | null;
  override?: unknown;
  corrections: { id: string; amount: string; state: string }[];
  proposed: {
    index: number;
    accountId: string | null;
    description: string;
    debit: string;
    credit: string;
    details: Record<string, string>;
  }[];
  references?: FinanceSourceReferencesV1;
  sourceId: string | null;
  reference: string;
}
export interface DailyPostingRegister {
  page: number;
  total: number;
  postingKinds: string[];
  permissions: string[];
  policy: DailyPostingPolicy | null;
  rules: DailyPostingRule[];
  items: DailyPostingItem[];
  runs: {
    id: string;
    startedAt: string;
    finishedAt: string | null;
    slot: { documentDate: string; category: string };
    result: {
      state: string;
      selected?: number;
      posted?: number;
      alreadyPosted?: number;
      retry?: boolean;
      deferred?: number;
      failed?: number;
      number?: number;
      reason?: string;
    };
  }[];
}
