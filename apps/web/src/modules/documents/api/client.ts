import { authenticatedFetch } from '@/lib/authenticated-fetch';
import type {
  DocumentAuditResponseV1,
  DocumentAccessGrantInputV1,
  DocumentAccessGrantResponseV1,
  DocumentArchiveActionInputV1,
  DocumentBulkActionInputV1,
  DocumentBulkActionResponseV1,
  DocumentCaseOptionsQueryV1,
  DocumentCaseOptionsResponseV1,
  DocumentDetailResponseV1,
  DocumentFavoriteResponseV1,
  DocumentFavoritesResponseV1,
  DocumentListQueryV1,
  DocumentListResponseV1,
  DocumentOptionsResponseV1,
  DocumentDeleteInputV1,
  DocumentUpdateInputV1,
} from '@nora/contracts';

import { getPublicApiBaseUrl } from '../../../lib/environment';
import { notifyNotificationFeedChanged } from '../../notifications/api/client';

export class DocumentsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const baseUrl = getPublicApiBaseUrl();
  if (!baseUrl) throw new DocumentsApiError('نشانی API پیکربندی نشده است.', 0);
  const response = await authenticatedFetch(
    `${baseUrl}/documents${path}`,
    baseUrl,
    {
      timeoutMs: null,
      ...init,
      headers: { accept: 'application/json', ...init?.headers },
    },
  );
  if (!response.ok) {
    const envelope = (await response.json().catch(() => null)) as {
      code?: string;
      message?: string;
      error?: { code?: string; message?: string };
    } | null;
    throw new DocumentsApiError(
      envelope?.error?.message ??
        envelope?.message ??
        'عملیات اسناد ناموفق بود.',
      response.status,
      envelope?.error?.code ?? envelope?.code,
    );
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

async function requestFile(
  path: string,
  sensitiveReason?: string,
  signal?: AbortSignal,
  accessGrantToken?: string,
  confidentialAccessGrantToken?: string,
): Promise<{ blob: Blob; disposition: string | null }> {
  const baseUrl = getPublicApiBaseUrl();
  if (!baseUrl) throw new DocumentsApiError('نشانی API پیکربندی نشده است.', 0);
  const response = await authenticatedFetch(
    `${baseUrl}/documents${path}`,
    baseUrl,
    {
      timeoutMs: null,
      ...(signal ? { signal } : {}),
      headers: {
        accept: '*/*',
        ...(sensitiveReason
          ? {
              'x-sensitive-read-reason': encodeURIComponent(sensitiveReason),
            }
          : {}),
        ...(accessGrantToken
          ? { 'x-document-access-grant': accessGrantToken }
          : {}),
        ...(confidentialAccessGrantToken
          ? { 'x-document-confidential-grant': confidentialAccessGrantToken }
          : {}),
      },
    },
  );
  if (!response.ok) {
    const envelope = (await response.json().catch(() => null)) as {
      code?: string;
      message?: string;
      error?: { code?: string; message?: string };
    } | null;
    throw new DocumentsApiError(
      envelope?.error?.message ?? envelope?.message ?? 'دریافت فایل مجاز نیست.',
      response.status,
      envelope?.error?.code ?? envelope?.code,
    );
  }
  return {
    blob: await response.blob(),
    disposition: response.headers.get('content-disposition'),
  };
}

function serializeQuery(query: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '' && value !== 'ALL') {
      params.set(key, String(value));
    }
  }
  return params.toString();
}

async function refreshNotificationsAfter<T>(operation: Promise<T>): Promise<T> {
  const result = await operation;
  notifyNotificationFeedChanged();
  return result;
}

export const incomingLettersApi = {
  options: () => request<DocumentOptionsResponseV1>('/incoming/options'),
  list: (query: DocumentListQueryV1) =>
    request<DocumentListResponseV1>(`/incoming?${serializeQuery(query)}`),
  upload: (form: FormData) =>
    refreshNotificationsAfter(
      request<DocumentDetailResponseV1>('/incoming/upload', {
        method: 'POST',
        body: form,
      }),
    ),
  preview: (id: string, reason?: string, signal?: AbortSignal) =>
    requestFile(`/incoming/${encodeURIComponent(id)}/preview`, reason, signal),
  download: (id: string) =>
    requestFile(`/incoming/${encodeURIComponent(id)}/download`),
};

export const documentsApi = {
  list(query: DocumentListQueryV1) {
    return request<DocumentListResponseV1>(`?${serializeQuery(query)}`);
  },
  options() {
    return request<DocumentOptionsResponseV1>('/options');
  },
  favorites() {
    return request<DocumentFavoritesResponseV1>('/favorites');
  },
  setFavorite(id: string, favorite: boolean) {
    return request<DocumentFavoriteResponseV1>(
      `/${encodeURIComponent(id)}/favorite`,
      { method: favorite ? 'POST' : 'DELETE' },
    );
  },
  caseOptions(query: DocumentCaseOptionsQueryV1, signal?: AbortSignal) {
    return request<DocumentCaseOptionsResponseV1>(
      `/case-options?${serializeQuery(query)}`,
      signal ? { signal } : undefined,
    );
  },
  detail(
    id: string,
    sensitiveReason?: string,
    confidentialAccessGrantToken?: string,
  ) {
    return request<DocumentDetailResponseV1>(
      `/${encodeURIComponent(id)}`,
      sensitiveReason
        ? {
            headers: {
              'x-sensitive-read-reason': encodeURIComponent(sensitiveReason),
              ...(confidentialAccessGrantToken
                ? {
                    'x-document-confidential-grant':
                      confidentialAccessGrantToken,
                  }
                : {}),
            },
          }
        : confidentialAccessGrantToken
          ? {
              headers: {
                'x-document-confidential-grant': confidentialAccessGrantToken,
              },
            }
          : undefined,
    );
  },
  audit(id: string, confidentialAccessGrantToken?: string) {
    return request<DocumentAuditResponseV1>(
      `/${encodeURIComponent(id)}/audit`,
      confidentialAccessGrantToken
        ? {
            headers: {
              'x-document-confidential-grant': confidentialAccessGrantToken,
            },
          }
        : undefined,
    );
  },
  upload(form: FormData) {
    return refreshNotificationsAfter(
      request<DocumentDetailResponseV1>('/upload', {
        method: 'POST',
        body: form,
      }),
    );
  },
  tourImageOptions(branchId: string) {
    return request<DocumentOptionsResponseV1>(
      '/tour-image/options?' + new URLSearchParams({ branchId }),
    );
  },
  uploadTourImage(form: FormData) {
    return refreshNotificationsAfter(
      request<DocumentDetailResponseV1>('/tour-image', {
        method: 'POST',
        body: form,
      }),
    );
  },
  update(id: string, input: DocumentUpdateInputV1, confidentialGrant?: string) {
    return refreshNotificationsAfter(
      request<DocumentDetailResponseV1>(`/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          ...(confidentialGrant
            ? { 'x-document-confidential-grant': confidentialGrant }
            : {}),
        },
        body: JSON.stringify(input),
      }),
    );
  },
  archive(
    id: string,
    input: DocumentArchiveActionInputV1,
    confidentialGrant?: string,
  ) {
    return refreshNotificationsAfter(
      request<DocumentDetailResponseV1>(`/${encodeURIComponent(id)}/archive`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(confidentialGrant
            ? { 'x-document-confidential-grant': confidentialGrant }
            : {}),
        },
        body: JSON.stringify(input),
      }),
    );
  },
  restore(
    id: string,
    input: DocumentArchiveActionInputV1,
    confidentialGrant?: string,
  ) {
    return refreshNotificationsAfter(
      request<DocumentDetailResponseV1>(`/${encodeURIComponent(id)}/restore`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(confidentialGrant
            ? { 'x-document-confidential-grant': confidentialGrant }
            : {}),
        },
        body: JSON.stringify(input),
      }),
    );
  },
  bulk(input: DocumentBulkActionInputV1, confidentialGrant?: string) {
    return refreshNotificationsAfter(
      request<DocumentBulkActionResponseV1>('/bulk', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(confidentialGrant
            ? { 'x-document-confidential-grant': confidentialGrant }
            : {}),
        },
        body: JSON.stringify(input),
      }),
    );
  },
  permanentlyDelete(
    id: string,
    input: DocumentDeleteInputV1,
    confidentialGrant?: string,
  ) {
    return refreshNotificationsAfter(
      request<void>(`/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: {
          'content-type': 'application/json',
          ...(confidentialGrant
            ? { 'x-document-confidential-grant': confidentialGrant }
            : {}),
        },
        body: JSON.stringify(input),
      }),
    );
  },
  createAccessGrant(id: string, input: DocumentAccessGrantInputV1) {
    return request<DocumentAccessGrantResponseV1>(
      `/${encodeURIComponent(id)}/access-grants`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
  },
  download(
    id: string,
    sensitiveReason?: string,
    accessGrantToken?: string,
    confidentialAccessGrantToken?: string,
  ) {
    return requestFile(
      `/${encodeURIComponent(id)}/download`,
      sensitiveReason,
      undefined,
      accessGrantToken,
      confidentialAccessGrantToken,
    );
  },
  preview(
    id: string,
    sensitiveReason?: string,
    signal?: AbortSignal,
    accessGrantToken?: string,
    confidentialAccessGrantToken?: string,
  ) {
    return requestFile(
      `/${encodeURIComponent(id)}/preview`,
      sensitiveReason,
      signal,
      accessGrantToken,
      confidentialAccessGrantToken,
    );
  },
};
