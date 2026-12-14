'use client';
import { CallFormProvider } from '@/modules/call-center/call-form-host';
import { TelephonyAttention } from '@/modules/call-center/telephony-attention';
import { assistantDashboardHref } from '@/modules/assistant/dashboard-location';
import { FloatingAssistant } from '@/modules/assistant/floating-assistant';

import {
  AccessProvider,
  RouteAccessGuard,
  useRouteAccess,
} from '@/modules/iam/access-context';

import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  Command,
  House,
  Languages,
  Menu,
  Moon,
  Search,
  Sun,
} from 'lucide-react';
import Link from '@/i18n/link';
import Image from '@/i18n/image';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import {
  getNavigationBreadcrumbs,
  groupedNavigationItems,
  isNavigationItemActive,
  MARKETING_SECTION_CHANGE_EVENT,
  type navigationItems,
  salesSubsections,
} from '@/lib/navigation';
import { cn } from '@/lib/utils';
import { faMessages } from '@/messages/fa';
import {
  enMessages,
  englishNavigationGroups,
  englishNavigationTitle,
} from '@/messages/en';
import { useSystemPreferences } from '@/components/system-preferences-provider';
import {
  LegalEntityContextSelector,
  LegalEntityProvider,
  useLegalEntityContext,
} from '@/modules/legal-entities/components/legal-entity-context';
import { legalEntityBrand } from '@/modules/legal-entities/model/context';
import { NotificationCenter } from './notification-center';
import { useMobileViewport } from './use-mobile-viewport';
import { searchNavigation } from './navigation-search';
import { sidebarIcons } from './sidebar-icons';
import { UserMenu } from './user-menu';
import { HeaderToday } from './header-today';
import { HeaderRoleLabel } from './header-role-label';
import {
  FinanceFiscalProvider,
  useFinanceFiscalContext,
} from '@/modules/finance/finance-fiscal-context';
import { FinanceFiscalSelector } from '@/modules/finance/components/finance-fiscal-selector';
import { FinanceFiscalBoundary } from '@/modules/finance/components/finance-fiscal-boundary';
import {
  PageBreadcrumbProvider,
  usePageBreadcrumbOverride,
  type PageBreadcrumb,
} from './page-breadcrumbs';
import { useTheme } from '../theme-provider';
import { Button } from '../ui/button';
import { Input } from '../ui/form-controls';
import { HrConnectionsVisibilityProvider } from '@/modules/hr/hr-connections-visibility';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../ui/overlays';

function CompanyScopedContent({ children }: { children: ReactNode }) {
  const { context, loading, switching } = useLegalEntityContext();
  const fiscal = useFinanceFiscalContext();
  const pathname = usePathname();
  // Reset list selections and stale in-flight requests on company changes. Keep
  // the new-contract draft mounted so choosing its company never discards inputs.
  const scoped =
    pathname === '/sales' ||
    pathname === '/reservations' ||
    pathname === '/finance' ||
    pathname.startsWith('/finance/') ||
    pathname === '/system';
  if (scoped && (loading || switching || (fiscal?.active && fiscal.loading)))
    return (
      <div role="status" className="p-6">
        در حال دریافت اطلاعات شرکت…
      </div>
    );
  if (fiscal?.active && fiscal.error)
    return (
      <div role="alert" className="p-6">
        {fiscal.error}
        <button
          type="button"
          className="ms-3 underline"
          onClick={fiscal.reload}
        >
          تلاش دوباره
        </button>
      </div>
    );
  return (
    <div
      key={
        scoped
          ? `${context?.selection}:${fiscal?.active ? fiscal.key : ''}`
          : 'draft'
      }
    >
      <FinanceFiscalBoundary>{children}</FinanceFiscalBoundary>
    </div>
  );
}

function Brand({
  compact = false,
  mobile = false,
}: {
  compact?: boolean;
  mobile?: boolean;
}) {
  const { language } = useSystemPreferences();
  const { context } = useLegalEntityContext();
  const brand = legalEntityBrand(context?.selection);
  const englishLabel =
    context?.selection === 'JAHAN_BASTAN'
      ? 'Jahan Bastan CRM'
      : context?.selection === 'JAHAN_ACADEMIA'
        ? 'Jahan Academia CRM'
        : context?.selection === 'GHESATI_RO'
          ? 'Ghesati Ro CRM'
          : 'Niyayesh Seir Sahar CRM';
  const link = (
    <Link
      className={cn(
        'min-w-0 rounded-2xl bg-white p-1.5 shadow-lg shadow-blue-950/20 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300',
        compact ? 'grid size-11 place-items-center p-1' : 'block w-full',
      )}
      data-active-company-brand={context?.selection ?? 'LOADING'}
      href="/workbench"
    >
      <Image
        alt={brand.alt}
        className={cn('w-full object-contain', compact ? 'h-8' : 'h-[54px]')}
        height={brand.height}
        priority
        src={brand.src}
        width={brand.width}
      />
      {!compact ? (
        <span className="block truncate px-2 pb-1 text-center text-[10px] font-black text-[#25247f]">
          {language === 'en' ? englishLabel : brand.label}
        </span>
      ) : null}
    </Link>
  );
  return mobile ? <DrawerClose asChild>{link}</DrawerClose> : link;
}

function Navigation({
  compact = false,
  mobile = false,
}: {
  compact?: boolean;
  mobile?: boolean;
}) {
  const { language } = useSystemPreferences();
  const english = language === 'en';
  const pathname = usePathname();
  const canNavigate = useRouteAccess();
  const visibleGroups = groupedNavigationItems
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          canNavigate(item.href) ||
          (item.href === '/sales' &&
            salesSubsections.some((section) => canNavigate(section.href))) ||
          (item.href === '/dashboard' && canNavigate(assistantDashboardHref())),
      ),
    }))
    .filter((group) => group.items.length > 0);
  const groupId = useId();
  const navigationRef = useRef<HTMLElement>(null);
  const [closedGroups, setClosedGroups] = useState<string[]>(() =>
    groupedNavigationItems.map((group) => group.id),
  );
  const isGroupClosed = (id: string) => closedGroups.includes(id);
  function toggleGroup(id: string) {
    setClosedGroups((ids) =>
      ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id],
    );
  }
  useEffect(() => {
    if (closedGroups.length === groupedNavigationItems.length) return;
    function dismissOutside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        navigationRef.current &&
        !navigationRef.current.contains(event.target)
      ) {
        setClosedGroups(groupedNavigationItems.map((group) => group.id));
      }
    }
    document.addEventListener('pointerdown', dismissOutside, true);
    return () =>
      document.removeEventListener('pointerdown', dismissOutside, true);
  }, [closedGroups.length]);
  function renderItem({
    href,
    title,
    secondary = false,
  }: {
    href:
      | (typeof navigationItems)[number]['href']
      | (typeof salesSubsections)[number]['href'];
    title: string;
    secondary?: boolean;
  }) {
    const destination =
      href === '/dashboard' && !canNavigate(href)
        ? assistantDashboardHref()
        : href;
    if (!canNavigate(destination)) return null;
    const displayTitle = english ? englishNavigationTitle(href, title) : title;
    const active = secondary
      ? pathname === href || pathname.startsWith(`${href}/`)
      : isNavigationItemActive(
          href as (typeof navigationItems)[number]['href'],
          pathname,
        ) &&
        !(
          href === '/sales' &&
          salesSubsections.some((section) => pathname.startsWith(section.href))
        );
    const Icon = sidebarIcons[href];
    const link = (
      <Link
        aria-current={active ? 'page' : undefined}
        style={
          active ? { backgroundColor: '#185abd', color: '#ffffff' } : undefined
        }
        className={cn(
          'group flex min-w-0 items-center gap-2.5 overflow-hidden rounded-[10px] px-[11px] font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-cyan-300',
          compact ? 'h-full min-h-8' : 'min-h-10 py-2 text-xs leading-[1.8]',
          mobile
            ? active
              ? 'bg-[#185abd] text-white shadow-sm'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            : active
              ? 'bg-cyan-300/20 text-white ring-1 ring-inset ring-cyan-100/30 shadow-md shadow-blue-950/20'
              : 'text-blue-50/75 hover:bg-white/10 hover:text-white',
          compact && 'justify-center px-0',
        )}
        href={destination}
        title={!compact ? displayTitle : undefined}
      >
        <Icon
          strokeWidth={1.7}
          style={active ? { color: '#ffffff' } : undefined}
          aria-hidden="true"
          className={cn(
            'size-[17px] shrink-0',
            !mobile && (active ? 'text-cyan-100' : 'text-[#adcaed]'),
          )}
        />
        {!compact ? (
          <span className="min-w-0 whitespace-normal break-words">
            {displayTitle}
          </span>
        ) : (
          <span className="sr-only">{displayTitle}</span>
        )}
      </Link>
    );
    if (mobile)
      return (
        <DrawerClose asChild key={href}>
          {link}
        </DrawerClose>
      );
    if (!compact) return <div key={href}>{link}</div>;
    return (
      <Tooltip key={href}>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="left">{displayTitle}</TooltipContent>
      </Tooltip>
    );
  }
  function renderGroupEntries(group: (typeof groupedNavigationItems)[number]) {
    const entries = group.items
      .filter((item) => item.href !== '/customer-affairs/call-center')
      .flatMap((item) => [
        renderItem(item),
        ...(group.id === 'sales' && item.href === '/sales'
          ? salesSubsections
              .slice(0, -1)
              .map((section) => renderItem({ ...section, secondary: true }))
          : []),
      ]);
    if (group.id === 'sales') {
      const finalSection = salesSubsections.at(-1);
      if (finalSection)
        entries.push(renderItem({ ...finalSection, secondary: true }));
      const callCenter = group.items.find(
        (item) => item.href === '/customer-affairs/call-center',
      );
      if (callCenter) entries.push(renderItem(callCenter));
    }
    return entries;
  }
  return (
    <nav
      ref={navigationRef}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setClosedGroups(groupedNavigationItems.map((group) => group.id));
        }
      }}
      aria-label={english ? 'Main navigation' : 'منوی اصلی'}
      className={cn(
        'grid min-w-0 content-start overflow-x-hidden',
        compact
          ? 'h-full auto-rows-[minmax(32px,1fr)] gap-0.5'
          : 'gap-[7px] py-2',
      )}
    >
      {compact
        ? visibleGroups.flatMap(renderGroupEntries)
        : visibleGroups.map((group) => (
            <section
              key={group.id}
              aria-label={
                english
                  ? (englishNavigationGroups[group.id] ?? group.title)
                  : group.title
              }
              className="min-w-0"
            >
              <h2>
                <button
                  type="button"
                  aria-expanded={!isGroupClosed(group.id)}
                  aria-controls={groupId + group.id}
                  onClick={() => toggleGroup(group.id)}
                  className={cn(
                    'mb-1 flex w-full items-center gap-2 rounded-lg text-start outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 px-[9px] pb-[5px] pt-[9px] text-sm font-semibold leading-6',
                    mobile ? 'text-muted-foreground' : 'text-blue-200',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-2 shrink-0 rounded-full ring-1 ring-black/10',
                      group.dotClass,
                    )}
                  />
                  {english
                    ? (englishNavigationGroups[group.id] ?? group.title)
                    : group.title}
                  {isGroupClosed(group.id) ? (
                    <ChevronLeft
                      aria-hidden="true"
                      className="ms-auto size-3.5 shrink-0"
                    />
                  ) : (
                    <ChevronDown
                      aria-hidden="true"
                      className="ms-auto size-3.5 shrink-0"
                    />
                  )}
                </button>
              </h2>
              <div
                id={groupId + group.id}
                hidden={isGroupClosed(group.id)}
                className={
                  isGroupClosed(group.id) ? 'hidden' : 'grid gap-[3px]'
                }
              >
                {renderGroupEntries(group)}
              </div>
            </section>
          ))}
    </nav>
  );
}

function SearchDialog({ mobile = false }: { mobile?: boolean }) {
  const { language } = useSystemPreferences();
  const english = language === 'en';
  const messages = english ? enMessages : faMessages;
  const canSearchRoute = useRouteAccess();
  const [query, setQuery] = useState('');
  const results = useMemo(
    () => searchNavigation(query, english, canSearchRoute),
    [english, query, canSearchRoute],
  );

  useEffect(() => {
    if (mobile) return;
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        document
          .getElementById(
            window.matchMedia('(width < 64rem)').matches
              ? 'mobile-search-trigger'
              : 'global-search-trigger',
          )
          ?.click();
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [mobile]);

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          className={
            mobile
              ? 'erp-tool lg:hidden'
              : 'flex h-10 w-full items-center gap-2 rounded-xl border border-input bg-background px-3 text-sm text-muted-foreground outline-none hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring lg:max-w-64'
          }
          id={mobile ? 'mobile-search-trigger' : 'global-search-trigger'}
          type="button"
        >
          <Search aria-hidden="true" className={mobile ? 'size-5' : 'size-4'} />
          {mobile ? (
            english ? (
              'Search'
            ) : (
              'جست‌وجو'
            )
          ) : (
            <span className="truncate">{messages.common.search}</span>
          )}
        </button>
      </DialogTrigger>
      <DialogContent className="flex flex-col" data-erp-search>
        <DialogTitle>{messages.common.search}</DialogTitle>
        <DialogDescription>{messages.common.searchHint}</DialogDescription>
        <Input
          aria-label={messages.common.search}
          autoFocus
          className="mt-4"
          onChange={(event) => setQuery(event.target.value)}
          placeholder={messages.common.searchHint}
          value={query}
        />
        <div className="mt-3 min-h-0 max-h-72 space-y-1 overflow-y-auto">
          {!results.length && (
            <p role="status" className="p-3 text-sm text-muted-foreground">
              {english ? 'No results found' : 'موردی پیدا نشد.'}
            </p>
          )}
          {results.map(({ description, href, icon: Icon, title }) => (
            <DialogClose asChild key={href}>
              <Link
                className="flex items-center gap-3 rounded-xl p-3 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                href={href}
              >
                <span className="grid size-9 place-items-center rounded-xl bg-secondary text-secondary-foreground">
                  <Icon aria-hidden="true" className="size-4" />
                </span>
                <span>
                  <strong className="block text-sm">{title}</strong>
                  <span className="text-xs text-muted-foreground">
                    {description}
                  </span>
                </span>
              </Link>
            </DialogClose>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AppearanceActions() {
  const { language, setLanguage } = useSystemPreferences();
  const router = useRouter();
  const chooseLanguage = (next: 'fa' | 'en') => {
    setLanguage(next);
    router.refresh?.();
  };
  const messages = language === 'en' ? enMessages : faMessages;
  const { theme, toggleTheme } = useTheme();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={messages.shell.language}
            size="icon"
            variant="ghost"
          >
            <Languages aria-hidden="true" className="size-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => chooseLanguage('fa')}>
            {language === 'fa' ? (
              <Check aria-hidden="true" className="size-4 text-primary" />
            ) : (
              <span aria-hidden="true" className="size-4" />
            )}
            {messages.shell.persian}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => chooseLanguage('en')}>
            {language === 'en' ? (
              <Check aria-hidden="true" className="size-4 text-primary" />
            ) : null}
            {enMessages.shell.english}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        aria-label={
          theme === 'light'
            ? messages.shell.darkTheme
            : messages.shell.lightTheme
        }
        onClick={toggleTheme}
        size="icon"
        variant="ghost"
      >
        {theme === 'light' ? (
          <Moon aria-hidden="true" className="size-5" />
        ) : (
          <Sun aria-hidden="true" className="size-5" />
        )}
      </Button>
    </>
  );
}

function HeaderActions() {
  return (
    <div className="flex min-w-0 shrink-0 items-center gap-1">
      <div className="hidden items-center gap-1 lg:flex">
        <AppearanceActions />
      </div>
      <NotificationCenter />
      <UserMenu />
    </div>
  );
}

function Breadcrumb() {
  const { language } = useSystemPreferences();
  const english = language === 'en';
  const messages = english ? enMessages : faMessages;
  const pathname = usePathname();
  const pageBreadcrumbs = usePageBreadcrumbOverride(pathname);
  const searchParams = useSearchParams();
  const sectionFromRouter =
    pathname === '/marketing' ? searchParams.get('section') : null;
  const [marketingSectionKey, setMarketingSectionKey] =
    useState(sectionFromRouter);
  useEffect(() => {
    const syncFromLocation = () => {
      setMarketingSectionKey(
        window.location.pathname === '/marketing'
          ? new URL(window.location.href).searchParams.get('section')
          : null,
      );
    };
    const syncFromWorkspace = (event: Event) => {
      setMarketingSectionKey((event as CustomEvent<string | null>).detail);
    };
    syncFromLocation();
    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener(MARKETING_SECTION_CHANGE_EVENT, syncFromWorkspace);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener(
        MARKETING_SECTION_CHANGE_EVENT,
        syncFromWorkspace,
      );
    };
  }, [pathname, sectionFromRouter]);
  const breadcrumbs: readonly PageBreadcrumb[] =
    pageBreadcrumbs ??
    getNavigationBreadcrumbs(
      pathname,
      pathname === '/marketing' ? marketingSectionKey : null,
      pathname === '/hr'
        ? {
            sectionKey: searchParams.get('section'),
            workspaceKey: searchParams.get('workspace'),
          }
        : null,
    ).map((item) => ({ ...item, key: item.href }));
  return (
    <nav
      aria-label={english ? 'Breadcrumb' : 'مسیر صفحه'}
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"
    >
      <Link className="hover:text-foreground" href="/workbench">
        {messages.shell.workspace}
      </Link>
      {breadcrumbs.length ? (
        breadcrumbs.map((item, index) => {
          const current = index === breadcrumbs.length - 1;
          return (
            <span className="contents" key={item.key}>
              <span aria-hidden="true">/</span>
              {current ? (
                <span
                  aria-current="page"
                  className="font-semibold text-foreground"
                >
                  {english && item.href
                    ? englishNavigationTitle(item.href, item.title)
                    : item.title}
                </span>
              ) : item.onSelect ? (
                <button
                  type="button"
                  className="rounded-sm text-start hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  onClick={item.onSelect}
                >
                  {english && item.href
                    ? englishNavigationTitle(item.href, item.title)
                    : item.title}
                </button>
              ) : item.href ? (
                <Link className="hover:text-foreground" href={item.href}>
                  {english
                    ? englishNavigationTitle(item.href, item.title)
                    : item.title}
                </Link>
              ) : (
                <span>{item.title}</span>
              )}
            </span>
          );
        })
      ) : (
        <>
          <span aria-hidden="true">/</span>
          <span aria-current="page" className="font-semibold text-foreground">
            {messages.common.unavailable}
          </span>
        </>
      )}
    </nav>
  );
}

function AppShellContent({ children }: { children: ReactNode }) {
  const { language } = useSystemPreferences();
  const english = language === 'en';
  const messages = english ? enMessages : faMessages;
  const [collapsed, setCollapsed] = useState(false);
  useMobileViewport();
  return (
    <div className="flex min-h-screen bg-background">
      <aside
        data-nora-sidebar
        className={cn(
          'sticky top-0 hidden h-screen shrink-0 flex-col overflow-hidden bg-[linear-gradient(180deg,#123f8c_0%,#0e2f6e_55%,#092354_100%)] p-2.5 text-white shadow-2xl shadow-blue-950/20 transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[68px]' : 'w-[290px]',
        )}
      >
        <div
          className={cn(
            'flex shrink-0 items-center',
            collapsed ? 'h-14 justify-center' : 'min-h-[82px]',
          )}
        >
          <Brand compact={collapsed} />
        </div>
        <div className="mt-1 min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <Navigation compact={collapsed} />
        </div>
        <div className="mt-1 grid shrink-0 grid-cols-[1fr_auto] gap-1 border-t border-white/10 pt-1">
          <Link
            className={cn(
              'flex h-8 items-center gap-2 rounded-lg px-2 text-[11px] font-semibold text-blue-100/80 hover:bg-white/10 hover:text-white',
              collapsed && 'justify-center px-0',
            )}
            href="/status"
          >
            <Command aria-hidden="true" className="size-3.5" />
            {!collapsed ? (
              english ? (
                'System status'
              ) : (
                'وضعیت سامانه'
              )
            ) : (
              <span className="sr-only">
                {english ? 'System status' : 'وضعیت سامانه'}
              </span>
            )}
          </Link>
          <Button
            aria-label={
              collapsed
                ? messages.shell.expandSidebar
                : messages.shell.collapseSidebar
            }
            className="size-8 min-h-8 p-0 text-blue-100 hover:bg-white/10 hover:text-white"
            onClick={() => setCollapsed((value) => !value)}
            size="icon"
            variant="ghost"
          >
            {collapsed ? (
              <ChevronsLeft aria-hidden="true" className="size-4" />
            ) : (
              <ChevronsRight aria-hidden="true" className="size-4" />
            )}
          </Button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header
          data-erp-header
          className="sticky top-0 z-40 border-b border-blue-100/80 bg-surface/90 shadow-sm shadow-blue-900/5 backdrop-blur-xl dark:border-border"
        >
          <div className="flex min-h-14 flex-wrap items-center gap-2 px-3 py-1.5 sm:px-6 lg:gap-3 lg:py-0">
            <LegalEntityContextSelector />
            <div className="hidden min-w-0 flex-1 lg:block lg:max-w-64">
              <SearchDialog />
            </div>
            <FinanceFiscalSelector />
            <div
              className="ms-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1"
              data-header-utility-group
            >
              <HeaderRoleLabel />
              <div className="hidden shrink-0 whitespace-nowrap lg:flex">
                <HeaderToday />
              </div>
              <HeaderActions />
            </div>
          </div>
        </header>
        <div data-erp-crumbs className="px-4 pt-3 sm:px-6 lg:px-7">
          <Suspense fallback={<div aria-hidden="true" className="h-4" />}>
            <Breadcrumb />
          </Suspense>
        </div>
        <main
          className="min-w-0 px-3 pb-6 pt-3 outline-none sm:px-6 lg:px-7"
          id="main-content"
          tabIndex={-1}
        >
          <Suspense fallback={<p role="status">در حال بررسی دسترسی…</p>}>
            <RouteAccessGuard>
              <HrConnectionsVisibilityProvider>
                <CompanyScopedContent>{children}</CompanyScopedContent>
              </HrConnectionsVisibilityProvider>
            </RouteAccessGuard>
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function MobileTools() {
  const { language } = useSystemPreferences();
  const english = language === 'en';
  const messages = english ? enMessages : faMessages;
  const allowed = useRouteAccess();
  const pathname = usePathname();
  return (
    <div data-mobile-tools>
      <nav
        className="contents lg:hidden"
        aria-label={english ? 'Quick access' : 'دسترسی سریع'}
      >
        <Drawer>
          <DrawerTrigger asChild>
            <Button
              aria-label={messages.shell.openNavigation}
              className="erp-tool lg:hidden"
              variant="ghost"
            >
              <Menu aria-hidden="true" className="size-5" />
              {english ? 'Menu' : 'منو'}
            </Button>
          </DrawerTrigger>
          <DrawerContent
            className="start-0 end-auto border-e border-s-0"
            data-mobile-menu
          >
            <DialogTitle className="sr-only">
              {messages.shell.openNavigation}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {english
                ? 'Main application navigation'
                : 'منوی ناوبری اصلی سامانه'}
            </DialogDescription>
            <div className="flex items-center justify-between gap-2">
              <Brand mobile />
              <DrawerClose asChild>
                <Button
                  aria-label={messages.common.close}
                  size="icon"
                  variant="ghost"
                >
                  <ChevronsRight aria-hidden="true" className="size-5" />
                </Button>
              </DrawerClose>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div className="grid min-w-0 gap-1">
                <HeaderRoleLabel />
                <HeaderToday />
              </div>
              <div className="flex">
                <AppearanceActions />
              </div>
            </div>
            <Navigation mobile />
            <DrawerClose asChild>
              <Link
                href="/status"
                className="flex min-h-11 items-center gap-2 border-t px-2 text-sm text-muted-foreground"
              >
                <Command aria-hidden="true" className="size-4" />
                {english ? 'System status' : 'وضعیت سامانه'}
              </Link>
            </DrawerClose>
          </DrawerContent>
        </Drawer>
        {allowed('/workbench') && (
          <Link
            className="erp-tool"
            href="/workbench"
            aria-current={pathname === '/workbench' ? 'page' : undefined}
          >
            <House aria-hidden="true" className="size-5" />
            {english ? 'Home' : 'میزکار'}
          </Link>
        )}
        <SearchDialog mobile />
      </nav>
      <FloatingAssistant />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <AccessProvider>
      <LegalEntityProvider>
        <FinanceFiscalProvider>
          <PageBreadcrumbProvider>
            <CallFormProvider>
              <AppShellContent>{children}</AppShellContent>
              <MobileTools />
              <TelephonyAttention outboundOnly bothDirections />
            </CallFormProvider>
          </PageBreadcrumbProvider>
        </FinanceFiscalProvider>
      </LegalEntityProvider>
    </AccessProvider>
  );
}
