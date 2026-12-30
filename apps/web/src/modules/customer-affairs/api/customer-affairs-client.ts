import type { WorkbenchMissionV1 } from '@nora/contracts';
import type { WorkbenchLeaveInputV1 } from '@nora/contracts';
import { formFeedback } from '@/lib/form-feedback';
import { localizedFetch } from '@/i18n/localized-fetch';
import type {
  CustomerAffairsDashboard,
  CustomerAffairsLeadInput,
  CustomerAffairsLeadView,
  CustomerAffairsListResponse,
  CustomerAffairsTicketInput,
  CustomerAffairsTicketView,
  CustomerAffairsTimelineInput,
  WorkbenchPolicyDraft,
  WorkbenchPolicyPreview,
  WorkbenchPolicyView,
  WorkbenchRequestInputV1,
  WorkbenchRequestItemV1,
  WorkbenchRequestOptionsV1,
} from '@nora/contracts';

import { getPublicApiBaseUrl } from '@/lib/environment';

export class CustomerAffairsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const base = getPublicApiBaseUrl();
  if (!base)
    throw new CustomerAffairsApiError('نشانی API پیکربندی نشده است.', 0);
  const response = await localizedFetch(`${base}/customer-affairs${path}`, {
    credentials: 'include',
    ...init,
    headers: {
      accept: 'application/json',
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      code?: string;
      message?: string;
      error?: { code?: string; message?: string };
    } | null;
    throw new CustomerAffairsApiError(
      body?.error?.message ?? body?.message ?? 'عملیات امور مشتریان انجام نشد.',
      response.status,
      body?.error?.code ?? body?.code,
    );
  }
  return response.json() as Promise<T>;
}

export interface AffairsListOptions {
  createdFrom?: string;
  createdTo?: string;
  sourceSite?: string;
  page?: number;
  pageSize?: number;
  stage?: string;
  priority?: string;
  overdueOnly?: boolean;
}

export interface AffairsReport {
  generatedAt: string;
  leadStages: Array<{ stage: string; _count: { _all: number } }>;
  ticketStatuses: Array<{ status: string; _count: { _all: number } }>;
  ticketPriorities?: Array<{ priority: string; _count: { _all: number } }>;
  ticketCategories?: Array<{ category: string; _count: { _all: number } }>;
  satisfaction: { average: number | null; count: number };
  correctiveActions: Array<{ status: string; _count: { _all: number } }>;
}

function query(
  search: string,
  status?: string,
  options: AffairsListOptions = {},
) {
  const params = new URLSearchParams({
    page: String(options.page ?? 1),
    pageSize: String(options.pageSize ?? 50),
  });
  const boundary = (value: string, nextDay = false) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
      throw new Error('تاریخ فیلتر معتبر نیست.');
    const date = new Date(`${value}T00:00:00`);
    if (!Number.isFinite(date.getTime()))
      throw new Error('تاریخ فیلتر معتبر نیست.');
    if (nextDay) date.setDate(date.getDate() + 1);
    return date.toISOString();
  };
  if (options.createdFrom)
    params.set('createdFrom', boundary(options.createdFrom));
  if (options.createdTo)
    params.set('createdBefore', boundary(options.createdTo, true));
  if (search.trim()) params.set('search', search.trim());
  if (status && status !== 'ALL') params.set('status', status);
  if (options.stage && options.stage !== 'ALL')
    params.set('stage', options.stage);
  if (options.priority && options.priority !== 'ALL')
    params.set('priority', options.priority);
  if (options.overdueOnly) params.set('overdueOnly', 'true');
  if (options.sourceSite && options.sourceSite !== 'ALL')
    params.set('sourceSite', options.sourceSite);
  return params.toString();
}

async function downloadXlsx(path: string, filename: string) {
  const base = getPublicApiBaseUrl();
  if (!base)
    throw new CustomerAffairsApiError('نشانی API پیکربندی نشده است.', 0);
  const response = await localizedFetch(`${base}/customer-affairs${path}`, {
    credentials: 'include',
    headers: {
      accept:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  });
  if (!response.ok)
    throw new CustomerAffairsApiError(
      'دریافت خروجی Excel انجام نشد.',
      response.status,
    );
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const customerAffairsApi = {
  exportLeads: (search = '', options: AffairsListOptions = {}) =>
    downloadXlsx(
      `/leads/export/xlsx?${query(search, undefined, options)}`,
      'customer-requests.xlsx',
    ),
  exportTickets: (
    search = '',
    status = 'ALL',
    options: AffairsListOptions = {},
  ) =>
    downloadXlsx(
      `/tickets/export/xlsx?${query(search, status, options)}`,
      'customer-tickets.xlsx',
    ),
  previewWorkPolicy: (draft: WorkbenchPolicyDraft, branchId: string) =>
    request<{ data: WorkbenchPolicyPreview }>('/workbench/request-preview', {
      method: 'POST',
      headers: { 'x-branch-id': branchId },
      body: JSON.stringify(draft),
      ...formFeedback,
    }),
  cancelWorkPolicy: (id: string, version: number, reason: string) =>
    request('/workbench/requests/' + encodeURIComponent(id) + '/cancel', {
      method: 'PATCH',
      body: JSON.stringify({ version, reason }),
    }),
  createWorkbenchRequest: (
    input: WorkbenchRequestInputV1,
    branchId: string,
    idempotencyKey = crypto.randomUUID(),
  ) =>
    request<{ data: CustomerAffairsTicketView }>('/workbench/requests', {
      method: 'POST',
      headers: {
        'idempotency-key': idempotencyKey,
        'x-branch-id': branchId,
      },
      body: JSON.stringify(input),
    }),
  workbenchRequestOptions: (branchId: string) =>
    request<{ data: WorkbenchRequestOptionsV1 }>('/workbench/request-options', {
      headers: { 'x-branch-id': branchId },
    }),
  removeWorkbenchRequest: (id: string, feedback?: 'defer') =>
    request<{ data: { id: string } }>(
      `/workbench/requests/${encodeURIComponent(id)}`,
      { method: 'DELETE', ...(feedback === 'defer' && formFeedback) },
    ),
  workbenchRequests: (
    signal?: AbortSignal,
    removed = false,
    dates: Pick<AffairsListOptions, 'createdFrom' | 'createdTo'> = {},
  ) => {
    const params = new URLSearchParams();
    if (removed) params.set('removed', 'mine');
    const boundary = (value: string, nextDay = false) => {
      const civil = new Date(value + 'T00:00:00Z');
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(+civil) ||
        civil.toISOString().slice(0, 10) !== value
      )
        throw new Error('تاریخ فیلتر معتبر نیست.');
      const date = new Date(value + 'T00:00:00+03:30');
      if (nextDay) date.setUTCDate(date.getUTCDate() + 1);
      return date.toISOString();
    };
    if (dates.createdFrom)
      params.set('createdFrom', boundary(dates.createdFrom));
    if (dates.createdTo)
      params.set('createdBefore', boundary(dates.createdTo, true));
    const query = params.toString();
    return request<{ data: WorkbenchRequestItemV1[] }>(
      '/workbench/requests' + (query ? '?' + query : ''),
      signal ? { signal, cache: 'no-store' } : undefined,
    );
  },
  countOwnWorkbenchRequests: (from: string, to: string, signal: AbortSignal) =>
    request<{ total: number }>(
      `/workbench/requests/own-count?${new URLSearchParams({ from, to })}`,
      { signal, cache: 'no-store' },
    ),
  reviewLeaveSubstitute: (id: string, version: number, status: string) =>
    request(`/workbench/requests/${encodeURIComponent(id)}/substitute`, {
      method: 'PATCH',
      body: JSON.stringify({ version, status }),
    }),
  updateMissionFinance: (
    id: string,
    version: number,
    finance: NonNullable<WorkbenchMissionV1['finance']>,
  ) =>
    request(
      '/workbench/requests/' + encodeURIComponent(id) + '/mission-finance',
      { method: 'PATCH', body: JSON.stringify({ version, finance }) },
    ),
  reviewHrWorkbenchRequest: (
    id: string,
    version: number,
    status: string,
    overrideSubstitute = false,
    feedback?: 'defer',
    reason?: string,
  ) =>
    request(`/workbench/hr-requests/${encodeURIComponent(id)}`, {
      ...(feedback === 'defer' && formFeedback),
      method: 'PATCH',
      body: JSON.stringify({ version, status, overrideSubstitute, reason }),
    }),
  removeHrWorkbenchRequest: (id: string) =>
    request(`/workbench/hr-requests/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  hrInboxSeen: () => request<{ data: string[] }>('/workbench/hr-requests/seen'),
  markHrInboxSeen: (id: string, source: 'hr' | 'workbench') =>
    request(
      `/workbench/hr-requests/${encodeURIComponent(id)}/seen?source=${source}`,
      { method: 'POST' },
    ),
  hrInboxForwardRecipients: (id: string, source: 'hr' | 'workbench') =>
    request<{ data: { id: string; displayName: string; username: string }[] }>(
      `/workbench/hr-requests/${encodeURIComponent(id)}/forward-recipients?source=${source}`,
    ),
  forwardHrInboxRequest: (
    id: string,
    input: {
      source: 'hr' | 'workbench';
      target: 'tasks' | 'finance';
      amount?: string;
      recipientId?: string;
      message: string;
    },
    key: string,
  ) =>
    request(`/workbench/hr-requests/${encodeURIComponent(id)}/forward`, {
      method: 'POST',
      headers: { 'idempotency-key': key },
      body: JSON.stringify(input),
    }),
  hrWorkbenchRequests: () =>
    request<{
      data: Array<{
        id: string;
        version: number;
        branchId: string;
        createdAt: string;
        senderId: string;
        senderName: string;
        policy?: WorkbenchPolicyView;
        recipientReview?: boolean;
        mission?: WorkbenchMissionV1;
        leave: WorkbenchLeaveInputV1 | null;
        substituteStatus?: string;
        trackingNumber: string;
        subject: string;
        description: string;
        destinationUnit: string | null;
        status: string;
        priority: string;
        nextActionAt: string;
        updatedAt: string;
      }>;
    }>('/workbench/hr-requests'),
  sendSms: (
    id: string,
    input: { mobile: string; message: string },
    key: string,
  ) =>
    request<{ data: { id: string; status: string; replay: boolean } }>(
      `/tickets/${encodeURIComponent(id)}/sms`,
      {
        method: 'POST',
        headers: { 'idempotency-key': key },
        body: JSON.stringify(input),
      },
    ),
  convertCustomer: (
    id: string,
    input: {
      firstName: string;
      lastName: string;
      nationalId: string;
      expectedVersion: number;
    },
  ) =>
    request(`/leads/${encodeURIComponent(id)}/customer`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  respondHandoff: (
    id: string,
    input: { status: string; reason: string; salesContractId?: string },
  ) =>
    request(`/handoffs/${encodeURIComponent(id)}/respond`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateFollowup: (
    record: CustomerAffairsLeadView | CustomerAffairsTicketView,
    nextAction: string,
    nextActionAt: string,
    changes: Record<string, unknown> = {},
  ) => {
    const lead = 'stage' in record;
    const keys = lead
      ? [
          'title',
          'sourceReference',
          'inboundChannel',
          'contactOccurredAt',
          'travelNeed',
          'originReference',
          'destinationReference',
          'travelStart',
          'travelEnd',
          'datePrecision',
          'dateFlexibility',
          'passengerCount',
          'passengerComposition',
          'requestedServices',
          'budget',
          'specialPreferences',
          'contactFingerprint',
          'customerId',
          'priority',
          'assigneeUserId',
          'queueCode',
        ]
      : [
          'subject',
          'description',
          'channel',
          'contactOccurredAt',
          'category',
          'serviceType',
          'impact',
          'urgency',
          'priority',
          'customerId',
          'customerOwnerUserId',
          'executionOwnerUserId',
          'executionUnit',
          'references',
        ];
    const input = Object.fromEntries(
      keys
        .filter((key) => key in record || key in changes)
        .map((key) => [
          key,
          Object.prototype.hasOwnProperty.call(changes, key)
            ? changes[key]
            : (record as unknown as Record<string, unknown>)[key],
        ]),
    );
    return request(`/${lead ? 'leads' : 'tickets'}/${record.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        ...input,
        nextAction,
        nextActionAt,
        expectedVersion: record.version,
      }),
    });
  },
  transitionLead: (
    id: string,
    input: {
      stage: string;
      reason: string;
      lostReason?: string;
      expectedVersion: number;
    },
  ) =>
    request(`/leads/${id}/transition`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateCorrectiveAction: (
    id: string,
    input: {
      status: string;
      result: string;
      effectivenessReview: string;
      expectedVersion: number;
    },
  ) =>
    request(`/corrective-actions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  dashboard: () => request<{ data: CustomerAffairsDashboard }>('/dashboard'),
  report: (options: AffairsListOptions = {}) =>
    request<{ data: AffairsReport }>(
      `/reports/summary?${query('', undefined, options)}`,
    ),
  leads: (search = '', options: AffairsListOptions = {}) =>
    request<CustomerAffairsListResponse<CustomerAffairsLeadView>>(
      `/leads?${query(search, undefined, options)}`,
    ),
  lead: (id: string) =>
    request<{
      data: CustomerAffairsLeadView & {
        timeline: CustomerAffairsTimelineInput[];
      };
    }>(`/leads/${id}`),
  createLead: (
    input: CustomerAffairsLeadInput,
    branchId?: string,
    idempotencyKey = crypto.randomUUID(),
  ) =>
    request<{ data: CustomerAffairsLeadView }>('/leads', {
      method: 'POST',
      headers: {
        'idempotency-key': idempotencyKey,
        ...(branchId ? { 'x-branch-id': branchId } : {}),
      },
      body: JSON.stringify(input),
    }),
  addLeadTimeline: (id: string, input: CustomerAffairsTimelineInput) =>
    request(`/leads/${id}/timeline`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  qualify: (
    id: string,
    version: number,
    assessment: {
      travelNeedConfirmed: boolean;
      destinationKnown: boolean;
      timingKnown: boolean;
      budgetDiscussed: boolean;
      decisionMakerReachable: boolean;
      contactable: boolean;
      conversionProbability?: number;
    },
  ) =>
    request(`/leads/${id}/qualification`, {
      method: 'POST',
      body: JSON.stringify({
        ...assessment,
        expectedVersion: version,
      }),
    }),
  proposeHandoff: (id: string, version: number) =>
    request(`/leads/${id}/handoffs`, {
      method: 'POST',
      headers: { 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify({ expectedVersion: version }),
    }),
  tickets: (search = '', status = 'ALL', options: AffairsListOptions = {}) =>
    request<CustomerAffairsListResponse<CustomerAffairsTicketView>>(
      `/tickets?${query(search, status, options)}`,
    ),
  ticket: (id: string) =>
    request<{
      data: CustomerAffairsTicketView & {
        timeline: CustomerAffairsTimelineInput[];
        referrals: Array<Record<string, unknown>>;
        correctiveActions: Array<Record<string, unknown>>;
      };
    }>(`/tickets/${id}`),
  createTicket: (
    input: CustomerAffairsTicketInput,
    branchId?: string,
    idempotencyKey = crypto.randomUUID(),
  ) =>
    request<{ data: CustomerAffairsTicketView }>('/tickets', {
      method: 'POST',
      headers: {
        'idempotency-key': idempotencyKey,
        ...(branchId ? { 'x-branch-id': branchId } : {}),
      },
      body: JSON.stringify(input),
    }),
  addTicketTimeline: (id: string, input: CustomerAffairsTimelineInput) =>
    request(`/tickets/${id}/timeline`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  transitionTicket: (
    id: string,
    status:
      | 'TRIAGED'
      | 'IN_PROGRESS'
      | 'WAITING_CUSTOMER'
      | 'WAITING_EXTERNAL'
      | 'CANCELLED',
    expectedVersion: number,
    reason: string,
  ) =>
    request(`/tickets/${id}/transition`, {
      method: 'POST',
      body: JSON.stringify({ status, expectedVersion, reason }),
    }),
  refer: (id: string, input: Record<string, unknown>) =>
    request(`/tickets/${id}/referrals`, {
      method: 'POST',
      headers: { 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify(input),
    }),
  action: (
    id: string,
    action: 'escalate' | 'resolve' | 'close' | 'reopen',
    input: Record<string, unknown>,
  ) =>
    request(`/tickets/${id}/${action}`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  createSatisfactionInvitation: (id: string) =>
    request<{ data: { token: string; expiresAt: string } }>(
      `/tickets/${id}/satisfaction-invitations`,
      { method: 'POST' },
    ),
  submitSatisfaction: (
    token: string,
    input: { score: number; comment?: string },
  ) =>
    request<{ data: { score: number; submittedAt: string } }>(
      `/public/satisfaction/${encodeURIComponent(token)}`,
      { method: 'POST', body: JSON.stringify(input) },
    ),
  workbenchReferrals: () =>
    request<{
      data: Array<{
        id: string;
        ticketId: string;
        trackingNumber: string;
        ticketSubject: string;
        title: string;
        destinationModule: string;
        destinationUnit: string | null;
        status: string;
        dueAt: string;
      }>;
    }>('/workbench/referrals'),
  respondReferral: (
    id: string,
    status: 'IN_PROGRESS' | 'DONE',
    responseSummary: string,
  ) =>
    request(`/referrals/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, responseSummary }),
    }),
};
