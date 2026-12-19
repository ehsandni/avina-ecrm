'use client';
import type { WorkbenchRequestItemV1 } from '@nora/contracts';
import {
  Bell,
  CalendarDays,
  ChevronLeft,
  ChevronDown,
  ClipboardList,
  FileText,
  FolderOpen,
  Inbox,
  MessageSquare,
  MessageSquareText,
  Plus,
  Clock3,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Button, Skeleton } from '@/components/ui';
import Link from '@/components/access-link';
import { useDisplayLanguage } from '@/i18n/locale-context';
import {
  calendarMonthLabel,
  toIsoDate,
} from '@/components/ui/date-picker.utils';
import { customerAffairsApi } from '@/modules/customer-affairs/api/customer-affairs-client';
import { calendarDays, calendarToday, tehranDay } from './calendar-model';
import { workbenchRequestStatusLabel } from './workbench-request-status';
import { WorkbenchFeedback } from './workbench-feedback';
import { WorkbenchHrNotifications } from './workbench-hr-notifications';
import { type WorkbenchHome, type WorkbenchTab } from './model';
import ui from './workbench.module.css';

type TodayProps = {
  home: WorkbenchHome;
  onSelect: (id: WorkbenchTab) => void;
  onOpenNotifications: () => void;
  onNewRequest: () => void;
  onOpenCalendar: (date: Date) => void;
  children: ReactNode;
};

function OverviewItem({
  icon: Icon,
  label,
  count,
  onClick,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  count: number | null;
  onClick: () => void;
  tone: string;
}) {
  const locale = useDisplayLanguage();
  return (
    <button type="button" onClick={onClick} data-tone={tone}>
      <span className={ui.symbol}>
        <Icon aria-hidden="true" />
      </span>
      <span>{label}</span>
      <strong>{count === null ? '—' : count.toLocaleString(locale)}</strong>
      <ChevronLeft aria-hidden="true" className={ui.arrow} />
    </button>
  );
}

function InboxPreview({
  revision,
  onNewRequest,
  onSelect,
}: {
  revision: WorkbenchHome;
  onNewRequest: () => void;
  onSelect: () => void;
}) {
  const [rows, setRows] = useState<WorkbenchRequestItemV1[]>();
  const [error, setError] = useState(false);
  const [incoming, setIncoming] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    void customerAffairsApi
      .workbenchRequests(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setRows(result.data);
          setError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [revision]);
  const list = rows
    ?.filter(
      (row) =>
        row.direction === 'self' ||
        row.direction === (incoming ? 'incoming' : 'outgoing'),
    )
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 4);
  return (
    <section className={ui.panel} aria-labelledby="wb-inbox">
      <div className={ui.panelHead}>
        <h2 id="wb-inbox">
          <ClipboardList aria-hidden="true" />
          کارتابل درخواست‌ها
        </h2>
        <button type="button" onClick={onSelect}>
          همه درخواست‌ها
          <ChevronLeft aria-hidden="true" className={ui.arrow} />
        </button>
      </div>
      <div className={ui.switcher} role="group" aria-label="فیلتر درخواست‌ها">
        <button
          type="button"
          aria-pressed={incoming}
          onClick={() => setIncoming(true)}
        >
          دریافتی
        </button>
        <button
          type="button"
          aria-pressed={!incoming}
          onClick={() => setIncoming(false)}
        >
          ارسالی
        </button>
      </div>
      {error ? (
        <Alert tone="error" title="درخواست‌های من دریافت نشدند" />
      ) : !list ? (
        <Skeleton className="h-28" />
      ) : list.length ? (
        <ul className={ui.rows}>
          {list.map((row) => (
            <li key={row.id}>
              <Link
                href={`/workbench?tab=requests&request=${encodeURIComponent(row.id)}`}
              >
                <span className={ui.rowText}>
                  <strong>{row.subject}</strong>
                  <small>
                    {incoming
                      ? row.senderName
                      : row.recipientName ||
                        row.destinationUnit ||
                        'برای خودم'}{' '}
                    · <bdi>{row.trackingNumber}</bdi>
                  </small>
                </span>
                <span className={ui.status}>
                  {workbenchRequestStatusLabel(row.status)}
                </span>
                <ChevronLeft className={ui.arrow} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className={ui.empty} role="status">
          <Inbox aria-hidden="true" />
          <strong>
            {incoming ? 'درخواست دریافتی ندارید' : 'هنوز درخواستی نفرستاده‌اید'}
          </strong>
          <p>
            {incoming
              ? 'درخواست‌های همکاران برای بررسی اینجا نمایش داده می‌شوند.'
              : 'برای مرخصی، مأموریت یا پیگیری یک موضوع، درخواست ثبت کنید.'}
          </p>
          <Button variant="outline" size="sm" onClick={onNewRequest}>
            <Plus aria-hidden="true" className="size-4" />
            درخواست جدید
          </Button>
        </div>
      )}
    </section>
  );
}

function Agenda({
  calendar,
  onOpen,
}: {
  calendar: WorkbenchHome['calendar'];
  onOpen: (day: Date) => void;
}) {
  const [today] = useState(calendarToday);
  const [selected, setSelected] = useState(today);
  const english = useDisplayLanguage() === 'en';
  const dateFormat = new Intl.DateTimeFormat(
    english ? 'en-GB-u-ca-persian' : 'fa-IR',
    { weekday: 'long', day: 'numeric', month: 'long' },
  );
  const numeral = new Intl.DateTimeFormat(
    english ? 'en-GB-u-ca-persian' : 'fa-IR',
    { day: 'numeric' },
  );
  const events =
    calendar.status === 'ready'
      ? [
          ...calendar.data.data.filter(
            (e) => e.status !== 'COMPLETED' && e.status !== 'CANCELLED',
          ),
          ...calendar.data.sources.customerAffairs.filter(
            (e) => e.status !== 'DONE',
          ),
        ].map((e) => ({ ...e, day: tehranDay(e.dueAt) }))
      : [];
  const selectedEvents = events
    .filter((e) => e.day === toIsoDate(selected))
    .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
  const isToday = toIsoDate(selected) === toIsoDate(today);
  return (
    <section className={ui.panel} aria-labelledby="wb-agenda">
      <div className={ui.panelHead}>
        <h2 id="wb-agenda">
          <CalendarDays aria-hidden="true" />
          {calendarMonthLabel(selected, 'persian')}
        </h2>
        <button type="button" onClick={() => onOpen(selected)}>
          تقویم من
          <ChevronLeft className={ui.arrow} aria-hidden="true" />
        </button>
      </div>
      <div className={ui.week} dir="ltr">
        {calendarDays(today, 'week').map((day, i) => {
          const iso = toIsoDate(day);
          return (
            <button
              key={iso}
              type="button"
              aria-label={dateFormat.format(day)}
              aria-pressed={iso === toIsoDate(selected)}
              aria-current={iso === toIsoDate(today) ? 'date' : undefined}
              data-events={events.some((e) => e.day === iso)}
              onClick={() => setSelected(day)}
            >
              <span>
                {
                  (english
                    ? ['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr']
                    : ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'])[i]
                }
              </span>
              <strong>{numeral.format(day)}</strong>
            </button>
          );
        })}
      </div>
      <div aria-live="polite">
        <h3 className={ui.dayTitle}>
          {isToday ? 'برنامه امروز' : dateFormat.format(selected)}
        </h3>
        {calendar.status !== 'ready' ? (
          <p>
            {calendar.status === 'error'
              ? calendar.message
              : 'دسترسی به تقویم ندارید'}
          </p>
        ) : selectedEvents.length ? (
          <ul className={ui.agenda}>
            {selectedEvents.slice(0, 3).map((e) => (
              <li key={e.id}>
                <Clock3 aria-hidden="true" />
                <button type="button" onClick={() => onOpen(selected)}>
                  {e.title}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={ui.dayEmpty}>
            برای این روز برنامه‌ای در انتظار انجام نیست.
          </p>
        )}
      </div>
    </section>
  );
}

export function WorkbenchToday({
  home,
  onSelect,
  onOpenNotifications,
  onNewRequest,
  onOpenCalendar,
  children,
}: TodayProps) {
  const { documents, conversations, notifications } = home;
  return (
    <div className={ui.today}>
      <div className={ui.overview}>
        <OverviewItem
          icon={Bell}
          tone="amber"
          label="اعلان‌های خوانده‌نشده"
          count={
            notifications.status === 'ready'
              ? notifications.data.meta.unreadCount
              : null
          }
          onClick={onOpenNotifications}
        />
        <OverviewItem
          icon={MessageSquare}
          tone="blue"
          label="پیام‌های خوانده‌نشده"
          count={
            conversations.status === 'ready'
              ? conversations.data.data.reduce(
                  (sum, c) => sum + c.unreadCount,
                  0,
                )
              : null
          }
          onClick={() => onSelect('messages')}
        />
        <OverviewItem
          icon={FolderOpen}
          tone="teal"
          label="فایل‌های من"
          count={
            documents.status === 'ready' ? documents.data.meta.total : null
          }
          onClick={() => onSelect('files')}
        />
      </div>
      <div className={ui.columns}>
        <div className={ui.stack}>
          <InboxPreview
            revision={home}
            onSelect={() => onSelect('requests')}
            onNewRequest={onNewRequest}
          />
          <section className={ui.panel} aria-labelledby="wb-notifications">
            <div className={ui.panelHead}>
              <h2 id="wb-notifications">
                <Bell aria-hidden="true" />
                اعلان‌های من
              </h2>
              <button type="button" onClick={onOpenNotifications}>
                همه اعلان‌ها
                <ChevronLeft className={ui.arrow} aria-hidden="true" />
              </button>
            </div>
            {children}
          </section>
          <WorkbenchHrNotifications
            key={home.user.id}
            permissions={home.user.permissions}
          />
        </div>
        <div className={ui.stack}>
          <Agenda calendar={home.calendar} onOpen={onOpenCalendar} />
          <section className={ui.panel} aria-labelledby="wb-files">
            <div className={ui.panelHead}>
              <h2 id="wb-files">
                <FolderOpen aria-hidden="true" />
                آخرین فایل‌های من
              </h2>
              <button type="button" onClick={() => onSelect('files')}>
                همه فایل‌ها
                <ChevronLeft className={ui.arrow} aria-hidden="true" />
              </button>
            </div>
            {documents.status === 'ready' ? (
              documents.data.data.length ? (
                <ul className={ui.rows}>
                  {documents.data.data.slice(0, 4).map((file) => (
                    <li key={file.id}>
                      <Link
                        href={`/documents?document=${encodeURIComponent(file.id)}&returnTo=workbench-today`}
                      >
                        <FileText aria-hidden="true" />
                        <span className={ui.rowText}>
                          <strong dir="auto">{file.title}</strong>
                          <small>
                            <bdi>{file.archiveCode}</bdi>
                          </small>
                        </span>
                        <ChevronLeft className={ui.arrow} aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>هنوز سندی متعلق به شما ثبت نشده است.</p>
              )
            ) : (
              <p>
                {documents.status === 'error'
                  ? documents.message
                  : 'دسترسی اسناد برای شما فعال نیست.'}
              </p>
            )}
          </section>
          <details className={ui.feedback} id="workbench-feedback">
            <summary>
              <MessageSquareText aria-hidden="true" />
              ارسال پیشنهاد به منابع انسانی
              <ChevronDown aria-hidden="true" />
            </summary>
            <WorkbenchFeedback branchId={home.user.branches[0]?.id} />
          </details>
        </div>
      </div>
    </div>
  );
}
