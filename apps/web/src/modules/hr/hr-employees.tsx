'use client';
import { hrBranchKey } from '@nora/contracts';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { PhoneFilterToggle } from '@/components/ui/phone-menu-toggle';

import { useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type {
  HrBootstrapDto,
  HrEmployeeDto,
  HrRecordDto,
} from '@nora/contracts';
import { hrApi } from './hr-api';
import type { HrStore } from './hr-store';
import {
  HrButton,
  HrConfirmDelete,
  HrExportButton,
  HrPanel,
  HrPdfButton,
  HrRangeBar,
  HrTable,
  HrSelectionSummary,
} from './hr-controls';
import type { NewEmployeeFormValue } from './new-employee-dialog';
const NewEmployeeDialog = dynamic(() =>
  import('./new-employee-dialog').then((module) => module.NewEmployeeDialog),
);
const HrRecordForm = dynamic(() =>
  import('./hr-record-form').then((module) => module.HrRecordForm),
);
import { hrCompanies } from './hr-live-data';
import { employeeCompanyAssignment } from './hr-company-assignment';
import type { HrPreviewDataset } from './hr-preview-data';
import { normalizeHrText } from './hr-data-utils';
import ui from './hr-unified.module.css';
import { selectedHrDataset, useHrRowSelection } from './hr-row-selection';
import { hrReferenceOptions } from './hr-form-model';
import { useHrReferenceData } from './hr-reference-data';
import { useHrFormReferences } from './hr-directory-picker';
import { hrStatusText } from './hr-presentation';
import { hrDisplayDate } from './hr-dates';
import { defaultPersonnelIdentity } from './personnel-identity-fields';
import { useHrEmployeeRecords } from './hr-employee-records';
import { employeeEmploymentDates } from './employee-employment-dates';

export function employeeDataset(
  employees: readonly HrEmployeeDto[],
  branches: readonly { id: string; name: string }[],
  records: readonly HrRecordDto[] = [],
): HrPreviewDataset {
  const dates = employeeEmploymentDates(records);
  return {
    columns: [
      'کد پرسنلی',
      'نام و نام خانوادگی',
      'شماره داخلی',
      'نوع همکاری',
      'شرکت و واحد',
      'عنوان شغلی',
      'رده',
      'مدیر مستقیم',
      'تاریخ شروع به کار',
      'تاریخ پایان قرارداد',
      'تاریخ پایان همکاری',
      'وضعیت',
    ],
    rows: employees.map((item) => [
      item.personnelCode,
      item.name,
      item.extensions?.join('، ') || item.extension || '—',
      item.kind,
      `${item.companyName || branches.find((branch) => branch.id === item.branchId)?.name || ''} / ${item.unit}`,
      item.position,
      item.grade,
      item.manager,
      hrDisplayDate(item.startedAtValue),
      hrDisplayDate(dates.get(item.id)?.contractEnd || '—'),
      hrDisplayDate(dates.get(item.id)?.employmentEnd || '—'),
      hrStatusText(item.status),
    ]),
    recordIds: employees.map((item) => item.id),
    versions: employees.map((item) => item.version),
    totalLabel: `${employees.length.toLocaleString('fa-IR')} کارمند`,
  };
}
export function employeeFormValue(
  employee: HrEmployeeDto,
  store: HrStore,
): NewEmployeeFormValue {
  const [firstName, ...last] = employee.name.split(' ');
  const identity = store.data?.records?.find(
    (record) =>
      record.employeeId === employee.id &&
      record.section === 'employee' &&
      record.tab === 'identity' &&
      !record.deletedAt,
  );
  const parts =
    identity && `${identity.values[0]} ${identity.values[1]}` === employee.name
      ? identity.values
      : undefined;
  return {
    ...(store.data!.capabilities?.sensitive
      ? {
          identityValues: identity
            ? defaultPersonnelIdentity.map(
                (value, index) => identity.values[index] ?? value,
              )
            : [...defaultPersonnelIdentity],
          contactValues: store
            .data!.records.filter(
              (r) =>
                r.employeeId === employee.id &&
                r.section === 'employee' &&
                r.tab === 'phones' &&
                !r.deletedAt,
            )
            .sort((a, b) => a.id.localeCompare(b.id))
            .map((r) => [...r.values]),
          profileRecords: store
            .data!.records.filter(
              (r) =>
                r.employeeId === employee.id &&
                r.section === 'employee' &&
                ['identity', 'phones'].includes(r.tab) &&
                !r.deletedAt,
            )
            .map((r) => ({ id: r.id, version: r.version })),
        }
      : {}),
    userId: employee.userId ?? '',
    extension: employee.extension ?? '',
    extensions: employee.extensions?.length
      ? employee.extensions
      : [employee.extension ?? ''],
    firstName: parts?.[0] ?? firstName ?? '',
    lastName: parts?.[1] ?? last.join(' '),
    personnelCode: employee.personnelCode,
    identificationCode: employee.identificationCode ?? '',
    employmentType: employee.kind,
    branch:
      (employee.companyScope === 'ALL' ? 'همه شرکت‌ها' : '') ||
      store.data!.branches.find(
        (item) => item.id === (employee.companyId ?? employee.branchId),
      )?.name ||
      '',
    unit: employee.unit,
    position: employee.position,
    grade: employee.grade,
    manager: employee.managerId
      ? (store.data!.employees.find((item) => item.id === employee.managerId)
          ?.name ?? employee.manager)
      : 'بدون مدیر مستقیم',
    startedAt: employee.startedAtValue,
    status: employee.status as NewEmployeeFormValue['status'],
  };
}
export function employeeOrganizationOptions(
  data: HrBootstrapDto,
  ownerBranchId?: string,
) {
  return hrCompanies(data).map((company) => {
    const options = hrReferenceOptions(
      data,
      'employee',
      'create',
      company.isHeadquarters
        ? (ownerBranchId ?? company.branchId)
        : company.branchId,
    );
    return {
      branch: company.name,
      units: options['واحد'] ?? [],
      positions: options['عنوان شغلی'] ?? [],
      grades: options['رده'] ?? [],
    };
  });
}
export function HrEmployeeEditor({
  employee,
  store,
  onClose,
  onSaved,
  preferredCompanyId,
}: {
  employee?: HrEmployeeDto | undefined;
  store: HrStore;
  onClose: () => void;
  onSaved?: (employee: HrEmployeeDto) => void;
  preferredCompanyId?: string;
}) {
  const photoUpload = useRef<{
    file: File;
    validUntil: string;
    branch: string;
    id: string;
  } | null>(null);
  const key = useRef(crypto.randomUUID());
  const [newReference, setNewReference] = useState<{
    kind: 'branches' | 'units' | 'positions';
    companyId?: string;
  } | null>(null);
  const [createdReference, setCreatedReference] = useState<{
    id: string;
    kind: 'branches' | 'units' | 'positions';
    value: string;
  }>();
  const references = useHrReferenceData(store);
  const external = useHrFormReferences(employee?.id);
  const profile = useHrEmployeeRecords(employee?.id, store.revision);
  const companies = hrCompanies(references.data);
  const preferredBase = companies.find((company) =>
    company.aliases.includes(preferredCompanyId ?? ''),
  );
  const preferredRecord = references.data.records.find(
    (r) =>
      r.id === preferredCompanyId &&
      r.section === 'organization' &&
      r.tab === 'branches',
  );
  const preferredBranch = store.data!.branches.find(
    (b) => b.id === preferredCompanyId,
  );
  const preferredCompany = preferredBase
    ? {
        ...preferredBase,
        ...(preferredRecord
          ? {
              branchId: preferredRecord.branchId,
              organizationBranchId: preferredRecord.id,
            }
          : preferredBranch
            ? { branchId: preferredBranch.id, organizationBranchId: '' }
            : {}),
      }
    : undefined;

  return (
    <>
      <NewEmployeeDialog
        personnelMode={store.data!.capabilities?.sensitive}
        cityOptions={references.data.records
          .filter(
            (record) =>
              record.section === 'employee' &&
              record.tab === 'identity' &&
              record.values[8] &&
              record.values[9],
          )
          .map((record) => ({
            province: record.values[8]!,
            city: record.values[9]!,
          }))}
        groupOptions={references.data.records
          .filter(
            (r) =>
              r.section === 'organization' &&
              r.tab === 'groups' &&
              r.status === 'فعال',
          )
          .map((r) => ({
            id: r.id,
            name: r.values[0] ?? '',
            branch:
              companies.find((c) => c.branchId === r.branchId)?.name ?? '',
          }))}
        onAddReference={(kind, branch) => {
          const companyId = companies.find(
            (company) => company.name === branch,
          )?.id;
          setNewReference({
            kind,
            ...(companyId ? { companyId } : {}),
          });
        }}
        createdReference={createdReference}
        userOptions={external.data?.users.map((u) => ({
          ...u,
          branches: companies
            .filter((c) => c.branchIds.some((id) => u.branchIds.includes(id)))
            .map((c) => c.name),
        }))}
        userOptionsError={external.error}
        referenceLoading={references.loading || profile.loading}
        referenceError={references.error || profile.error || ''}
        onRetryReferences={() => {
          profile.retry();
          void store.refresh().catch(() => undefined);
        }}
        lockAssignment={Boolean(employee)}
        existingPersonnelCodes={store
          .data!.employees.filter((item) => item.id !== employee?.id)
          .map((item) => item.personnelCode)}
        initialValue={
          employee
            ? {
                ...employeeFormValue(employee, {
                  ...store,
                  data: { ...store.data!, records: profile.records ?? [] },
                }),
                groupId:
                  references.data.records.find(
                    (r) =>
                      r.employeeId === employee.id &&
                      r.tab === 'groupMembers' &&
                      r.status === 'فعال',
                  )?.parentId ?? '',
              }
            : undefined
        }
        branchOptions={[
          ...(preferredCompany ? [preferredCompany.name] : []),
          ...companies
            .filter((c) => c.id !== preferredCompany?.id)
            .map((c) => c.name),
        ]}
        organizationOptions={employeeOrganizationOptions(
          references.data,
          employee?.branchId ?? preferredCompany?.branchId,
        )}
        managerOptions={store
          .data!.employees.filter((item) => item.id !== employee?.id)
          .map((item) => item.name)}
        onClose={onClose}
        onSubmit={async (value) => {
          const chosenCompany = companies.find(
            (item) => hrBranchKey(item.name) === hrBranchKey(value.branch),
          );
          const branch = chosenCompany;
          if (!branch) throw new Error('شرکت یا شعبه مجاز را انتخاب کنید.');
          const managers = store.data!.employees.filter(
            (item) => item.name === value.manager && item.id !== employee?.id,
          );
          const manager = managers[0];
          if (value.manager !== 'بدون مدیر مستقیم' && managers.length !== 1)
            throw new Error('مدیر مستقیم را از فهرست کارکنان انتخاب کنید.');
          let photoDocumentId: string | undefined;
          if (value.photoFile) {
            if (
              photoUpload.current?.file === value.photoFile &&
              photoUpload.current.branch === branch.branchId &&
              photoUpload.current.validUntil === value.photoValidUntil
            )
              photoDocumentId = photoUpload.current.id;
            else {
              const { archiveHrFile } = await import('./hr-file-archive');
              const document = await archiveHrFile({
                file: value.photoFile,
                validUntil: value.photoValidUntil,
                branchId: branch.branchId,
                entityId: key.current,
                title: `عکس پرسنلی ${value.firstName} ${value.lastName}`,
              });
              photoDocumentId = document.id;
              photoUpload.current = {
                validUntil: value.photoValidUntil ?? '',
                file: value.photoFile,
                branch: branch.branchId,
                id: document.id,
              };
            }
          }
          const input = {
            personnelCode: value.personnelCode.trim(),
            extension: value.extension?.trim() ?? '',
            extensions: (value.extensions ?? [value.extension ?? ''])
              .map((item) => item.trim())
              .filter(Boolean),
            ...(value.identityValues
              ? {
                  identityValues: value.identityValues,
                  contactValues: value.contactValues ?? [],
                }
              : {}),
            ...(photoDocumentId ? { photoDocumentId } : {}),
            groupId: value.groupId || null,
            userId: value.userId || null,
            ...employeeCompanyAssignment(branch, employee),
            firstName: value.firstName,
            lastName: value.lastName,
            name: `${value.firstName} ${value.lastName}`.trim(),
            kind: value.employmentType,
            unit: value.unit,
            position: value.position,
            ...(references.data.jobTitles?.find(
              (title) =>
                title.name === value.position && title.status === 'فعال',
            )
              ? {
                  jobTitleId: references.data.jobTitles.find(
                    (title) =>
                      title.name === value.position && title.status === 'فعال',
                  )!.id,
                }
              : {}),
            grade: value.grade,
            managerId: manager?.id ?? null,
            startedAtValue: value.startedAt,
            status: value.status,
          };
          const saved = employee
            ? await hrApi.employees.update(employee.id, {
                extension: input.extension,
                extensions: input.extensions,
                personnelCode: value.personnelCode.trim(),
                ...(value.branch !==
                (employee.companyName ||
                  store.data!.branches.find((b) => b.id === employee.branchId)
                    ?.name ||
                  '')
                  ? {
                      branchId: input.branchId,
                      organizationBranchId: input.organizationBranchId ?? null,
                    }
                  : {}),
                ...(value.identityValues
                  ? {
                      identityValues: value.identityValues,
                      contactValues: value.contactValues ?? [],
                      profileRecords: value.profileRecords ?? [],
                    }
                  : {}),
                ...(photoDocumentId ? { photoDocumentId } : {}),
                groupId: input.groupId,
                firstName: input.firstName,
                lastName: input.lastName,
                name: input.name,
                kind: input.kind,
                ...(input.unit !== employee.unit ||
                value.branch !==
                  (employee.companyName ||
                    store.data!.branches.find((b) => b.id === employee.branchId)
                      ?.name ||
                    '')
                  ? { unit: input.unit }
                  : {}),
                ...(input.position !== employee.position
                  ? {
                      position: input.position,
                      ...(input.jobTitleId
                        ? { jobTitleId: input.jobTitleId }
                        : {}),
                    }
                  : {}),
                ...(input.grade !== employee.grade
                  ? { grade: input.grade }
                  : {}),
                ...(input.managerId !== employee.managerId
                  ? { managerId: input.managerId }
                  : {}),
                status: input.status,
                ...(input.userId !== employee.userId
                  ? { userId: input.userId }
                  : {}),
                version: employee.version,
              })
            : await hrApi.employees.create(input, key.current);
          await store.mutated();
          store.rememberEmployee(saved);
          onSaved?.(saved);
          onClose();
        }}
      />
      {newReference ? (
        <HrRecordForm
          allowInlineCreate={false}
          target={{
            source: {
              section: 'organization',
              tab: newReference.kind,
              label:
                newReference.kind === 'branches'
                  ? 'شرکت و شعبه'
                  : newReference.kind === 'units'
                    ? 'واحد سازمانی'
                    : 'عنوان‌های شغلی',
              action:
                newReference.kind === 'branches'
                  ? 'افزودن شعبه'
                  : newReference.kind === 'units'
                    ? 'افزودن واحد'
                    : 'افزودن عنوان شغلی',
            },
            ...(newReference.companyId
              ? { preferredCompanyId: newReference.companyId }
              : {}),
          }}
          store={store}
          onClose={() => setNewReference(null)}
          onSaved={(record) => {
            setCreatedReference({
              id: record.id,
              kind: newReference.kind,
              value:
                newReference.kind === 'positions'
                  ? record.values[1] || record.values[0] || ''
                  : (record.values[0] ?? ''),
            });
            setNewReference(null);
          }}
        />
      ) : null}
    </>
  );
}
export function HrEmployees({
  store,
  onProfile,
}: {
  store: HrStore;
  onProfile: (employee: HrEmployeeDto) => void;
}) {
  const [query, setQuery] = useState('');
  const [groupId, setGroupId] = useState('');
  const [sort, setSort] = useState('code');
  const references = useHrReferenceData(store);
  const members = useMemo(
    () =>
      references.data.records
        .filter(
          (r) =>
            r.section === 'organization' &&
            r.tab === 'groupMembers' &&
            r.parentId === groupId &&
            !r.deletedAt &&
            r.status === 'فعال',
        )
        .map((r) => r.employeeId),
    [references.data.records, groupId],
  );
  const [branch, setBranch] = useState('');
  const [unit, setUnit] = useState('');
  const [status, setStatus] = useState('فعال');
  const [range, setRange] = useState({ from: '', to: '' });
  const [editing, setEditing] = useState<HrEmployeeDto | null | undefined>(
    undefined,
  );
  const [removing, setRemoving] = useState<HrEmployeeDto | null>(null);
  const selectedCompany = useMemo(
    () => hrCompanies(store.data!).find((c) => c.id === branch),
    [store.data, branch],
  );
  const filtered = useMemo(
    () =>
      store
        .data!.employees.filter(
          (item) =>
            (!groupId || members.includes(item.id)) &&
            (!branch ||
              selectedCompany?.isHeadquarters ||
              item.companyScope === 'ALL' ||
              selectedCompany?.aliases.includes(
                item.companyId ?? item.branchId,
              )) &&
            (!unit || item.unit === unit) &&
            (!status || hrStatusText(item.status) === status) &&
            (!query ||
              normalizeHrText(
                `${item.name} ${item.personnelCode} ${item.position} ${item.extension ?? ''}`,
              ).includes(normalizeHrText(query))) &&
            (!range.from || item.startedAtValue >= range.from) &&
            (!range.to || item.startedAtValue <= range.to),
        )
        .sort((a, b) =>
          (sort === 'name' ? a.name : a.personnelCode).localeCompare(
            sort === 'name' ? b.name : b.personnelCode,
            'fa',
            { numeric: true },
          ),
        ),
    [
      store.data,
      branch,
      selectedCompany,
      unit,
      status,
      query,
      range,
      sort,
      groupId,
      members,
    ],
  );
  const dataset = employeeDataset(
    filtered,
    store.data!.branches,
    references.data.records,
  );
  const selection = useHrRowSelection(
    JSON.stringify([query, branch, unit, status, range, groupId, sort]),
  );
  const exportDataset = selectedHrDataset(dataset, selection.selectedIds);
  return (
    <div className={ui.spaced}>
      <header className={ui.heading}>
        <div>
          <h1>کارکنان</h1>
          <p>پرونده شخصی، جایگاه سازمانی و وضعیت همکاری کارکنان</p>
        </div>
      </header>
      <HrRangeBar
        onApply={(from, to) => setRange({ from, to })}
        actions={
          <>
            <HrSelectionSummary
              count={exportDataset.rows.length}
              onClear={() => selection.onSelectionChange(new Set())}
            />
            <HrExportButton data={exportDataset} name="hr-employees" />
            <HrPdfButton data={exportDataset} title="کارکنان" />
            {store.data!.capabilities.write ? (
              <HrButton primary onClick={() => setEditing(null)}>
                کارمند جدید
              </HrButton>
            ) : null}
          </>
        }
      />
      {references.error ? <p role="alert">{references.error}</p> : null}
      <HrPanel title="فهرست کارکنان">
        <div
          className="mb-4 flex gap-2 rounded-xl bg-muted p-1"
          role="group"
          aria-label="گروه کارکنان"
        >
          {[
            { value: 'فعال', label: 'کارکنان فعلی' },
            { value: 'غیرفعال', label: 'کارکنان سابق' },
          ].map((tab) => (
            <button
              key={tab.value}
              type="button"
              aria-pressed={status === tab.value}
              onClick={() => setStatus(tab.value)}
              className={`flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${status === tab.value ? 'bg-background text-primary shadow-sm' : 'text-muted-foreground hover:bg-background/50'}`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className={ui.filters}>
          <label>
            جست‌وجو
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="نام، کد پرسنلی یا عنوان شغلی"
            />
          </label>
          <PhoneFilterToggle
            active={
              [groupId, sort !== 'code', branch, unit].filter(Boolean).length
            }
          />
          <label>
            گروه
            <NativeSearchSelect
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
            >
              <option value="">همه گروه‌ها</option>
              {references.data.records
                .filter(
                  (r) =>
                    r.section === 'organization' &&
                    r.tab === 'groups' &&
                    !r.deletedAt &&
                    r.status === 'فعال',
                )
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.values[0]}
                  </option>
                ))}
            </NativeSearchSelect>
          </label>
          <label>
            مرتب‌سازی بر اساس
            <NativeSearchSelect
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="code">کد پرسنلی</option>
              <option value="name">اسم و فامیل</option>
            </NativeSearchSelect>
          </label>
          <label>
            شرکت / شعبه
            <NativeSearchSelect
              value={branch}
              onChange={(event) => {
                setBranch(event.target.value);
                setUnit('');
              }}
            >
              <option value="">همه شرکت‌های مجاز</option>
              {hrCompanies(store.data!).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </NativeSearchSelect>
          </label>
          <label>
            واحد
            <NativeSearchSelect
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
            >
              <option value="">همه واحدها</option>
              {Array.from(
                new Set(
                  store
                    .data!.employees.filter(
                      (item) =>
                        !branch ||
                        selectedCompany?.isHeadquarters ||
                        item.companyScope === 'ALL' ||
                        selectedCompany?.aliases.includes(
                          item.companyId ?? item.branchId,
                        ),
                    )
                    .map((item) => item.unit),
                ),
              ).map((item) => (
                <option key={item}>{item}</option>
              ))}
            </NativeSearchSelect>
          </label>
          <HrButton
            onClick={() => {
              setQuery('');
              setGroupId('');
              setSort('code');
              setBranch('');
              setUnit('');
            }}
          >
            پاک‌کردن فیلتر
          </HrButton>
        </div>
        <HrTable
          data={dataset}
          phoneSummary={['شرکت و واحد', 'وضعیت']}
          {...selection}
          onOpen={(index) => onProfile(filtered[index]!)}
          {...(store.data!.capabilities.write
            ? {
                onEdit: (index: number) => setEditing(filtered[index]!),
                onDelete: (index: number) => setRemoving(filtered[index]!),
              }
            : {})}
        />
      </HrPanel>
      {editing !== undefined ? (
        <HrEmployeeEditor
          employee={editing ?? undefined}
          store={store}
          onClose={() => setEditing(undefined)}
        />
      ) : null}
      {removing ? (
        <HrConfirmDelete
          title={removing.name}
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await hrApi.employees.remove(removing.id, removing.version);
            await store.mutated();
          }}
        />
      ) : null}
    </div>
  );
}
