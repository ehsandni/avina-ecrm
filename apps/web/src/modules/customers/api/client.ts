import { formFeedback } from '@/lib/form-feedback';
import type { LedgerCompanyView, LedgerCompanyInput } from '@nora/contracts';
import type {
  CustomerDossierResponse,
  LedgerPersonInput,
  LedgerPersonView,
  PersonNote,
} from '@nora/contracts';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import type {
  BranchReference,
  CustomerAddressRequest,
  CustomerActivityResponse,
  CustomerAuditResponse,
  CustomerCompanionRequest,
  CustomerConsentRequest,
  CustomerContactRequest,
  CustomerDetail,
  CustomerListQuery,
  CustomerListResponse,
  CustomerMutationRequest,
  CustomerRegistrationLookupRequest,
  CustomerStatusRequest,
  CustomerStatusHistoryResponse,
  DuplicateCandidate,
  DuplicateReviewRequest,
} from '@nora/contracts';

import { getPublicApiBaseUrl } from '../../../lib/environment';
import { refreshAuthenticatedSession } from '../../../lib/auth-session';
import { serializeCustomerListQuery } from './contracts';

export class CustomersApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

export function customerErrorMessage(
  envelope: {
    message?: string;
    error?: {
      code?: string;
      message?: string;
      details?: readonly { reason?: string }[];
    };
  } | null,
) {
  if (
    envelope?.error?.code !== 'VALIDATION_ERROR' ||
    envelope.error.message !== 'Request validation failed.'
  )
    return (
      envelope?.error?.message ??
      envelope?.message ??
      'عملیات مشتریان ناموفق بود.'
    );
  const labels: Record<string, string> = {
    firstName: 'نام',
    lastName: 'نام خانوادگی',
    displayName: 'نام کامل',
    nationalId: 'کد ملی',
    birthDate: 'تاریخ تولد',
    passportNumber: 'شماره پاسپورت',
    passportExpiryDate: 'تاریخ انقضای پاسپورت',
    passportFirstName: 'نام انگلیسی پاسپورت',
    passportLastName: 'نام خانوادگی انگلیسی پاسپورت',
    gender: 'جنسیت',
    nationalityCode: 'ملیت',
    passportIssuingCountryCode: 'کشور صادرکننده پاسپورت',
    birthCountryCode: 'کشور محل تولد',
    acquaintanceMethodId: 'روش آشنایی',
    version: 'نسخه پرونده',
    value: 'شماره تماس یا ایمیل',
  };
  const fields = new Set<string>();
  for (const detail of envelope.error.details ?? [])
    for (const [key, label] of Object.entries(labels))
      if (
        typeof detail.reason === 'string' &&
        new RegExp('(?:^|\\.)' + key + '(?:\\s|$)').test(detail.reason)
      )
        fields.add(label);
  return fields.size
    ? [...fields]
        .map((label) => label + ' را کامل و معتبر وارد کنید.')
        .join(' ')
    : 'اطلاعات واردشده معتبر نیست؛ فیلدهای فرم را بررسی کنید.';
}

async function request<T>(
  path: string,
  init?: RequestInit,
  scope = 'customers',
): Promise<T> {
  const baseUrl = getPublicApiBaseUrl();
  if (!baseUrl) throw new CustomersApiError('نشانی API پیکربندی نشده است.', 0);
  const response = await authenticatedFetch(
    `${baseUrl}/${scope}${path}`,
    baseUrl,
    {
      timeoutMs: null,
      ...init,
      headers: {
        accept: 'application/json',
        ...(init?.body ? { 'content-type': 'application/json' } : {}),
        ...init?.headers,
      },
    },
  );
  if (!response.ok) {
    const envelope = (await response.json().catch(() => null)) as {
      code?: string;
      message?: string;
      error?: {
        code?: string;
        message?: string;
        details?: { reason?: string }[];
      };
    } | null;
    throw new CustomersApiError(
      customerErrorMessage(envelope),
      response.status,
      envelope?.error?.code ?? envelope?.code,
    );
  }
  return response.json() as Promise<T>;
}

const body = (value: unknown, feedback?: 'defer'): RequestInit => ({
  ...(feedback === 'defer' && formFeedback),
  method: 'POST',
  body: JSON.stringify(value),
});

export const customersApi = {
  dossier(id: string) {
    return request<CustomerDossierResponse>(
      `/${encodeURIComponent(id)}/dossier`,
    );
  },
  ledgerCompany(id: string, branch: string) {
    return request<{ data: LedgerCompanyView }>(
      '/ledger-companies/' + encodeURIComponent(id),
      { headers: { 'x-branch-id': branch } },
    );
  },
  saveLedgerCompany(input: LedgerCompanyInput, branch: string, id?: string) {
    return request<{
      data: {
        id: string;
        displayName: string;
        version: number;
        organizationVersion: number;
        notes: PersonNote[];
      };
    }>('/ledger-companies' + (id ? '/' + encodeURIComponent(id) : ''), {
      method: id ? 'PATCH' : 'POST',
      headers: { 'x-branch-id': branch },
      body: JSON.stringify(input),
    });
  },
  ledgerPerson(id: string, branch: string) {
    return request<{ data: LedgerPersonView }>(
      '/ledger-persons/' + encodeURIComponent(id),
      { headers: { 'x-branch-id': branch } },
    );
  },
  saveLedgerPerson(input: LedgerPersonInput, branch: string, id?: string) {
    return request<{
      data: {
        id: string;
        displayName: string;
        version: number;
        notes: PersonNote[];
      };
    }>('/ledger-persons' + (id ? '/' + encodeURIComponent(id) : ''), {
      method: id ? 'PATCH' : 'POST',
      headers: { 'x-branch-id': branch },
      body: JSON.stringify(input),
    });
  },
  selections(workflow: 'accounting' | 'marketing', query: CustomerListQuery) {
    return request<{
      data: readonly {
        id: string;
        displayName: string;
        personCode?: string;
        companyCode?: string;
      }[];
    }>(`/selections/${workflow}?${serializeCustomerListQuery(query)}`);
  },
  registrationLookup(input: CustomerRegistrationLookupRequest) {
    return request<{ data: CustomerDetail | null }>(
      '/registration-lookup',
      body(input),
    );
  },
  async branchReferences(): Promise<readonly BranchReference[]> {
    const baseUrl = getPublicApiBaseUrl();
    if (!baseUrl)
      throw new CustomersApiError('نشانی API پیکربندی نشده است.', 0);
    const session = await refreshAuthenticatedSession(baseUrl);
    if (!session?.user?.branches) {
      throw new CustomersApiError('دریافت نام شعب مجاز ناموفق بود.', 0);
    }
    return session.user.branches;
  },
  list(query: CustomerListQuery, signal?: AbortSignal) {
    return request<CustomerListResponse>(
      `?${serializeCustomerListQuery(query)}`,
      signal ? { signal } : undefined,
    );
  },
  detail(id: string, sensitiveReadReason?: string, signal?: AbortSignal) {
    return request<{ data: CustomerDetail }>(
      `/${encodeURIComponent(id)}`,
      sensitiveReadReason
        ? {
            headers: { 'x-sensitive-read-reason': sensitiveReadReason },
            ...(signal ? { signal } : {}),
          }
        : signal
          ? { signal }
          : undefined,
    );
  },
  identityNumbers(id: string, signal: AbortSignal) {
    return request<{
      data: Pick<CustomerDetail, 'nationalId' | 'passportNumber'>;
    }>(`/${encodeURIComponent(id)}/identity-numbers`, { signal });
  },
  statusHistory(id: string) {
    return request<CustomerStatusHistoryResponse>(
      `/${encodeURIComponent(id)}/status-history`,
    );
  },
  activity(id: string) {
    return request<CustomerActivityResponse>(
      `/${encodeURIComponent(id)}/activity`,
    );
  },
  audit(id: string) {
    return request<CustomerAuditResponse>(`/${encodeURIComponent(id)}/audit`);
  },
  create(
    input: CustomerMutationRequest,
    branchId?: string,
    feedback?: 'defer',
  ) {
    return request<{ data: CustomerDetail }>('', {
      ...body(input, feedback),
      ...(branchId ? { headers: { 'x-branch-id': branchId } } : {}),
    });
  },
  update(id: string, input: CustomerMutationRequest) {
    return request<{ data: CustomerDetail }>(`/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  remove(id: string, version: number) {
    return request<{ data: { id: string } }>(`/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({ version }),
    });
  },
  status(id: string, input: CustomerStatusRequest) {
    return request<{ data: CustomerDetail }>(
      `/${encodeURIComponent(id)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
    );
  },
  addContact(id: string, input: CustomerContactRequest, feedback?: 'defer') {
    return request<{ data: CustomerDetail }>(
      `/${encodeURIComponent(id)}/contacts`,
      body(input, feedback),
    );
  },
  addAddress(id: string, input: CustomerAddressRequest, feedback?: 'defer') {
    return request<{ data: CustomerDetail }>(
      `/${encodeURIComponent(id)}/addresses`,
      body(input, feedback),
    );
  },
  addCompanion(
    id: string,
    input: CustomerCompanionRequest,
    feedback?: 'defer',
  ) {
    return request<{ data: CustomerDetail }>(
      `/${encodeURIComponent(id)}/companions`,
      body(input, feedback),
    );
  },
  addConsent(id: string, input: CustomerConsentRequest) {
    return request<{ data: CustomerDetail }>(
      `/${encodeURIComponent(id)}/consents`,
      body(input),
    );
  },
  detectDuplicates(sourceCustomerId: string) {
    return request<{
      data: readonly DuplicateCandidate[];
      meta: { autoMergePerformed: false };
    }>('/duplicate-candidates', body({ sourceCustomerId }));
  },
  reviewDuplicate(id: string, input: DuplicateReviewRequest) {
    return request<{
      data: DuplicateCandidate;
      mergeResult: { status: string } | null;
    }>(`/duplicate-candidates/${encodeURIComponent(id)}/review`, body(input));
  },
};

/** Bounded Customer producer consumed by the new-contract workflow. */
export const salesPeopleApi = {
  list: (query: CustomerListQuery) =>
    request<CustomerListResponse>(
      `?${serializeCustomerListQuery(query)}`,
      undefined,
      'sales/people',
    ),
  detail: (id: string, reason?: string) =>
    request<{ data: CustomerDetail }>(
      `/${encodeURIComponent(id)}`,
      reason ? { headers: { 'x-sensitive-read-reason': reason } } : undefined,
      'sales/people',
    ),
  registrationLookup: (input: CustomerRegistrationLookupRequest) =>
    request<{ data: CustomerDetail | null }>(
      '/registration-lookup',
      body(input),
      'sales/people',
    ),
  create: async (input: CustomerMutationRequest, registrationKey?: string) => {
    const save = () =>
      request<{ data: CustomerDetail }>(
        '',
        {
          ...body(input),
          ...(registrationKey
            ? { headers: { 'x-registration-key': registrationKey } }
            : {}),
        },
        'sales/people',
      );
    try {
      return await save();
    } catch (error) {
      // Only receipt-backed creates can be replayed after an uncertain response.
      if (
        !registrationKey ||
        (error instanceof CustomersApiError &&
          error.status > 0 &&
          error.status < 500)
      )
        throw error;
      return save();
    }
  },
  update: (id: string, input: CustomerMutationRequest) =>
    request<{ data: CustomerDetail }>(
      `/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      'sales/people',
    ),
  addContact: (id: string, input: CustomerContactRequest) =>
    request<{ data: CustomerDetail }>(
      `/${encodeURIComponent(id)}/contacts`,
      body(input),
      'sales/people',
    ),
};
