import type {
  ReservationTableSummaryV1,
  ReservationTableFlagKey,
  ReservationTableFlagV1,
} from '@nora/contracts';
export const sections = [
  ['dashboard', 'داشبورد'],
  ['inbox', 'درخواست‌ها'],
  ['tickets', 'صدور بلیط'],
  ['hotels', 'رزرو هتل'],
  ['vouchers', 'واچر'],
  ['insurance', 'بیمه سامان'],
  ['manifests', 'گزارش پرواز و Manifest'],
  ['costs', 'هزینه خرید'],
] as const;
export type Section = (typeof sections)[number][0];
export type ViewState =
  | 'LOADING'
  | 'EMPTY'
  | 'ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'CONFLICT'
  | 'SUCCESS'
  | 'NOT_CONFIGURED';
export type QueueStatus =
  | 'NEW'
  | 'ACTION_REQUIRED'
  | 'WAITING_SUPPLIER'
  | 'WAITING_FINANCE'
  | 'READY_FOR_DELIVERY'
  | 'ERROR'
  | 'COMPLETED'
  | 'SUPPLIER_CONFIRMED'
  | 'VOUCHER_ISSUED'
  | 'CANCELLED';
export const statusLabels: Record<QueueStatus, string> = {
  NEW: 'درخواست جدید',
  ACTION_REQUIRED: 'در انتظار اقدام',
  WAITING_SUPPLIER: 'ارسال‌شده به کارگزار',
  WAITING_FINANCE: 'در انتظار تأیید مالی',
  READY_FOR_DELIVERY: 'آماده تحویل',
  ERROR: 'خطادار',
  COMPLETED: 'تکمیل‌شده',
  SUPPLIER_CONFIRMED: 'آماده صدور واچر هتل',
  VOUCHER_ISSUED: 'واچر صادرشده',
  CANCELLED: 'ابطال‌شده',
};
export interface RequestView {
  tableSummary?: ReservationTableSummaryV1 | undefined;
  tableFlags?:
    | Partial<
        Record<ReservationTableFlagKey, ReservationTableFlagV1 | undefined>
      >
    | undefined;
  workflowVersion?: number | undefined;
  transfer?: string | undefined;
  guide?: string | undefined;
  excursion?: string | undefined;
  hotelStars?: string | undefined;
  ticketKind?: string | undefined;
  cost?: string | undefined;
  id: string;
  contractId?: string;
  contractNumber: string;
  branchId: string;
  branchName: string;
  issuerName: string;
  customerName: string;
  salesCounter: string;
  assignee: string | null;
  passengerNames: readonly string[];
  services: readonly (
    'FLIGHT' | 'TRAIN' | 'BUS' | 'HOTEL' | 'INSURANCE' | 'OTHER'
  )[];
  priority: 'NORMAL' | 'HIGH' | 'URGENT' | 'UNSPECIFIED';
  deadline: string | null;
  receivedAt?: string;
  travelDate?: string;
  destination?: string;
  hotelName?: string;
  hotelId?: string | undefined;
  hotels?: readonly { hotelId?: string | undefined; name: string }[];
  serviceTitles?: readonly string[];
  serviceItems?: readonly { kind: string; title: string }[];
  mealServiceId?: string | undefined;
  mealServiceName?: string | undefined;
  hotelNotes?: string | undefined;
  hasNotes?: boolean;
  carrierName?: string;
  destinationId?: string | undefined;
  checkIn?: string | undefined;
  checkOut?: string | undefined;
  roomCount?: number | undefined;
  singleRooms?: number | undefined;
  doubleRooms?: number | undefined;
  extraBeds?: number | undefined;
  familyTripleRooms?: number | undefined;
  hotelRequested?: boolean | undefined;
  voucherReady?: boolean | undefined;
  hotelConfirmed?: boolean | undefined;
  amendedAt?: string | undefined;
  correctedAt?: string | undefined;
  salesCorrectionPending?: boolean | undefined;
  createdAt: string;
  status: QueueStatus;
  /** Counts issued documents once, not once per passenger/segment join. */
  issues: readonly { id: string; issuedAt: string }[];
}
export interface Query {
  search: string;
  status: QueueStatus | 'ALL';
  service: string;
  /** Old tokens remain accepted for callers; the queue always follows contract numbers. */
  sort: 'contract' | 'oldest' | 'deadline' | 'newest' | 'priority';
  page: number;
  pageSize: number;
  dateBasis: 'createdAt' | 'receivedAt' | 'travelDate';
  fromDate: string;
  toDate: string;
}
export const defaultQuery: Query = {
  search: '',
  status: 'ALL',
  service: 'ALL',
  sort: 'contract',
  page: 1,
  pageSize: 10,
  dateBasis: 'createdAt',
  fromDate: '',
  toDate: '',
};
/**
 * The inbox has a bounded default window, while an explicit calendar range
 * always remains the user's source of truth.
 */
export function reservationWindowQuery(query: Query, now: string): Query {
  if (query.fromDate || query.toDate) return query;
  const today = reservationDay(now);
  if (!today) return query;
  return {
    ...query,
    fromDate: subtractCalendarMonths(today, 1),
    toDate: today,
  };
}
export const serviceLabels: Record<RequestView['services'][number], string> = {
  FLIGHT: 'هواپیما',
  TRAIN: 'قطار',
  BUS: 'اتوبوس',
  HOTEL: 'هتل',
  INSURANCE: 'بیمه',
  OTHER: 'سایر خدمات',
};
export interface ViewAccess {
  authenticated: boolean;
  permissions: readonly string[];
  branchIds: readonly string[];
}
export function accessibleRows(
  rows: readonly RequestView[],
  access: ViewAccess,
): RequestView[] {
  if (
    !access.authenticated ||
    !access.permissions.includes('reservations.read')
  )
    return [];
  return rows.filter((row) => access.branchIds.includes(row.branchId));
}
function normalizeSearch(value: string) {
  return value
    .normalize('NFKC')
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .trim()
    .toLocaleLowerCase('fa');
}
export function queryRows(rows: readonly RequestView[], query: Query) {
  const search = normalizeSearch(query.search);
  const contractOrder = new Intl.Collator('en', {
    numeric: true,
    sensitivity: 'base',
  });
  const dateError = validateDateRange(query.fromDate, query.toDate);
  const filtered = rows.filter(
    (r) =>
      !dateError &&
      matchesDateRange(r, query) &&
      (query.status === 'ALL' || r.status === query.status) &&
      (query.service === 'ALL' ||
        r.services.some((s) => s === query.service)) &&
      [
        r.contractNumber,
        r.customerName,
        r.salesCounter,
        r.assignee ?? '',
        ...r.passengerNames,
        r.destination ?? '',
        r.hotelName ?? '',
        r.carrierName ?? '',
        r.mealServiceName ?? '',
        r.hotelNotes ?? '',
        ...(r.serviceTitles ?? []),
      ].some((v) => normalizeSearch(v).includes(search)),
  );
  filtered.sort((a, b) => {
    const order = contractOrder.compare(
      normalizeSearch(a.contractNumber),
      normalizeSearch(b.contractNumber),
    );
    return order || a.id.localeCompare(b.id);
  });
  const pageSize = Number.isFinite(query.pageSize)
    ? Math.max(1, Math.min(100, Math.trunc(query.pageSize)))
    : 10;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Number.isFinite(query.page)
    ? Math.max(1, Math.min(pages, Math.trunc(query.page)))
    : 1;
  return {
    dateError,
    filteredRows: filtered,
    rows: filtered.slice((page - 1) * pageSize, page * pageSize),
    total: filtered.length,
    page,
    pages,
  };
}
export function dashboard(rows: readonly RequestView[], now: string) {
  const timestamp = Date.parse(now);
  const today = now.slice(0, 10);
  const issued = new Set(
    rows.flatMap((r) =>
      r.issues
        .filter((i) => i.issuedAt.slice(0, 10) === today)
        .map((i) => i.id),
    ),
  );
  return {
    counts: Object.fromEntries(
      Object.keys(statusLabels).map((status) => [
        status,
        rows.filter((r) => r.status === status).length,
      ]),
    ) as Record<QueueStatus, number>,
    nearSla: rows.filter(
      (r) =>
        !['COMPLETED', 'CANCELLED'].includes(r.status) &&
        (r.status === 'ERROR' ||
          (r.deadline !== null &&
            Date.parse(r.deadline) <= timestamp + 60 * 60 * 1000)),
    ).length,
    issuedToday: issued.size,
  };
}
export const messages: Record<ViewState, { title: string; body: string }> = {
  LOADING: { title: 'در حال دریافت درخواست‌ها', body: 'لطفاً کمی صبر کنید.' },
  EMPTY: {
    title: 'درخواستی وجود ندارد',
    body: 'درخواست‌های تأییدشده فروش پس از دریافت در این بخش قرار می‌گیرند.',
  },
  ERROR: {
    title: 'دریافت اطلاعات انجام نشد',
    body: 'اتصال را بررسی و دوباره تلاش کنید.',
  },
  UNAUTHORIZED: {
    title: 'ورود به حساب لازم است',
    body: 'برای مشاهده درخواست‌ها وارد حساب شوید.',
  },
  FORBIDDEN: {
    title: 'دسترسی مجاز نیست',
    body: 'مجوز مشاهده رزرواسیون برای این حساب یا شعبه فعال نیست.',
  },
  CONFLICT: {
    title: 'اطلاعات تغییر کرده است',
    body: 'نسخه تازه درخواست را دریافت و دوباره بررسی کنید.',
  },
  SUCCESS: {
    title: 'اطلاعات دریافت شد',
    body: 'درخواست‌ها در محدوده شعبه مجاز نمایش داده می‌شوند.',
  },
  NOT_CONFIGURED: {
    title: 'در انتظار اتصال',
    body: 'اتصال این بخش هنوز آماده نیست؛ صدور و ارسال فعال نشده است.',
  },
};

/** Authorized read projections only. No provider payload, identity number or download URL. */
export interface OperationView {
  id: string;
  requestId: string;
  section: Exclude<Section, 'dashboard' | 'inbox' | 'timeline'>;
  title: string;
  statusLabel: string;
  fields: readonly { label: string; value: string }[];
}
export interface TimelineView {
  id: string;
  requestId: string;
  actorLabel: string;
  actionLabel: string;
  occurredAt: string;
  outcome: 'ALLOWED' | 'DENIED';
}

export const statusTones: Record<
  QueueStatus,
  'pink' | 'lightGray' | 'darkGray' | 'red' | 'neutral'
> = {
  NEW: 'pink',
  WAITING_SUPPLIER: 'lightGray',
  SUPPLIER_CONFIRMED: 'lightGray',
  VOUCHER_ISSUED: 'darkGray',
  CANCELLED: 'red',
  ACTION_REQUIRED: 'neutral',
  WAITING_FINANCE: 'neutral',
  READY_FOR_DELIVERY: 'neutral',
  ERROR: 'neutral',
  COMPLETED: 'neutral',
};
export const workflowLegend: QueueStatus[] = [
  'NEW',
  'WAITING_SUPPLIER',
  'VOUCHER_ISSUED',
  'CANCELLED',
];
const civilDate = /^\d{4}-\d{2}-\d{2}$/;
export function isCivilDate(value: string): boolean {
  if (!civilDate.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed) &&
    new Date(parsed).toISOString().slice(0, 10) === value
  );
}
/** DatePicker stores Gregorian civil days. Instant boundaries are displayed in Tehran. */
export function reservationDay(value: string | undefined): string | null {
  if (!value) return null;
  if (isCivilDate(value)) return value;
  if (
    !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value));
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function validateDateRange(from: string, to: string): string | null {
  if ((from && !isCivilDate(from)) || (to && !isCivilDate(to)))
    return 'تاریخ واردشده معتبر نیست.';
  if (from && to && from > to)
    return 'تاریخ شروع باید قبل از تاریخ پایان یا برابر آن باشد.';
  return null;
}
function subtractCalendarMonths(day: string, months: number): string {
  const [year = 0, month = 0, date = 0] = day.split('-').map(Number);
  const monthIndex = month - 1 - months;
  const targetYear = year + Math.floor(monthIndex / 12);
  const targetMonth = ((monthIndex % 12) + 12) % 12;
  const lastDay = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate();
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(
    Math.min(date, lastDay),
  ).padStart(2, '0')}`;
}
function matchesDateRange(row: RequestView, query: Query): boolean {
  if (!query.fromDate && !query.toDate) return true;
  const day = reservationDay(row[query.dateBasis]);
  return (
    day !== null &&
    (!query.fromDate || day >= query.fromDate) &&
    (!query.toDate || day <= query.toDate)
  );
}
