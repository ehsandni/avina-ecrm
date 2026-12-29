'use client';
import { BankSummary, durationFa, monthsFa } from './work-policy-fields';
import { previewPerformance } from './performance-preview';
import styles from './performance.module.css';
import { currencySymbol } from '@/lib/currency-symbol';

import { useEffect, useState } from 'react';
import type {
  WorkbenchPerformanceResponseV1,
  WorkbenchHrPerformanceRecordV1,
  WorkbenchMonthlySalesPeriodV1,
  WorkbenchSalesPerformanceV1,
  WorkbenchHrPerformanceV1,
} from '@nora/contracts';
import {
  CalendarDays,
  ChartNoAxesCombined,
  RefreshCw,
  Wallet,
  Clock3,
  UserRound,
  CalendarClock,
  FileCheck2,
  UsersRound,
  Files,
  ArrowLeftRight,
  ChevronDown,
} from 'lucide-react';
import { Alert, Button, Skeleton } from '@/components/ui';
import { workbenchPersonalApi } from './workbench-personal-api';
import { WorkbenchSelect } from './workbench-select';
import { DatePicker } from '@/components/ui/date-picker';
import {
  performancePeriodLabel,
  leaveLedgerPeriodLabel,
} from './performance-period';

const number = (value: number | undefined) =>
  value === undefined ? '—' : value.toLocaleString('fa-IR');
const field = (
  record: WorkbenchHrPerformanceRecordV1 | null | undefined,
  label: string,
) => record?.fields.find((item) => item.label === label)?.value;
function date(value: string | undefined) {
  if (!value) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value))
    return new Date(`${value}T12:00:00Z`).toLocaleDateString('fa-IR');
  return value;
}
export function WorkbenchPerformance() {
  const [range, setRange] = useState('month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [applied, setApplied] = useState({ range: 'month', from: '', to: '' });
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<WorkbenchPerformanceResponseV1 | null>(null);
  const [error, setError] = useState('');
  const [chartCurrency, setChartCurrency] = useState('');
  useEffect(() => {
    let active = true;
    void workbenchPersonalApi
      .performance(
        '30',
        applied.range === 'custom'
          ? {
              range: 'custom',
              ...(applied.from && { from: applied.from }),
              ...(applied.to && { to: applied.to }),
            }
          : { range: applied.range },
      )
      .then((response) => {
        if (active) {
          setData(
            applied.range === 'month' ? previewPerformance(response) : response,
          );
          setError('');
        }
      })
      .catch((reason: unknown) => {
        if (active)
          setError(
            reason instanceof Error ? reason.message : 'عملکرد دریافت نشد.',
          );
      });
    return () => {
      active = false;
    };
  }, [applied, version]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setVersion((v) => v + 1);
    }, 60000);
    return () => window.clearInterval(timer);
  }, []);
  function reload() {
    setData(null);
    setError('');

    setVersion((current) => current + 1);
  }
  const hr = data?.hr.status === 'ready' ? data.hr.data : null;
  const preview =
    process.env.NODE_ENV === 'development' &&
    hr?.employee?.personnelCode === 'DEMO-WB-1224' &&
    hr.shifts[0]?.id === 'shift';
  const sales = data?.sales.status === 'ready' ? data.sales.data : null;
  return (
    <section className={styles.dashboard} aria-label="عملکرد من">
      <header className={styles.toolbar}>
        <div>
          <h2>
            عملکرد من
            {preview && (
              <span className="text-sm text-muted-foreground">
                {' '}
                · داده‌های نمونه
              </span>
            )}
          </h2>
        </div>
        <Button
          variant="outline"
          aria-label="به‌روزرسانی عملکرد"
          title="به‌روزرسانی عملکرد"
          onClick={reload}
        >
          <RefreshCw aria-hidden="true" className="size-4" />
        </Button>
      </header>
      <section className={styles.rangePanel} aria-label="بازه زمانی گزارش">
        <div className={styles.rangeInfo}>
          <CalendarDays aria-hidden="true" className="size-5 text-primary" />
          <div>
            <h3>بازه زمانی گزارش</h3>
            <p>کارکرد، سوابق تردد، مرخصی‌های تأییدشده و فروش</p>
          </div>
        </div>
        <div className={styles.controls}>
          <div className={styles.filterField}>
            <span>انتخاب دوره</span>
            <WorkbenchSelect
              label="انتخاب دوره"
              value={range}
              onValueChange={(value) => {
                setRange(value);
                if (value !== 'custom') {
                  setFrom('');
                  setTo('');
                  setApplied({ range: value, from: '', to: '' });
                  reload();
                }
              }}
              options={[
                { value: 'today', label: 'امروز' },
                { value: 'week', label: 'این هفته' },
                { value: 'month', label: 'این ماه' },
                { value: 'quarter', label: 'این فصل' },
                { value: 'year', label: 'امسال' },
                { value: 'custom', label: 'بازه سفارشی' },
              ]}
            />
          </div>
          {range === 'custom' && (
            <>
              <div className={styles.filterField}>
                <span>از تاریخ</span>
                <DatePicker
                  value={from}
                  onChange={setFrom}
                  placeholder="انتخاب تاریخ"
                  aria-label="از تاریخ"
                />
              </div>
              <div className={styles.filterField}>
                <span>تا تاریخ</span>
                <DatePicker
                  value={to}
                  onChange={setTo}
                  placeholder="انتخاب تاریخ"
                  aria-label="تا تاریخ"
                />
              </div>
              <Button
                disabled={(!from && !to) || !!(from && to && from > to)}
                onClick={() => {
                  setApplied({ range, from, to });
                  reload();
                }}
              >
                اعمال بازه
              </Button>
            </>
          )}
        </div>
        {range === 'custom' && (
          <p className={styles.rangeHint} role="status">
            {from && to && from > to
              ? 'تاریخ پایان باید برابر یا بعد از تاریخ شروع باشد.'
              : !from && !to
                ? 'حداقل یک تاریخ انتخاب کنید.'
                : !from
                  ? 'از شروع همکاری تا تاریخ انتخابی'
                  : !to
                    ? 'از تاریخ انتخابی تا امروز'
                    : applied.from !== from || applied.to !== to
                      ? 'برای نمایش گزارش، «اعمال بازه» را بزنید.'
                      : null}
          </p>
        )}
      </section>

      {error ? (
        <Alert
          tone="error"
          title="دریافت عملکرد انجام نشد"
          description={error}
        />
      ) : !data ? (
        <div role="status" aria-label="دریافت عملکرد">
          <Skeleton className="h-52 w-full" />
        </div>
      ) : (
        <>
          {data.hr.status === 'ready' ? (
            <PersonalPerformance hr={data.hr.data} days={data.period.days} />
          ) : (
            <Alert
              title="منابع انسانی"
              description={data.hr.message}
              tone={data.hr.status === 'error' ? 'error' : 'info'}
            />
          )}
          {sales ? (
            <>
              <section className={styles.panel} aria-label="فروش من">
                <div className={styles.heading}>
                  <h3>
                    <ChartNoAxesCombined />
                    فروش من
                  </h3>
                  <span>
                    {performancePeriodLabel(
                      `${new Date(data.period.from).toLocaleDateString('sv-SE', { timeZone: 'Asia/Tehran' })} — ${new Date(data.period.to).toLocaleDateString('sv-SE', { timeZone: 'Asia/Tehran' })}`,
                    )}
                  </span>
                </div>
                <dl className={styles.stats}>
                  <div>
                    <dt>
                      <Files />
                      کل قراردادها
                    </dt>
                    <dd>{number(sales.contracts)}</dd>
                  </div>
                  <div>
                    <dt>
                      <FileCheck2 />
                      قرارداد تأییدشده
                    </dt>
                    <dd>{number(sales.confirmedContracts)}</dd>
                  </div>
                  <div>
                    <dt>
                      <UsersRound />
                      مشتریان یکتا
                    </dt>
                    <dd>{number(sales.customers)}</dd>
                  </div>
                </dl>
                <div className={styles.salesTotal}>
                  <span>مبلغ فروش تأییدشده</span>
                  {sales.amounts.length ? (
                    <CurrencyAmounts amounts={sales.amounts} />
                  ) : (
                    <span>
                      {sales.confirmedContracts
                        ? 'مبلغی ثبت نشده است.'
                        : 'در این بازه فروش تأییدشده‌ای ندارید.'}
                    </span>
                  )}
                </div>
                {sales.partial && (
                  <Alert
                    title="آمار محدود"
                    description="برای بررسی بیش از ۱۰۰۰ قرارداد، بازه کوتاه‌تری انتخاب کنید."
                  />
                )}
              </section>
              <MonthlySales
                sales={sales.monthly}
                currency={chartCurrency}
                onCurrencyChange={setChartCurrency}
              />
            </>
          ) : (
            data.sales.status === 'error' && (
              <Alert
                tone="error"
                title="آمار فروش دریافت نشد"
                description={data.sales.message}
              />
            )
          )}
        </>
      )}
    </section>
  );
}

export function PersonalPerformance({
  hr,
  days,
}: {
  hr: WorkbenchHrPerformanceV1;
  days: number;
}) {
  if (!hr.employee)
    return (
      <div role="status" className={styles.notice}>
        <UserRound aria-hidden="true" />
        <div>
          <strong>اتصال پرونده پرسنلی</strong>
          <p>
            برای مشاهدهٔ تردد، مرخصی، شیفت و فیش حقوقی، از منابع انسانی بخواهید
            حساب شما را به پروندهٔ پرسنلی‌تان متصل کند.
          </p>
        </div>
      </div>
    );
  const attendance = hr.todayAttendance;
  const leave = hr.monthlyLeave;
  const payslip = hr.payslipVisible ? hr.latestPayslip : null;
  return (
    <>
      <div className={styles.pair}>
        <section className={styles.panel}>
          <div className={styles.heading}>
            <h3>
              <Clock3 />
              تردد امروز
            </h3>
            <span>{date(attendance?.date)}</span>
          </div>
          <dl className={styles.times}>
            <div>
              <dt>اولین ورود</dt>
              <dd dir="ltr">{attendance?.firstIn ?? '—'}</dd>
            </div>
            <div>
              <dt>آخرین خروج</dt>
              <dd dir="ltr">{attendance?.lastOut ?? '—'}</dd>
            </div>
          </dl>
          <div className={styles.row}>
            <span>شیفت امروز</span>
            <strong dir="ltr">{hr.todayShift ?? '—'}</strong>
          </div>
        </section>
        <section className={styles.panel}>
          <div className={styles.heading}>
            <h3>
              <CalendarDays />
              مرخصی من
            </h3>
          </div>
          <dl>
            <div className={styles.row}>
              <dt>درخواست تأییدشده در {number(days)} روز بازهٔ انتخابی</dt>
              <dd>{number(hr.approvedLeaveCount)}</dd>
            </div>
            <div className={styles.row}>
              <dt>
                {leave?.bank ? 'مانده مرخصی این ماه' : 'مانده روزانه این ماه'}
              </dt>
              <dd>
                {leave?.bank
                  ? durationFa(
                      leave.bank.months[leave.bank.month - 1]!.remaining +
                        leave.bank.months[leave.bank.month - 1]!.reserved,
                    )
                  : leave
                    ? `${number(leave.remainingDays)} روز`
                    : '—'}
              </dd>
            </div>
            <div className={styles.row}>
              <dt>
                {leave?.bank ? 'مانده تا پایان سال' : 'مانده ساعتی این ماه'}
              </dt>
              <dd>
                {leave?.bank
                  ? durationFa(
                      leave.bank.confirmedAvailable ?? leave.bank.available,
                    )
                  : leave
                    ? `${number(leave.remainingSlots)} نوبت × ${leave.slotMinutes % 60 === 0 ? number(leave.slotMinutes / 60) + ' ساعت' : number(leave.slotMinutes) + ' دقیقه'}`
                    : '—'}
              </dd>
            </div>
            {!!leave?.bank?.reserved && (
              <div className={styles.row}>
                <dt>در انتظار تأیید</dt>
                <dd>{durationFa(leave.bank.reserved)}</dd>
              </div>
            )}
          </dl>
        </section>
      </div>
      <section className={styles.panel}>
        <div className={styles.heading}>
          <h3>
            <CalendarClock />
            کارکرد و دریافتی
          </h3>
          <span>{performancePeriodLabel(hr.monthlyAttendance?.period)}</span>
        </div>
        <PerformanceExtraCards hr={hr} />
        <div className={styles.salesTotal}>
          <span>
            <Wallet />
            خالص آخرین فیش تأییدشده{' '}
            {payslip
              ? field(payslip, 'دوره')?.replace(
                  /^([۰-۹0-9]{4})\s+(.+)$/,
                  '$2 $1',
                )
              : null}
          </span>
          {process.env.NODE_ENV === 'development' &&
          hr.employee.personnelCode === 'DEMO-WB-1224' &&
          hr.shifts[0]?.id === 'shift' &&
          !hr.payslipVisible ? (
            <span>
              فیش نمونه ·{' '}
              <CurrencyAmounts
                amounts={[{ amount: '45800000', currencyCode: 'تومان' }]}
              />
            </span>
          ) : payslip ? (
            <strong>
              <CurrencyAmounts
                amounts={[
                  {
                    amount: field(payslip, 'خالص پرداختی') ?? '—',
                    currencyCode: field(payslip, 'ارز') ?? '',
                  },
                ]}
              />
            </strong>
          ) : (
            <span>
              {hr.payslipVisible
                ? 'فیش تأییدشده‌ای ثبت نشده است.'
                : 'دسترسی مشاهدهٔ فیش ندارید.'}
            </span>
          )}
        </div>
      </section>
      <div className={styles.panel}>
        <details className={styles.detail}>
          <summary>
            سوابق تردد در {number(days)} روز بازهٔ انتخابی
            <ChevronDown />
          </summary>
          <AttendanceHistory rows={hr.attendanceHistory ?? []} />
        </details>
        <details className={styles.detail}>
          <summary>
            برنامه شیفت‌ها
            <ChevronDown />
          </summary>
          {hr.shifts.length ? (
            hr.shifts.map((shift) => (
              <div key={shift.id} className={styles.record}>
                <header className={styles.scheduleHeading}>
                  <strong>
                    {field(shift, 'عنوان شیفت') ??
                      field(shift, 'شیفت') ??
                      'برنامه کاری'}
                  </strong>
                  <span className={styles.scheduleStatus}>{shift.status}</span>
                </header>
                <dl className={styles.scheduleRows}>
                  {shift.fields
                    .filter((item) =>
                      /تاریخ|هفته|شنبه|ساعت شروع|ساعت پایان/.test(item.label),
                    )
                    .map((item) => (
                      <div key={item.label}>
                        <dt>{item.label}</dt>
                        <dd>
                          <bdi
                            dir={
                              /\d{2}:\d{2}/.test(item.value) ? 'ltr' : undefined
                            }
                          >
                            {date(item.value)}
                          </bdi>
                        </dd>
                      </div>
                    ))}
                </dl>
              </div>
            ))
          ) : (
            <p>هنوز برنامه شیفتی ثبت نشده است.</p>
          )}
        </details>
        {(!!hr.leaveBalances.length || !!leave?.bank) && (
          <details className={styles.detail}>
            <summary>
              {leave?.bank
                ? 'بانک مرخصی · ' +
                  monthsFa[leave.bank.month] +
                  ' ' +
                  leave.bank.year.toLocaleString('fa-IR', {
                    useGrouping: false,
                  })
                : 'بانک مرخصی‌ها · ' + leaveLedgerPeriodLabel(hr.leaveYear)}
              {leave?.bank && (
                <span className="ms-auto text-xs font-semibold text-primary">
                  مانده ماه{' '}
                  {durationFa(
                    leave.bank.months[leave.bank.month - 1]!.remaining +
                      leave.bank.months[leave.bank.month - 1]!.reserved,
                  )}
                </span>
              )}
              <ChevronDown />
            </summary>
            {leave?.bank && (
              <section className="p-3">
                <BankSummary bank={leave.bank} expanded />
              </section>
            )}
            {hr.leaveBalances
              .filter((item) => !leave?.bank || item.type !== 'استحقاقی')
              .map((item) => (
                <div key={item.type} className={styles.record}>
                  <strong>{item.type}</strong>
                  <dl className={styles.leaveMetrics}>
                    <div>
                      <dt>سهمیهٔ ثبت‌شده</dt>
                      <dd>
                        {money(item.granted)} <span>روز</span>
                      </dd>
                    </div>
                    <div>
                      <dt>مرخصی مصرف‌شده</dt>
                      <dd>
                        {money(item.used)} <span>روز</span>
                      </dd>
                    </div>
                    <div className={styles.leaveRemaining}>
                      <dt>ماندهٔ مرخصی</dt>
                      <dd>
                        {money(item.balance)} <span>روز</span>
                      </dd>
                    </div>
                  </dl>
                </div>
              ))}
          </details>
        )}
      </div>
    </>
  );
}

export function PerformanceExtraCards({
  hr,
}: {
  hr: WorkbenchHrPerformanceV1 | null;
}) {
  const month = hr?.monthlyAttendance;
  const duration = (minutes: number | null | undefined) =>
    minutes == null
      ? '—'
      : `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  return (
    <dl className={styles.work} aria-label="جزئیات کارکرد و مالی من">
      <div>
        <dt>اضافه‌کاری</dt>
        <dd className={styles.clockDuration} dir="ltr">
          {duration(month?.overtimeMinutes)}
        </dd>
      </div>
      <div>
        <dt>تأخیر</dt>
        <dd className={styles.clockDuration} dir="ltr">
          {duration(month?.lateMinutes)}
        </dd>
      </div>
      <div>
        <dt>کسری کار</dt>
        <dd className={styles.clockDuration} dir="ltr">
          {duration(
            month?.deficitMinutes == null || month.lateMinutes == null
              ? null
              : Math.max(0, month.deficitMinutes - month.lateMinutes),
          )}
        </dd>
      </div>
      <div>
        <dt>کسری کل</dt>
        <dd className={styles.clockDuration} dir="ltr">
          {duration(month?.deficitMinutes)}
        </dd>
      </div>
      {['پورسانت', 'بدهکاری', 'بستانکاری'].map((label, i) => (
        <div key={label}>
          <dt>{label}</dt>
          {process.env.NODE_ENV === 'development' &&
          hr?.employee?.personnelCode === 'DEMO-WB-1224' &&
          hr.shifts[0]?.id === 'shift' ? (
            <dd>{number([3200000, 750000, 1450000][i])} تومان</dd>
          ) : (
            <dd aria-label="اطلاعات در دسترس نیست">—</dd>
          )}
        </div>
      ))}
    </dl>
  );
}

function money(amount: string) {
  const [whole, fraction] = amount.split('.');
  const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  return `${grouped}${fraction ? `٫${fraction}` : ''}`.replace(
    /\d/g,
    (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]!,
  );
}

function dailySeries(period: WorkbenchMonthlySalesPeriodV1, currency: string) {
  let cumulative = 0;
  return period.daily.map((day) => {
    cumulative += Number(
      day.amounts.find((item) => item.currencyCode === currency)?.amount ?? 0,
    );
    return cumulative;
  });
}

export function MonthlySales({
  sales,
  currency,
  onCurrencyChange,
}: {
  sales: WorkbenchSalesPerformanceV1['monthly'];
  currency: string;
  onCurrencyChange: (value: string) => void;
}) {
  if (!sales) return null;
  const currencies = [
    ...new Set([
      ...sales.current.amounts.map((item) => item.currencyCode),
      ...sales.previous.amounts.map((item) => item.currencyCode),
    ]),
  ].sort();
  const selected = currencies.includes(currency)
    ? currency
    : (currencies[0] ?? '');
  const previousElapsed =
    sales.previous.throughElapsedDay.find(
      (item) => item.currencyCode === selected,
    )?.amount ?? '0';
  const currentElapsed =
    sales.current.throughElapsedDay.find(
      (item) => item.currencyCode === selected,
    )?.amount ?? '0';
  const currentSeries = dailySeries(sales.current, selected).slice(
    0,
    sales.elapsedDay,
  );
  const previousSeries = dailySeries(sales.previous, selected).slice(
    0,
    sales.elapsedDay,
  );
  const peak = Math.max(1, ...currentSeries, ...previousSeries);
  const x = (index: number) =>
    12 + (index * 496) / Math.max(1, sales.elapsedDay - 1);
  const y = (value: number) => 116 - (value / peak) * 96;
  const points = (values: number[]) =>
    values.map((value, index) => `${x(index)},${y(value)}`).join(' ');
  const previousNumber = Number(previousElapsed);
  const change = previousNumber
    ? ((Number(currentElapsed) - previousNumber) / previousNumber) * 100
    : null;
  return (
    <section className={styles.panel} aria-label="فروش ماه شمسی من">
      <div className={styles.heading}>
        <h3>
          <ArrowLeftRight />
          مقایسه فروش ماهانه
        </h3>
        {currencies.length > 1 ? (
          <div className="w-36">
            <WorkbenchSelect
              label="ارز نمودار فروش"
              value={selected}
              onValueChange={onCurrencyChange}
              options={currencies.map((value) => ({ value, label: value }))}
            />
          </div>
        ) : (
          <span>{selected}</span>
        )}
      </div>
      <table className={styles.comparison}>
        <thead>
          <tr>
            <th scope="col">ماه شمسی</th>
            <th scope="col">قرارداد</th>
            <th scope="col">مسافر</th>
            <th scope="col">مبلغ فروش</th>
          </tr>
        </thead>
        <tbody>
          {[sales.current, sales.previous].map((period, index) => (
            <tr key={index}>
              <th scope="row">
                {index === 0 ? sales.currentLabel : sales.previousLabel}
              </th>
              <td>{number(period.contracts)}</td>
              <td>{number(period.people)}</td>
              <td>
                {period.amounts.length ? (
                  <CurrencyAmounts amounts={period.amounts} />
                ) : period.contracts ? (
                  '—'
                ) : (
                  '۰'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {selected && (
        <figure className={styles.trend}>
          <figcaption>
            <strong>
              فروش از ابتدای ماه تا روز {number(sales.elapsedDay)} ام ماه
            </strong>
            <span>
              {change === null ? (
                'درصد تغییر قابل محاسبه نیست؛ فروش ماه قبل صفر است.'
              ) : change === 0 ? (
                'بدون تغییر نسبت به همین بازه در ماه قبل'
              ) : (
                <>
                  <bdi>
                    {Math.abs(change).toLocaleString('fa-IR', {
                      maximumFractionDigits: 1,
                    })}
                    ٪
                  </bdi>{' '}
                  {change > 0
                    ? 'بیشتر از همین بازه در ماه قبل'
                    : 'کمتر از همین بازه در ماه قبل'}
                </>
              )}
            </span>
          </figcaption>
          <svg
            viewBox="0 0 520 132"
            className="w-full max-h-52"
            role="img"
            aria-label={`فروش تجمعی ${selected} تا روز ${number(sales.elapsedDay)}`}
          >
            {[20, 68, 116].map((height) => (
              <line
                key={height}
                x1={12}
                x2={508}
                y1={height}
                y2={height}
                stroke="var(--border)"
              />
            ))}
            {[previousSeries, currentSeries].map((series, index) => (
              <g
                key={index}
                color={index ? 'var(--primary)' : 'var(--muted-foreground)'}
              >
                <polyline
                  points={points(series)}
                  fill="none"
                  stroke="currentColor"
                  strokeDasharray={index ? undefined : '5 4'}
                  strokeWidth={index ? 2.5 : 2}
                  strokeLinejoin="round"
                />
                {series.map((value, i) => (
                  <circle
                    key={i}
                    cx={x(i)}
                    cy={y(value)}
                    r={3}
                    fill="currentColor"
                  >
                    <title>
                      {`روز ${number(i + 1)} · ${value.toLocaleString('fa-IR')} ${currencySymbol(selected)}`}
                    </title>
                  </circle>
                ))}
              </g>
            ))}
          </svg>
          <div className={styles.legend}>
            <span>
              {sales.currentLabel} · {money(currentElapsed)}{' '}
              {currencySymbol(selected)}
            </span>
            <span>
              {sales.previousLabel} · {money(previousElapsed)}{' '}
              {currencySymbol(selected)}
            </span>
          </div>
        </figure>
      )}
      {sales.routes.length > 0 && (
        <details className={styles.detail}>
          <summary>
            فروش به تفکیک مسیر
            <ChevronDown />
          </summary>
          <div
            className={styles.routeCards}
            role="region"
            aria-label="مقایسه مسیرهای فروش"
          >
            {sales.routes.map((route) => (
              <article
                className={styles.routeCard}
                key={`${route.originId}:${route.destinationId}`}
              >
                <h4 className={styles.routeTitle}>{route.label}</h4>
                <div className={styles.routeMonths}>
                  {[
                    {
                      month: sales.currentLabel,
                      label: 'ماه جاری',
                      contracts: route.contracts,
                      people: route.people,
                      amounts: route.amounts,
                    },
                    {
                      month: sales.previousLabel,
                      label: 'ماه قبل',
                      contracts: route.previousContracts,
                      people: route.previousPeople,
                      amounts: route.previousAmounts,
                    },
                  ].map((period, index) => (
                    <section
                      className={styles.routeMonth}
                      key={index}
                      aria-label={`${route.label} · ${period.month}`}
                    >
                      <header>
                        <span>{period.label}</span>
                        <strong>{period.month}</strong>
                      </header>
                      <dl className={styles.routeMetrics}>
                        <div>
                          <dt>قرارداد تأییدشده</dt>
                          <dd>{number(period.contracts)}</dd>
                        </div>
                        <div>
                          <dt>تعداد مسافران</dt>
                          <dd>{number(period.people)}</dd>
                        </div>
                        <div className={styles.routeRevenue}>
                          <dt>مبلغ فروش</dt>
                          <dd>
                            {period.amounts.length ? (
                              <CurrencyAmounts amounts={period.amounts} />
                            ) : (
                              '—'
                            )}
                          </dd>
                        </div>
                      </dl>
                    </section>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

export function AttendanceHistory({
  rows,
}: {
  rows: NonNullable<WorkbenchHrPerformanceV1['attendanceHistory']>;
}) {
  return (
    <section className="min-w-0 overflow-hidden" aria-label="سوابق تردد من">
      <div className="flex items-center justify-between border-b p-4">
        <h3 className="font-bold">سوابق تردد من</h3>
        <span className="text-xs text-muted-foreground">
          {number(rows.length)} روز
        </span>
      </div>
      <div
        className={styles.scroll}
        tabIndex={0}
        role="region"
        aria-label="جدول تردد روزانه"
      >
        <table className="w-full min-w-[900px] text-right text-sm">
          <thead className="sticky top-0 bg-muted">
            <tr>
              {[
                'تاریخ',
                'روز',
                'ورود',
                'خروج',
                'نوع ثبت',
                'تأخیر (دقیقه)',
                'اضافه‌کاری (دقیقه)',
                'کسری کل (دقیقه)',
                'جریمه روز (تومان)',
              ].map((label) => (
                <th
                  scope="col"
                  className="whitespace-nowrap px-4 py-3 font-medium"
                  key={label}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...rows]
              .sort((a, b) => a.date.localeCompare(b.date))
              .map((row) => (
                <tr key={row.date} className="border-t hover:bg-muted/40">
                  <td className="whitespace-nowrap px-4 py-3">
                    {date(row.date)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {new Intl.DateTimeFormat('fa-IR', {
                      weekday: 'long',
                      timeZone: 'Asia/Tehran',
                    }).format(new Date(`${row.date}T12:00:00Z`))}
                  </td>
                  <td className="px-4 py-3">
                    <span dir="ltr">{row.firstIn ?? '—'}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span dir="ltr">{row.lastOut ?? '—'}</span>
                  </td>
                  <td className="px-4 py-3">
                    {row.registrationType === 'device'
                      ? 'انگشت'
                      : row.registrationType === 'manual'
                        ? 'دستی'
                        : '—'}
                  </td>
                  {[
                    row.lateMinutes,
                    row.overtimeMinutes,
                    row.deficitMinutes,
                  ].map((value, i) => (
                    <td className="px-4 py-3" key={i}>
                      {number(value ?? undefined)}
                    </td>
                  ))}
                  <td className="whitespace-nowrap px-4 py-3">
                    {row.dailyPenaltyToman == null
                      ? '—'
                      : `${Number(row.dailyPenaltyToman).toLocaleString('fa-IR')} تومان`}
                  </td>
                </tr>
              ))}
            {!rows.length && (
              <tr>
                <td
                  colSpan={9}
                  className="p-8 text-center text-muted-foreground"
                >
                  ترددی در این بازه ثبت نشده است.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function CurrencyAmounts({
  amounts,
}: {
  amounts: readonly { amount: string; currencyCode: string }[];
}) {
  return (
    <span className={styles.currencyAmounts}>
      {amounts.map((item, index) => (
        <span className={styles.currencyAmount} key={item.currencyCode}>
          {index > 0 && (
            <span aria-label="به‌علاوه" className="text-muted-foreground">
              +
            </span>
          )}
          <strong>
            <bdi>{money(item.amount)}</bdi>{' '}
            <bdi>{currencySymbol(item.currencyCode)}</bdi>
          </strong>
        </span>
      ))}
    </span>
  );
}
