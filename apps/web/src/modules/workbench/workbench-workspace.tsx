'use client';
import type { NotificationItemV1 } from '@nora/contracts';
import {
  MessageSquareText,
  ChevronDown,
  ChartNoAxesCombined,
  PackageOpen,
  ArrowUpLeft,
  Bell,
  CalendarDays,
  CheckCheck,
  ClipboardList,
  LayoutDashboard,
  MessageSquare,
  RefreshCw,
  UserRound,
  Plus,
  SquarePen,
} from 'lucide-react';
import Link from '@/components/access-link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EmptyState,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { useDisplayLanguage } from '@/i18n/locale-context';
import { useLegalEntityContext } from '@/modules/legal-entities/components/legal-entity-context';
import { legalEntitySelectionLabel } from '@/modules/legal-entities/model/context';
import { NOTIFICATIONS_CHANGED_EVENT } from '@/modules/notifications/api/client';
import { ProfileUnauthorizedError } from '@/modules/profile/api/client';
import { profileInitials } from '@/modules/profile/model/profile';
import { loadWorkbenchHome, markWorkbenchNotificationRead } from './api';
import {
  normalizeWorkbenchTab,
  safeWorkbenchHref,
  workbenchDate,
  workbenchTabs,
  type WorkbenchHome,
} from './model';
import { WorkbenchCalendar } from './workbench-calendar';
import { WorkbenchPerformance } from './workbench-performance';
import { WorkbenchDailyPackages } from './workbench-daily-packages';
import { MessageComposer } from './message-composer';
import { AccountPanel } from './workbench-account';
import { PasswordChange } from './password-change';
import { WorkbenchOwnRequests } from './workbench-own-requests';
import { WorkbenchProcurementFollowUps } from './workbench-procurement-follow-ups';
import { NewRequestDialog } from './new-request-dialog';
import { WorkbenchFeedbackDetail } from './workbench-feedback-detail';
import {
  PROFILE_PHOTO_CHANGED_EVENT,
  workbenchPersonalApi,
} from './workbench-personal-api';
import { WorkbenchToday } from './workbench-today';
import {
  HR_WORKBENCH_CHANGED,
  readWorkbenchHrNotification,
} from './connections';
import { hrBellNotifications } from '@/modules/hr/hr-bell-notifications';
import { WorkbenchFeedback } from './workbench-feedback';
import ui from './workbench.module.css';

const tabIcons = {
  today: LayoutDashboard,
  requests: ClipboardList,
  messages: MessageSquare,
  calendar: CalendarDays,
  performance: ChartNoAxesCombined,
  'daily-packages': PackageOpen,
  account: UserRound,
};

export function WorkbenchWorkspace() {
  const params = useSearchParams();
  const router = useRouter();
  const tab = normalizeWorkbenchTab(params.get('tab'));
  const feedbackId = params.get('feedback');
  const company = useLegalEntityContext();
  const [home, setHome] = useState<WorkbenchHome | null>(null);
  const [profilePhotoUrl, setProfilePhotoUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [requestsVersion, setRequestsVersion] = useState(0);
  const [unauthorized, setUnauthorized] = useState(false);
  const [pendingRead, setPendingRead] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const english = useDisplayLanguage() === 'en';
  const [calendarDate, setCalendarDate] = useState<Date>();
  const [requestOpen, setRequestOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [messageLaunch, setMessageLaunch] = useState(0);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const generation = useRef(0);
  const invalidate = useCallback(() => {
    generation.current++;
  }, []);
  const load = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    setError('');
    setUnauthorized(false);
    try {
      const result = await loadWorkbenchHome();
      if (request === generation.current) setHome(result);
    } catch (reason) {
      if (request === generation.current) {
        setHome(null);
        setUnauthorized(reason instanceof ProfileUnauthorizedError);
        setError(
          reason instanceof Error ? reason.message : 'دریافت میزکار انجام نشد.',
        );
      }
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => {
      clearTimeout(timer);
      invalidate();
    };
  }, [load, invalidate]);
  useEffect(() => {
    if (!home?.user.id) return;
    let active = true;
    let objectUrl = '';
    const loadPhoto = () => {
      void workbenchPersonalApi
        .profilePhoto()
        .then((blob) => {
          if (!active) return;
          const nextUrl = URL.createObjectURL(blob);
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          objectUrl = nextUrl;
          setProfilePhotoUrl(nextUrl);
        })
        .catch(() => {
          if (!active) return;
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          objectUrl = '';
          setProfilePhotoUrl('');
        });
    };
    loadPhoto();
    window.addEventListener(PROFILE_PHOTO_CHANGED_EVENT, loadPhoto);
    return () => {
      active = false;
      window.removeEventListener(PROFILE_PHOTO_CHANGED_EVENT, loadPhoto);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [home?.user.id]);
  useEffect(() => {
    const refresh = () => {
      if (!passwordOpen && !requestOpen && tab === 'today') void load();
    };
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, refresh);
    window.addEventListener(HR_WORKBENCH_CHANGED, refresh);
    const refreshTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 45000);
    return () => {
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, refresh);
      window.removeEventListener(HR_WORKBENCH_CHANGED, refresh);
      window.clearInterval(refreshTimer);
    };
  }, [load, passwordOpen, requestOpen, tab]);
  function selectTab(value: string) {
    const query = new URLSearchParams(params.toString());
    const next = normalizeWorkbenchTab(value);
    if (next === 'today' && tab !== 'today') void load();
    if (next !== 'calendar') setCalendarDate(undefined);
    if (next !== 'messages') setMessageLaunch(0);
    query.delete('conversation');
    query.delete('request');
    query.delete('ticket');
    query.set('tab', next);
    router.replace(`/workbench?${query.toString()}`, { scroll: false });
  }
  async function markRead(id: string) {
    if (pendingRead) return;
    setPendingRead(id);
    setActionError('');
    try {
      if (id.startsWith('hr:'))
        await readWorkbenchHrNotification(id.slice(3));
      else await markWorkbenchNotificationRead(id);
      await load();
    } catch (reason) {
      setActionError(
        reason instanceof Error ? reason.message : 'وضعیت اعلان ثبت نشد.',
      );
    } finally {
      setPendingRead(null);
    }
  }
  return (
    <div className={ui.workspace} data-workbench-native>
      <header className={ui.header}>
        <div className={ui.identity}>
          <span className={ui.avatar} aria-hidden="true">
            {profilePhotoUrl ? (
              // Authenticated object URLs are scoped to this session.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                alt=""
                className="size-full object-cover"
                src={profilePhotoUrl}
              />
            ) : home ? (
              profileInitials(home.user.displayName)
            ) : (
              <LayoutDashboard />
            )}
          </span>
          <div className="min-w-0">
            <h1>
              {home ? home.user.displayName : 'در حال دریافت اطلاعات…'}
            </h1>
            {home && (
              <div className={ui.person}>
                <span>
                  {company.loading
                    ? 'در حال دریافت شرکت فعال…'
                    : company.error
                      ? 'شرکت فعال دریافت نشد'
                      : company.context
                        ? legalEntitySelectionLabel(
                            company.context.selection,
                            company.entities,
                          )
                        : 'شرکتی انتخاب نشده است'}
                </span>
              </div>
            )}
          </div>
        </div>
        <div data-workbench-actions className={ui.actions}>
          <Button
            disabled={!home || loading}
            onClick={() => setRequestOpen(true)}
          >
            <Plus className="size-4" aria-hidden="true" />
            درخواست جدید
          </Button>
          <Button
            variant="outline"
            disabled={!home || loading}
            onClick={() => {
              selectTab('messages');
              setMessageLaunch((current) => current + 1);
            }}
          >
            <SquarePen className="size-4" aria-hidden="true" />
            پیام جدید
          </Button>
          <Button
            variant="outline"
            disabled={loading}
            aria-label="به‌روزرسانی میزکار"
            title="به‌روزرسانی میزکار"
            onClick={() => void load()}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </header>
      {loading && !home ? (
        <div
          aria-label="در حال دریافت میزکار"
          role="status"
          className="space-y-4"
        >
          <Skeleton className="h-14" />
          <Skeleton className="h-24" />
          <Skeleton className="h-64" />
        </div>
      ) : error ? (
        <Alert
          tone="error"
          title={
            unauthorized ? 'برای مشاهده میزکار وارد شوید' : 'میزکار دریافت نشد'
          }
          description={error}
        >
          {unauthorized && (
            <Button asChild className="mt-3">
              <Link href="/login?next=%2Fworkbench">ورود به سامانه</Link>
            </Button>
          )}
        </Alert>
      ) : (
        home && (
          <Tabs
            dir={english ? 'ltr' : 'rtl'}
            value={tab}
            onValueChange={selectTab}
            className={ui.body}
          >
            <TabsList aria-label="بخش‌های میزکار" className={ui.tabs}>
              {workbenchTabs.map(([id, label]) => {
                const Icon = tabIcons[id];
                return (
                  <TabsTrigger key={id} value={id} className={ui.tab}>
                    <Icon aria-hidden="true" />
                    <span>{label}</span>
                  </TabsTrigger>
                );
              })}
            </TabsList>
            <TabsContent value="today">
              <WorkbenchToday
                home={home}
                onSelect={selectTab}
                onOpenNotifications={() => setNotificationsOpen(true)}
                onOpenCalendar={(day) => {
                  setCalendarDate(day);
                  selectTab('calendar');
                }}
                onNewRequest={() => setRequestOpen(true)}
              />
            </TabsContent>
            <TabsContent value="requests" className={ui.requestsLayout}>
              <WorkbenchOwnRequests
                key={`${home.user.id}-${requestsVersion}`}
                onNewRequest={() => setRequestOpen(true)}
              />
              <section
                className={ui.requestsHelp}
                aria-label="ارتباط با منابع انسانی"
              >
                <h2 className="flex items-center gap-2">
                  <MessageSquareText className="size-5 text-primary" />
                  ارتباط با منابع انسانی
                </h2>
                <p>
                  پیشنهادها و موضوعات محیط کار را مستقیم برای منابع انسانی ارسال
                  کنید.
                </p>
                <details className={ui.feedback} id="workbench-feedback">
                  <summary>
                    ارسال پیشنهاد به منابع انسانی
                    <ChevronDown aria-hidden="true" />
                  </summary>
                  <WorkbenchFeedback branchId={home.user.branches[0]?.id} />
                </details>
              </section>
              <WorkbenchProcurementFollowUps />
            </TabsContent>
            <TabsContent value="messages">
              <MessageComposer
                key={`${home.user.id}-${messageLaunch}`}
                currentUserId={home.user.id}
                initialConversationId={params.get('conversation')}
                initialSidebarMode={
                  messageLaunch ? 'contacts' : 'conversations'
                }
              />
            </TabsContent>
            <TabsContent value="daily-packages">
              <WorkbenchDailyPackages key={home.user.id} />
            </TabsContent>
            <TabsContent value="calendar">
              <WorkbenchCalendar
                {...(calendarDate ? { initialDate: calendarDate } : {})}
                {...((home.user.primaryBranchId ??
                (home.user.branches.length === 1
                  ? home.user.branches[0]?.id
                  : undefined))
                  ? {
                      branchId:
                        home.user.primaryBranchId ?? home.user.branches[0]!.id,
                    }
                  : {})}
              />
            </TabsContent>
            <TabsContent value="performance">
              <WorkbenchPerformance />
            </TabsContent>
            <TabsContent value="account">
              <AccountPanel
                user={home.user}
                onSaved={(displayName) =>
                  setHome((prev) =>
                    prev
                      ? { ...prev, user: { ...prev.user, displayName } }
                      : prev,
                  )
                }
                photo={profilePhotoUrl}
                password={
                  <PasswordChange
                    open={passwordOpen}
                    onOpenChange={setPasswordOpen}
                    userId={home.user.id}
                    username={home.user.username}
                  />
                }
              />
            </TabsContent>
          </Tabs>
        )
      )}
      {home && (
        <Dialog open={notificationsOpen} onOpenChange={setNotificationsOpen}>
          <DialogContent
            dir="rtl"
            className="max-w-2xl max-h-[85dvh] overflow-hidden flex flex-col gap-2"
          >
            <DialogTitle>همه اعلان‌های دریافتی</DialogTitle>
            <DialogDescription>
              اعلان‌های سامانه و منابع انسانی
            </DialogDescription>
            {actionError && (
              <Alert
                tone="error"
                title="وضعیت اعلان ثبت نشد"
                description={actionError}
              />
            )}
            <NotificationFeed
              home={home}
              pendingRead={pendingRead}
              onRead={markRead}
            />
          </DialogContent>
        </Dialog>
      )}
      {feedbackId && /^[0-9a-f-]{36}$/i.test(feedbackId) && (
        <WorkbenchFeedbackDetail
          key={feedbackId}
          id={feedbackId}
          onClose={() => {
            const next = new URLSearchParams(params.toString());
            next.delete('feedback');
            const query = next.toString();
            router.replace(query ? `/workbench?${query}` : '/workbench');
          }}
        />
      )}
      {home && (
        <NewRequestDialog
          open={requestOpen}
          onOpenChange={setRequestOpen}
          {...((home.user.primaryBranchId ??
          (home.user.branches.length === 1
            ? home.user.branches[0]?.id
            : undefined))
            ? {
                branchId:
                  home.user.primaryBranchId ?? home.user.branches[0]!.id,
              }
            : {})}
          onCreated={() => {
            setRequestsVersion((current) => current + 1);
            selectTab('requests');
            void load();
          }}
        />
      )}
    </div>
  );
}

export function NotificationFeed({
  home,
  limit,
  pendingRead,
  onRead,
}: {
  home: Pick<WorkbenchHome, 'notifications' | 'hrNotifications'>;
  limit?: number;
  pendingRead: string | null;
  onRead: (id: string) => Promise<void>;
}) {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  if (
    home.notifications.status !== 'ready' &&
    home.hrNotifications?.status !== 'ready'
  )
    return (
      <Alert
        tone="error"
        title="اعلان‌ها دریافت نشدند"
        description={
          home.notifications.status === 'error'
            ? home.notifications.message
            : 'دسترسی به اعلان‌ها فعال نیست.'
        }
      />
    );
  const hrItems: NotificationItemV1[] =
    home.hrNotifications?.status === 'ready'
      ? hrBellNotifications(home.hrNotifications.data).map((n) => ({
          id: n.key,
          sourceModule: 'hr',
          eventType: 'hr.notification',
          title: n.title,
          message: 'منابع انسانی',
          entityType: 'hr',
          entityId: n.id,
          href: n.href,
          isRead: n.isRead,
          occurredAt: n.occurredAt,
          actor: null,
        }))
      : [];
  const items = [
    ...(home.notifications.status === 'ready'
      ? home.notifications.data.data
      : []),
    ...hrItems,
  ]

    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
    .slice(0, limit);
  const visible = items.filter(
    (i) =>
      (filter === 'all' ||
        (filter === 'hr' ? i.sourceModule === 'hr' : !i.isRead)) &&
      [i.title, i.message, i.actor?.displayName]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  if (!items.length && home.notifications.status === 'error')
    return (
      <Alert
        tone="error"
        title="بخشی از اعلان‌ها دریافت نشد"
        description={home.notifications.message}
      />
    );
  if (!items.length && home.hrNotifications?.status === 'error')
    return (
      <Alert
        tone="error"
        title="بخشی از اعلان‌ها دریافت نشد"
        description={home.hrNotifications.message}
      />
    );
  if (!items.length)
    return (
      <div className={ui.notificationEmpty}>
        <EmptyState
          icon={Bell}
          title="اعلانی برای شما نیست"
          description="اعلان‌های جدید سامانه اینجا نمایش داده می‌شوند."
        />
      </div>
    );
  return (
    <>
      <div className="flex flex-wrap gap-2 border-b pb-3 pt-2">
        {[
          ['all', 'همه'],
          ['unread', 'خوانده‌نشده'],
          ['hr', 'منابع انسانی'],
        ].map(([key = 'all', label]) => (
          <button
            type="button"
            key={key}
            className={ui.noticeFilter}
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
          >
            {label}{' '}
            {key === 'unread' &&
              items.filter((i) => !i.isRead).length.toLocaleString('fa-IR')}
          </button>
        ))}
        <input
          aria-label="جست‌وجوی اعلان‌ها"
          placeholder="جست‌وجوی اعلان‌ها"
          className="min-w-0 flex-auto rounded-xl border bg-background px-3 py-2 text-sm"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <ul className="min-h-0 overflow-y-auto space-y-2 py-2 pe-1">
        {home.notifications.status === 'error' && (
          <li>
            <Alert
              tone="error"
              title="بخشی از اعلان‌ها دریافت نشد"
              description={home.notifications.message}
            />
          </li>
        )}
        {home.hrNotifications?.status === 'error' && (
          <li>
            <Alert
              tone="error"
              title="بخشی از اعلان‌ها دریافت نشد"
              description={home.hrNotifications.message}
            />
          </li>
        )}
        {!visible.length && (
          <li className="p-8 text-center text-muted-foreground">
            اعلانی پیدا نشد
          </li>
        )}
        {visible.map((item) => (
          <NotificationRow
            key={item.id}
            item={item}
            pendingRead={pendingRead}
            onRead={onRead}
          />
        ))}
      </ul>
    </>
  );
}
function NotificationRow({
  item,
  pendingRead,
  onRead,
}: {
  item: NotificationItemV1;
  pendingRead: string | null;
  onRead: (id: string) => Promise<void>;
}) {
  const href = safeWorkbenchHref(item.href);
  return (
    <li className={ui.notice} data-unread={!item.isRead}>
      <div className="flex items-start gap-3">
        <span
          className={`mt-2 size-2 shrink-0 rounded-full ${item.isRead ? 'bg-muted' : 'bg-primary'}`}
          aria-label={item.isRead ? 'خوانده‌شده' : 'خوانده‌نشده'}
        />
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
            <span>
              {item.sourceModule === 'hr'
                ? 'منابع انسانی'
                : item.actor?.displayName || 'سامانه'}
            </span>
            <time dateTime={item.occurredAt}>
              {workbenchDate(item.occurredAt)}
            </time>
          </div>
          <h3 className="font-bold text-sm leading-7 break-words">
            {item.title}
          </h3>
          {item.message &&
            item.message !== item.title &&
            item.message !== 'منابع انسانی' && (
              <p className="my-1 text-sm leading-6 text-muted-foreground break-words">
                {item.message}
              </p>
            )}
          <div className="mt-3 flex flex-wrap gap-2">
            {href && (
              <Button asChild size="sm" variant="outline">
                <Link href={href}>
                  مشاهده پرونده
                  <ArrowUpLeft className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            )}
            {!item.isRead && (
              <Button
                size="sm"
                variant="ghost"
                disabled={Boolean(pendingRead)}
                onClick={() => void onRead(item.id)}
              >
                <CheckCheck className="size-4" aria-hidden="true" />
                {pendingRead === item.id ? 'در حال ثبت…' : 'خواندم'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}
