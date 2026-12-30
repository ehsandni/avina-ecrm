'use client';
import { layoutPoint, layoutViewport } from '@/lib/handset-viewport';

import { showActionResult } from '@/components/ui/toast';
import { useCallback, useEffect, useState } from 'react';
import Link from '@/i18n/link';
import {
  CalendarDays,
  CalendarCheck2,
  Clock3,
  Plus,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Pencil,
  Search,
} from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Input,
  Skeleton,
} from '@/components/ui';
import {
  calendarMonthLabel,
  calendarParts,
  formatCalendarValue,
  moveCalendarMonth,
  parseIsoDate,
  toIsoDate,
} from '@/components/ui/date-picker.utils';
import ui from './calendar.module.css';
import { WorkbenchSelect } from './workbench-select';
import { safeWorkbenchHref } from './model';
import {
  calendarDays,
  calendarStatusOptions,
  calendarToday,
  entriesInView,
  filterCalendar,
  shiftDays,
  tehranDay,
  type CalendarEntry,
  type CalendarFilter,
  type CalendarView,
} from './calendar-model';
import {
  CalendarEventDialog,
  type CalendarEventDraft,
} from './calendar-event-dialog';
import { NewRequestDialog } from './new-request-dialog';
import { workbenchPersonalApi } from './workbench-personal-api';

const views = [
  ['month', 'ماه'],
  ['week', 'هفته'],
  ['agenda', 'فهرست برنامه‌ها'],
  ['undated', 'بدون تاریخ'],
] as const;
const statuses = [
  ['open', 'برنامه‌های باز'],
  ['all', 'همه وضعیت‌ها'],
  ...calendarStatusOptions.map(({ value, label }) => [value, label] as const),
] as const;
const weekdays = [
  'شنبه',
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنجشنبه',
  'جمعه',
];
const longDate = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});
const shortDate = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  month: 'long',
  day: 'numeric',
});
const emptyEntries: readonly CalendarEntry[] = [];

export function WorkbenchCalendar({
  entries = emptyEntries,
  initialDate,
  sourceReady = false,
  branchId,
}: {
  entries?: readonly CalendarEntry[];
  initialDate?: Date;
  sourceReady?: boolean;
  branchId?: string;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const placeMenu = (x: number, y: number) => {
    const point = layoutPoint(x, y);
    const view = layoutViewport();
    setMenu({
      x: Math.min(point.x, view.width - 210),
      y: Math.min(point.y, view.height - 160),
    });
  };
  const [requestOpen, setRequestOpen] = useState(false);
  const [today, setToday] = useState(calendarToday);
  const [anchor, setAnchor] = useState(() => initialDate ?? calendarToday());
  const [selected, setSelected] = useState(() =>
    toIsoDate(initialDate ?? calendarToday()),
  );
  const [view, setView] = useState<CalendarView>('month');
  const [eventDialogOpen, setEventDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEntry | null>(null);
  const [localEntries, setLocalEntries] = useState<CalendarEntry[]>([]);
  const [availableBranchId, setAvailableBranchId] = useState<
    string | undefined
  >();
  const [connectedEntries, setConnectedEntries] = useState<CalendarEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<CalendarFilter>({
    query: '',
    status: 'open',
  });
  const requestBranchId = branchId;
  const allEntries = [...entries, ...connectedEntries, ...localEntries];
  const filtered = filterCalendar(allEntries, filter);
  const visible = entriesInView(filtered, anchor, view);
  const days = calendarDays(anchor, view);
  const byDay = new Map<string, CalendarEntry[]>();
  for (const item of visible) {
    const day = item.dueAt && tehranDay(item.dueAt);
    if (!day) continue;
    const group = byDay.get(day) ?? [];
    group.push(item);
    byDay.set(day, group);
  }
  const selectedEntries = byDay.get(selected) ?? [];
  const selectedDate = parseIsoDate(selected) ?? anchor;
  const weekLabel =
    view === 'week'
      ? shortDate.format(days[0]!) + ' تا ' + shortDate.format(days[6]!)
      : '';
  const upcoming = Array.from(byDay)
    .filter(([day]) => day > selected)
    .flatMap(([, items]) => items)
    .slice(0, 3);
  const selectedMonth = calendarParts(anchor, 'persian');
  const hasCalendarSource = sourceReady || !loading;
  const dateLabel = (value: string) => formatCalendarValue(value, 'persian');
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const personal = await workbenchPersonalApi.calendar();
      setAvailableBranchId(personal.availableBranchIds?.[0]);
      setLocalEntries(
        personal.data.map((row) => ({
          id: row.id,
          title: row.title,
          dueAt: row.dueAt,
          status: row.status.toLowerCase() as CalendarEntry['status'],
          priority: row.priority.toLowerCase() as CalendarEntry['priority'],
          branchId: row.branchId,
          version: row.version,
          ...(row.description ? { description: row.description } : {}),
          ...(row.linkUrl ? { linkUrl: row.linkUrl } : {}),
          ...(row.imageDocumentId
            ? {
                imageName: 'پیوست رویداد',
                imageDocumentId: row.imageDocumentId,
              }
            : {}),
        })),
      );
      setConnectedEntries(
        personal.sources.customerAffairs.map((row) => ({
          id: `referral-${row.id}`,
          title: `${row.trackingNumber} — ${row.title}`,
          description: row.ticketSubject,
          dueAt: row.dueAt,
          status:
            row.status === 'DONE'
              ? 'completed'
              : row.status === 'IN_PROGRESS'
                ? 'active'
                : 'planned',
          priority: 'high',
          href: `/workbench?tab=requests&ticket=${encodeURIComponent(row.ticketId)}`,
        })),
      );
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'دریافت تقویم انجام نشد.',
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  async function uploadEventAttachment(
    input: Parameters<typeof workbenchPersonalApi.uploadCalendarAttachment>[0],
  ) {
    try {
      return await workbenchPersonalApi.uploadCalendarAttachment(input);
    } catch (reason) {
      if (!(reason instanceof Error && reason.name === 'AbortError')) {
        showActionResult(
          'پیوست رویداد بارگذاری نشد',
          'تغییرات رویداد ذخیره نشد. فایل را بررسی کنید.',
          'error',
        );
      }
      throw reason;
    }
  }

  async function createEvent(draft: CalendarEventDraft, source?: 'request') {
    const eventBranchId = branchId ?? availableBranchId;
    if (!eventBranchId)
      throw new Error('برای ثبت رویداد باید یک شعبه مجاز داشته باشید.');
    const id = crypto.randomUUID();
    const attachment = draft.attachment
      ? await uploadEventAttachment({
          eventId: id,
          branchId: eventBranchId,
          title: draft.title,
          file: draft.attachment,
        })
      : null;
    const response = await workbenchPersonalApi.createEvent(
      {
        id,
        branchId: eventBranchId,
        title: draft.title,
        description: draft.description,
        dueAt: `${draft.date}T12:00:00+03:30`,
        linkUrl: draft.linkUrl || null,
        imageDocumentId: attachment?.data.id ?? null,
        status: draft.status.toUpperCase() as
          'PLANNED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED',
      },
      source,
    );
    const row = response.data;
    const entry: CalendarEntry = {
      id: row.id,
      title: row.title,
      dueAt: row.dueAt,
      status: row.status.toLowerCase() as CalendarEntry['status'],
      priority: row.priority.toLowerCase() as CalendarEntry['priority'],
      branchId: row.branchId,
      version: row.version,
      ...(row.description ? { description: row.description } : {}),
      ...(row.imageDocumentId
        ? {
            imageName: draft.attachment?.name ?? 'پیوست رویداد',
            imageDocumentId: row.imageDocumentId,
          }
        : {}),
      ...(row.linkUrl ? { linkUrl: row.linkUrl } : {}),
    };
    setLocalEntries((current) => [...current, entry]);
    const nextDate = parseIsoDate(draft.date);
    if (nextDate) setAnchor(nextDate);
    setSelected(draft.date);
    setView('month');
    setFilter((current) => ({
      ...current,
      status:
        draft.status === 'completed' || draft.status === 'cancelled'
          ? 'all'
          : 'open',
    }));
  }
  async function updateEvent(draft: CalendarEventDraft) {
    if (!editingEvent?.branchId || !editingEvent.version)
      throw new Error('این رویداد قابل ویرایش نیست.');
    const current = editingEvent;
    const eventBranchId = current.branchId!;
    const expectedVersion = current.version!;
    const attachment = draft.attachment
      ? await uploadEventAttachment({
          eventId: current.id,
          branchId: eventBranchId,
          title: draft.title,
          file: draft.attachment,
        })
      : null;
    const response = await workbenchPersonalApi.updateEvent(current.id, {
      branchId: eventBranchId,
      title: draft.title,
      description: draft.description,
      dueAt:
        tehranDay(current.dueAt ?? '') === draft.date && current.dueAt
          ? current.dueAt
          : `${draft.date}T12:00:00+03:30`,
      status: draft.status.toUpperCase() as
        'PLANNED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED',
      priority: current.priority.toUpperCase() as 'NORMAL' | 'HIGH' | 'URGENT',
      linkUrl: draft.linkUrl || null,
      imageDocumentId: attachment?.data.id ?? current.imageDocumentId ?? null,
      expectedVersion,
    });
    const row = response.data;
    setLocalEntries((items) =>
      items.map((item) =>
        item.id === row.id
          ? {
              ...item,
              title: row.title,
              description: row.description,
              dueAt: row.dueAt,
              status: row.status.toLowerCase() as CalendarEntry['status'],
              priority: row.priority.toLowerCase() as CalendarEntry['priority'],
              linkUrl: row.linkUrl ?? '',
              ...(row.imageDocumentId
                ? {
                    imageDocumentId: row.imageDocumentId,
                    imageName:
                      draft.attachment?.name ??
                      item.imageName ??
                      'پیوست رویداد',
                  }
                : {}),
              version: row.version,
            }
          : item,
      ),
    );
    const nextDate = parseIsoDate(draft.date);
    if (nextDate) setAnchor(nextDate);
    setSelected(draft.date);
    if (
      (draft.status === 'completed' || draft.status === 'cancelled') &&
      filter.status === 'open'
    )
      setFilter((currentFilter) => ({ ...currentFilter, status: 'all' }));
  }
  function move(direction: -1 | 1) {
    const next =
      view === 'week'
        ? shiftDays(anchor, direction * 7)
        : moveCalendarMonth(anchor, direction, 'persian');
    setAnchor(next);
    setSelected(toIsoDate(next));
  }
  function goToday() {
    const next = calendarToday();
    setToday(next);
    setAnchor(next);
    setSelected(toIsoDate(next));
  }
  function renderEntries(items: readonly CalendarEntry[]) {
    return items.length ? (
      <ul className="divide-y divide-border">
        {items.map((entry) => {
          const href = safeWorkbenchHref(entry.href ?? null);
          return (
            <li key={entry.id} className={ui.entry} data-status={entry.status}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 font-semibold">
                    {href ? (
                      <Link
                        href={href}
                        className="text-primary hover:underline"
                      >
                        {entry.title}
                      </Link>
                    ) : (
                      entry.title
                    )}
                  </span>
                  <Badge>
                    {statuses.find(([id]) => id === entry.status)?.[1]}
                  </Badge>
                </div>
                {entry.description ? (
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-muted-foreground">
                    {entry.description}
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center gap-2 empty:hidden">
                  {entry.linkUrl ? (
                    <Button asChild size="sm" variant="outline">
                      <a href={entry.linkUrl} target="_blank" rel="noreferrer">
                        <ExternalLink aria-hidden="true" className="size-4" />
                        بازکردن لینک
                      </a>
                    </Button>
                  ) : null}
                  {entry.imageName ? (
                    <span className="inline-flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-xs font-semibold text-primary">
                      <FileText aria-hidden="true" className="size-4" />
                      {entry.imageName}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className={ui.tools}>
                {entry.dueAt && tehranDay(entry.dueAt) ? (
                  <time
                    dateTime={entry.dueAt}
                    className="text-sm text-muted-foreground"
                  >
                    {dateLabel(tehranDay(entry.dueAt)!)}
                  </time>
                ) : null}
                {entry.imageDocumentId ? (
                  <Button asChild size="sm" variant="outline">
                    <Link
                      href={`/documents?document=${encodeURIComponent(entry.imageDocumentId)}&returnTo=workbench-calendar`}
                    >
                      مشاهده پیوست
                    </Link>
                  </Button>
                ) : null}
                {entry.branchId && entry.version ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditingEvent(entry);
                      setEventDialogOpen(true);
                    }}
                  >
                    <Pencil aria-hidden="true" className="size-4" />
                    ویرایش
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    ) : (
      <EmptyState
        title={
          hasCalendarSource
            ? 'برنامه‌ای برای نمایش وجود ندارد'
            : 'هنوز برنامه‌ای به تقویم متصل نشده است'
        }
        description={
          hasCalendarSource
            ? 'بازه یا فیلترها را تغییر دهید.'
            : 'با دکمه افزودن رویداد، اولین برنامه خود را در این تقویم ثبت کنید.'
        }
      />
    );
  }
  return (
    <section className={ui.calendar} dir="rtl" aria-label="تقویم میزکار من">
      <h2 className="sr-only">تقویم من</h2>
      <header className={ui.header}>
        <div className={ui.navigation}>
          <CalendarDays className="size-6 text-primary" aria-hidden="true" />
          <h3 aria-live="polite">
            {view === 'undated'
              ? 'برنامه‌های بدون تاریخ'
              : view === 'week'
                ? weekLabel
                : calendarMonthLabel(anchor, 'persian')}
          </h3>
          {view !== 'undated' && (
            <div dir="rtl" className="flex items-center gap-2">
              <Button
                variant="outline"
                size="icon"
                aria-label={view === 'week' ? 'هفته قبل' : 'ماه قبل'}
                onClick={() => move(-1)}
              >
                <ChevronRight aria-hidden="true" className="size-4" />
              </Button>
              <Button variant="outline" onClick={goToday}>
                امروز
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label={view === 'week' ? 'هفته بعد' : 'ماه بعد'}
                onClick={() => move(1)}
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
              </Button>
            </div>
          )}
        </div>
        <div role="group" aria-label="نمای تقویم" className={ui.views}>
          {views.map(([value, label]) => (
            <button
              type="button"
              key={value}
              aria-pressed={view === value}
              onClick={() => {
                setView(value);
                if (value !== 'undated')
                  setAnchor(parseIsoDate(selected) ?? anchor);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <Button
          onClick={() => {
            setEditingEvent(null);
            setEventDialogOpen(true);
          }}
        >
          <CalendarPlus aria-hidden="true" className="size-4" />
          افزودن رویداد
        </Button>
      </header>
      <div className={ui.filters}>
        <div className={ui.search}>
          <Search aria-hidden="true" className="size-4" />
          <Input
            type="search"
            aria-label="جست‌وجوی برنامه‌ها"
            placeholder="جست‌وجوی رویداد یا درخواست…"
            className="ps-10"
            value={filter.query}
            onChange={(event) =>
              setFilter({ ...filter, query: event.target.value })
            }
          />
        </div>
        <div className={ui.status}>
          <WorkbenchSelect
            label="وضعیت برنامه‌ها"
            value={filter.status}
            options={statuses.map(([value, label]) => ({ value, label }))}
            onValueChange={(status) =>
              setFilter({
                ...filter,
                status: status as CalendarFilter['status'],
              })
            }
          />
        </div>
        <span role="status">
          {visible.length.toLocaleString('fa-IR')} مورد در بازهٔ نمایش
        </span>
        <span className={ui.zone}>
          <Clock3 className="size-4" aria-hidden="true" />
          به وقت تهران
        </span>
      </div>
      {error && (
        <Alert tone="error" title="تقویم دریافت نشد" description={error} />
      )}
      {loading && <Skeleton className="h-1" />}
      {view === 'month' || view === 'week' ? (
        <div className={ui.body}>
          <div className={ui.sheet} dir="rtl">
            <div className={ui.days}>
              {weekdays.map((day) => (
                <div key={day}>
                  <span>{day}</span>
                  <abbr title={day}>{day.slice(0, 1)}</abbr>
                </div>
              ))}
            </div>
            <div className={ui.grid} data-view={view}>
              {days.map((date) => {
                const iso = toIsoDate(date);
                const parts = calendarParts(date, 'persian');
                const isToday = iso === toIsoDate(today);
                const items = byDay.get(iso) ?? [];
                return (
                  <button
                    key={iso}
                    type="button"
                    aria-label={`${dateLabel(iso)}${isToday ? '، امروز' : ''}، ${items.length.toLocaleString('fa-IR')} برنامه`}
                    aria-pressed={selected === iso}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setSelected(iso);
                      placeMenu(event.clientX, event.clientY);
                    }}
                    onKeyDown={(event) => {
                      if (
                        event.key === 'ContextMenu' ||
                        (event.shiftKey && event.key === 'F10')
                      ) {
                        event.preventDefault();
                        setSelected(iso);
                        const r = event.currentTarget.getBoundingClientRect();
                        placeMenu(r.left, r.top);
                      }
                    }}
                    onClick={() => {
                      setSelected(iso);
                      setMenu(null);
                    }}

                    className={ui.cell}
                    data-outside={
                      view === 'month' && parts.month !== selectedMonth.month
                    }
                    aria-current={isToday ? 'date' : undefined}
                  >
                    <span className={ui.number}>
                      {parts.day.toLocaleString('fa-IR')}
                    </span>
                    {items.slice(0, view === 'week' ? 4 : 2).map((item) => (
                      <span
                        key={item.id}
                        className={ui.pill}
                        data-status={item.status}
                        title={item.title}
                      >
                        {item.title}
                      </span>
                    ))}
                    {items.length > (view === 'week' ? 4 : 2) && (
                      <span className={ui.more}>
                        +
                        {(
                          items.length - (view === 'week' ? 4 : 2)
                        ).toLocaleString('fa-IR')}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          <aside className={ui.dayPanel}>
            <div className={ui.dayHead}>
              <span className={ui.dateIcon}>
                {calendarParts(selectedDate, 'persian').day.toLocaleString(
                  'fa-IR',
                )}
              </span>
              <div>
                <div className="text-xs text-muted-foreground">برنامه روز</div>
                <h3 aria-live="polite">{longDate.format(selectedDate)}</h3>
              </div>
            </div>
            {selectedEntries.length ? (
              renderEntries(selectedEntries)
            ) : (
              <div className={ui.empty}>
                <CalendarCheck2 aria-hidden="true" className="size-8" />
                <p>
                  {filter.query || filter.status !== 'all'
                    ? 'با این فیلتر برنامه‌ای برای این روز پیدا نشد.'
                    : 'برای این روز برنامه‌ای ندارید.'}
                </p>
              </div>
            )}
            <div className={ui.shortcuts}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditingEvent(null);
                  setEventDialogOpen(true);
                }}
              >
                <Plus className="size-4" />
                رویداد جدید
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRequestOpen(true)}
              >
                <FileText className="size-4" />
                درخواست جدید
              </Button>
            </div>
            {upcoming.length > 0 && (
              <div className={ui.next}>
                <h4>برنامه‌های بعدی</h4>
                {upcoming.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    onClick={() => setSelected(tehranDay(item.dueAt!)!)}
                  >
                    <span className="truncate">{item.title}</span>
                    <time dateTime={item.dueAt!}>
                      {dateLabel(tehranDay(item.dueAt!)!)}
                    </time>
                  </button>
                ))}
              </div>
            )}
          </aside>
        </div>
      ) : (
        <div className={ui.agenda}>{renderEntries(visible)}</div>
      )}
      <footer className={ui.footer}>
        تقویم بر اساس موعد اقدام است. مهلت پاسخ و حل درخواست جداست.
      </footer>
      {menu && (
        <div
          className="fixed inset-0 z-50"
          onClick={() => setMenu(null)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setMenu(null);
          }}
        >
          <div
            role="menu"
            aria-label="افزودن برنامه"
            style={{ left: menu.x, top: menu.y }}
            className="absolute grid w-48 gap-1 rounded-2xl border border-border bg-surface p-2 shadow-xl"
            dir="rtl"
          >
            <Button
              role="menuitem"
              variant="ghost"
              autoFocus
              onClick={() => {
                setMenu(null);
                setEditingEvent(null);
                setEventDialogOpen(true);
              }}
            >
              رویداد جدید
            </Button>
            <Button
              role="menuitem"
              variant="ghost"
              onClick={() => {
                setMenu(null);
                setRequestOpen(true);
              }}
            >
              درخواست جدید
            </Button>
          </div>
        </div>
      )}
      <NewRequestDialog
        open={requestOpen}
        initialDate={selected}
        {...(requestBranchId ? { branchId: requestBranchId } : {})}
        onOpenChange={setRequestOpen}
        addToCalendar={(request) =>
          createEvent(
            {
              title: `درخواست: ${request.title}`.slice(0, 120),
              date: selected,
              description: '',
              linkUrl: new URL(
                `/workbench?tab=requests&ticket=${encodeURIComponent(request.id)}`,
                window.location.origin,
              ).href,
              attachment: null,
              status: 'planned',
            },
            'request',
          ).catch((reason: unknown) => {
            setError('درخواست ثبت شد، اما افزودن آن به تقویم انجام نشد.');
            throw reason;
          })
        }
      />
      <CalendarEventDialog
        key={`${editingEvent?.id ?? 'new'}-${selected}-${eventDialogOpen ? 'open' : 'closed'}`}
        open={eventDialogOpen}
        initialDate={selected}
        editingEvent={editingEvent}
        onOpenChange={(next) => {
          setEventDialogOpen(next);
          if (!next) setEditingEvent(null);
        }}
        onSave={editingEvent ? updateEvent : createEvent}
      />
    </section>
  );
}
