'use client';

import { useEffect, useState } from 'react';
import type { WorkbenchPerformanceResponseV1 } from '@nora/contracts';
import { CalendarDays, Clock3, Timer } from 'lucide-react';
import { Alert, Button, Skeleton } from '@/components/ui';
import { workbenchPersonalApi } from './workbench-personal-api';
import { performancePeriodLabel } from './performance-period';

const count = (value: number | null | undefined) =>
  value == null ? '—' : value.toLocaleString('fa-IR');
const duration = (value: number | null | undefined) =>
  value == null
    ? '—'
    : `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;

export function OverviewPerformance({ revision }: { revision: unknown }) {
  const [data, setData] = useState<WorkbenchPerformanceResponseV1>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    void workbenchPersonalApi
      .performance('30', { range: 'month' })
      .then((result) => {
        if (active) {
          setData(result);
          setError(false);
        }
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [revision, retry]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') setRetry((r) => r + 1);
    };
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(refresh, 60000);
    return () => {
      window.removeEventListener('focus', refresh);
      window.clearInterval(timer);
    };
  }, []);
  const hr = data?.hr.status === 'ready' ? data.hr.data : null;
  const month = hr?.monthlyAttendance;
  const leave = hr?.monthlyLeave;
  const groups = [
    {
      title: 'تردد امروز',
      period: 'به وقت تهران',
      icon: Clock3,
      attendance: true,
      rows: [
        ['اولین ورود امروز', hr?.todayAttendance?.firstIn ?? '—'],
        ['آخرین خروج امروز', hr?.todayAttendance?.lastOut ?? '—'],
      ],
    },
    {
      title: 'کارکرد ماه',
      period: performancePeriodLabel(month?.period),
      icon: Timer,
      monthly: true,
      rows: [
        ['اضافه‌کاری ماه', duration(month?.overtimeMinutes)],
        ['تأخیر ماه', duration(month?.lateMinutes)],
        [
          'کسری کار ماه',
          duration(
            month?.deficitMinutes == null || month.lateMinutes == null
              ? null
              : Math.max(0, month.deficitMinutes - month.lateMinutes),
          ),
        ],
        ['کسری کل ماه', duration(month?.deficitMinutes)],
      ],
    },
    {
      title: 'مرخصی و شیفت',
      period: 'طبق اطلاعات منابع انسانی',
      icon: CalendarDays,
      shift: true,
      rows: [
        [
          leave?.bank ? 'مانده مرخصی ماه' : 'مانده مرخصی روزانه',
          leave?.bank
            ? duration(
                leave.bank.months[leave.bank.month - 1]!.remaining +
                  leave.bank.months[leave.bank.month - 1]!.reserved,
              )
            : leave
              ? `${count(leave.remainingDays)} روز`
              : '—',
        ],
        [
          leave?.bank ? 'مانده تا پایان سال' : 'مانده مرخصی ساعتی',
          leave?.bank
            ? duration(leave.bank.confirmedAvailable ?? leave.bank.available)
            : leave
              ? `${count(leave.remainingSlots)} نوبت × ${leave.slotMinutes % 60 === 0 ? count(leave.slotMinutes / 60) + ' ساعت' : count(leave.slotMinutes) + ' دقیقه'}`
              : '—',
        ],
        ...(leave?.bank?.reserved
          ? [['در انتظار تأیید', duration(leave.bank.reserved)]]
          : []),
        ['شیفت امروز', hr?.todayShift ?? '—'],
      ],
    },
  ];
  return (
    <section aria-labelledby="overview-performance-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="overview-performance-title" className="text-base font-bold">
          خلاصه عملکرد من
        </h2>
        {data && (
          <p className="text-xs text-muted-foreground">
            آخرین دریافت{' '}
            {new Date(data.generatedAt).toLocaleTimeString('fa-IR', {
              timeZone: 'Asia/Tehran',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
        )}
      </div>
      {error ? (
        <div role="status">
          <Alert tone="error" title="خلاصه عملکرد دریافت نشد" />
          <Button variant="outline" onClick={() => setRetry((v) => v + 1)}>
            تلاش دوباره
          </Button>
        </div>
      ) : !data ? (
        <Skeleton className="h-52 w-full" />
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {groups.map(
              ({
                title,
                period,
                icon: Icon,
                rows,
                attendance,
                monthly,
                shift,
              }) => (
                <section
                  key={title}
                  aria-label={title}
                  className="flex min-w-0 flex-col rounded-xl border border-border bg-surface p-4 text-foreground"
                >
                  <div className="flex items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-muted/50 text-primary">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold">{title}</h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {period}
                      </p>
                    </div>
                  </div>
                  <dl
                    className={
                      attendance
                        ? 'mt-3 grid flex-1 auto-rows-fr divide-y divide-border'
                        : 'mt-3 grid flex-1 auto-rows-fr divide-y divide-border'
                    }
                  >
                    {rows.map(([label, value], index) => (
                      <div
                        key={label}
                        className={
                          attendance
                            ? 'flex items-center justify-between gap-2 py-2'
                            : 'flex items-center justify-between gap-3 py-2.5'
                        }
                      >
                        <dt
                          className={
                            attendance
                              ? 'text-sm font-medium text-foreground'
                              : 'text-sm leading-relaxed text-muted-foreground'
                          }
                        >
                          {label}
                        </dt>
                        <dd className="min-w-0 break-words text-end text-base font-bold tabular-nums">
                          {attendance ? (
                            <span
                              dir="ltr"
                              className="inline-block text-[1.75rem] leading-tight text-primary"
                              style={{
                                fontFamily: '"Times New Roman", Times, serif',
                              }}
                            >
                              {value === '—' ? (
                                <span
                                  aria-label="ثبت نشده"
                                  className="text-muted-foreground"
                                >
                                  --:--
                                </span>
                              ) : (
                                value
                              )}
                            </span>
                          ) : (monthly ||
                              (shift && index === rows.length - 1)) &&
                            value !== '—' ? (
                            <span
                              dir="ltr"
                              style={{
                                fontFamily: '"Times New Roman", Times, serif',
                              }}
                            >
                              {value}
                            </span>
                          ) : (
                            value
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ),
            )}
          </div>
          {(data.hr.status !== 'ready' || hr?.employee) && (
            <p className="text-xs text-muted-foreground" role="status">
              {data.hr.status !== 'ready'
                ? data.hr.message
                : '«—» یعنی اطلاعات این شاخص در دسترس نیست.'}
            </p>
          )}
        </>
      )}
    </section>
  );
}
