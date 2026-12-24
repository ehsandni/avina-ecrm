'use client';
import { downloadStarted, downloadFailed } from '@/components/ui/file-feedback';
import { RefreshCw } from 'lucide-react';
import Link from '@/components/access-link';
import { HotelSavingsDashboard } from '../components/hotel-purchase-savings';
import { useQueueNames } from './queue-names';
import { TableStatusCheckbox, tableFlagColumns } from './table-status-checkbox';
import { ContractTableAction } from './contract-table-action';
import { HotelTableAction } from './hotel-table-action';
import { ReservationServices } from './reservation-services';
import { ResizableRequestTable } from './resizable-request-table';
import {
  reservationColumns,
  reservationCells,
  reservationExportRows,
} from './reservation-table';

import { Suspense, useRef, useState } from 'react';
import { ContractCorrectionDeepLink } from '../components/contract-correction-history';
import { ContractActionPanel } from './action-panel';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/form-controls';
import {
  accessibleRows,
  dashboard,
  defaultQuery,
  messages,
  reservationWindowQuery,
  queryRows,
  sections,
  serviceLabels,
  statusLabels,
  statusTones,
  workflowLegend,
  type Query,
  type RequestView,
  type Section,
  type ViewAccess,
  type ViewState,
  type OperationView,
} from './model';
import styles from './workspace.module.css';
import { ManifestExport } from '../components/manifest-export';

const noAccess: ViewAccess = {
  authenticated: false,
  permissions: [],
  branchIds: [],
};
const operationContent: Record<
  Exclude<Section, 'dashboard' | 'inbox'>,
  { title: string; fields: string[]; action: string; note: string }
> = {
  tickets: {
    title: 'صدور بلیط',
    fields: [
      'مسافر تخصیص‌یافته',
      'خدمت قرارداد',
      'مسیر سفر',
      'نوع وسیله',
      'ظرفیت شرکت',
      'کد داخلی صدور',
    ],
    action: 'صدور بلیط',
    note: 'صدور بلیط پس از بررسی اطلاعات مسافر و تأیید تخصیص ظرفیت انجام می‌شود.',
  },
  hotels: {
    title: 'فرم رزرو هتل',
    fields: [
      'هتل',
      'کارگزار',
      'ورود و خروج',
      'نوع و تعداد اتاق',
      'فهرست اتاق‌بندی',
      'درخواست مسافر',
      'لیدر',
      'متن تابلو',
    ],
    action: 'ارسال به کارگزار',
    note: 'اتاق‌بندی از قرارداد فروش دریافت می‌شود. پاسخ کارگزار در همین پرونده ثبت خواهد شد.',
  },
  vouchers: {
    title: 'واچر هتل',
    fields: [
      'رزرو تأییدشده',
      'شماره تأیید کارگزار',
      'شرکت صادرکننده',
      'نسخه سربرگ',
      'وضعیت تحویل',
    ],
    action: 'صدور واچر',
    note: 'واچر فقط پس از تأیید کارگزار صادر می‌شود؛ تحویل به فروش یا مسافر نیازمند تأیید مالی است.',
  },
  insurance: {
    title: 'بیمه سامان',
    fields: [
      'مسافر',
      'کشور مقصد',
      'بازه سفر',
      'طرح بیمه',
      'وضعیت درخواست',
      'شماره بیمه‌نامه',
    ],
    action: 'صدور بیمه',
    note: 'اتصال بیمه سامان آماده نیست. هیچ درخواست یا بیمه‌نامه‌ای ایجاد نشده است.',
  },
  manifests: {
    title: 'منیفست',
    fields: [
      'مسیر',
      'تاریخ حرکت',
      'شماره پرواز',
      'شرکت صادرکننده',
      'نسخه قالب ایرلاین',
      'مسافران',
      'زمان ارسال',
    ],
    action: 'آماده‌سازی MANIFEST',
    note: '',
  },
  costs: {
    title: 'پیشنهاد هزینه خرید',
    fields: [
      'خدمت قرارداد',
      'تأمین‌کننده',
      'قیمت خرید اولیه',
      'تخفیف کارگزار',
      'هزینه جانبی',
      'قیمت خرید خالص',
      'ارز',
      'نرخ ارز مرجع',
    ],
    action: 'ثبت پیشنهاد هزینه',
    note: 'قیمت خالص برابر خرید اولیه منهای تخفیف، به‌علاوه هزینه جانبی است. ثبت حسابداری در مالی انجام می‌شود.',
  },
};
export interface ReservationWorkspaceProps {
  state?: ViewState;
  rows?: readonly RequestView[];
  operations?: readonly OperationView[];
  access?: ViewAccess;
  now?: string;
  initialSection?: Section;
  /** Preview reveals layout only. It never grants access to rows or enables mutation. */
  preview?: boolean;
  newRequestCount?: number;
  onDismissNewRequests?: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  refreshError?: string;
  refreshRevision?: number;
}
const summaryFields: Partial<
  Record<(typeof reservationColumns)[number], string>
> = {
  'شماره قرارداد': 'identity',
  مقصد: 'destination',
  Hotel: 'hotel',
  'طرف قرارداد': 'customer',
  'تاریخ رفت': 'date',
  'تاریخ برگشت': 'date',
};

/** Mount after the Sales route handoff. No API calls, credentials, local storage or mock records. */
export function ReservationOperationsWorkspace({
  state = 'NOT_CONFIGURED',
  rows = [],
  operations = [],
  access = noAccess,
  now = '1970-01-01T00:00:00.000Z',
  initialSection = 'dashboard',
  preview = false,
  newRequestCount = 0,
  onDismissNewRequests,
  onRefresh,
  refreshing = false,
  refreshError = '',
  refreshRevision = 0,
}: ReservationWorkspaceProps) {
  const [section, setSection] = useState<Section>(initialSection);
  const [query, setQuery] = useState<Query>(defaultQuery);
  const [searchText, setSearchText] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const operationsPanel = useRef<HTMLElement>(null);
  const effectiveState = preview
    ? 'NOT_CONFIGURED'
    : state === 'LOADING' || state === 'NOT_CONFIGURED'
      ? state
      : !access.authenticated
        ? 'UNAUTHORIZED'
        : !access.permissions.includes('reservations.read')
          ? 'FORBIDDEN'
          : state;
  const rawVisibleRows =
    effectiveState === 'SUCCESS' ? accessibleRows(rows, access) : [];
  const names = useQueueNames(rawVisibleRows, refreshRevision);
  const visibleRows = names.rows;
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const effectiveQuery = reservationWindowQuery(
    section === 'inbox' && query.dateBasis === 'receivedAt'
      ? { ...query, dateBasis: defaultQuery.dateBasis }
      : query,
    now,
  );
  const result = queryRows(visibleRows, effectiveQuery);
  const metrics = dashboard(result.filteredRows, now);
  if (selectedId === null && result.filteredRows[0])
    setSelectedId(result.filteredRows[0].id);
  const selected =
    result.filteredRows.find((r) => r.id === selectedId) ??
    result.filteredRows[0];
  const available = effectiveState === 'SUCCESS';
  const message = messages[effectiveState];
  const visibleOperations = operations.filter(
    (op) =>
      op.section === section &&
      result.filteredRows.some((row) => row.id === op.requestId) &&
      (!selected || op.requestId === selected.id),
  );
  function changeQuery(patch: Partial<Query>) {
    setQuery((current) => ({ ...current, ...patch, page: 1 }));
  }
  return (
    <main dir="rtl" className={styles.workspace} aria-label="رزرواسیون">
      <div className={styles.operationLayout}>
        <div className={styles.operationMain}>
          <header className={styles.header}>
            <div>
              <h1>رزرواسیون</h1>
            </div>
            <span className={styles.badge}>
              {preview
                ? 'پیش‌نمایش ساختار · بدون داده واقعی'
                : available
                  ? 'صف درخواست‌ها'
                  : message.title}
            </span>
          </header>
          <nav className={styles.tabs} aria-label="بخش‌های رزرواسیون">
            {sections
              .filter(
                ([key]) =>
                  ![
                    'tickets',
                    'hotels',
                    'vouchers',
                    'insurance',
                    'costs',
                  ].includes(key),
              )
              .map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  aria-current={section === key ? 'page' : undefined}
                  onClick={() => setSection(key)}
                >
                  {label}
                </button>
              ))}
            {available && (
              <Link href="/reservations/insurance">بیمه مسافرتی</Link>
            )}
          </nav>
          {!available && (
            <section
              className={styles.notice}
              role={
                ['ERROR', 'FORBIDDEN', 'CONFLICT'].includes(effectiveState)
                  ? 'alert'
                  : 'status'
              }
              aria-live="polite"
            >
              <strong>{message.title}</strong>
              <p>{message.body}</p>
              {effectiveState === 'UNAUTHORIZED' && (
                <a href="/login">ورود به حساب</a>
              )}
            </section>
          )}
          {available && newRequestCount > 0 && (
            <aside
              className={styles.newRequests}
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              <div>
                <strong>
                  {newRequestCount.toLocaleString('fa-IR')} درخواست جدید به
                  رزرواسیون رسید
                </strong>
                <p>درخواست‌ها به صف اضافه شدند؛ فیلتر فعلی شما حفظ شده است.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  changeQuery({
                    ...defaultQuery,
                    status: 'NEW',
                    sort: defaultQuery.sort,
                  });
                  setSection('inbox');
                  onDismissNewRequests?.();
                }}
              >
                مشاهده درخواست‌های جدید
              </button>
              <button
                type="button"
                onClick={() => onDismissNewRequests?.()}
                aria-label="بستن اعلان درخواست‌های جدید"
              >
                بستن
              </button>
            </aside>
          )}
          {section === 'dashboard' && (
            <>
              <section
                className={styles.panel}
                aria-label="فیلتر تاریخ داشبورد"
              >
                <div className={styles.panelTitle}>
                  <h2>بازهٔ زمانی داشبورد</h2>
                  <span>نمایش آمار بر اساس تاریخ انتخاب‌شده</span>
                </div>
                <div className={styles.filters}>
                  <label>
                    مبنای تاریخ
                    <Select
                      dir="rtl"
                      value={query.dateBasis}
                      onValueChange={(value) =>
                        changeQuery({ dateBasis: value as Query['dateBasis'] })
                      }
                    >
                      <SelectTrigger
                        aria-label="مبنای تاریخ"
                        className="min-w-0 text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="createdAt">تاریخ ایجاد</SelectItem>
                        <SelectItem value="receivedAt">تاریخ دریافت</SelectItem>
                        <SelectItem value="travelDate">تاریخ سفر</SelectItem>
                      </SelectContent>
                    </Select>
                  </label>
                  <label>
                    از تاریخ
                    <DatePicker
                      value={effectiveQuery.fromDate}
                      onChange={(fromDate) => changeQuery({ fromDate })}
                    />
                  </label>
                  <label>
                    تا تاریخ
                    <DatePicker
                      value={effectiveQuery.toDate}
                      onChange={(toDate) => changeQuery({ toDate })}
                    />
                  </label>
                </div>
                {result.dateError && (
                  <p id="reservation-date-error" role="alert">
                    {result.dateError}
                  </p>
                )}
              </section>
              <HotelSavingsDashboard
                from={effectiveQuery.fromDate}
                to={effectiveQuery.toDate}
                dateBasis={effectiveQuery.dateBasis}
              />
              <section className={styles.metrics} aria-label="خلاصه رزرواسیون">
                {(Object.keys(statusLabels) as (keyof typeof statusLabels)[])
                  .filter(
                    (s) =>
                      ![
                        'COMPLETED',
                        'CANCELLED',
                        'VOUCHER_ISSUED',
                        'SUPPLIER_CONFIRMED',
                      ].includes(s),
                  )
                  .map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => {
                        changeQuery({ status });
                        setSection('inbox');
                      }}
                    >
                      <span>{statusLabels[status]}</span>
                      <strong>
                        {available
                          ? metrics.counts[status].toLocaleString('fa-IR')
                          : '—'}
                      </strong>
                      <small>مشاهده درخواست‌ها ←</small>
                    </button>
                  ))}
                <div>
                  <span>خطادار یا نزدیک مهلت</span>
                  <strong>
                    {available ? metrics.nearSla.toLocaleString('fa-IR') : '—'}
                  </strong>
                </div>
                <div>
                  <span>صدور امروز</span>
                  <strong>
                    {available
                      ? metrics.issuedToday.toLocaleString('fa-IR')
                      : '—'}
                  </strong>
                  <small>بر مبنای روز UTC</small>
                </div>
              </section>
              <section className={styles.panel}>
                <h2>خدمات سفر</h2>
                <div className={styles.serviceGrid}>
                  {Object.entries(serviceLabels).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        changeQuery({ service: key });
                        setSection('inbox');
                      }}
                    >
                      {label}
                      <strong>
                        {available
                          ? visibleRows
                              .filter((r) => r.services.some((s) => s === key))
                              .length.toLocaleString('fa-IR')
                          : '—'}
                      </strong>
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}
          {section === 'inbox' && (
            <section className={styles.panel}>
              <div className={styles.panelTitle}>
                <div className="flex flex-wrap items-center gap-3">
                  <h2>درخواست‌ها</h2>
                  {onRefresh && (
                    <button
                      type="button"
                      disabled={refreshing || state === 'LOADING'}
                      onClick={onRefresh}
                      className="inline-flex items-center gap-2"
                    >
                      <RefreshCw
                        aria-hidden="true"
                        className={
                          refreshing ? 'size-4 animate-spin' : 'size-4'
                        }
                      />
                      {refreshing ? 'در حال دریافت اطلاعات…' : 'دریافت اطلاعات'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={
                      !available ||
                      !names.ready ||
                      exporting ||
                      !!result.dateError ||
                      !result.total
                    }
                    onClick={async () => {
                      setExporting(true);
                      setExportError('');
                      const exportRows = reservationExportRows(
                        result.filteredRows,
                      );
                      try {
                        const { createReservationXlsx } =
                          await import('./reservation-xlsx');
                        const bytes = createReservationXlsx(exportRows);
                        const url = URL.createObjectURL(
                          new Blob([bytes], {
                            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                          }),
                        );
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = `reservations-${new Date().toISOString().slice(0, 10)}.xlsx`;
                        document.body.appendChild(link);
                        link.click();
                        downloadStarted('خروجی اکسل رزروها');
                        link.remove();
                        setTimeout(() => URL.revokeObjectURL(url), 30000);
                      } catch (reason) {
                        downloadFailed('خروجی اکسل رزروها', reason);
                        setExportError(
                          'خروجی اکسل آماده نشد؛ دوباره تلاش کنید.',
                        );
                      } finally {
                        setExporting(false);
                      }
                    }}
                  >
                    {exporting
                      ? 'آماده‌سازی اکسل…'
                      : `خروجی اکسل (${result.total.toLocaleString('fa-IR')} درخواست)`}
                  </button>
                </div>
                <span>
                  {available
                    ? `${result.total.toLocaleString('fa-IR')} درخواست`
                    : 'در انتظار دریافت از فروش'}
                </span>
              </div>
              {refreshError && (
                <p role="alert" className="text-sm text-destructive">
                  {refreshError}
                </p>
              )}
              {exportError && (
                <p role="alert" className="text-sm text-destructive">
                  {exportError}
                </p>
              )}
              <div
                className={styles.legend}
                aria-label="راهنمای رنگ و فیلتر وضعیت"
              >
                {workflowLegend.map((status) => (
                  <button
                    type="button"
                    key={status}
                    data-tone={statusTones[status]}
                    aria-pressed={query.status === status}
                    onClick={() =>
                      changeQuery({
                        status: query.status === status ? 'ALL' : status,
                      })
                    }
                  >
                    <i aria-hidden="true" />
                    {statusLabels[status]}
                  </button>
                ))}
              </div>
              <form
                aria-label="جستجوی درخواست‌های رزواسیون"
                onSubmit={(event) => {
                  event.preventDefault();
                  changeQuery({ search: searchText });
                }}
              >
                <div className={styles.filters}>
                  <label>
                    جست‌وجو
                    <input
                      value={searchText}
                      maxLength={100}
                      placeholder="شماره قرارداد، مسافر، هتل یا مسیر"
                      onChange={(e) => setSearchText(e.target.value)}
                    />
                  </label>
                  <label>
                    وضعیت
                    <Select
                      dir="rtl"
                      value={query.status}
                      onValueChange={(value) =>
                        changeQuery({ status: value as Query['status'] })
                      }
                    >
                      <SelectTrigger
                        aria-label="وضعیت"
                        className="min-w-0 text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent
                        align="start"
                        className="max-h-[var(--radix-select-content-available-height)] overflow-y-auto"
                      >
                        <SelectItem value="ALL">همه وضعیت‌ها</SelectItem>
                        {Object.entries(statusLabels)
                          .filter(([key]) => key !== 'SUPPLIER_CONFIRMED')
                          .map(([key, label]) => (
                            <SelectItem value={key} key={key}>
                              {label}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </label>
                  <label>
                    خدمت
                    <Select
                      dir="rtl"
                      value={query.service}
                      onValueChange={(value) => changeQuery({ service: value })}
                    >
                      <SelectTrigger
                        aria-label="خدمت"
                        className="min-w-0 text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent
                        align="start"
                        className="max-h-[var(--radix-select-content-available-height)] overflow-y-auto"
                      >
                        <SelectItem value="ALL">همه خدمات</SelectItem>
                        {Object.entries(serviceLabels).map(([key, label]) => (
                          <SelectItem value={key} key={key}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>
                  <label>
                    مرتب‌سازی
                    <Select dir="rtl" value="contract" disabled>
                      <SelectTrigger
                        aria-label="مرتب‌سازی"
                        className="min-w-0 text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent
                        align="start"
                        className="max-h-[var(--radix-select-content-available-height)] overflow-y-auto"
                      >
                        <SelectItem value="contract">
                          شماره قرارداد (از کوچک به بزرگ)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </label>
                </div>
                <div className={styles.dateFilters}>
                  <label>
                    مبنای تاریخ
                    <Select
                      dir="rtl"
                      value={effectiveQuery.dateBasis}
                      onValueChange={(value) =>
                        changeQuery({
                          dateBasis: value as Query['dateBasis'],
                        })
                      }
                    >
                      <SelectTrigger
                        aria-label="مبنای تاریخ"
                        className="min-w-0 text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent
                        align="start"
                        className="max-h-[var(--radix-select-content-available-height)] overflow-y-auto"
                      >
                        <SelectItem value="createdAt">تاریخ قرارداد</SelectItem>
                        <SelectItem value="travelDate">تاریخ سفر</SelectItem>
                      </SelectContent>
                    </Select>
                  </label>
                  <div>
                    <label htmlFor="reservation-from">از تاریخ</label>
                    <DatePicker
                      defaultCalendarSystem="gregorian"
                      gregorianEnglish
                      id="reservation-from"
                      value={effectiveQuery.fromDate}
                      onChange={(fromDate) => changeQuery({ fromDate })}
                      aria-invalid={Boolean(result.dateError)}
                      aria-describedby={
                        result.dateError ? 'reservation-date-error' : undefined
                      }
                    />
                  </div>
                  <div>
                    <label htmlFor="reservation-to">تا تاریخ</label>
                    <DatePicker
                      defaultCalendarSystem="gregorian"
                      gregorianEnglish
                      id="reservation-to"
                      value={effectiveQuery.toDate}
                      onChange={(toDate) => changeQuery({ toDate })}
                      aria-invalid={Boolean(result.dateError)}
                      aria-describedby={
                        result.dateError ? 'reservation-date-error' : undefined
                      }
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={!available}
                      className="bg-primary text-primary-foreground"
                    >
                      جستجو
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQuery({ ...defaultQuery });
                        setSearchText('');
                      }}
                    >
                      پاک‌کردن فیلترها
                    </button>
                  </div>
                </div>
              </form>
              {result.dateError && (
                <p id="reservation-date-error" role="alert">
                  {result.dateError}
                </p>
              )}
              {result.filteredRows.length === 0 ? (
                <p className={styles.empty}>
                  {available
                    ? 'درخواستی مطابق فیلترها پیدا نشد.'
                    : 'هنوز درخواستی دریافت نشده است.'}
                </p>
              ) : (
                <div
                  className={styles.tableScroll}
                  role="region"
                  aria-label="جدول درخواست‌های رزرواسیون"
                  tabIndex={0}
                >
                  <ResizableRequestTable>
                    <tbody>
                      {result.filteredRows.map((row) => (
                        <tr
                          key={row.id}
                          data-corrected={
                            Boolean(row.amendedAt) ||
                            (Boolean(row.correctedAt) &&
                              row.salesCorrectionPending !== false)
                          }
                          data-tone={statusTones[row.status]}
                          data-cancelled={
                            row.status === 'CANCELLED' || undefined
                          }
                          data-selected={selected?.id === row.id}
                          data-details-open={expandedId === row.id}
                          aria-selected={selected?.id === row.id}
                          aria-label={`${row.contractNumber} · ${statusLabels[row.status]}`}
                          tabIndex={0}
                          onClick={() => setSelectedId(row.id)}
                          onKeyDown={(event) => {
                            if (
                              event.target === event.currentTarget &&
                              (event.key === 'Enter' || event.key === ' ')
                            ) {
                              event.preventDefault();
                              setSelectedId(row.id);
                            }
                          }}
                        >
                          {reservationCells(row).map((value, index) => (
                            <td
                              key={reservationColumns[index]}
                              data-summary-field={
                                summaryFields[reservationColumns[index]!]
                              }
                              data-column-label={reservationColumns[index]}
                              data-room-category={
                                ['SGL', 'DBL', 'EXT', 'FAM/TPL'].includes(
                                  reservationColumns[index]!,
                                ) || undefined
                              }
                              data-has-note={index === 1 && !!row.hasNotes}
                              title={
                                index === 1 && row.hasNotes
                                  ? value + ' · دارای یادداشت در توضیحات'
                                  : value
                              }
                            >
                              {index === 0 ? (
                                <>
                                  <button
                                    type="button"
                                    aria-pressed={selected?.id === row.id}
                                    title={
                                      row.customerName !== '—'
                                        ? row.customerName
                                        : row.passengerNames.join('، ')
                                    }
                                    onClick={() => setSelectedId(row.id)}
                                  >
                                    {value}
                                    {row.status === 'CANCELLED' &&
                                      selected?.id === row.id && (
                                        <small
                                          style={{
                                            display: 'block',
                                            color: '#000000',
                                          }}
                                        >
                                          این قرارداد باطل شده است
                                        </small>
                                      )}
                                    {row.amendedAt ||
                                    (row.correctedAt &&
                                      row.salesCorrectionPending !== false) ? (
                                      <small className={styles.correctedLabel}>
                                        اصلاح‌شده
                                      </small>
                                    ) : null}
                                  </button>
                                  <span className={styles.rowTools}>
                                    <button
                                      type="button"
                                      aria-expanded={expandedId === row.id}
                                      onClick={() =>
                                        setExpandedId(
                                          expandedId === row.id ? null : row.id,
                                        )
                                      }
                                    >
                                      {expandedId === row.id
                                        ? 'بستن'
                                        : 'جزئیات'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedId(row.id);
                                        requestAnimationFrame(() => {
                                          operationsPanel.current?.focus({
                                            preventScroll: true,
                                          });
                                          operationsPanel.current?.scrollIntoView(
                                            { block: 'start' },
                                          );
                                        });
                                      }}
                                    >
                                      عملیات
                                    </button>
                                  </span>
                                </>
                              ) : reservationColumns[index] === 'خدمات' ? (
                                <ReservationServices row={row} />
                              ) : reservationColumns[index] === 'اقدام هتل' ||
                                reservationColumns[index] === 'تأیید هتل' ? (
                                <HotelTableAction
                                  row={row}
                                  confirmation={
                                    reservationColumns[index] === 'تأیید هتل'
                                  }
                                  canManage={access.permissions.includes(
                                    'reservations.documents.manage',
                                  )}
                                  onSelect={() => setSelectedId(row.id)}
                                />
                              ) : tableFlagColumns[index] ? (
                                <TableStatusCheckbox
                                  row={row}
                                  flag={tableFlagColumns[index]!}
                                  label={reservationColumns[index]!}
                                  canManage={access.permissions.includes(
                                    'reservations.documents.manage',
                                  )}
                                />
                              ) : reservationColumns[index] === 'اصلاح' ||
                                reservationColumns[index] === 'ابطال' ? (
                                <ContractTableAction
                                  row={row}
                                  cancel={reservationColumns[index] === 'ابطال'}
                                  access={access}
                                />
                              ) : (
                                <bdi
                                  title={
                                    index === 1 ? String(value) : undefined
                                  }
                                  className={
                                    index === 1
                                      ? styles.destinationText
                                      : undefined
                                  }
                                >
                                  {value}
                                </bdi>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </ResizableRequestTable>
                </div>
              )}
            </section>
          )}
          {section !== 'dashboard' && section !== 'inbox' && (
            <section className={styles.panel}>
              <div className={styles.panelTitle}>
                <h2>{operationContent[section].title}</h2>
                {section !== 'manifests' && (
                  <span className={styles.badge}>در انتظار اتصال</span>
                )}
              </div>
              {operationContent[section].note && (
                <p>{operationContent[section].note}</p>
              )}
              {section !== 'manifests' &&
                visibleOperations.map((operation) => (
                  <article key={operation.id} aria-label={operation.title}>
                    <div className={styles.panelTitle}>
                      <h3>{operation.title}</h3>
                      <span>{operation.statusLabel}</span>
                    </div>
                    <dl className={styles.details}>
                      {operation.fields.map((field) => (
                        <div key={field.label}>
                          <dt>{field.label}</dt>
                          <dd>{field.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </article>
                ))}
              {section === 'manifests' ? (
                <ManifestExport />
              ) : (
                <dl className={styles.details}>
                  {operationContent[section].fields.map((label) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>—</dd>
                    </div>
                  ))}
                </dl>
              )}
              {section !== 'manifests' && (
                <div className={styles.actions}>
                  <button type="button" disabled>
                    {operationContent[section].action}
                  </button>
                  {section === 'tickets' && (
                    <>
                      <label>
                        دلیل توقف
                        <input placeholder="دلیل توقف بلیط" disabled />
                      </label>
                      <button type="button" disabled>
                        توقف صدور
                      </button>
                    </>
                  )}
                  {['tickets', 'vouchers', 'insurance'].includes(section) && (
                    <button type="button" disabled>
                      تحویل مدارک · نیازمند تأیید مالی
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
        {section === 'inbox' && (
          <ContractActionPanel
            panelRef={operationsPanel}
            key={JSON.stringify([
              effectiveState === 'SUCCESS',
              [...access.branchIds].sort(),
              [...access.permissions].sort(),
            ])}
            request={selected}
          />
        )}
      </div>
      <Suspense fallback={null}>
        <ContractCorrectionDeepLink />
      </Suspense>
    </main>
  );
}
