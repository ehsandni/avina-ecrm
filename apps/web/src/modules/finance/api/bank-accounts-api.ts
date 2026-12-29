'use client';
import type {
  CompanyBankAccountV1,
  CompanyBankAccountInputV1,
  CompanyBankAccountOptionsV1,
} from '@nora/contracts';
import { apiRequest } from './finance-inbox-api';
const path = (bankId: string) =>
  `/finance/banks/${encodeURIComponent(bankId)}/accounts`;
export const bankAccountsApi = {
  remove: (bankId: string, id: string, expectedVersion: number) =>
    apiRequest<{ id: string }>(`${path(bankId)}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({ expectedVersion }),
    }),
  options: (bankId: string, company?: string) =>
    company
      ? apiRequest<CompanyBankAccountOptionsV1>(`${path(bankId)}/options`, {
          headers: { 'x-finance-company': company },
        })
      : apiRequest<CompanyBankAccountOptionsV1>(`${path(bankId)}/options`),
  list: (
    bankId: string,
    page: number,
    companyBranchId?: string,
    bookId?: string,
    company?: string,
  ) =>
    apiRequest<{
      items: CompanyBankAccountV1[];
      hasMore: boolean;
      page: number;
    }>(
      `${path(bankId)}?${new URLSearchParams({ page: String(page), ...(companyBranchId ? { companyBranchId } : {}), ...(bookId ? { bookId } : {}) })}`,
      ...(company ? [{ headers: { 'x-finance-company': company } }] : []),
    ),
  details: (bankId: string, id: string) =>
    apiRequest<CompanyBankAccountV1>(
      `${path(bankId)}/${encodeURIComponent(id)}/details`,
      { method: 'POST' },
    ),
  create: (
    bankId: string,
    input: CompanyBankAccountInputV1 & {
      branchId: string | null;
      requestId: string;
    },
  ) =>
    apiRequest<CompanyBankAccountV1>(path(bankId), {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  update: (
    bankId: string,
    id: string,
    input: CompanyBankAccountInputV1 & { expectedVersion: number },
  ) =>
    apiRequest<CompanyBankAccountV1>(
      `${path(bankId)}/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(input) },
    ),
};
