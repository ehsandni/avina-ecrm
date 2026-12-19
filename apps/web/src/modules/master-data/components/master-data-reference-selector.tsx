'use client';
import { masterDataDisplayCode } from '@/lib/master-data-display-code';

import { referenceDisplayName } from '@/i18n/reference-name';
import { useDisplayLanguage } from '@/i18n/locale-context';

import type { MasterDataRecord } from '@nora/contracts';
import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { SearchCombobox } from '@/components/ui/search-combobox';
import { Checkbox, Input } from '@/components/ui/form-controls';
import { Alert, Badge, EmptyState, Skeleton } from '@/components/ui/surfaces';
import { masterDataApi, MasterDataApiError } from '../api/client';
import { MasterDataClearSelection } from './master-data-clearable-field';
import {
  hasOrganizationRole,
  mapReferenceOption,
  ORGANIZATION_ROLE_OPTIONS,
  resolveReferenceSelectorState,
  toggleOrganizationRole,
  type ReferenceFieldConfig,
  type ReferenceSelectorState,
} from '../model/reference-fields';

export function MasterDataReferenceSelector({
  ariaDescribedby,
  config,
  disabled,
  id,
  label = 'انتخاب',
  onChange,
  required,
  value,
  scopeValue,
  refreshKey = 0,
  onManage,
  createOnlyWhenEmpty = false,
  alwaysShowCreate = false,
  invalid = false,
}: {
  ariaDescribedby?: string;
  config: ReferenceFieldConfig;
  disabled: boolean;
  id: string;
  label?: string;
  onChange: (value: string) => void;
  required?: boolean;
  value: string;
  scopeValue?: string;
  refreshKey?: number;
  onManage?: (record?: MasterDataRecord, query?: string) => void;
  createOnlyWhenEmpty?: boolean;
  alwaysShowCreate?: boolean;
  closeOnSelect?: boolean;
  invalid?: boolean;
}) {
  const language = useDisplayLanguage();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<readonly MasterDataRecord[]>([]);
  const [savedSelection, setSavedSelection] = useState<MasterDataRecord | null>(
    null,
  );
  const [state, setState] = useState<ReferenceSelectorState>('idle');
  const lookupState = state;
  const lookupKey = JSON.stringify([
    config.target,
    config.requiredRole,
    config.scopeField,
    scopeValue,
    query,
    refreshKey,
  ]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  useEffect(() => {
    if (config.multiple || config.payload !== 'id' || !value) return;
    let active = true;
    void masterDataApi
      .detail(config.target, value)
      .then(({ data }) => {
        if (
          active &&
          (!config.scopeField ||
            !scopeValue ||
            String(data.attributes[config.scopeField] ?? '') === scopeValue)
        )
          setSavedSelection(data);
      })
      .catch(() => {
        if (active) setSavedSelection(null);
      });
    return () => {
      active = false;
    };
  }, [
    config.multiple,
    config.payload,
    config.target,
    config.scopeField,
    scopeValue,
    value,
    refreshKey,
  ]);

  useEffect(() => {
    if (config.scopeField === 'organizationId' && !scopeValue) return;
    if (!expanded || disabled) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setState(resolveReferenceSelectorState({ loading: true }));
      try {
        const response = await masterDataApi.list(config.target, {
          search: query,
          status: 'active',
          sortBy: 'name',
          sortDirection: 'asc',
          page: 1,
          pageSize: 100,
          ...(config.scopeField && scopeValue
            ? { [config.scopeField]: scopeValue }
            : {}),
        });
        if (!active) return;
        const compatible = response.data.filter((record) =>
          hasOrganizationRole(record, config.requiredRole),
        );
        setLoadedKey(lookupKey);
        setOptions(compatible);
        setState(
          resolveReferenceSelectorState({ optionCount: compatible.length }),
        );
      } catch (error) {
        if (!active) return;
        setLoadedKey(lookupKey);
        setOptions([]);
        setState(
          resolveReferenceSelectorState({
            errorStatus:
              error instanceof MasterDataApiError ? error.status : 500,
          }),
        );
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    config.requiredRole,
    config.target,
    config.scopeField,
    scopeValue,
    refreshKey,
    query,
    expanded,
    disabled,
    lookupKey,
  ]);

  const selected = useMemo(
    () =>
      options.find((record) => mapReferenceOption(config, record) === value) ??
      (savedSelection && mapReferenceOption(config, savedSelection) === value
        ? savedSelection
        : undefined),
    [config, options, value, savedSelection],
  );
  const selectedValues = useMemo(
    () =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    [value],
  );
  const selectedOptions = useMemo(
    () =>
      options.filter((record) =>
        selectedValues.includes(mapReferenceOption(config, record)),
      ),
    [config, options, selectedValues],
  );
  const canCreateReference =
    Boolean(onManage) &&
    (alwaysShowCreate ||
      (Boolean(query.trim()) &&
        (!createOnlyWhenEmpty || lookupState === 'empty')));

  function choose(optionValue: string) {
    if (!config.multiple) {
      onChange(optionValue);
      setSavedSelection(
        options.find(
          (record) => mapReferenceOption(config, record) === optionValue,
        ) ?? null,
      );
      setQuery('');
      setExpanded(false);
      return;
    }
    onChange(
      selectedValues.includes(optionValue)
        ? selectedValues.filter((item) => item !== optionValue).join(',')
        : [...selectedValues, optionValue].join(','),
    );
  }

  if (disabled) {
    return (
      <div className="rounded-xl border border-input bg-muted/40 px-3 py-2.5 text-sm">
        {config.multiple
          ? selectedOptions.length
            ? selectedOptions
                .map(
                  (record) =>
                    `${referenceDisplayName(record, language)} (${masterDataDisplayCode(record)})`,
                )
                .join('، ')
            : selectedValues.length
              ? `${selectedValues.length.toLocaleString('fa-IR')} مرجع ثبت‌شده`
              : '—'
          : selected
            ? `${selected.name} (${selected.code})`
            : value
              ? 'مرجع ثبت‌شده'
              : '—'}
      </div>
    );
  }

  if (config.scopeField === 'organizationId' && !scopeValue)
    return (
      <p className="text-sm text-muted-foreground">
        ابتدا سازمان را انتخاب کنید.
      </p>
    );

  return (
    <div
      className="relative space-y-2"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setExpanded(false);
      }}
    >
      {onManage && (canCreateReference || (!config.multiple && selected)) ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canCreateReference ? (
            <Button
              onClick={() => onManage(undefined, query.trim())}
              size="sm"
              type="button"
              variant="outline"
            >
              {config.target === 'organizations'
                ? 'ثبت سازمان جدید'
                : config.target === 'organization-contacts'
                  ? 'افزودن مخاطب'
                  : config.target === 'meal-services'
                    ? 'افزودن وعده/سرویس'
                    : config.target === 'room-types'
                      ? 'افزودن نوع اتاق'
                      : config.target === 'facilities'
                        ? 'افزودن امکان'
                        : 'افزودن خدمت'}
            </Button>
          ) : null}
          {!config.multiple && selected ? (
            <Button
              onClick={() => onManage(selected)}
              size="sm"
              type="button"
              variant="ghost"
            >
              {config.target === 'organizations'
                ? 'ویرایش سازمان و نوع شخصیت'
                : 'ویرایش مخاطب'}
            </Button>
          ) : null}
          {config.target === 'organizations' && selected ? (
            <Badge>
              نوع شخصیت:{' '}
              {selected.attributes.personType === 'NATURAL'
                ? 'حقیقی'
                : selected.attributes.personType === 'LEGAL'
                  ? 'حقوقی'
                  : 'ثبت نشده'}
            </Badge>
          ) : null}
        </div>
      ) : null}
      {value ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/20 bg-primary/5 p-2">
          <div className="flex flex-wrap gap-1.5">
            {config.multiple ? (
              selectedOptions.length ? (
                selectedOptions.map((record) => (
                  <Badge
                    key={record.id}
                  >{`${referenceDisplayName(record, language)} · ${masterDataDisplayCode(record)}`}</Badge>
                ))
              ) : (
                <Badge>
                  {selectedValues.length.toLocaleString('fa-IR')} مرجع انتخاب
                  شده
                </Badge>
              )
            ) : (
              <Badge>
                {selected
                  ? `${selected.name} · ${selected.code}`
                  : 'مرجع انتخاب شده'}
              </Badge>
            )}
          </div>
          <MasterDataClearSelection
            controlId={id}
            label={label}
            value={value}
            onClear={() => {
              onChange('');
              setQuery('');
              setExpanded(true);
            }}
          />
        </div>
      ) : null}
      {!config.multiple ? (
        <SearchCombobox
          id={id}
          label={label}
          value={value}
          selectedLabel={selected?.name}
          required={required}
          describedBy={ariaDescribedby}
          invalid={invalid}
          remote
          options={options.map((record) => ({
            value: mapReferenceOption(config, record),
            label: referenceDisplayName(record, language),
          }))}
          onSearchChange={setQuery}
          onOpenChange={setExpanded}
          loading={
            loadedKey !== lookupKey || state === 'loading' || state === 'idle'
          }
          error={
            state === 'forbidden'
              ? 'مجوز مشاهده اطلاعات پایه ندارید.'
              : state === 'error'
                ? 'دریافت اطلاعات پایه ناموفق بود.'
                : undefined
          }
          onValueChange={choose}
        />
      ) : (
        <>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="absolute end-3 top-3.5 size-4 text-muted-foreground"
            />
            <Input
              aria-describedby={ariaDescribedby}
              aria-autocomplete="list"
              aria-controls={`${id}-options`}
              aria-expanded={expanded}
              aria-invalid={invalid}
              aria-required={required || undefined}
              className="pe-10"
              data-search-select="true"
              id={id}
              onFocus={() => setExpanded(true)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && expanded) {
                  event.stopPropagation();
                  setExpanded(false);
                }
              }}
              onChange={(event) => {
                setQuery(event.target.value);
                setExpanded(true);
              }}
              placeholder={
                config.target === 'room-types'
                  ? 'نام نوع اتاق را بنویسید'
                  : 'جست‌وجوی عنوان یا کد'
              }
              role="combobox"
              value={
                expanded
                  ? query
                  : !config.multiple
                    ? (selected?.name ?? '')
                    : ''
              }
            />
          </div>
          <div
            hidden={!expanded}
            aria-multiselectable={config.multiple || undefined}
            className="absolute z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-border bg-popover p-2 shadow-xl"
            id={`${id}-options`}
            role="listbox"
          >
            {lookupState === 'idle' ? (
              <p
                className="px-3 py-4 text-sm text-muted-foreground"
                role="status"
              >
                برای نمایش گزینه‌ها، عنوان یا کد را جست‌وجو کنید.
              </p>
            ) : lookupState === 'loading' ? (
              <div aria-label="در حال بارگذاری گزینه‌ها" className="space-y-2">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : lookupState === 'forbidden' ? (
              <Alert
                description="مجوز master_data.read برای دریافت گزینه‌های این فیلد لازم است."
                title="دسترسی انتخاب مرجع وجود ندارد"
                tone="error"
              />
            ) : lookupState === 'error' ? (
              <Alert
                description="دریافت گزینه‌ها از Backend ناموفق بود؛ جست‌وجو را دوباره تغییر دهید."
                title="خطای دریافت مرجع"
                tone="error"
              />
            ) : lookupState === 'empty' ? (
              <EmptyState
                description="مرجع فعال و سازگار با این فیلد پیدا نشد."
                title="گزینه‌ای وجود ندارد"
              />
            ) : (
              <div className="grid gap-1">
                {options.map((record) => {
                  const optionValue = mapReferenceOption(config, record);
                  const optionSelected = config.multiple
                    ? selectedValues.includes(optionValue)
                    : optionValue === value;
                  return (
                    <button
                      aria-selected={optionSelected}
                      className="rounded-lg px-3 py-2 text-start text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-selected:bg-primary aria-selected:text-primary-foreground"
                      key={record.id}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => choose(optionValue)}
                      role="option"
                      type="button"
                    >
                      <span className="font-semibold">
                        {referenceDisplayName(record, language)}
                      </span>
                      {config.target === 'organization-contacts' ? (
                        <span className="ms-2 text-xs" dir="ltr">
                          {String(
                            record.attributes.phoneMasked ||
                              record.attributes.emailMasked ||
                              '—',
                          )}
                        </span>
                      ) : null}
                      <span className="ms-2 font-mono text-xs" dir="ltr">
                        {masterDataDisplayCode(record)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function OrganizationRoleSelector({
  ariaDescribedby,
  disabled,
  id,
  onChange,
  required,
  invalid,
  value,
}: {
  ariaDescribedby?: string;
  disabled: boolean;
  id: string;
  onChange: (value: string) => void;
  required?: boolean;
  invalid?: boolean;
  value: string;
}) {
  const selected = new Set(value.split(',').filter(Boolean));
  return (
    <fieldset
      aria-describedby={ariaDescribedby}
      aria-invalid={invalid}
      aria-required={required || undefined}
      className="grid gap-2 rounded-xl border border-border p-3"
    >
      <legend className="px-1 text-xs font-semibold text-muted-foreground">
        یک یا چند Role را انتخاب کنید
      </legend>
      {value && !disabled ? (
        <div className="flex justify-end">
          <MasterDataClearSelection
            controlId={id}
            label="نقش‌های انتخاب‌شده"
            value={value}
            onClear={() => onChange('')}
          />
        </div>
      ) : null}
      {ORGANIZATION_ROLE_OPTIONS.map(([code, label], index) => (
        <label className="flex items-center gap-2 text-sm" key={code}>
          <Checkbox
            id={index === 0 ? id : `${id}-${code}`}
            checked={selected.has(code)}
            disabled={disabled}
            onCheckedChange={(checked) =>
              onChange(toggleOrganizationRole(value, code, checked === true))
            }
          />
          <span>{label}</span>
          <span
            className="font-mono text-[10px] text-muted-foreground"
            dir="ltr"
          >
            {code}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
