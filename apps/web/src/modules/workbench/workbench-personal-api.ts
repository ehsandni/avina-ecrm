import { formFeedback } from '@/lib/form-feedback';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import type {
  IamPersonalProfileResponseV1,
  IamPersonalProfileUpdateInputV1,
  WorkbenchActivityResponseV1,
  WorkbenchCalendarEventInputV1,
  WorkbenchCalendarEventV1,
  WorkbenchCalendarResponseV1,
  WorkbenchNoteInputV1,
  WorkbenchNotesResponseV1,
  WorkbenchNoteV1,
  WorkbenchPerformanceResponseV1,
  WorkbenchDailyPackagesResponseV1,
  WorkbenchDailyPackageOptionsV1,
  DocumentDetailV1,
} from '@nora/contracts';
import { getPublicApiBaseUrl } from '@/lib/environment';

export const PROFILE_PHOTO_CHANGED_EVENT = 'rubi:profile-photo-changed';

export class ProfilePhotoUnavailableError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ProfilePhotoUnavailableError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const base = getPublicApiBaseUrl();
  if (!base) throw new Error('نشانی API پیکربندی نشده است.');
  const response = await authenticatedFetch(`${base}/workbench${path}`, base, {
    ...init,
    ...(init?.body instanceof FormData ? { timeoutMs: 120_000 } : {}),
    headers: { accept: 'application/json', ...init?.headers },
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      message?: string | string[];
      error?: { message?: string };
    } | null;
    const message = payload?.error?.message ?? payload?.message;
    throw new Error(
      Array.isArray(message)
        ? message.join(' ')
        : (message ?? 'عملیات میزکار انجام نشد.'),
    );
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

async function requestBlob(
  path: string,
  fallback = 'دریافت عکس پروفایل انجام نشد.',
): Promise<Blob> {
  const base = getPublicApiBaseUrl();
  if (!base) throw new Error('نشانی API پیکربندی نشده است.');
  const response = await authenticatedFetch(`${base}/workbench${path}`, base, {
    timeoutMs: 120_000,
    headers: { accept: '*/*' },
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      message?: string | string[];
      error?: { message?: string };
    } | null;
    const message = payload?.error?.message ?? payload?.message;
    throw new ProfilePhotoUnavailableError(
      Array.isArray(message) ? message.join(' ') : (message ?? fallback),
      response.status,
    );
  }
  return response.blob();
}

const json = (method: 'POST' | 'PATCH', value: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(value),
});

export const workbenchPersonalApi = {
  releasedPackages: (date: string) =>
    request<{
      data: {
        id: string;
        title: string;
        startsOn: string;
        nights: number;
        publishedAt: string;
        departureDates?: string[];
        antalyaBanner?: boolean;
      }[];
    }>('/published-packages?' + new URLSearchParams({ date })),
  releasedFile: (date: string, output: string, kind: string) =>
    requestBlob(
      '/published-packages/file?' + new URLSearchParams({ date, output, kind }),
      'دریافت فایل پکیج انجام نشد.',
    ),
  saveReleasedFile: (
    date: string,
    output: string,
    kind: string,
    blob: Blob,
  ) => {
    const body = new FormData();
    body.append('file', blob, 'output');
    return request(
      '/published-packages/file?' + new URLSearchParams({ date, output, kind }),
      { method: 'POST', body },
    );
  },
  releasedOutput: (date: string, output: string) =>
    request<unknown>(
      '/published-packages?' + new URLSearchParams({ date, output }),
    ),
  dailyPackageOptions: () =>
    request<WorkbenchDailyPackageOptionsV1>('/daily-packages/options'),
  dailyPackages: (query: { branchId: string; date: string; page: number }) =>
    request<WorkbenchDailyPackagesResponseV1>(
      `/daily-packages?${new URLSearchParams({ ...query, page: String(query.page) })}`,
    ),
  publishDailyPackage: (input: {
    branchId: string;
    title: string;
    file: File;
    signal?: AbortSignal;
  }) => {
    const form = new FormData();
    form.set('branchId', input.branchId);
    form.set('title', input.title);
    form.set('file', input.file);
    return request<{ data: DocumentDetailV1 }>('/daily-packages', {
      method: 'POST',
      body: form,
      ...(input.signal ? { signal: input.signal } : {}),
    });
  },
  dailyPackageFile: (id: string) =>
    requestBlob(
      `/daily-packages/${encodeURIComponent(id)}/file`,
      'دریافت پکیج انجام نشد.',
    ),
  procurementFollowUps: () =>
    request<{
      items: {
        id: string;
        requestId: string;
        title: string;
        dueAt: string | null;
        createdAt: string;
      }[];
    }>('/procurement-follow-ups'),
  performance: (
    days: string,
    filter: { range?: string; from?: string; to?: string } = {},
  ) =>
    request<WorkbenchPerformanceResponseV1>(
      `/performance?${new URLSearchParams({ days, ...filter })}`,
    ),
  notes: () => request<WorkbenchNotesResponseV1>('/notes'),
  createNote: (input: WorkbenchNoteInputV1) =>
    request<{ data: WorkbenchNoteV1 }>('/notes', json('POST', input)),
  updateNote: (id: string, input: WorkbenchNoteInputV1) =>
    request<{ data: WorkbenchNoteV1 }>(
      `/notes/${encodeURIComponent(id)}`,
      json('PATCH', input),
    ),
  deleteNote: (id: string) =>
    request<void>(`/notes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  createFolder: (name: string) =>
    request<{ data: { name: string } }>(
      '/note-folders',
      json('POST', { name }),
    ),
  calendar: () =>
    request<WorkbenchCalendarResponseV1 & { availableBranchIds?: string[] }>(
      '/calendar',
    ),
  uploadCalendarAttachment: (input: {
    eventId: string;
    branchId: string;
    title: string;
    file: File;
  }) => {
    const form = new FormData();
    form.set('eventId', input.eventId);
    form.set('branchId', input.branchId);
    form.set('title', input.title);
    form.set('file', input.file);
    return request<{ data: { id: string; scanStatus: string } }>(
      '/calendar/attachment',
      { method: 'POST', body: form },
    );
  },
  createEvent: (input: WorkbenchCalendarEventInputV1, source?: 'request') =>
    request<{ data: WorkbenchCalendarEventV1 }>('/calendar', {
      ...json('POST', input),
      ...(source === 'request' ? formFeedback : {}),
    }),
  updateEvent: (id: string, input: WorkbenchCalendarEventInputV1) =>
    request<{ data: WorkbenchCalendarEventV1 }>(
      `/calendar/${encodeURIComponent(id)}`,
      json('PATCH', input),
    ),
  deleteEvent: (id: string) =>
    request<void>(`/calendar/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  profile: () => request<IamPersonalProfileResponseV1>('/profile'),
  profilePhoto: () => requestBlob('/profile/photo'),
  uploadProfilePhoto: (input: {
    branchId: string;
    title: string;
    file: File;
    displayName?: string;
    email?: string;
    phone?: string;
  }) => {
    const form = new FormData();
    form.set('branchId', input.branchId);
    form.set('title', input.title);
    form.set('file', input.file);
    if (input.displayName !== undefined)
      form.set('displayName', input.displayName);
    if (input.email !== undefined) form.set('email', input.email);
    if (input.phone !== undefined) form.set('phone', input.phone);
    return request<{
      data: {
        id: string;
        scanStatus: string;
        profile?: IamPersonalProfileResponseV1['data'];
      };
    }>('/profile/photo', { method: 'POST', body: form });
  },
  updateProfile: (input: IamPersonalProfileUpdateInputV1) =>
    request<IamPersonalProfileResponseV1>('/profile', json('PATCH', input)),
  activity: () => request<WorkbenchActivityResponseV1>('/activity'),
};
