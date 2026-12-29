import type {
  AgencyCooperation,
  AgencyDirectoryPage,
  AgencyRule,
  AgencySign,
  AgencyRequestItem,
  AgencyWalletView,
} from '@nora/contracts';
import { b2bRequest } from './agency-client';
export type Activation = {
  sign?: AgencySign;
  expiresAt?: string;
  links?: Array<{ site: string; url: string }>;
  existing?: string;
};
export type WalletSummary = AgencyWalletView & { enabled: boolean };
export function agencySales(branch: string) {
  function request<T>(path: string, method = 'GET', body?: unknown) {
    return b2bRequest<T>('/cooperation/' + path, {
      method,
      headers: { 'x-branch-id': branch },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  return {
    directory: (ids: string[]) =>
      request<AgencyDirectoryPage>('directory?ids=' + ids.join(',')),
    save: ({
      organizationId,
      grade,
      companyIds,
      usernameBase,
      version,
    }: AgencyCooperation) =>
      request<AgencyCooperation>(organizationId + '/profile', 'PUT', {
        grade,
        companyIds,
        usernameBase,
        version,
      }),
    rules: (id?: string) =>
      request<AgencyRule[]>('rules' + (id ? '?organizationId=' + id : '')),
    saveRule: ({ id, ...input }: AgencyRule) =>
      request<AgencyRule>(
        id ? 'rules/' + id : 'rules',
        id ? 'PUT' : 'POST',
        input,
      ),
    signs: (id: string) => request<AgencySign[]>(id + '/signs'),
    issue: (
      id: string,
      data: Pick<AgencySign, 'role' | 'fullName' | 'mobile'>,
    ) => request<Activation>(id + '/signs', 'POST', data),
    change: (
      id: string,
      sign: AgencySign,
      action: 'ENABLE' | 'DISABLE' | 'PASSWORD' | 'ACTIVATE',
      password?: string,
    ) =>
      request<Activation>(id + '/signs/' + sign.id, 'PUT', {
        version: sign.version,
        action,
        password,
      }),
    requests: (status: string) =>
      request<AgencyRequestItem[]>('requests?status=' + status),
    resolve: (
      id: string,
      decision: 'APPROVED' | 'REJECTED',
      organizationId?: string,
    ) =>
      request<Activation>('requests/' + id, 'POST', {
        decision,
        organizationId,
      }),
    wallets: (id: string) => request<WalletSummary[]>(id + '/wallets'),
    grant: (
      id: string,
      input: { companyId: string; amount: string; key: string; note: string },
    ) => request<AgencyWalletView>(id + '/grants', 'POST', input),
  };
}
export type AgencySalesClient = ReturnType<typeof agencySales>;
export const siteTitle: Record<string, string> = {
  nss: 'نیایش سیر',
  'jahan-bastan': 'جهان باستان',
  ghestiroo: 'قسطی رو',
};
export const signTitle: Record<AgencySign['role'], string> = {
  MANAGER: 'مدیر آژانس',
  SALES: 'فروش',
  FINANCE: 'مالی',
};
export const digits = (s: string) =>
  s
    .replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
