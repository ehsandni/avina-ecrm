import { canViewRoute, canViewScreen } from '@nora/contracts';
import { z } from 'zod';
import type { RecordShape } from './owner-record-intent';
import type { OwnerRead } from './owner-record-report';
import type { AnswerPart } from './planned-answer';

const uuid = z.string().uuid();
const notes = z.object({
  data: z.array(
    z.object({ id: uuid, items: z.array(z.object({ done: z.boolean() })) }),
  ),
});
const events = z.object({
  data: z.array(
    z.object({
      id: uuid,
      branchId: uuid,
      status: z.enum(['PLANNED', 'ACTIVE', 'COMPLETED', 'CANCELLED']),
    }),
  ),
});
const inbox = z.object({
  data: z.array(
    z.object({
      id: uuid,
      branchId: uuid.optional(),
      status: z.string().min(1),
      source: z.enum(['workbench', 'hr']).optional(),
      progress: z.object({ completed: z.boolean() }).optional(),
    }),
  ),
});
const assignments = z.object({
  data: z.array(z.object({ id: uuid, branchId: uuid })),
});
const openStates = new Set([
  'NEW',
  'TRIAGED',
  'IN_PROGRESS',
  'WAITING_CUSTOMER',
  'WAITING_EXTERNAL',
  'REOPENED',
  'NEEDS_REVISION',
  'در انتظار تایید',
  'در انتظار بررسی',
  'در انتظار مدیر',
  'نیازمند اصلاح',
]);
const closedStates = new Set([
  'APPROVED',
  'REJECTED',
  'RESOLVED',
  'CLOSED',
  'CANCELLED',
  'DONE',
  'COMPLETED',
  'تاییدشده',
  'ردشده',
  'لغوشده',
  'تکمیل شده',
  'بسته شده',
  'باطل شده',
]);
const labels = {
  note: 'ردیف باز چک‌لیست یادداشت',
  event: 'رویداد باز تقویم',
  inbox: 'درخواست باز کارتابل',
  assignment: 'وظیفهٔ باز واگذارشده',
};
type Kind = keyof typeof labels;
type Work = { id: string; kind: Kind; branch?: string; ordinal?: number };
const number = (value: number) => value.toLocaleString('fa-IR');

export function visaUnitReport(
  question: string,
  permissions: readonly string[],
): AnswerPart {
  const href = '/master-data/tours-travel-services?resource=visa-services';
  return {
    question,
    status: 'unavailable',
    text: 'برای درخواست‌های داخلی، تماس‌های ارجاعی و وظایف واحد ویزا، گردش‌کار مستقلی در سامانه ثبت نمی‌شود. به همین دلیل نورا نمی‌تواند تعداد، فهرست یا تفکیک این موارد را گزارش کند. در اطلاعات پایه ← تور و خدمات سفر ← ویزا، اطلاعات اخذ ویزای هر کشور، تصاویر و مدارک مورد نیاز نگهداری می‌شود.',
    links:
      canViewRoute(permissions, href) &&
      canViewScreen(permissions, 'master-data.resource.visa-services')
        ? [{ href, label: 'مشاهدهٔ اطلاعات پایهٔ ویزا' }]
        : [],
  };
}

export async function openWorkReport(
  question: string,
  shape: RecordShape,
  actor: { permissions: readonly string[]; branchIds: readonly string[] },
  read: OwnerRead,
): Promise<AnswerPart> {
  const tabs = ['today', 'notes', 'calendar', 'requests'];
  if (
    !canViewRoute(actor.permissions, '/workbench') ||
    tabs.some(
      (tab) => !canViewScreen(actor.permissions, 'workbench.tab.' + tab),
    )
  )
    return {
      question,
      status: 'denied',
      text: 'نورا برای محاسبهٔ مجموع کارهای باز به دسترسی بخش‌های خانه، یادداشت‌ها، تقویم و کارتابل همین حساب نیاز دارد.',
      links: [],
    };
  const [noteRows, eventRows, requestRows, taskRows] = await Promise.all([
    read('/workbench/notes').then((r) => notes.parse(r).data),
    read('/workbench/calendar').then((r) => events.parse(r).data),
    read('/customer-affairs/workbench/requests').then(
      (r) => inbox.parse(r).data,
    ),
    read('/workbench/open-assignment-facts').then(
      (r) => assignments.parse(r).data,
    ),
  ]);
  if (
    [...eventRows, ...requestRows, ...taskRows].some(
      (row) => row.branchId && !actor.branchIds.includes(row.branchId),
    )
  ) {
    return {
      question,
      status: 'denied',
      text: 'دامنهٔ شعب پاسخ با دسترسی این حساب تطبیق ندارد.',
      links: [],
    };
  }
  const rows: Work[] = [];
  let unknownStatus = 0;
  for (const note of noteRows) {
    note.items.forEach((item, index) => {
      if (!item.done)
        rows.push({ id: note.id, kind: 'note', ordinal: index + 1 });
    });
  }
  for (const event of eventRows) {
    if (event.status === 'PLANNED' || event.status === 'ACTIVE')
      rows.push({ id: event.id, kind: 'event', branch: event.branchId });
  }
  for (const request of requestRows) {
    const state = request.status
      .trim()
      .replace(/تأیید/gu, 'تایید')
      .replace(/\u200c/gu, ' ');
    if (
      request.progress?.completed ||
      closedStates.has(state) ||
      closedStates.has(state.replace(/ /gu, ''))
    )
      continue;
    if (openStates.has(state))
      rows.push({
        id: request.id,
        kind: 'inbox',
        ...(request.branchId && { branch: request.branchId }),
      });
    else unknownStatus++;
  }
  for (const task of taskRows)
    rows.push({ id: task.id, kind: 'assignment', branch: task.branchId });
  const keys = new Set(rows.map((r) => [r.kind, r.id, r.ordinal].join('/')));
  if (keys.size !== rows.length)
    throw new Error('DUPLICATE_WORKBENCH_WORK_ROWS');
  // The native panel currently returns bounded lists. An exact boundary is
  // ambiguous; show the observed records without certifying a total.
  const limited =
    noteRows.length >= 500 ||
    eventRows.length >= 1000 ||
    requestRows.filter((r) => r.source !== 'hr').length >= 100 ||
    requestRows.filter((r) => r.source === 'hr').length >= 100;
  const lines = [
    (limited || unknownStatus
      ? 'حداقل کارهای باز قابل تأیید برای حساب شما'
      : 'تعداد کارهای باز قابل مشاهده برای حساب شما') +
      ' — ' +
      number(rows.length),
    ...Object.entries(labels).map(
      ([kind, label]) =>
        label + ' — ' + number(rows.filter((r) => r.kind === kind).length),
    ),
    'در یادداشت‌ها هر ردیف انجام‌نشدهٔ چک‌لیست یک کار است. هر رویداد باز، درخواست باز کارتابل و وظیفهٔ باز واگذارشده نیز یک بار شمرده می‌شود.',
  ];
  if (limited)
    lines.push(
      'محدودیت نمایش یکی از فهرست‌های میزکار، تأیید تعداد کل را برای نورا ممکن نمی‌کند.',
    );
  if (unknownStatus)
    lines.push(
      'درخواست با وضعیت قابل تشخیص‌نبودن باز یا بسته — ' +
        number(unknownStatus),
    );
  if (shape === 'list') {
    const ordered = [...rows].sort(
      (a, b) =>
        a.id.localeCompare(b.id, 'en') ||
        a.kind.localeCompare(b.kind, 'en') ||
        (a.ordinal ?? 0) - (b.ordinal ?? 0),
    );
    for (const row of ordered.slice(0, 10))
      lines.push(
        labels[row.kind] +
          ' — ' +
          row.id +
          (row.ordinal === undefined ? '' : '، ردیف ' + number(row.ordinal)),
      );
    if (rows.length > 10)
      lines.push(
        '۱۰ مورد اول از کارهای باز مشاهده‌شده به ترتیب شناسه نمایش داده شد.',
      );
  }
  if (shape === 'branch') {
    const counts = new Map<string, number>();
    for (const row of rows)
      counts.set(row.branch ?? '', (counts.get(row.branch ?? '') ?? 0) + 1);
    for (const [branch, count] of [...counts].sort())
      lines.push((branch || 'شعبه ثبت‌نشده در منبع') + ' — ' + number(count));
  }
  if (shape === 'company')
    lines.push(
      'برای این کارها شرکتِ مالک در منابع میزکار ثبت نمی‌شود. تعداد کارهای باز با مالکیت شرکتی نامشخص — ' +
        number(rows.length),
    );
  return {
    question,
    status:
      limited || unknownStatus || (rows.length && shape === 'company')
        ? 'partial'
        : rows.length
          ? 'answer'
          : 'empty',
    text: lines.join('\n'),
    source:
      'workbench/notes, workbench/calendar, customer-affairs/workbench/requests, workbench/open-assignment-facts',
    observedAt: new Date().toISOString(),
    links: [{ href: '/workbench', label: 'مشاهدهٔ میزکار من' }],
  };
}
