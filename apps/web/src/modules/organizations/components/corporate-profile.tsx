'use client';
import { masterDataDisplayCode } from '@/lib/master-data-display-code';

import type { MasterDataRecord, B2bCooperationRole } from '@nora/contracts';
import {
  ArrowLeft,
  Building2,
  ChartNoAxesCombined,
  FileText,
  Info,
  LayoutDashboard,
  Pencil,
  Trash2,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { cooperationLabel } from '../model/presentation';
import { Button } from '@/components/ui/button';
import { useScreenAccess } from '@/modules/iam/access-context';
import { OrganizationFinancePreview } from './organization-finance-preview';
import { OrganizationSalesHistory } from './organization-sales-documents';
import {
  pushDossierHistory,
  readDossierHistory,
} from '../model/dossier-history';
import { OrganizationActivityPanel } from './organization-activity-panel';
import {
  usePageBreadcrumbs,
  type PageBreadcrumb,
} from '@/components/layout/page-breadcrumbs';

const sections = [
  {
    id: 'organization',
    title: 'پرونده سازمان',
    icon: Building2,
    accent: '#1674e8',
    tint: '#eaf3ff',
    tabs: [
      ['profile', 'مشخصات و نقش‌ها'],
      ['branches', 'شعب'],
      ['representatives', 'نمایندگان'],
      ['signatories', 'امضاداران'],
      ['manager', 'مدیر حساب'],
    ],
  },
  {
    id: 'contracts',
    title: 'قرارداد و شرایط تجاری',
    icon: FileText,
    accent: '#e98923',
    tint: '#fff4e7',
    tabs: [
      ['framework', 'قرارداد چارچوب'],
      ['credit', 'اعتبار و تضمین'],
      ['rates', 'نرخ‌های توافقی'],
      ['discounts', 'تخفیف'],
      ['commission', 'پورسانت'],
    ],
  },
  {
    id: 'finance',
    title: 'مالی و تسویه',
    icon: Wallet,
    accent: '#1689b7',
    tint: '#e9f8ff',
    tabs: [
      ['statement', 'صورتحساب دوره‌ای'],
      ['invoice', 'فاکتور تجمیعی'],
      ['payments', 'دریافت‌ها'],
      ['checks', 'چک‌ها'],
      ['settlement', 'تسویه دوره‌ای'],
      ['disputes', 'مغایرت‌ها'],
    ],
  },
  {
    id: 'reports',
    title: 'گزارش فعالیت‌ها',
    icon: ChartNoAxesCombined,
    accent: '#596f91',
    tint: '#f0f4f8',
    tabs: [['reports', 'گزارش فعالیت‌ها']],
  },
] as const;

const commercialHeaderActionTargetId = 'commercial-header-primary-action';

export type OperationalView =
  | 'overview'
  | 'address'
  | 'credit'
  | 'temporary'
  | 'guarantees'
  | 'agreements'
  | 'rates'
  | 'discounts'
  | 'commission'
  | 'manager'
  | 'profile';

export function CorporateMetric({
  label,
  value = '—',
  icon: Icon,
  tone = '',
}: {
  label: string;
  value?: string;
  icon: LucideIcon;
  tone?: string;
}) {
  return (
    <article className="kpi">
      <div className={`kpi-icon ${tone}`}>
        <Icon size={23} />
      </div>
      <div>
        <small>{label}</small>
        <strong>{value}</strong>
      </div>
    </article>
  );
}

export function CorporateUnavailable({
  title,
  description = 'اطلاعات این بخش هنوز به پرونده سازمان متصل نشده است.',
}: {
  title: string;
  description?: string | undefined;
}) {
  return (
    <section className="panel">
      <header className="panel-head">
        <div className="panel-title">
          <Info size={20} />
          {title}
        </div>
        <span className="readonly">در انتظار اتصال</span>
      </header>
      <div className="empty" role="status">
        <Building2 size={42} aria-hidden="true" />
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
    </section>
  );
}

export function CorporateProfile({
  organization,
  onClose,
  onEdit,
  canEdit,
  onDelete,
  canDelete,
  contacts,
  signatories,
  operations,
  logo,
  overview,
  cooperationRole,
  finance,
  exposure,
}: {
  organization: MasterDataRecord;
  onClose: () => void;
  onEdit: () => void;
  canEdit: boolean;
  onDelete: () => void;
  canDelete: boolean;
  contacts: ReactNode;
  signatories?: ReactNode;
  operations: (
    view: OperationalView,
    onReviewCooperation: () => void,
    headerActionTargetId: string,
  ) => ReactNode;
  logo?: ReactNode;
  overview?: ReactNode;
  cooperationRole?: B2bCooperationRole;
  finance?: (tab: string) => ReactNode;
  exposure?: ReactNode;
}) {
  const screenAllowed = useScreenAccess();
  const tabAllowed = useCallback(
    (id: string) => screenAllowed(`organizations.profile.tab.${id}`),
    [screenAllowed],
  );
  const visibleSections = useMemo(
    () =>
      sections
        .map((section) => ({
          ...section,
          tabs: section.tabs.filter(([id]) => tabAllowed(id)),
        }))
        .filter((section) => section.tabs.length > 0),
    [tabAllowed],
  );
  const [screen, setScreen] = useState('home');
  const [tab, setTab] = useState('profile');
  const [creditTab, setCreditTab] = useState('policy');
  useEffect(() => {
    const restore = () => {
      const entry = readDossierHistory(window.history.state);
      if (entry?.organizationId !== organization.id) return;
      setScreen(entry.screen);
      setTab(entry.tab);
      setCreditTab(entry.creditTab);
    };
    const timer = window.setTimeout(restore, 0);
    window.addEventListener('popstate', restore);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('popstate', restore);
    };
  }, [organization.id]);
  const inCredit = screen === 'contracts' && tab === 'credit';
  const roles = String(organization.attributes.roleCodes ?? '').split(',');
  const entityLabel =
    cooperationRole === 'SUPPLIER'
      ? 'تأمین‌کننده'
      : cooperationRole === 'BROKER'
        ? 'کارگزار'
        : roles.includes('AGENCY') && !roles.includes('CORPORATE_CUSTOMER')
          ? 'آژانس'
          : 'سازمان';
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [screen]);
  const current = visibleSections.find((section) => section.id === screen);
  const focusSection = useCallback((id: string) => {
    window.requestAnimationFrame(() => {
      const section = document.getElementById(`organization-section-${id}`);
      section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      section?.focus({ preventScroll: true });
    });
  }, []);
  useEffect(() => {
    if (screen === 'organization' && tab !== 'profile') focusSection(tab);
  }, [screen, tab, focusSection]);
  const go = useCallback(
    (id: string, requestedTab?: string) => {
      const nextTab =
        requestedTab ??
        visibleSections.find((section) => section.id === id)?.tabs[0]?.[0] ??
        'profile';
      if (id !== 'home' && !tabAllowed(nextTab)) return;
      pushDossierHistory({
        organizationId: organization.id,
        screen: id,
        tab: nextTab,
        creditTab: 'policy',
      });
      setScreen(id);
      setTab(nextTab);
      setCreditTab('policy');
    },
    [organization.id, tabAllowed, visibleSections],
  );
  const title = current?.title ?? `نمای ۳۶۰ درجه ${entityLabel}`;
  const breadcrumbs = useMemo<readonly PageBreadcrumb[]>(
    () => [
      {
        key: 'organizations',
        title: 'مشتریان B2B',
        onSelect: onClose,
      },
      {
        key: organization.id,
        title: organization.name,
        onSelect: () => go('home'),
      },
      ...(current
        ? [
            {
              key: current.id,
              title: current.title,
              ...(inCredit
                ? { onSelect: () => go('contracts', 'framework') }
                : {}),
            },
          ]
        : []),
      ...(inCredit
        ? [{ key: 'contract-credit', title: 'اعتبار و تضمین' }]
        : []),
    ],
    [onClose, organization.id, organization.name, go, current, inCredit],
  );
  usePageBreadcrumbs('/organizations', breadcrumbs);
  const operationalView: OperationalView | undefined =
    screen === 'organization' && tab === 'branches'
      ? 'address'
      : screen === 'contracts' && tab === 'framework'
        ? 'agreements'
        : screen === 'contracts' &&
            ['rates', 'discounts', 'commission'].includes(tab)
          ? (tab as 'rates' | 'discounts' | 'commission')
          : screen === 'organization' && tab === 'manager'
            ? 'manager'
            : inCredit && creditTab === 'guarantees'
              ? 'guarantees'
              : inCredit && ['policy', 'temporary'].includes(creditTab)
                ? creditTab === 'temporary'
                  ? 'temporary'
                  : 'credit'
                : undefined;
  if (screen !== 'home' && !tabAllowed(tab))
    return <p role="status">دسترسی به این بخش پرونده محدود شده است.</p>;
  return (
    <div className="corporate-profile">
      <div className="page-head">
        <div className="title">
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
        </div>
        <div className="actions">
          <button
            className="btn"
            onClick={screen === 'home' ? onClose : () => go('home')}
          >
            {screen === 'home'
              ? cooperationRole === 'SUPPLIER' || cooperationRole === 'BROKER'
                ? 'بازگشت به اطلاعات پایه'
                : 'بازگشت به فهرست مشتریان B2B'
              : `بازگشت به پرونده ${organization.name}`}
            <ArrowLeft size={18} />
          </button>
        </div>
      </div>
      <section className="org-banner">
        {logo ?? (
          <div className="org-logo">
            <Building2 size={31} />
          </div>
        )}
        <div className="org-main">
          <h2>{organization.name}</h2>
          <div className="org-meta">
            <span className="badge purple">
              {cooperationRole
                ? entityLabel
                : cooperationLabel(organization.attributes.roleCodes)}
            </span>
            <span
              className={`badge ${organization.status === 'active' ? 'success' : 'neutral'}`}
            >
              {organization.status === 'active'
                ? 'سازمان فعال'
                : 'سازمان غیرفعال'}
            </span>
          </div>
        </div>
        <div className="org-actions">
          <Button
            aria-label={`ویرایش ${entityLabel}`}
            title={`ویرایش ${entityLabel}`}
            variant="outline"
            size="icon"
            disabled={!canEdit}
            onClick={onEdit}
          >
            <Pencil aria-hidden="true" className="size-4" />
          </Button>
          <Button
            aria-label={`حذف دائمی ${entityLabel}`}
            title={`حذف دائمی ${entityLabel}`}
            variant="destructive"
            size="icon"
            disabled={!canDelete}
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" className="size-4" />
          </Button>
          <div
            className="org-context-actions"
            id={commercialHeaderActionTargetId}
          />
          <button className="btn primary" onClick={() => go('home')}>
            <LayoutDashboard size={18} />
            نمای ۳۶۰ درجه
          </button>
        </div>
      </section>
      {screen === 'home' ? (
        <>
          {overview}
          <section
            className="hub-grid"
            aria-label={`بخش‌های پرونده ${entityLabel}`}
          >
            {visibleSections.map(
              ({ id, title: label, icon: Icon, accent, tint, tabs }) => (
                <article
                  className="hub-card"
                  key={id}
                  style={
                    { '--accent': accent, '--tint': tint } as CSSProperties
                  }
                >
                  <div className="hub-top">
                    <div className="hub-icon">
                      <Icon size={26} />
                    </div>
                    <div className="hub-copy">
                      <h3>{label}</h3>
                    </div>
                  </div>
                  <div className="pills">
                    {tabs.slice(0, 3).map(([key, text]) => (
                      <span className="pill" key={key}>
                        {text}
                      </span>
                    ))}
                    {tabs.length > 3 ? (
                      <span className="pill">
                        +{(tabs.length - 3).toLocaleString('fa-IR')}
                      </span>
                    ) : null}
                  </div>
                  <div className="hub-foot">
                    <small>{tabs.length.toLocaleString('fa-IR')} زیرصفحه</small>
                    <button
                      className="hub-link"
                      onClick={() => go(id)}
                      aria-label={`ورود به ${label}`}
                    >
                      ورود به بخش <ArrowLeft size={18} />
                    </button>
                  </div>
                </article>
              ),
            )}
          </section>
        </>
      ) : (
        <>
          <nav
            className="tabs"
            aria-label={
              screen === 'organization'
                ? 'بخش‌های مشخصات و نقش‌ها'
                : `صفحه‌های ${title}`
            }
          >
            {current?.tabs
              .filter(([id]) => tabAllowed(id))
              .filter(([id]) => screen !== 'organization' || id === 'profile')
              .map(([id, label]) => (
                <button
                  className={`tab ${tab === id ? 'active' : ''}`}
                  aria-pressed={tab === id}
                  key={id}
                  onClick={() => {
                    go(screen, id);
                    if (screen === 'organization') focusSection(id);
                  }}
                >
                  {id === 'payments' && finance ? 'پرداخت‌ها' : label}
                </button>
              ))}
          </nav>
          {inCredit ? (
            <nav className="tabs" aria-label="بخش‌های اعتبار و تضمین قرارداد">
              {(
                [
                  ['policy', 'سیاست اعتبار'],
                  ['guarantees', 'تضمین‌ها'],
                  ['exposure', 'Exposure و مانده'],
                  ['temporary', 'افزایش موقت'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  className={`tab ${creditTab === id ? 'active' : ''}`}
                  aria-pressed={creditTab === id}
                  onClick={() => {
                    pushDossierHistory({
                      organizationId: organization.id,
                      screen,
                      tab,
                      creditTab: id,
                    });
                    setCreditTab(id);
                  }}
                >
                  {label}
                </button>
              ))}
            </nav>
          ) : null}
          {inCredit && creditTab === 'temporary' ? (
            <p className="boundary-note">
              افزایش اعتبار با ثبت اصلاحیه قرارداد، تاریخ اعتبار مشخص و تأیید
              مستقل انجام می‌شود.
            </p>
          ) : null}
          {screen === 'organization' ? (
            <section
              className="grid-2 organization-profile-grid"
              aria-label="مشخصات و نقش‌ها و اطلاعات مرتبط"
            >
              <div
                className="panel scroll-mt-28"
                id="organization-section-profile"
                tabIndex={-1}
              >
                <header className="panel-head">
                  <div className="panel-title">
                    <Building2 size={20} />
                    اطلاعات پایه و نقش‌ها
                  </div>
                  <button
                    className="btn small"
                    disabled={!canEdit}
                    onClick={onEdit}
                  >
                    ویرایش اطلاعات
                  </button>
                </header>
                <div className="panel-body summary-list">
                  {[
                    ['نام سازمان', organization.name],
                    [
                      'شناسه ملی شرکت',
                      organization.attributes.nationalId ||
                        'ثبت نشده؛ از «ویرایش اطلاعات» وارد کنید',
                    ],
                    ...(roles.includes('AGENCY')
                      ? [
                          [
                            'شماره مجوز',
                            organization.attributes.tourismLicenseNumber ||
                              'ثبت نشده؛ از «ویرایش اطلاعات» وارد کنید',
                          ],
                        ]
                      : []),
                    [
                      'نوع شخصیت',
                      organization.attributes.personType === 'LEGAL'
                        ? 'حقوقی'
                        : organization.attributes.personType === 'NATURAL'
                          ? 'حقیقی'
                          : 'ثبت‌نشده',
                    ],
                    [
                      'نقش فعال',
                      cooperationLabel(organization.attributes.roleCodes),
                    ],
                    ['کد سازمان', masterDataDisplayCode(organization)],
                    [
                      'آخرین تغییر',
                      new Date(organization.updatedAt).toLocaleDateString(
                        'fa-IR',
                      ),
                    ],
                  ].map(([label, value]) => (
                    <div className="summary-row" key={String(label)}>
                      <span>{label}</span>
                      <b>{String(value ?? '—')}</b>
                    </div>
                  ))}
                </div>
              </div>
              <div
                id="organization-section-manager"
                tabIndex={-1}
                className="scroll-mt-28"
              >
                {operations(
                  'profile',
                  () => go('contracts', 'framework'),
                  commercialHeaderActionTargetId,
                )}
              </div>
              <div
                id="organization-section-branches"
                tabIndex={-1}
                className="scroll-mt-28"
              >
                {operations(
                  'address',
                  () => go('contracts', 'framework'),
                  commercialHeaderActionTargetId,
                )}
              </div>
              <div
                id="organization-section-representatives"
                tabIndex={-1}
                className="scroll-mt-28"
              >
                {contacts}
              </div>
              <div
                id="organization-section-signatories"
                tabIndex={-1}
                className="scroll-mt-28 lg:col-span-2"
              >
                {signatories}
              </div>
            </section>
          ) : screen === 'reports' ? (
            <OrganizationActivityPanel
              key={organization.id}
              organizationId={organization.id}
            />
          ) : screen === 'finance' ? (
            finance ? (
              finance(tab)
            ) : (
              <OrganizationFinancePreview
                organization={organization}
                key={organization.id}
                organizationName={organization.name}
                tab={tab}
              />
            )
          ) : inCredit && creditTab === 'exposure' ? (
            (exposure ?? (
              <CorporateUnavailable
                title="Exposure و مانده مالی"
                description="مانده واقعی و اعتبار قابل استفاده پس از اتصال سرویس مالی نمایش داده می‌شود. نمونه‌های مالی را در بخش «مالی و تسویه» ببینید."
              />
            ))
          ) : operationalView ? (
            <>
              {operations(
                operationalView,
                () => go('contracts', 'framework'),
                commercialHeaderActionTargetId,
              )}
              {screen === 'contracts' &&
              tab === 'framework' &&
              (roles.includes('AGENCY') ||
                roles.includes('CORPORATE_CUSTOMER')) ? (
                <OrganizationSalesHistory
                  key={organization.id}
                  organizationId={organization.id}
                />
              ) : null}
            </>
          ) : (
            <CorporateUnavailable
              title={current?.tabs.find(([id]) => id === tab)?.[1] ?? title}
              description={
                screen === 'finance'
                  ? 'اطلاعات مالی هنوز در دسترس نیست؛ صورت‌حساب و تسویه پس از اتصال سرویس مالی نمایش داده می‌شوند.'
                  : inCredit
                    ? 'ثبت و تأیید درخواست اعتبار و تضمین هنوز آماده نیست.'
                    : undefined
              }
            />
          )}
        </>
      )}
    </div>
  );
}
