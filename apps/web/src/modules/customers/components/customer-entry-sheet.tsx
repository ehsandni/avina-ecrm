'use client';
import { PersianBirthDateHint } from './persian-birth-date-hint';
import { tehranToday, passportExpiryWarning } from '@/lib/passport-dates';

import { useEffect, useRef, type ReactNode } from 'react';
import { connectEntryTableScroll } from './entry-table-scroll';
import { CircleHelp } from 'lucide-react';
import { Input } from '@/components/ui/form-controls';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/overlays';
import { cn } from '@/lib/utils';
import {
  CustomerDateField,
  CustomerCalendarSwitch,
  type CustomerCalendarMode,
} from './customer-date-field';

export type EntryField =
  | 'firstName'
  | 'lastName'
  | 'nationalId'
  | 'birthDate'
  | 'passportNumber'
  | 'passportExpiryDate'
  | 'passportFirstName'
  | 'passportLastName'
  | 'gender'
  | 'nationalityCode'
  | 'passportIssuingCountryCode'
  | 'birthCountryCode'
  | 'phone'
  | 'email';
export interface CustomerEntryRow {
  key: string;
  label: string;
  role: ReactNode;
  values: Record<
    Exclude<
      EntryField,
      | 'passportExpiryDate'
      | 'passportFirstName'
      | 'passportLastName'
      | 'gender'
      | 'nationalityCode'
      | 'passportIssuingCountryCode'
      | 'birthCountryCode'
    >,
    string
  > & {
    passportExpiryDate?: string;
  } & Partial<
      Record<
        | 'passportFirstName'
        | 'passportLastName'
        | 'gender'
        | 'nationalityCode'
        | 'passportIssuingCountryCode'
        | 'birthCountryCode',
        string
      >
    >;
  readOnly?: boolean;
  editableFields?: readonly EntryField[];
  maxBirthDate?: string | undefined;
  labelAction?: ReactNode;
  actions?: ReactNode;
  onChange: (field: EntryField, value: string) => void;
}

const columns = [
  ['firstName', 'نام *', 'first-name'],
  ['lastName', 'نام خانوادگی *', 'last-name'],
  ['nationalId', 'کد ملی *', 'national-id'],
  ['birthDate', 'تاریخ تولد مسافر *', 'birth-date'],
  ['passportNumber', 'شماره پاسپورت', 'passport-number'],
  ['passportExpiryDate', 'انقضای پاسپورت', 'passport-expiry'],
  ['passportFirstName', 'نام لاتین پاسپورت *', 'passport-first-name'],
  ['passportLastName', 'نام خانوادگی لاتین *', 'passport-last-name'],
  ['gender', 'جنسیت *', 'gender'],
  ['nationalityCode', 'ملیت ISO3 *', 'nationality'],
  ['passportIssuingCountryCode', 'کشور صادرکننده ISO3 *', 'passport-country'],
  ['birthCountryCode', 'کشور محل تولد ISO3 *', 'birth-country'],
  ['phone', 'تلفن', 'phone'],
  ['email', 'ایمیل', 'email'],
] as const;

const iso3Countries = [
  ['IRN', 'ایران'],
  ['TUR', 'ترکیه'],
  ['ARE', 'امارات متحده عربی'],
  ['ARM', 'ارمنستان'],
  ['AZE', 'جمهوری آذربایجان'],
  ['GEO', 'گرجستان'],
  ['IRQ', 'عراق'],
  ['AFG', 'افغانستان'],
  ['QAT', 'قطر'],
  ['OMN', 'عمان'],
  ['SAU', 'عربستان سعودی'],
  ['KWT', 'کویت'],
  ['BHR', 'بحرین'],
  ['JOR', 'اردن'],
  ['LBN', 'لبنان'],
  ['SYR', 'سوریه'],
  ['PAK', 'پاکستان'],
  ['RUS', 'روسیه'],
  ['KAZ', 'قزاقستان'],
  ['UZB', 'ازبکستان'],
  ['TKM', 'ترکمنستان'],
  ['TJK', 'تاجیکستان'],
  ['KGZ', 'قرقیزستان'],
  ['IND', 'هند'],
  ['CHN', 'چین'],
  ['JPN', 'ژاپن'],
  ['KOR', 'کره جنوبی'],
  ['THA', 'تایلند'],
  ['MYS', 'مالزی'],
  ['SGP', 'سنگاپور'],
  ['IDN', 'اندونزی'],
  ['MDV', 'مالدیو'],
  ['LKA', 'سری‌لانکا'],
  ['DEU', 'آلمان'],
  ['FRA', 'فرانسه'],
  ['ITA', 'ایتالیا'],
  ['ESP', 'اسپانیا'],
  ['GRC', 'یونان'],
  ['NLD', 'هلند'],
  ['BEL', 'بلژیک'],
  ['AUT', 'اتریش'],
  ['CHE', 'سوئیس'],
  ['SWE', 'سوئد'],
  ['NOR', 'نروژ'],
  ['DNK', 'دانمارک'],
  ['FIN', 'فنلاند'],
  ['POL', 'لهستان'],
  ['CZE', 'جمهوری چک'],
  ['HUN', 'مجارستان'],
  ['ROU', 'رومانی'],
  ['BGR', 'بلغارستان'],
  ['CYP', 'قبرس'],
  ['PRT', 'پرتغال'],
  ['GBR', 'بریتانیا'],
  ['IRL', 'ایرلند'],
  ['USA', 'ایالات متحده آمریکا'],
  ['CAN', 'کانادا'],
  ['MEX', 'مکزیک'],
  ['BRA', 'برزیل'],
  ['ARG', 'آرژانتین'],
  ['AUS', 'استرالیا'],
  ['NZL', 'نیوزیلند'],
  ['ZAF', 'آفریقای جنوبی'],
  ['EGY', 'مصر'],
  ['MAR', 'مراکش'],
  ['TUN', 'تونس'],
  ['KEN', 'کنیا'],
  ['TZA', 'تانزانیا'],
] as const;

const iso3Fields: readonly EntryField[] = [
  'nationalityCode',
  'passportIssuingCountryCode',
  'birthCountryCode',
];

function Iso3CountryGuide({ label }: { label: string }) {
  const plainLabel = label.replace(' *', '');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex size-6 items-center justify-center rounded-md text-primary transition hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`راهنمای کد ISO3 برای ${plainLabel}`}
          title="راهنمای کد کشورهای پرکاربرد"
        >
          <CircleHelp aria-hidden="true" className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64 p-0" sideOffset={6}>
        <div className="border-b px-3 py-2" dir="rtl">
          <p className="font-bold">راهنمای کد ISO3</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            کشورهای پرکاربرد در قراردادهای سفر
          </p>
        </div>
        <div
          className="max-h-64 overflow-y-auto p-1"
          role="list"
          aria-label="فهرست نام کشورها و کد ISO3"
        >
          {iso3Countries.map(([code, country]) => (
            <div
              key={code}
              role="listitem"
              className="flex items-center justify-between gap-3 rounded-lg px-3 py-1.5 odd:bg-muted/45"
              dir="rtl"
            >
              <span>{country}</span>
              <bdi className="font-mono font-bold text-primary">{code}</bdi>
            </div>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function CustomerEntrySheet({
  rows,
  calendarMode,
  onCalendarModeChange,
  disabled = false,
  showPassportExpiry = false,
  salesDatePolicy = false,
  visibleFields,
  columnOrder,
  columnLabels,
  optionalFields = [],
  calendarSwitchInBirthDateHeader = false,
  extraColumns = [],
  topScrollbar = false,
}: {
  topScrollbar?: boolean;
  extraColumns?: readonly {
    key: string;
    /** Default preserves leading host-specific columns. */
    position?: 'start' | 'end';
    title: ReactNode;
    render: (row: CustomerEntryRow) => ReactNode;
  }[];
  rows: readonly CustomerEntryRow[];
  calendarMode: CustomerCalendarMode;
  onCalendarModeChange: (mode: CustomerCalendarMode) => void;
  disabled?: boolean;
  showPassportExpiry?: boolean;
  salesDatePolicy?: boolean;
  /** Lets a host show the identity fields required for its workflow. */
  visibleFields?: readonly EntryField[];
  /** Optional leading fields; all other visible columns retain their default order. */
  columnOrder?: readonly EntryField[];
  columnLabels?: Partial<Record<EntryField, string>>;
  /** Host-specific optional identity fields; defaults preserve the directory form. */
  optionalFields?: readonly EntryField[];
  calendarSwitchInBirthDateHeader?: boolean;
}) {
  const upperScroll = useRef<HTMLDivElement>(null);
  const tableScroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!topScrollbar || !upperScroll.current || !tableScroll.current) return;
    return connectEntryTableScroll(upperScroll.current, tableScroll.current);
  }, [topScrollbar]);
  const leadingColumns = extraColumns.filter(
    (column) => column.position !== 'end',
  );
  const trailingColumns = extraColumns.filter(
    (column) => column.position === 'end',
  );
  const orderedColumns = columnOrder
    ? [
        ...columns
          .filter(([field]) => columnOrder.includes(field))
          .sort(([a], [b]) => columnOrder.indexOf(a) - columnOrder.indexOf(b)),
        ...columns.filter(([field]) => !columnOrder.includes(field)),
      ]
    : columns;
  const visibleColumns = orderedColumns.filter(
    ([field]) =>
      (field !== 'passportExpiryDate' || showPassportExpiry) &&
      (!visibleFields || visibleFields.includes(field)),
  );
  return (
    <div className={topScrollbar ? 'grid min-w-0 gap-1' : 'contents'}>
      {topScrollbar ? (
        <div
          ref={upperScroll}
          role="region"
          aria-label="اسکرول افقی بالای جدول قراردادها"
          tabIndex={0}
          className="h-6 overflow-x-auto overflow-y-hidden rounded-t-xl border border-border bg-muted/40"
          style={{ scrollbarWidth: 'auto' }}
        >
          <div style={{ width: 0, height: 1 }} />
        </div>
      ) : null}
      <div
        ref={tableScroll}
        data-entry-table-enhanced={topScrollbar || undefined}
        className="overflow-x-auto rounded-xl border"
        role="region"
        aria-label="جدول ورود اطلاعات مشتری و مسافران"
        tabIndex={0}
      >
        <table className="w-full min-w-[1150px] border-collapse text-sm">
          <caption className="sr-only">
            هر نفر یک ردیف؛ ستون‌های ستاره‌دار الزامی هستند. تلفن، ایمیل و
            پاسپورت اختیاری‌اند.
          </caption>
          <thead className="bg-primary/10 text-primary">
            <tr>
              <th scope="col" className="w-40 border-e p-3 text-start">
                پرونده / نقش
              </th>
              {leadingColumns.map((c) => (
                <th key={c.key} scope="col" className="p-3">
                  {c.title}
                </th>
              ))}
              {visibleColumns.map(([field, defaultLabel]) => {
                const label = columnLabels?.[field] ?? defaultLabel;
                return (
                  <th
                    scope="col"
                    className="border-e p-3 text-start whitespace-nowrap"
                    key={field}
                  >
                    <span className="inline-flex items-center gap-1">
                      {label}
                      {iso3Fields.includes(field) ? (
                        <Iso3CountryGuide label={label} />
                      ) : null}
                    </span>
                    {field === 'birthDate' &&
                    calendarSwitchInBirthDateHeader ? (
                      <div className="mt-2">
                        <CustomerCalendarSwitch
                          mode={calendarMode}
                          onChange={onCalendarModeChange}
                        />
                      </div>
                    ) : null}
                  </th>
                );
              })}
              <th scope="col" className="p-3 text-start">
                جزئیات
              </th>
              {trailingColumns.map((c) => (
                <th key={c.key} scope="col" className="p-3">
                  {c.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.key}
                className="border-t align-top even:bg-muted/25 focus-within:bg-primary/5"
              >
                <th
                  scope="row"
                  className="min-w-36 border-e p-2 text-start text-xs"
                >
                  <div className="mb-2 flex items-center justify-between gap-1 font-bold">
                    <span>{row.label}</span>
                    {row.labelAction}
                  </div>
                  {row.role}
                </th>
                {leadingColumns.map((c) => (
                  <td key={c.key} className="p-2">
                    {c.render(row)}
                  </td>
                ))}
                {visibleColumns.map(([field, defaultLabel, suffix]) => {
                  const label = columnLabels?.[field] ?? defaultLabel;
                  return (
                    <td className="border-e p-1.5" key={field}>
                      {field === 'gender' ? (
                        <div
                          className="grid min-w-32 grid-cols-2 gap-1 rounded-lg bg-muted/60 p-1"
                          role="radiogroup"
                          aria-label={`جنسیت ${row.label}`}
                        >
                          {(
                            [
                              ['M', 'مرد'],
                              ['F', 'زن'],
                            ] as const
                          ).map(([value, optionLabel]) => {
                            const selected = row.values.gender === value;
                            const genderDisabled = Boolean(
                              disabled ||
                              (row.readOnly &&
                                !row.editableFields?.includes('gender')),
                            );
                            return (
                              <button
                                key={value}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                disabled={genderDisabled}
                                className={cn(
                                  'h-8 rounded-md px-2 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 max-lg:min-h-11',
                                  selected
                                    ? 'bg-primary text-primary-foreground shadow-sm'
                                    : 'bg-surface text-muted-foreground hover:text-foreground',
                                )}
                                onClick={() => row.onChange('gender', value)}
                              >
                                {optionLabel}
                              </button>
                            );
                          })}
                        </div>
                      ) : field === 'birthDate' ||
                        field === 'passportExpiryDate' ? (
                        <div className="relative">
                          <CustomerDateField
                            maxDate={
                              field === 'birthDate'
                                ? row.maxBirthDate
                                : undefined
                            }
                            allowTyping={salesDatePolicy}
                            minDate={
                              salesDatePolicy && field === 'passportExpiryDate'
                                ? tehranToday()
                                : undefined
                            }
                            compact
                            id={`${row.key}-${suffix}`}
                            label={`${field === 'birthDate' ? 'تاریخ تولد' : 'انقضای پاسپورت'} ${row.label}`}
                            mode={calendarMode}
                            onModeChange={onCalendarModeChange}
                            value={row.values[field] ?? ''}
                            onChange={(value) => row.onChange(field, value)}
                            disabled={Boolean(
                              disabled ||
                              (row.readOnly &&
                                !row.editableFields?.includes(field)),
                            )}
                          />
                          {salesDatePolicy &&
                            field === 'birthDate' &&
                            calendarMode === 'gregorian' && (
                              <PersianBirthDateHint
                                value={row.values[field] ?? ''}
                              />
                            )}
                          {salesDatePolicy &&
                          field === 'passportExpiryDate' &&
                          passportExpiryWarning(row.values[field] ?? '') ? (
                            <p
                              role="status"
                              className="text-xs font-semibold text-amber-700"
                            >
                              اعتبار پاسپورت کمتر از ۶ ماه است.
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <Input
                          aria-label={`${label.replace(' *', '')} ${row.label}`}
                          autoComplete="off"
                          className="h-10 min-w-28 rounded-md border-transparent bg-transparent px-2 shadow-none focus:border-primary"
                          disabled={
                            disabled ||
                            (row.readOnly &&
                              !row.editableFields?.includes(field))
                          }
                          dir={
                            [
                              'nationalId',
                              'passportNumber',
                              'passportFirstName',
                              'passportLastName',
                              'phone',
                              'email',
                              'nationalityCode',
                              'passportIssuingCountryCode',
                              'birthCountryCode',
                            ].includes(field)
                              ? 'ltr'
                              : 'rtl'
                          }
                          id={`${row.key}-${suffix}`}
                          inputMode={
                            field === 'nationalId'
                              ? 'numeric'
                              : field === 'phone'
                                ? 'tel'
                                : field === 'email'
                                  ? 'email'
                                  : 'text'
                          }
                          maxLength={
                            field === 'nationalId'
                              ? 10
                              : field === 'passportNumber'
                                ? 24
                                : [
                                      'nationalityCode',
                                      'passportIssuingCountryCode',
                                      'birthCountryCode',
                                    ].includes(field)
                                  ? 3
                                  : undefined
                          }
                          minLength={field === 'nationalId' ? 10 : undefined}
                          onChange={(event) =>
                            row.onChange(
                              field,
                              field === 'passportNumber'
                                ? event.target.value.toUpperCase()
                                : [
                                      'passportFirstName',
                                      'passportLastName',
                                      'nationalityCode',
                                      'passportIssuingCountryCode',
                                      'birthCountryCode',
                                    ].includes(field)
                                  ? event.target.value.toUpperCase()
                                  : event.target.value,
                            )
                          }
                          pattern={
                            field === 'nationalId'
                              ? '[0-9۰-۹٠-٩]{10}'
                              : field === 'passportNumber'
                                ? '[A-Za-z0-9-]{4,24}'
                                : [
                                      'nationalityCode',
                                      'passportIssuingCountryCode',
                                      'birthCountryCode',
                                    ].includes(field)
                                  ? '[A-Z]{3}'
                                  : field === 'passportFirstName' ||
                                      field === 'passportLastName'
                                    ? "[A-Za-z][A-Za-z '\\-]*"
                                    : field === 'phone'
                                      ? '\\+?[0-9]{10,15}'
                                      : undefined
                          }
                          required={
                            !optionalFields.includes(field) &&
                            ['firstName', 'lastName', 'nationalId'].includes(
                              field,
                            )
                          }
                          type={
                            field === 'email'
                              ? 'email'
                              : field === 'phone'
                                ? 'tel'
                                : 'text'
                          }
                          value={row.values[field] ?? ''}
                        />
                      )}
                    </td>
                  );
                })}
                <td className="min-w-28 p-2">{row.actions}</td>
                {trailingColumns.map((c) => (
                  <td key={c.key} className="p-2">
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
