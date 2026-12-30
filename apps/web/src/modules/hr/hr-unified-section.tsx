'use client';
import { showActionResult } from '@/components/ui/toast';
import { useLegalEntityContext } from '@/modules/legal-entities/components/legal-entity-context';
import { HrAttendanceActivationForm } from './hr-attendance-activation-form';
import { ApplicantDetails } from './applicant-details';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/overlays';
import { DatePicker } from '@/components/ui/date-picker';
import { NativeSearchSelect } from '@/components/ui/native-search-select';

import { useEffect, useRef, useState } from 'react';
import { useRouteAccess } from '@/modules/iam/access-context';
import dynamic from 'next/dynamic';
import { ChevronDown, Download, Plus, RefreshCw } from 'lucide-react';
import { getHrResource, type HrRecordDto } from '@nora/contracts';
import type { HrSectionId } from './hr.model';
import { screenMeta, sectionTabs } from './hr.model';
import {
  hrGroups,
  resolveHrGroup,
  resolveHrSource,
  type HrGroup,
  type HrSource,
} from './hr-navigation';
import { hrApi, HrApiError, hrRequest } from './hr-api';
import { allHrRecords, type HrStore } from './hr-store';
import { recordsDataset, hrCompanies } from './hr-live-data';
import { recentAttendanceDataset } from './employee-attendance-dataset';
import {
  HrButton,
  HrLoading,
  HrConfirmDelete,
  HrPanel,
  HrRangeBar,
  HrTable,
  HrSelectionSummary,
  HrTabs,
} from './hr-controls';
import type { HrFormTarget } from './hr-record-form';
const HrImport = dynamic(() =>
  import('./hr-import').then((module) => module.HrImport),
);
const HrPayrollWorksheet = dynamic(() =>
  import('./hr-payroll-worksheet').then((module) => module.HrPayrollWorksheet),
);
import { ShiftCalendar } from './shift-calendar';
import { useHrRowSelection } from './hr-row-selection';
import { needsHrDetail } from './hr-form-model';
import { reportCellText } from './hr-report-text';
import ui from './hr-unified.module.css';
import { HrRadanTools, HrBackupButton } from './hr-radan-tools';
import { HrAttendanceEditor } from './hr-attendance-editor';
import { HrLeaveBalance } from './hr-leave-balance';
import { readSavedHrFilter } from './hr-filters';

import { syncAttendance, type DeviceSyncStatus } from './hr-device-sync';

export { sourceForRecord } from './hr-record-source';

function AccessibleHrSection({
  section,
  initialTab,
  store,
  onForm,
  onSelect,
  embedded = false,
  permittedGroups,
}: {
  permittedGroups: HrGroup[];
  embedded?: boolean;
  section: HrSectionId;
  initialTab?: string | undefined;
  store: HrStore;
  onForm: (target: HrFormTarget) => void;
  onSelect: (record: HrRecordDto, source: HrSource) => void;
}) {
  const { context: legalEntityContext } = useLegalEntityContext();
  const groups = permittedGroups;
  const first = resolveHrGroup(
    groups,
    initialTab === 'roster' ? 'shift' : initialTab,
  );
  const [groupId, setGroupId] = useState(first.id);
  const group = groups.find((item) => item.id === groupId) ?? first;
  const [sourceTab, setSourceTab] = useState(
    resolveHrSource(first, initialTab).tab,
  );
  const source =
    group.sources.find((item) => item.tab === sourceTab) ?? group.sources[0]!;
  const definition = getHrResource(source.section, source.tab);
  const [activationOpen, setActivationOpen] = useState(false);
  const [applicant, setApplicant] = useState<HrRecordDto | null>(null);
  const [attendanceEdit, setAttendanceEdit] = useState<HrRecordDto | null>(
    null,
  );
  const [missionCosts, setMissionCosts] = useState<{
    mission: HrRecordDto;
    items: HrRecordDto[];
  } | null>(null);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [status, setStatus] = useState('');
  const [branchId, setBranchId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<HrRecordDto[]>([]);
  const [loadedSource, setLoadedSource] = useState('');
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState<HrRecordDto | null>(null);
  const [importing, setImporting] = useState(false);
  const [calendar, setCalendar] = useState(
    initialTab === 'roster' &&
      first.sources.some((source) => source.tab === 'shift'),
  );
  const [busy, setBusy] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState<DeviceSyncStatus>();
  const syncPending = useRef(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState('');
  const canSyncDevice =
    section === 'time' && group.id === 'work' && store.data?.capabilities.write;
  const syncDevice = async (selectedRange?: typeof range) => {
    if (!canSyncDevice || busy || syncPending.current) return;
    syncPending.current = true;
    setBusy(true);
    setSyncing(true);
    setSyncError('');
    setError('');
    setNotice('');
    try {
      const result = await syncAttendance(selectedRange);
      setDeviceStatus(result);
      const sources = result.sources ?? [result];
      if (sources.some((item) => item.state === 'ready')) await store.mutated();
      if (result.state === 'ready') setNotice('ترددهای دستگاه دریافت شد.');
      else setSyncError('همگام‌سازی یک یا چند منبع رادن انجام نشد.');
      // A status read must not turn a completed import into a failed one.
      void hrRequest<DeviceSyncStatus>('/attendance/device/status').then(
        (status) =>
          setDeviceStatus((current) => (current === result ? status : current)),
        () => {},
      );
    } catch (e) {
      setSyncError(
        e instanceof HrApiError && e.status === 409
          ? 'عملیات در حال انجام است؛ تا دریافت نتیجه دوباره ثبت نکنید.'
          : e instanceof Error
            ? e.message
            : 'دریافت تردد انجام نشد.',
      );
    } finally {
      syncPending.current = false;
      setSyncing(false);
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!canSyncDevice) return;
    let active = true;
    const refresh = () => {
      void hrRequest<DeviceSyncStatus>('/attendance/device/status').then(
        (result) => {
          if (active) setDeviceStatus(result);
        },
        () => {
          if (active) setDeviceStatus({ state: 'error', error: 'status' });
        },
      );
    };
    refresh();
    const timer = window.setInterval(refresh, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [canSyncDevice]);

  const [expiry, setExpiry] = useState('');
  const [calendarItems, setCalendarItems] = useState<HrRecordDto[]>([]);
  const { remember } = store;
  const sourceSection = source.section;
  const activeTab = source.tab;
  const companies = hrCompanies(store.data!);
  const company = companies.find((item) => item.id === branchId);
  const pageFilters = { query, branchId, employeeId, status, sortBy, ...range };
  type Filters = typeof pageFilters;
  const [exportFilters, setExportFilters] = useState<Filters | null>(null);
  const [onlySelected, setOnlySelected] = useState(false);
  const [exportError, setExportError] = useState('');
  function updatePageFilters(patch: Partial<Filters>) {
    const next = { ...pageFilters, ...patch };
    setQuery(next.query);
    setBranchId(next.branchId);
    setEmployeeId(next.employeeId);
    setStatus(next.status);
    setSortBy(next.sortBy);
    setRange({ from: next.from, to: next.to });
    setPage(1);
  }
  function buildQuery({
    query,
    branchId,
    employeeId,
    status,
    sortBy,
    from,
    to,
  }: Filters) {
    const company = companies.find((item) => item.id === branchId);
    return {
      section: sourceSection,
      tab: activeTab,
      sortBy,
      ...(query ? { search: query } : {}),
      ...(status ? { status } : {}),
      ...(employeeId ? { employeeId } : {}),
      ...(company && !company.isHeadquarters
        ? { companyId: company.branchId }
        : {}),
      ...(from ? { from: from } : {}),
      ...(to ? { to: to } : {}),
      ...(expiry
        ? expiry === 'expired'
          ? { expired: 'true' }
          : { expiresWithin: expiry }
        : {}),
    };
  }
  const requestQuery = buildQuery(pageFilters);
  const queryKey = JSON.stringify(requestQuery);
  const selection = useHrRowSelection(queryKey);
  useEffect(() => {
    if (
      group.id === 'leaveBalance' ||
      (section === 'payroll' && group.id === 'settings')
    )
      return;
    let active = true;
    let pending = false;
    const loadPage = (background = false) => {
      if (pending || (background && document.hidden)) return;
      pending = true;
      if (!background) {
        setLoading(true);
        setError('');
      }
      void hrApi.records
        .list({
          ...(JSON.parse(queryKey) as Record<string, string>),
          page,
          pageSize: 20,
        })
        .then((result) => {
          if (active) {
            setItems(result.items);
            setLoadedSource(`${sourceSection}.${activeTab}`);
            setTotal(result.total);
            remember(result.items);
          }
        })
        .catch((e) => {
          if (active && !background)
            setError(
              e instanceof Error ? e.message : 'دریافت فهرست انجام نشد.',
            );
        })
        .finally(() => {
          pending = false;
          if (active && !background) setLoading(false);
        });
    };
    const timer = window.setTimeout(loadPage, 200);
    const refresh =
      sourceSection === 'time' && ['attendance', 'checkins'].includes(activeTab)
        ? window.setInterval(() => loadPage(true), 15000)
        : undefined;
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.clearInterval(refresh);
    };
  }, [
    queryKey,
    page,
    store.revision,
    remember,
    sourceSection,
    activeTab,
    group.id,
    section,
  ]);
  useEffect(() => {
    if (!calendar) return;
    let active = true;
    void allHrRecords(JSON.parse(queryKey) as Record<string, string>)
      .then((result) => {
        if (active) setCalendarItems(result);
      })
      .catch((e) => {
        if (active)
          setError(e instanceof Error ? e.message : 'دریافت تقویم انجام نشد.');
      });
    return () => {
      active = false;
    };
  }, [calendar, queryKey, store.revision]);
  const matchingSource = loadedSource === `${sourceSection}.${activeTab}`;
  const currentItems = matchingSource ? items : [];
  const attendanceView =
    source.section === 'time' && source.tab === 'attendance';
  const timeExport =
    attendanceView || (sourceSection === 'time' && activeTab === 'checkins');
  const dataset = attendanceView
    ? recentAttendanceDataset(currentItems, store.data!.employees)
    : recordsDataset(source.section, source.tab, currentItems);
  const writable = Boolean(
    definition &&
    !definition.readOnly &&
    (store.data!.capabilities.write || definition.selfService),
  );
  const switchGroup = (id: string) => {
    const next = groups.find((item) => item.id === id)!;
    setGroupId(id);
    setSourceTab(next.sources[0]!.tab);
    setPage(1);
    setCalendar(false);
    setStatus('');
    setExpiry('');
  };
  function renderFilters(
    filters: Filters,
    change: (patch: Partial<Filters>) => void,
  ) {
    const filterCompany = companies.find(
      (item) => item.id === filters.branchId,
    );
    return (
      <>
        <label>
          جست‌وجو
          <input
            value={filters.query}
            onChange={(event) => {
              change({ query: event.target.value });
            }}
            placeholder="عنوان، کد یا نام"
          />
        </label>
        <label>
          شرکت / شعبه
          <NativeSearchSelect
            value={filters.branchId}
            onChange={(event) => {
              change({ branchId: event.target.value, employeeId: '' });
            }}
          >
            <option value="">همه شرکت‌های مجاز</option>
            {companies.map((branch) => (
              <option value={branch.id} key={branch.id}>
                {branch.name}
              </option>
            ))}
          </NativeSearchSelect>
        </label>
        {definition?.employeeRequired ? (
          <label>
            کارمند
            <NativeSearchSelect
              value={filters.employeeId}
              onChange={(event) => {
                change({ employeeId: event.target.value });
              }}
            >
              <option value="">همه کارکنان مجاز</option>
              {store
                .data!.employees.filter(
                  (item) =>
                    (!attendanceView || item.status === 'فعال') &&
                    (!filters.branchId ||
                      filterCompany?.isHeadquarters ||
                      item.companyScope === 'ALL' ||
                      (item.companyId || item.branchId) ===
                        filterCompany?.branchId),
                )
                .map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.name}
                  </option>
                ))}
            </NativeSearchSelect>
          </label>
        ) : null}
        <label>
          مرتب‌سازی بر اساس
          <NativeSearchSelect
            value={filters.sortBy}
            onChange={(event) => {
              change({ sortBy: event.target.value });
            }}
          >
            <option value="createdAt">
              {attendanceView ? 'تاریخ کارکرد' : 'تاریخ ثبت'}
            </option>
            <option value="name">اسم و فامیل</option>
            <option value="personnelCode">کد پرسنلی</option>
          </NativeSearchSelect>
        </label>
        <label>
          وضعیت
          <NativeSearchSelect
            value={filters.status}
            onChange={(event) => {
              change({ status: event.target.value });
            }}
          >
            <option value="">همه وضعیت‌ها</option>
            {Array.from(
              new Set([
                'پیش‌نویس',
                'در انتظار تأیید',
                'تأییدشده',
                'ردشده',
                'لغوشده',
                'فعال',
                'غیرفعال',
                ...items.map((item) => item.status),
              ]),
            ).map((item) => (
              <option key={item}>{item}</option>
            ))}
          </NativeSearchSelect>
        </label>
        {timeExport && (
          <>
            <label>
              از تاریخ
              <DatePicker
                aria-label="از تاریخ"
                value={filters.from}
                onChange={(value) => {
                  const from = value.slice(0, 10);
                  change({
                    from,
                    to: filters.to && from > filters.to ? '' : filters.to,
                  });
                }}
              />
            </label>
            <label>
              تا تاریخ
              <DatePicker
                aria-label="تا تاریخ"
                value={filters.to}
                onChange={(value) => {
                  const to = value.slice(0, 10);
                  change({
                    to,
                    from: to && filters.from > to ? '' : filters.from,
                  });
                }}
              />
            </label>
          </>
        )}
      </>
    );
  }
  const exportData = async (pdf: boolean, filters?: Filters) => {
    setBusy(true);
    setError('');
    try {
      const all = (
        await allHrRecords(filters ? buildQuery(filters) : requestQuery)
      ).filter(
        (record) =>
          (filters && !onlySelected) || selection.selectedIds.has(record.id),
      );
      if (!all.length) throw new Error('رکوردی برای خروجی انتخاب نشده است.');
      const data = attendanceView
        ? recentAttendanceDataset(all, store.data!.employees)
        : recordsDataset(source.section, source.tab, all);
      if (!data.rows.length) throw new Error('رکوردی برای خروجی وجود ندارد.');
      if (pdf) {
        const { downloadSectionPdf } = await import('./section-report-pdf');
        await downloadSectionPdf(source.label, [
          { id: source.tab, title: source.label, data },
        ]);
      } else {
        const { downloadHrXlsx } = await import('./hr-xlsx');
        await downloadHrXlsx(`hr-${source.section}-${source.tab}.xlsx`, [
          ...(attendanceView
            ? [data.columns, ...data.rows.map((row) => row.map(reportCellText))]
            : [
                [...data.columns, 'کد پرسنلی', 'شناسه پرونده مرتبط'],
                ...all.map((record, index) => [
                  ...data.rows[index]!.map(reportCellText),
                  store.data!.employees.find(
                    (employee) => employee.id === record.employeeId,
                  )?.personnelCode ?? '',
                  record.parentId ?? '',
                ]),
              ]),
        ]);
      }
      if (filters) setExportFilters(null);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'خروجی انجام نشد.';
      if (filters) setExportError(message);
      else setError(message);
    } finally {
      setBusy(false);
    }
  };
  if (section === 'payroll' && group.id === 'settings')
    return (
      <div className={ui.spaced}>
        {!embedded ? (
          <>
            <header className={ui.heading}>
              <h1>{screenMeta[section].title}</h1>
            </header>
            {groups.length > 1 ? (
              <HrTabs
                items={groups}
                value={group.id}
                onChange={switchGroup}
                label="بخش‌های حقوق و دستمزد"
              />
            ) : null}
          </>
        ) : null}
        <HrPayrollWorksheet data={store.data!} />
      </div>
    );
  if (group.id === 'leaveBalance')
    return (
      <div className={ui.spaced}>
        {!embedded ? (
          <header className={ui.heading}>
            <h1>{screenMeta[section].title}</h1>
          </header>
        ) : null}
        {!embedded ? (
          <HrTabs
            items={groups}
            value={group.id}
            onChange={switchGroup}
            label={`بخش‌های ${screenMeta[section].title}`}
          />
        ) : null}
        <HrLeaveBalance
          store={store}
          initialView={
            source.tab === 'leaveTransferRules' ? 'generalTransfer' : 'grant'
          }
        />
      </div>
    );
  return (
    <div className={ui.spaced}>
      {!embedded ? (
        <header className={ui.heading}>
          <div>
            <h1>{screenMeta[section].title}</h1>
            <p>{screenMeta[section].description}</p>
          </div>
        </header>
      ) : null}
      {section === 'time' ? <HrBackupButton store={store} /> : null}
      <HrRadanTools
        key={`${source.section}.${source.tab}`}
        tab={source.tab}
        store={store}
      />
      <HrRangeBar
        key={`${range.from}:${range.to}`}
        initialRange={range}
        onApply={(from, to) => {
          setRange({ from, to });
          setPage(1);
        }}
        actions={
          <>
            <HrSelectionSummary
              count={selection.selectedIds.size}
              onClear={() => selection.onSelectionChange(new Set())}
            />
            {!timeExport && (
              <HrButton
                disabled={busy || !selection.selectedIds.size}
                onClick={() => void exportData(false)}
              >
                خروجی اکسل
              </HrButton>
            )}
            <HrButton
              disabled={busy || !selection.selectedIds.size}
              onClick={() => void exportData(true)}
            >
              گزارش PDF
            </HrButton>
            {writable && !calendar ? (
              <>
                <HrButton onClick={() => setImporting(true)}>
                  ورودی اکسل
                </HrButton>
                <HrButton
                  primary
                  onClick={() =>
                    onForm({ source, ...(employeeId ? { employeeId } : {}) })
                  }
                >
                  <Plus size={15} />
                  {source.section === 'organization' &&
                  source.tab === 'branches' &&
                  legalEntityContext?.isAggregate
                    ? 'ثبت شرکت'
                    : source.action}
                </HrButton>
              </>
            ) : null}
          </>
        }
      />
      {!embedded ? (
        <HrTabs
          items={groups}
          value={group.id}
          onChange={switchGroup}
          label={`بخش‌های ${screenMeta[section].title}`}
        />
      ) : null}
      <HrPanel
        title={group.label}
        actions={
          group.id === 'shifts' &&
          group.sources.some((item) => item.tab === 'shift') ? (
            <HrTabs
              items={[
                { id: 'list', label: 'تعریف شیفت' },
                { id: 'calendar', label: 'تقویم کارکنان' },
              ]}
              value={calendar ? 'calendar' : 'list'}
              onChange={(id) => {
                setCalendar(id === 'calendar');
                setSourceTab('shift');
                setPage(1);
              }}
              label="نمای شیفت"
            />
          ) : timeExport || canSyncDevice ? (
            <div className="flex flex-wrap items-center gap-2">
              {canSyncDevice && (
                <HrButton
                  primary
                  disabled={busy}
                  aria-busy={syncing}
                  onClick={() => void syncDevice()}
                >
                  <RefreshCw
                    size={15}
                    aria-hidden
                    className={syncing ? 'motion-safe:animate-spin' : undefined}
                  />
                  {syncing ? 'در حال به‌روزرسانی…' : 'به‌روزرسانی کارکرد'}
                </HrButton>
              )}
              {timeExport && (
                <HrButton
                  disabled={busy}
                  onClick={() => {
                    setExportFilters(pageFilters);
                    setOnlySelected(selection.selectedIds.size > 0);
                    setExportError('');
                  }}
                >
                  <Download size={15} /> خروجی اکسل
                </HrButton>
              )}
              {attendanceView && store.data!.capabilities.manualAttendance && (
                <HrButton onClick={() => setActivationOpen(true)}>
                  غیرفعال‌سازی
                </HrButton>
              )}
            </div>
          ) : undefined
        }
      >
        {exportFilters && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open && !busy) setExportFilters(null);
            }}
          >
            <DialogContent
              dir="rtl"
              className="max-h-[85vh] overflow-y-auto sm:max-w-2xl"
            >
              <DialogTitle>فیلترهای خروجی اکسل · {source.label}</DialogTitle>
              <div className={ui.filters}>
                {renderFilters(exportFilters, (patch) =>
                  setExportFilters({ ...exportFilters, ...patch }),
                )}
              </div>
              {selection.selectedIds.size > 0 && (
                <label>
                  <input
                    type="checkbox"
                    checked={onlySelected}
                    onChange={(e) => setOnlySelected(e.target.checked)}
                  />{' '}
                  فقط ردیف‌های انتخاب‌شده
                </label>
              )}
              {exportError && <p role="alert">{exportError}</p>}
              <div className="flex gap-2">
                <HrButton
                  disabled={busy}
                  onClick={() => void exportData(false, exportFilters)}
                >
                  دریافت فایل اکسل
                </HrButton>
                <HrButton
                  disabled={busy}
                  onClick={() => setExportFilters(null)}
                >
                  انصراف
                </HrButton>
              </div>
            </DialogContent>
          </Dialog>
        )}
        {activationOpen && (
          <HrAttendanceActivationForm
            employees={store.data!.employees}
            onClose={() => setActivationOpen(false)}
            onSaved={store.mutated}
          />
        )}
        <div className={ui.filters}>
          {!embedded && group.sources.length > 1 ? (
            <label>
              نمایش
              <NativeSearchSelect
                value={source.tab}
                onChange={(event) => {
                  setSourceTab(event.target.value);
                  setCalendar(false);
                  setPage(1);
                }}
              >
                {group.sources.map((item) => (
                  <option key={`${item.section}.${item.tab}`} value={item.tab}>
                    {item.label}
                  </option>
                ))}
              </NativeSearchSelect>
            </label>
          ) : null}
          {renderFilters(pageFilters, updatePageFilters)}
          {section === 'contracts' && source.tab === 'active' ? (
            <label>
              پایان قرارداد
              <NativeSearchSelect
                value={expiry}
                onChange={(event) => setExpiry(event.target.value)}
              >
                <option value="">همه قراردادها</option>
                <option value="30">تا ۳۰ روز آینده</option>
                <option value="90">تا ۹۰ روز آینده</option>
                <option value="expired">منقضی‌شده</option>
              </NativeSearchSelect>
            </label>
          ) : null}
          {section !== 'time' ? (
            <>
              <HrButton
                onClick={() => {
                  try {
                    window.localStorage.setItem(
                      `nora.hr.filters.${source.section}.${source.tab}`,
                      JSON.stringify({
                        status,
                        branchId,
                        from: range.from,
                        to: range.to,
                        expiry,
                      }),
                    );
                    setNotice('فیلتر این بخش ذخیره شد.');
                    showActionResult(
                      'ذخیره فیلتر منابع انسانی',
                      'فیلتر این بخش در همین مرورگر ذخیره شد.',
                    );
                  } catch {
                    setNotice('ذخیره فیلتر در این مرورگر انجام نشد.');
                    showActionResult(
                      'ذخیره فیلتر منابع انسانی',
                      'ذخیره فیلتر در این مرورگر انجام نشد.',
                      'error',
                    );
                  }
                }}
              >
                ذخیره فیلتر
              </HrButton>
              <HrButton
                onClick={() => {
                  const result = readSavedHrFilter(
                    `nora.hr.filters.${source.section}.${source.tab}`,
                    companies.map((item) => item.id),
                  );
                  if (result.tone === 'success') {
                    const saved = result.filter;
                    setStatus(saved.status);
                    setBranchId(saved.branchId);
                    setRange({ from: saved.from, to: saved.to });
                    setExpiry(saved.expiry);
                    setPage(1);
                  }
                  setNotice(result.message);
                  showActionResult(
                    'بازیابی فیلتر منابع انسانی',
                    result.message,
                    result.tone,
                  );
                }}
              >
                فیلتر ذخیره‌شده
              </HrButton>
            </>
          ) : null}
          <HrButton
            onClick={() => {
              setQuery('');
              setSortBy('createdAt');
              setStatus('');
              setEmployeeId('');
              setBranchId('');
              setPage(1);
              setExpiry('');
              setRange({ from: '', to: '' });
            }}
          >
            پاک‌کردن فیلتر
          </HrButton>
        </div>
        {canSyncDevice && syncError && (
          <p role="alert" className={ui.error}>
            {syncError}
          </p>
        )}
        {error ? (
          <p role="alert" className={ui.error}>
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className={ui.notice}>
            {notice}
          </p>
        ) : null}
        {!matchingSource && !error ? (
          <HrLoading />
        ) : calendar ? (
          <ShiftCalendar
            shifts={recordsDataset('time', 'shift', calendarItems)}
          />
        ) : (
          <>
            <HrTable
              data={dataset}
              pinEmployeeColumns={attendanceView}
              {...(attendanceView && store.data!.capabilities.manualAttendance
                ? {
                    onEdit: (index: number) =>
                      setAttendanceEdit(
                        currentItems.find(
                          (item) => item.id === dataset.recordIds?.[index],
                        ) ?? null,
                      ),
                  }
                : {})}
              {...(source.section === 'expenses' && source.tab === 'mission'
                ? {
                    rowActions: (index: number) => (
                      <HrButton
                        aria-label="ریزهزینه‌های مأموریت"
                        onClick={() => {
                          const mission = currentItems[index]!;
                          void allHrRecords({
                            section: 'expenses',
                            tab: 'claims',
                            parentId: mission.id,
                          })
                            .then((r) => setMissionCosts({ mission, items: r }))
                            .catch((e) => setError(e.message));
                        }}
                      >
                        <ChevronDown size={16} aria-hidden="true" />
                      </HrButton>
                    ),
                  }
                : {})}
              {...(source.section === 'recruitment' &&
              source.tab === 'applicants' &&
              writable
                ? {
                    onAssess: (index: number) =>
                      onForm({
                        source: {
                          section: 'recruitment',
                          tab: 'assessment',
                          label: 'ارزیابی متقاضی',
                          action: 'ثبت ارزیابی',
                        },
                        parent: currentItems[index]!,
                      }),
                  }
                : {})}
              {...selection}
              showPagination={false}
              busy={loading}
              {...(needsHrDetail(
                source.section,
                source.tab,
                Boolean(definition?.approval),
              )
                ? {
                    onOpen: (index: number) =>
                      onSelect(currentItems[index]!, source),
                  }
                : {})}
              {...(source.section === 'recruitment' &&
              source.tab === 'applicants'
                ? {
                    onOpen: (index: number) =>
                      setApplicant(
                        currentItems.find(
                          (row) => row.id === dataset.recordIds?.[index],
                        ) ?? null,
                      ),
                  }
                : {})}
              {...(writable
                ? {
                    onEdit: (index: number) =>
                      onForm({ source, record: currentItems[index]! }),
                    onDelete: (index: number) =>
                      setRemoving(currentItems[index]!),
                  }
                : {})}
            />
            {applicant && (
              <ApplicantDetails
                key={applicant.id}
                record={applicant}
                close={() => setApplicant(null)}
              />
            )}
            {attendanceEdit && store.data!.capabilities.manualAttendance && (
              <HrAttendanceEditor
                record={attendanceEdit}
                onClose={() => setAttendanceEdit(null)}
                onSaved={async (saved) => {
                  setItems((rows) =>
                    rows.map((row) => (row.id === saved.id ? saved : row)),
                  );
                  remember([saved]);
                  await store.mutated();
                }}
              />
            )}
            {missionCosts && (
              <Dialog
                open
                onOpenChange={(v) => {
                  if (!v) setMissionCosts(null);
                }}
              >
                <DialogContent
                  dir="rtl"
                  className="max-h-[85dvh] max-w-4xl overflow-auto"
                >
                  <DialogTitle>
                    ریزهزینه‌های مأموریت {missionCosts.mission.code}
                  </DialogTitle>
                  <HrTable
                    data={recordsDataset(
                      'expenses',
                      'claims',
                      missionCosts.items,
                    )}
                    {...(writable
                      ? {
                          onEdit: (i: number) => {
                            onForm({
                              source: {
                                section: 'expenses',
                                tab: 'claims',
                                label: 'هزینه مستقل',
                                action: 'ویرایش',
                              },
                              record: missionCosts.items[i]!,
                            });
                            setMissionCosts(null);
                          },
                          onDelete: (i: number) => {
                            setRemoving(missionCosts.items[i]!);
                            setMissionCosts(null);
                          },
                        }
                      : {})}
                  />
                </DialogContent>
              </Dialog>
            )}
            <div className={ui.pagination}>
              <span>{total.toLocaleString('fa-IR')} نتیجه</span>
              <HrButton disabled={page === 1} onClick={() => setPage(page - 1)}>
                قبلی
              </HrButton>
              <span>
                صفحه {page.toLocaleString('fa-IR')} از{' '}
                {Math.max(1, Math.ceil(total / 20)).toLocaleString('fa-IR')}
              </span>
              <HrButton
                disabled={page * 20 >= total}
                onClick={() => setPage(page + 1)}
              >
                بعدی
              </HrButton>
            </div>
          </>
        )}
        {section === 'time' &&
        group.id === 'work' &&
        store.data!.capabilities.write ? (
          <details>
            <summary className={ui.detailsSummary}>
              محاسبه و بستن کارکرد
            </summary>
            <div aria-live="polite">
              {deviceStatus?.lastSuccessfulSources?.map((item, index) => (
                <p key={`${item.branchId}-${index}`}>
                  آخرین همگام‌سازی موفق:{' '}
                  {new Date(item.at).toLocaleString('fa-IR', {
                    timeZone: 'Asia/Tehran',
                  })}
                  {' · '}جدید: {item.created.toLocaleString('fa-IR')}
                  {' · '}اصلاح‌شده: {item.updated.toLocaleString('fa-IR')}
                </p>
              ))}
              {(
                deviceStatus?.sources ?? (deviceStatus ? [deviceStatus] : [])
              ).some((item) => item.state === 'error') && (
                <p>
                  {(deviceStatus?.sources ?? [deviceStatus]).some(
                    (item) => item?.error === 'provider',
                  )
                    ? 'ارتباط با رادن یا دریافت ترددها ناموفق بود.'
                    : 'همگام‌سازی انجام نشد. وضعیت اتصال و پردازش کارکرد را بررسی کنید.'}
                </p>
              )}
            </div>
            <div className={ui.actions}>
              <HrButton disabled={busy} onClick={() => void syncDevice(range)}>
                {range.from && range.to
                  ? 'همگام‌سازی بازهٔ انتخاب‌شده'
                  : 'دریافت تردد دستگاه'}
              </HrButton>
              <HrButton
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError('');
                  try {
                    await hrRequest('/attendance/process', {
                      method: 'POST',
                      headers: {
                        'content-type': 'application/json',
                        'Idempotency-Key': crypto.randomUUID(),
                      },
                      body: JSON.stringify({
                        ...(company ? { branchId: company.branchId } : {}),
                        date:
                          range.from || new Date().toISOString().slice(0, 10),
                      }),
                    });
                    await store.mutated();
                    setNotice(
                      'کارکرد با تردد، شیفت و مرخصی تأییدشده محاسبه شد.',
                    );
                  } catch (e) {
                    setError(
                      e instanceof Error ? e.message : 'محاسبه انجام نشد.',
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <RefreshCw size={14} />
                محاسبه روز انتخاب‌شده
              </HrButton>
              <HrButton
                disabled={busy || !range.from || !range.to}
                onClick={async () => {
                  setBusy(true);
                  setError('');
                  try {
                    await hrRequest('/attendance/close', {
                      method: 'POST',
                      headers: {
                        'content-type': 'application/json',
                        'Idempotency-Key': crypto.randomUUID(),
                      },
                      body: JSON.stringify({
                        ...(company ? { branchId: company.branchId } : {}),
                        from: range.from,
                        to: range.to,
                      }),
                    });
                    await store.mutated();
                    setNotice('بازه کارکرد بسته شد و مبانی پرداخت آماده است.');
                  } catch (e) {
                    setError(
                      e instanceof Error ? e.message : 'بستن دوره انجام نشد.',
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                بستن بازه و آماده‌سازی مبانی پرداخت
              </HrButton>
            </div>
          </details>
        ) : null}
      </HrPanel>
      {removing ? (
        <HrConfirmDelete
          title={removing.code}
          onClose={() => setRemoving(null)}
          onConfirm={() => store.remove(removing)}
        />
      ) : null}
      {importing ? (
        <HrImport
          source={source}
          store={store}
          branchId={company?.branchId || store.data!.branches[0]?.id || ''}
          organizationBranchId={company?.organizationBranchId}
          onClose={() => setImporting(false)}
        />
      ) : null}
    </div>
  );
}

export function HrUnifiedSection(
  props: Omit<Parameters<typeof AccessibleHrSection>[0], 'permittedGroups'>,
) {
  const allowed = useRouteAccess();
  const section = props.section;
  const fallback: HrGroup[] = [
    {
      id: 'records',
      label: screenMeta[section].title,
      sources: (sectionTabs[section] ?? []).map((tab) => ({
        section,
        tab: tab.id,
        label: tab.label,
        action: `افزودن ${tab.label}`,
      })),
    },
  ];
  const groups = (hrGroups[section] ?? fallback)
    .map((group) => ({
      ...group,
      sources: group.sources.filter((source) =>
        allowed(`/hr?section=${source.section}&tab=${source.tab}`),
      ),
    }))
    .filter((group) => group.sources.length > 0);
  if (!groups.length)
    return <p role="alert">دسترسی به زیربخش‌های این صفحه فعال نیست.</p>;
  return (
    <AccessibleHrSection
      key={groups
        .map((group) =>
          group.sources
            .map((source) => source.section + '.' + source.tab)
            .join(','),
        )
        .join('|')}
      {...props}
      permittedGroups={groups}
    />
  );
}
