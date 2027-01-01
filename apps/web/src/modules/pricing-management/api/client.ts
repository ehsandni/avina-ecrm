'use client';
import type {
  FloatingTourImportOptions,
  FloatingTourImportPreview,
  FloatingTourSaleRow,
  FloatingTourSaleSet,
  FloatingTourPeriodChangeV1,
  TourPackageV1,
} from '@nora/contracts';
import { localizedFetch } from '@/i18n/localized-fetch';

import type {
  HotelRegisteredPeriodsPageV1,
  StandaloneHotelSaleV1,
  StandaloneHotelSalePublishV1,
  HotelRegisteredPeriodsQueryV1,
  LoginResponse,
  PackageBannerFormat,
  PackageListQueryV1,
  PackagePageV1,
  PackageTourCostGridV1,
  HotelPairSourceV1,
  PackageTourDraftSaveV1,
  PackageTourDraftV1,
  PackageTourPublicationV1,
  PackageTourPublishV1,
  TourDepartureV1,
  TourDepartureInputV1,
} from '@nora/contracts';
import { refreshAuthenticatedSession } from '@/lib/auth-session';
import { getPublicApiBaseUrl } from '@/lib/environment';

export class PackagePricingApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

export interface PackageBannerTemplateV1 {
  id: string;
  branchId: string;
  issuerLegalEntityId: string;
  code: string;
  title: string;
  format: PackageBannerFormat;
  version: number;
  width: number;
  height: number;
  templateDefinition: Readonly<Record<string, unknown>>;
  isActive: boolean;
}

async function session(): Promise<LoginResponse> {
  const baseUrl = getPublicApiBaseUrl();
  if (!baseUrl)
    throw new PackagePricingApiError('نشانی API پیکربندی نشده است.', 0);
  const value = await refreshAuthenticatedSession(baseUrl);
  if (!value)
    throw new PackagePricingApiError(
      'نشست شما پایان یافته است؛ دوباره وارد حساب شوید.',
      401,
    );
  return value;
}

async function request<T>(
  path: string,
  activeSession: LoginResponse,
  init?: RequestInit,
): Promise<T> {
  const baseUrl = getPublicApiBaseUrl();
  if (!baseUrl)
    throw new PackagePricingApiError('نشانی API پیکربندی نشده است.', 0);
  const response = await localizedFetch(`${baseUrl}/sales/pricing${path}`, {
    credentials: 'include',
    cache: 'no-store',
    ...init,
    headers: {
      accept: 'application/json',
      ...(init?.body && !(init.body instanceof FormData)
        ? { 'content-type': 'application/json' }
        : {}),
      ...init?.headers,
    },
  }).catch(() => {
    throw new PackagePricingApiError(
      'ارتباط با سرور برقرار نشد؛ اتصال را بررسی و دوباره تلاش کنید.',
      0,
      'NETWORK_ERROR',
    );
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      code?: string;
      message?: string;
      error?: { code?: string; message?: string };
    } | null;
    const code = payload?.error?.code ?? payload?.code;
    const fallback =
      response.status === 403
        ? 'برای مشاهده این اطلاعات مجوز کافی ندارید.'
        : response.status === 409
          ? 'اطلاعات هم‌زمان تغییر کرده است؛ صفحه را تازه‌سازی کنید.'
          : 'دریافت اطلاعات قیمت‌گذاری ناموفق بود.';
    throw new PackagePricingApiError(
      payload?.error?.message ?? payload?.message ?? fallback,
      response.status,
      code,
    );
  }
  if (path.startsWith('/tour-drafts?')) {
    const text = await response.text();
    return (text.trim() ? JSON.parse(text) : null) as T;
  }
  return response.json() as Promise<T>;
}

function queryString(query: PackageListQueryV1) {
  const parameters = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== '') parameters.set(key, String(value));
  return parameters.toString();
}

export const packagePricingApi = {
  charterExcelPrices: (id: string, active: LoginResponse) =>
    request<{ version: number; rows: FloatingTourSaleRow[] }>(
      `/tour-drafts/${encodeURIComponent(id)}/charter-excel`,
      active,
    ),
  charterExcelImport: (
    id: string,
    file: File,
    selections: Record<string, string>,
    active: LoginResponse,
    digest?: string,
    edits?: readonly unknown[],
    options?: FloatingTourImportOptions,
  ) => {
    const body = new FormData();
    body.append('file', file);
    body.append('selections', JSON.stringify(selections));
    if (options) body.append('options', JSON.stringify(options));
    if (digest) body.append('digest', digest);
    if (digest && edits?.length) body.append('edits', JSON.stringify(edits));
    return request<
      | FloatingTourImportPreview
      | { version: number; rows: FloatingTourSaleRow[] }
    >(
      `/tour-drafts/${encodeURIComponent(id)}/charter-excel/${digest ? 'publish' : 'preview'}`,
      active,
      { method: 'POST', body },
    );
  },
  charterExcelEdit: (
    id: string,
    version: number,
    edits: readonly unknown[],
    active: LoginResponse,
    convertToRial = false,
  ) =>
    request<{ version: number; rows: FloatingTourSaleRow[] }>(
      `/tour-drafts/${encodeURIComponent(id)}/charter-excel/prices`,
      active,
      {
        method: 'POST',
        body: JSON.stringify({
          version,
          edits,
          ...(convertToRial ? { convertToRial } : {}),
        }),
      },
    ),
  floatingTours: (active: LoginResponse) =>
    request<{ data: (TourPackageV1 & { routeNames?: string[] })[] }>(
      '/floating-tours',
      active,
    ),
  floatingPrices: (id: string, active: LoginResponse) =>
    request<FloatingTourSaleSet>(
      `/floating-tours/${encodeURIComponent(id)}`,
      active,
    ),
  floatingPeriodChange: (
    id: string,
    change: FloatingTourPeriodChangeV1,
    active: LoginResponse,
  ) =>
    request<FloatingTourSaleSet>(
      `/floating-tours/${encodeURIComponent(id)}/period`,
      active,
      {
        method: 'POST',
        body: JSON.stringify(change),
      },
    ),
  floatingImport: (
    id: string,
    file: File,
    options: FloatingTourImportOptions,
    active: LoginResponse,
    preview?: FloatingTourImportPreview,
  ) => {
    const body = new FormData();
    body.append('file', file);
    body.append('options', JSON.stringify(options));
    if (preview) {
      body.append('expectedVersion', String(preview.expectedVersion));
      body.append('digest', preview.digest);
    }
    return request<FloatingTourImportPreview | FloatingTourSaleSet>(
      `/floating-tours/${encodeURIComponent(id)}/${preview ? 'commit' : 'preview'}`,
      active,
      { method: 'POST', body },
    );
  },
  tourBuyRates: (
    activeSession: LoginResponse,
  ): Promise<Record<string, string>> =>
    request('/tour-drafts/buy-rates', activeSession),
  session,
  hotelSale: (id: string, active: LoginResponse) =>
    request<StandaloneHotelSaleV1>(
      `/hotel-sales/${encodeURIComponent(id)}`,
      active,
    ),
  publishHotelSale: (
    id: string,
    input: StandaloneHotelSalePublishV1,
    active: LoginResponse,
  ) =>
    request<StandaloneHotelSaleV1>(
      `/hotel-sales/${encodeURIComponent(id)}/publish`,
      active,
      { method: 'POST', body: JSON.stringify(input) },
    ),
  hotelRegisteredPeriods: (
    query: HotelRegisteredPeriodsQueryV1,
    activeSession: LoginResponse,
  ): Promise<HotelRegisteredPeriodsPageV1> => {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== '') params.set(key, String(value));
    });
    return request('/hotel-registered-periods?' + params, activeSession);
  },
  list: (
    query: PackageListQueryV1,
    activeSession: LoginResponse,
  ): Promise<PackagePageV1> =>
    request(`/packages?${queryString(query)}`, activeSession),
  createPeriods: (
    periods: TourDepartureInputV1[],
    branch: string,
    key: string,
    activeSession: LoginResponse,
  ) =>
    request<{ data: TourDepartureV1 }>(
      '/tour-departures/periods',
      activeSession,
      {
        method: 'POST',
        headers: { 'x-branch-id': branch, 'idempotency-key': key },
        body: JSON.stringify(periods),
      },
    ),
  tours: (
    activeSession: LoginResponse,
    futureOnly = false,
  ): Promise<{ version: 1; data: readonly TourDepartureV1[] }> =>
    request(
      futureOnly ? '/tour-departures?futureOnly=true' : '/tour-departures',
      activeSession,
    ),
  tourCosts: (
    tourDepartureId: string,
    activeSession: LoginResponse,
  ): Promise<PackageTourCostGridV1> =>
    request(
      `/tour-costs/${encodeURIComponent(tourDepartureId)}`,
      activeSession,
    ),
  hotelPairSources: (branchId: string, activeSession: LoginResponse) =>
    request<HotelPairSourceV1[]>(
      '/tour-drafts/hotel-pair-sources?branchId=' +
        encodeURIComponent(branchId),
      activeSession,
    ),
  tourDraft: (
    tourId: string,
    batchId: string,
    activeSession: LoginResponse,
  ): Promise<PackageTourDraftV1 | null> =>
    request(
      `/tour-drafts?tourDepartureId=${encodeURIComponent(tourId)}&batchId=${encodeURIComponent(batchId)}`,
      activeSession,
    ),
  saveTourDraft: (
    input: PackageTourDraftSaveV1,
    activeSession: LoginResponse,
  ): Promise<PackageTourDraftV1> =>
    request('/tour-drafts', activeSession, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  detachPeriods: (
    tourId: string,
    input: { groupId: string; periodIds: string[]; selectedIds: string[] },
    activeSession: LoginResponse,
  ) =>
    request(
      '/tour-drafts/' + encodeURIComponent(tourId) + '/detach-periods',
      activeSession,
      { method: 'POST', body: JSON.stringify(input) },
    ),
  tourPublications: (
    tourId: string,
    batchId: string,
    activeSession: LoginResponse,
  ): Promise<readonly PackageTourPublicationV1[]> =>
    request(
      `/tour-drafts/publications?tourDepartureId=${encodeURIComponent(tourId)}&batchId=${encodeURIComponent(batchId)}`,
      activeSession,
    ),
  bannerTemplates: (
    branchId: string,
    activeSession: LoginResponse,
  ): Promise<{ version: 1; data: readonly PackageBannerTemplateV1[] }> =>
    request(
      `/banner-templates?branchId=${encodeURIComponent(branchId)}`,
      activeSession,
    ),
  publishTourDraft: (
    draftId: string,
    input: PackageTourPublishV1,
    activeSession: LoginResponse,
  ): Promise<PackageTourPublicationV1> =>
    request(
      `/tour-drafts/${encodeURIComponent(draftId)}/publish`,
      activeSession,
      { method: 'POST', body: JSON.stringify(input) },
    ),
};
