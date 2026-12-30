'use client';
import { layoutRect } from '@/lib/handset-viewport';

import { CalendarDays, ChevronLeft, ChevronRight, Clock3 } from 'lucide-react';
import * as React from 'react';
import { observeVisualViewport, visibleViewport } from './visible-viewport';
import { createPortal } from 'react-dom';

import { useSystemPreferences } from '@/components/system-preferences-provider';
import { cn } from '@/lib/utils';
import { TimePicker } from './time-picker';
import { DatePickerWeekdays } from './date-picker-weekdays';
import {
  calendarMonthDays,
  calendarMonthLabel,
  calendarMonthName,
  calendarParts,
  formatCalendarValue,
  joinDateAndTime,
  moveCalendarMonth,
  parseIsoDate,
  resolveCalendarPopoverPosition,
  setCalendarMonthYear,
  toIsoDate,
  type CalendarSystem,
} from './date-picker.utils';

type CalendarView = 'days' | 'months' | 'years';

function formatCalendarNumber(value: number, system: CalendarSystem): string {
  return new Intl.NumberFormat(system === 'gregorian' ? 'en-US' : 'fa-IR', {
    useGrouping: false,
  }).format(value);
}

export type CalendarDateRange = { start: string; end: string };

export interface DatePickerProps {
  onVisibleDateRangeChange?: (range: CalendarDateRange) => void;
  filterCalendar?: boolean;
  calendarDirection?: 'rtl' | 'ltr';
  availableDates?: readonly string[];
  markedDates?: readonly string[];
  minimumDate?: string | undefined;
  maximumDate?: string | undefined;
  calendarSystem?: CalendarSystem;
  defaultCalendarSystem?: CalendarSystem;
  withinDialog?: boolean;
  gregorianEnglish?: boolean;
  id?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  onCalendarSystemChange?: (system: CalendarSystem) => void;
  includeTime?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  className?: string;
  placeholder?: string;
  variant?: 'default' | 'rubi';
  'aria-label'?: string | undefined;
  'aria-describedby'?: string | undefined;
  'aria-invalid'?: boolean;
  'aria-required'?: boolean;
}

export function DatePicker({
  filterCalendar = false,
  calendarDirection,
  availableDates,
  markedDates,
  minimumDate,
  maximumDate,
  calendarSystem: controlledCalendarSystem,
  withinDialog = false,
  className,
  gregorianEnglish = false,
  defaultCalendarSystem,
  defaultValue = '',
  disabled,
  id,
  includeTime = false,
  name,
  onChange,
  onCalendarSystemChange,
  onVisibleDateRangeChange,
  placeholder = 'انتخاب تاریخ',
  readOnly,
  required,
  value,
  variant = 'default',
  ...ariaProps
}: DatePickerProps) {
  const systemPreferences = useSystemPreferences();
  const [internalValue, setInternalValue] = React.useState(defaultValue);
  const currentValue = value ?? internalValue;
  const [internalCalendarSystem, setInternalCalendarSystem] =
    React.useState<CalendarSystem>(
      defaultCalendarSystem ?? systemPreferences.calendar,
    );
  const calendarSystem =
    controlledCalendarSystem ??
    (systemPreferences.language === 'en' && defaultCalendarSystem === undefined
      ? 'gregorian'
      : internalCalendarSystem);
  const english = gregorianEnglish || systemPreferences.language === 'en';
  const t = (fa: string, en: string) => (english ? en : fa);
  const [calendarView, setCalendarView] = React.useState<CalendarView>('days');
  const [yearGridStart, setYearGridStart] = React.useState(0);
  const [open, setOpen] = React.useState(false);
  const [modalHost, setModalHost] = React.useState<HTMLElement | null>(null);
  const [popoverPlacement, setPopoverPlacement] = React.useState<
    'above' | 'below'
  >('below');
  const [popoverPosition, setPopoverPosition] =
    React.useState<React.CSSProperties | null>(null);
  const [anchor, setAnchor] = React.useState(
    () => parseIsoDate(currentValue) ?? new Date(),
  );
  const rootRef = React.useRef<HTMLDivElement>(null);
  const popoverRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const popoverId = `${React.useId()}-calendar`;
  const selectedDate = currentValue.slice(0, 10);

  // Forms can mount many closed pickers. Build only the grid on screen.
  const days =
    open && calendarView === 'days'
      ? calendarMonthDays(anchor, calendarSystem)
      : [];
  const visibleStart = days[0]?.isoDate;
  const visibleEnd = days.at(-1)?.isoDate;
  React.useEffect(() => {
    if (open && calendarView === 'days' && visibleStart && visibleEnd)
      onVisibleDateRangeChange?.({ start: visibleStart, end: visibleEnd });
  }, [open, calendarView, visibleStart, visibleEnd, onVisibleDateRangeChange]);
  const calendarEnglish = filterCalendar
    ? calendarSystem === 'gregorian'
    : english;
  const rubiCalendar = variant === 'rubi';
  const anchorParts = calendarParts(anchor, calendarSystem);
  const yearOptions = React.useMemo(
    () => Array.from({ length: 12 }, (_, index) => yearGridStart + index),
    [yearGridStart],
  );
  const monthOptions = React.useMemo(() => {
    if (!open || calendarView !== 'months') return [];
    return Array.from({ length: 12 }, (_, index) => {
      const month = index + 1;
      const date = setCalendarMonthYear(
        anchor,
        anchorParts.year,
        month,
        calendarSystem,
      );
      return {
        month,
        label: calendarMonthName(date, calendarSystem, calendarEnglish),
      };
    });
  }, [
    open,
    calendarView,
    anchor,
    anchorParts.year,
    calendarSystem,
    calendarEnglish,
  ]);

  React.useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (
        !rootRef.current?.contains(event.target as Node) &&
        !popoverRef.current?.contains(event.target as Node)
      )
        setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const positionPopover = React.useCallback(() => {
    const popover = popoverRef.current;
    if (!triggerRef.current || !popover) return;
    const trigger = layoutRect(triggerRef.current.getBoundingClientRect());

    const visible = visibleViewport();
    const position = resolveCalendarPopoverPosition(
      {
        bottom: trigger.bottom - visible.top,
        height: trigger.height,
        left: trigger.left - visible.left,
        top: trigger.top - visible.top,
        width: trigger.width,
      },
      { height: popover.scrollHeight, width: popover.offsetWidth },
      visible,
    );
    setPopoverPlacement(
      position.top + visible.top < trigger.top ? 'above' : 'below',
    );
    setPopoverPosition({
      left: position.left + visible.left,
      maxHeight: position.maxHeight,
      top: position.top + visible.top,
    });
  }, []);

  React.useLayoutEffect(() => {
    if (!open) return;
    if (
      withinDialog &&
      popoverRef.current?.hasAttribute('popover') &&
      typeof popoverRef.current.showPopover === 'function' &&
      !popoverRef.current.matches(':popover-open')
    ) {
      popoverRef.current.showPopover();
    }
    positionPopover();
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(positionPopover);
    if (popoverRef.current) observer?.observe(popoverRef.current);
    window.addEventListener('resize', positionPopover);
    window.addEventListener('scroll', positionPopover, true);
    const stop = observeVisualViewport(positionPopover);
    return () => {
      stop();
      observer?.disconnect();
      window.removeEventListener('resize', positionPopover);
      window.removeEventListener('scroll', positionPopover, true);
    };
  }, [
    calendarSystem,
    calendarView,
    includeTime,
    open,
    positionPopover,
    withinDialog,
  ]);

  const emit = (nextValue: string) => {
    if (value === undefined) setInternalValue(nextValue);
    onChange?.(nextValue);
  };

  const selectDay = (isoDate: string) => {
    if (
      (minimumDate && isoDate < minimumDate) ||
      (maximumDate && isoDate > maximumDate) ||
      (availableDates && !availableDates.includes(isoDate))
    )
      return;
    emit(joinDateAndTime(isoDate, currentValue, includeTime));
    if (!includeTime) setOpen(false);
  };

  const changeCalendarSystem = (system: CalendarSystem) => {
    if (controlledCalendarSystem === undefined) {
      setInternalCalendarSystem(system);
    }
    onCalendarSystemChange?.(system);
    setCalendarView('days');
  };

  const navigateBackward = () => {
    if (calendarView === 'years') {
      setYearGridStart((current) => current - 12);
      return;
    }
    if (calendarView === 'months') {
      setAnchor((current) =>
        setCalendarMonthYear(
          current,
          anchorParts.year - 1,
          anchorParts.month,
          calendarSystem,
        ),
      );
      return;
    }
    setAnchor((current) => moveCalendarMonth(current, -1, calendarSystem));
  };

  const navigateForward = () => {
    if (calendarView === 'years') {
      setYearGridStart((current) => current + 12);
      return;
    }
    if (calendarView === 'months') {
      setAnchor((current) =>
        setCalendarMonthYear(
          current,
          anchorParts.year + 1,
          anchorParts.month,
          calendarSystem,
        ),
      );
      return;
    }
    setAnchor((current) => moveCalendarMonth(current, 1, calendarSystem));
  };

  const previousLabel =
    calendarView === 'days'
      ? t('ماه قبل', 'Previous month')
      : calendarView === 'months'
        ? t('سال قبل', 'Previous year')
        : t('۱۲ سال قبل', 'Previous 12 years');
  const nextLabel =
    calendarView === 'days'
      ? t('ماه بعد', 'Next month')
      : calendarView === 'months'
        ? t('سال بعد', 'Next year')
        : t('۱۲ سال بعد', 'Next 12 years');

  return (
    <div className={cn('relative w-full', className)} ref={rootRef}>
      <input name={name} type="hidden" value={currentValue} />
      <button
        {...ariaProps}
        data-erp-date=""
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-haspopup="dialog"
        className={cn(
          'flex h-11 w-full items-center justify-between gap-3 rounded-xl border border-input bg-surface px-3 text-sm text-foreground shadow-xs outline-none transition focus:border-primary focus:ring-2 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50',
          rubiCalendar &&
            'border-primary/20 bg-gradient-to-l from-surface via-surface to-primary/5 shadow-sm shadow-primary/5 hover:border-primary/45 hover:shadow-md hover:shadow-primary/10',
          !currentValue && 'text-muted-foreground',
        )}
        disabled={disabled || readOnly}
        id={id}
        onClick={() => {
          if (!open) {
            setModalHost(
              withinDialog && rootRef.current?.closest('[role="dialog"]')
                ? rootRef.current
                : null,
            );
            const parsed = parseIsoDate(currentValue);
            if (parsed) setAnchor(parsed);
            setCalendarView('days');
            setPopoverPosition(null);
          }
          setOpen((current) => !current);
        }}
        ref={triggerRef}
        type="button"
      >
        <span className="min-w-0 flex-1 truncate text-start" dir="auto">
          {currentValue
            ? formatCalendarValue(
                currentValue,
                calendarSystem,
                includeTime,
                english,
              )
            : english && placeholder === 'انتخاب تاریخ'
              ? 'Select date'
              : placeholder}
        </span>
        <span
          className={cn(
            'shrink-0',
            rubiCalendar &&
              'grid size-8 place-items-center rounded-lg border border-primary/15 bg-primary/10 shadow-inner',
          )}
        >
          <CalendarDays aria-hidden="true" className="size-5 text-primary" />
        </span>
      </button>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              data-erp-picker
              popover={modalHost ? 'manual' : undefined}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  setOpen(false);
                  triggerRef.current?.focus();
                }
              }}
              aria-label={t('انتخاب تاریخ', 'Select date')}
              className="fixed z-[70] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-2xl border border-primary/25 bg-popover p-3 text-popover-foreground shadow-2xl shadow-primary/15 backdrop-blur-xl"
              dir={english ? 'ltr' : 'rtl'}
              ref={popoverRef}
              id={popoverId}
              data-placement={popoverPlacement}
              role="dialog"
              style={{
                ...(filterCalendar
                  ? {
                      '--primary': '#173f7b',
                      '--primary-foreground': '#ffffff',
                    }
                  : {}),
                margin: 0,
                right: 'auto',
                bottom: 'auto',
                pointerEvents: 'auto',
                ...(popoverPosition ?? {
                  left: '1rem',
                  top: '1rem',
                  visibility: 'hidden',
                }),
              }}
            >
              {rubiCalendar ? (
                <div
                  aria-hidden="true"
                  className="-mx-3 -mt-3 mb-3 h-1 bg-gradient-to-l from-primary via-sky-500 to-cyan-400"
                />
              ) : null}
              <div
                aria-label={t('نوع تقویم', 'Calendar system')}
                className="mb-3 grid grid-cols-2 rounded-xl bg-secondary p-1"
                role="group"
              >
                {(['persian', 'gregorian'] as const).map((system) => (
                  <button
                    aria-pressed={calendarSystem === system}
                    className={cn(
                      'min-h-9 rounded-lg px-3 text-sm font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-ring',
                      calendarSystem === system
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-secondary-foreground hover:bg-primary/10',
                    )}
                    key={system}
                    onClick={() => changeCalendarSystem(system)}
                    type="button"
                  >
                    {system === 'persian'
                      ? t('شمسی', 'Persian')
                      : t('میلادی', 'Gregorian')}
                  </button>
                ))}
              </div>

              <div
                dir={calendarDirection ?? 'ltr'}
                className={cn(
                  'mb-3 flex items-center justify-between gap-2 rounded-xl bg-primary px-2 py-2 text-primary-foreground',
                  rubiCalendar &&
                    'bg-gradient-to-l from-primary via-primary to-sky-700 shadow-lg shadow-primary/20 dark:to-sky-500',
                )}
              >
                <button
                  aria-label={previousLabel}
                  className="flex size-9 items-center justify-center rounded-lg outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white"
                  onClick={navigateBackward}
                  type="button"
                >
                  {calendarDirection === 'rtl' ? (
                    <ChevronRight aria-hidden="true" className="size-5" />
                  ) : (
                    <ChevronLeft aria-hidden="true" className="size-5" />
                  )}
                </button>
                <div className="flex min-w-0 flex-1 items-center justify-center gap-1">
                  {calendarView === 'years' ? (
                    <span className="px-2 text-sm font-bold" dir="ltr">
                      {formatCalendarNumber(yearGridStart, calendarSystem)} –{' '}
                      {formatCalendarNumber(yearGridStart + 11, calendarSystem)}
                    </span>
                  ) : (
                    <>
                      <button
                        aria-label={t('نمایش شبکه ماه‌ها', 'Choose month')}
                        aria-pressed={calendarView === 'months'}
                        className={cn(
                          'h-9 min-w-0 flex-1 rounded-lg px-2 text-sm font-bold outline-none transition hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white',
                          calendarView === 'months' && 'bg-white/20 shadow-sm',
                        )}
                        onClick={() => setCalendarView('months')}
                        type="button"
                      >
                        {calendarMonthName(
                          anchor,
                          calendarSystem,
                          calendarEnglish,
                        )}
                      </button>
                      <button
                        aria-label={t('نمایش شبکه سال‌ها', 'Choose year')}
                        className="h-9 min-w-0 flex-1 rounded-lg px-2 text-sm font-bold outline-none transition hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white"
                        dir="ltr"
                        onClick={() => {
                          setYearGridStart(anchorParts.year - 5);
                          setCalendarView('years');
                        }}
                        type="button"
                      >
                        {formatCalendarNumber(anchorParts.year, calendarSystem)}
                      </button>
                    </>
                  )}
                  <span className="sr-only">
                    {calendarMonthLabel(anchor, calendarSystem, english)}
                  </span>
                </div>
                <button
                  aria-label={nextLabel}
                  className="flex size-9 items-center justify-center rounded-lg outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white"
                  onClick={navigateForward}
                  type="button"
                >
                  {calendarDirection === 'rtl' ? (
                    <ChevronLeft aria-hidden="true" className="size-5" />
                  ) : (
                    <ChevronRight aria-hidden="true" className="size-5" />
                  )}
                </button>
              </div>

              {calendarView === 'months' ? (
                <div
                  aria-label={t('شبکه انتخاب ماه', 'Choose month')}
                  dir={
                    calendarDirection ?? (filterCalendar ? 'ltr' : undefined)
                  }
                  className="grid grid-cols-3 gap-2 rounded-xl bg-primary/5 p-2"
                  role="group"
                >
                  {monthOptions.map((option) => (
                    <button
                      aria-label={`${t('ماه', 'Month')} ${option.label}`}
                      aria-pressed={option.month === anchorParts.month}
                      className={cn(
                        'min-h-12 rounded-xl border border-primary/15 bg-surface px-2 text-sm font-semibold text-foreground shadow-xs outline-none transition hover:-translate-y-0.5 hover:border-primary/40 hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring',
                        option.month === anchorParts.month &&
                          'border-primary bg-primary text-primary-foreground shadow-md shadow-primary/20 hover:bg-primary/90',
                      )}
                      key={option.month}
                      onClick={() => {
                        setAnchor((current) =>
                          setCalendarMonthYear(
                            current,
                            anchorParts.year,
                            option.month,
                            calendarSystem,
                          ),
                        );
                        setCalendarView('days');
                      }}
                      type="button"
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              ) : calendarView === 'years' ? (
                <div
                  aria-label={t('شبکه انتخاب سال', 'Choose year')}
                  dir={
                    calendarDirection ?? (filterCalendar ? 'ltr' : undefined)
                  }
                  className="grid grid-cols-3 gap-2 rounded-xl bg-primary/5 p-2"
                  role="group"
                >
                  {yearOptions.map((year) => (
                    <button
                      aria-label={`${t('سال', 'Year')} ${formatCalendarNumber(year, calendarSystem)}`}
                      aria-pressed={year === anchorParts.year}
                      className={cn(
                        'min-h-12 rounded-xl border border-primary/15 bg-surface px-2 text-sm font-semibold text-foreground shadow-xs outline-none transition hover:-translate-y-0.5 hover:border-primary/40 hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring',
                        year === anchorParts.year &&
                          'border-primary bg-primary text-primary-foreground shadow-md shadow-primary/20 hover:bg-primary/90',
                      )}
                      dir="ltr"
                      key={year}
                      onClick={() => {
                        setAnchor((current) =>
                          setCalendarMonthYear(
                            current,
                            year,
                            anchorParts.month,
                            calendarSystem,
                          ),
                        );
                        setCalendarView('months');
                      }}
                      type="button"
                    >
                      {formatCalendarNumber(year, calendarSystem)}
                    </button>
                  ))}
                </div>
              ) : (
                <div
                  dir={calendarDirection ?? 'ltr'}
                  className="grid grid-cols-7 gap-1 text-center"
                >
                  <DatePickerWeekdays
                    calendarSystem={calendarSystem}
                    english={calendarEnglish}
                  />
                  {days.map((day) => {
                    const selected = day.isoDate === selectedDate;
                    const available =
                      (!minimumDate || day.isoDate >= minimumDate) &&
                      (!maximumDate || day.isoDate <= maximumDate) &&
                      (!availableDates || availableDates.includes(day.isoDate));
                    const marked = markedDates?.includes(day.isoDate);
                    return (
                      <button
                        aria-label={`${day.year}/${day.month}/${day.day}${marked ? ' · دارای پرواز' : ''}`}
                        aria-pressed={selected}
                        className={cn(
                          'relative flex aspect-square items-center justify-center rounded-lg text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:bg-muted disabled:line-through',
                          day.isCurrentMonth
                            ? 'text-foreground hover:bg-primary/10'
                            : 'text-muted-foreground/45',
                          day.isToday &&
                            !selected &&
                            !marked &&
                            'border border-primary font-bold text-primary',
                          marked &&
                            'bg-red-50 font-bold text-red-700 hover:bg-red-100 dark:bg-red-950 dark:text-red-300 dark:hover:bg-red-900',
                          selected &&
                            (marked
                              ? 'bg-red-600 font-bold text-white shadow-sm hover:bg-red-700 dark:bg-red-600 dark:text-white dark:hover:bg-red-700'
                              : 'bg-primary font-bold text-primary-foreground shadow-sm hover:bg-primary/90'),
                        )}
                        key={day.isoDate}
                        title={
                          !available && (minimumDate || maximumDate)
                            ? 'خارج از بازه مجاز'
                            : undefined
                        }
                        disabled={!available}
                        onClick={() => selectDay(day.isoDate)}
                        type="button"
                      >
                        {formatCalendarNumber(day.day, calendarSystem)}
                        {marked ? (
                          <span
                            aria-label="دارای پرواز"
                            className="absolute bottom-1 size-1.5 rounded-full bg-red-500"
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}

              {includeTime ? (
                <div className="mt-3 flex items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 p-2">
                  <Clock3 aria-hidden="true" className="size-4 text-primary" />
                  <label
                    className="text-xs font-semibold"
                    htmlFor={`${id}-time`}
                  >
                    {t('ساعت', 'Time')}
                  </label>
                  <TimePicker
                    className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-surface px-2 text-center text-sm outline-none focus:border-primary focus:ring-2 focus:ring-ring/30"
                    id={`${id}-time`}
                    onChange={(event) => {
                      const date = selectedDate || toIsoDate(new Date());
                      emit(`${date}T${event.target.value}`);
                    }}
                    value={/T(\d{2}:\d{2})/.exec(currentValue)?.[1] ?? '00:00'}
                  />
                  <button
                    className="h-9 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setOpen(false)}
                    type="button"
                  >
                    {t('تأیید', 'Confirm')}
                  </button>
                </div>
              ) : null}

              {required ? (
                <span className="sr-only">
                  {t('انتخاب تاریخ الزامی است.', 'A date is required.')}
                </span>
              ) : null}
              {filterCalendar ? (
                <div className="mt-3 flex items-center justify-between border-t border-input pt-2">
                  <button
                    type="button"
                    disabled={required || !currentValue}
                    className="rounded-lg px-2 py-2 text-sm text-muted-foreground hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                    onClick={() => {
                      emit('');
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                  >
                    {t('پاک کردن', 'Clear')}
                  </button>
                  <button
                    type="button"
                    className="rounded-lg px-2 py-2 text-sm text-muted-foreground hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => {
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                  >
                    {t('بستن', 'Close')}
                  </button>
                </div>
              ) : null}
              {!filterCalendar && withinDialog && !required && currentValue ? (
                <button
                  type="button"
                  className="mt-3 w-full rounded-lg border p-2 text-sm"
                  onClick={() => {
                    emit('');
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                >
                  پاک‌کردن تاریخ
                </button>
              ) : null}
            </div>,
            modalHost ?? document.body,
          )
        : null}
    </div>
  );
}
