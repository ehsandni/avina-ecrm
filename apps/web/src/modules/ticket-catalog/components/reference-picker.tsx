'use client';
import { currencySymbol } from '@/lib/currency-symbol';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui';
import { SearchCombobox } from '@/components/ui/search-combobox';
import {
  asReference,
  listReferences,
  ReferenceApiError,
  type PublishedResource,
} from '../api/references';
import type { Reference } from '../model/catalog';
export function ticketReferenceDisplayName(
  reference: Pick<Reference, 'name'> &
    Partial<Pick<Reference, 'kind' | 'code' | 'model'>>,
) {
  if (reference.kind === 'currency' && reference.code)
    return currencySymbol(reference.code);
  const name = reference.name.trim();
  const model = reference.model?.trim();
  if (reference.kind !== 'aircraft' || !model) return name;
  const key = (value: string) =>
    value
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s\-_–—]+/g, '');
  return key(name).endsWith(key(model)) ? name : `${name} ${model}`.trim();
}
export function ReferencePicker({
  id,
  label,
  resource,
  value,
  onSelect,
  countryId,
  allowAnyCityCountry = false,
  cityId,
  readOnly = false,
  required = false,
}: {
  id: string;
  label: string;
  resource: PublishedResource;
  value: Reference | undefined;
  onSelect: (value: Reference | undefined) => void;
  countryId?: string;
  allowAnyCityCountry?: boolean;
  cityId?: string;
  readOnly?: boolean;
  required?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(''),
    [attempt, setAttempt] = useState(0);
  const needsCountry =
    resource === 'airports' || (resource === 'cities' && !allowAnyCityCountry);
  const enabled = !readOnly && (!needsCountry || Boolean(countryId));
  const key = JSON.stringify([resource, search, countryId, cityId, attempt]);
  const [result, setResult] = useState<{
    key: string;
    rows: Reference[];
    error?: string;
  }>();
  useEffect(() => {
    if (!open || !enabled) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      const references = listReferences(resource, search, 1, abort.signal, {
        ...(countryId ? { countryId } : {}),
        ...(cityId ? { cityId } : {}),
      });
      const preferredCountries =
        resource === 'countries' && !search.trim()
          ? Promise.all(
              ['IR', 'TR'].map(async (code) => {
                const response = await listReferences(
                  resource,
                  code,
                  1,
                  abort.signal,
                );
                return response.data.find((country) => country.code === code);
              }),
            )
          : Promise.resolve([]);
      void Promise.all([references, preferredCountries])
        .then(([response, preferred]) => {
          if (abort.signal.aborted) return;
          setResult({
            key,
            rows: [
              ...preferred.filter((record) => record !== undefined),
              ...response.data.filter(
                (record) =>
                  !preferred.some((country) => country?.id === record.id),
              ),
            ]
              .map(asReference)
              .filter((item): item is Reference => Boolean(item))
              .filter(
                (item) =>
                  (!needsCountry || item.countryId === countryId) &&
                  (resource !== 'airports' ||
                    !cityId ||
                    item.cityId === cityId),
              )
              .slice(0, 6),
          });
        })
        .catch((error: unknown) => {
          if (!abort.signal.aborted)
            setResult({
              key,
              rows: [],
              error:
                error instanceof ReferenceApiError &&
                error.state === 'forbidden'
                  ? 'مجوز دریافت اطلاعات پایه ندارید (403).'
                  : error instanceof ReferenceApiError &&
                      error.state === 'unauthorized'
                    ? 'برای دریافت اطلاعات وارد شوید (401).'
                    : 'دریافت اطلاعات پایه ناموفق بود؛ دوباره تلاش کنید.',
            });
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [open, enabled, resource, search, countryId, cityId, key, needsCountry]);
  const current = result?.key === key ? result : undefined;
  return (
    <div className="min-w-0 space-y-2">
      <label className="text-sm font-semibold" htmlFor={id}>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </label>
      <div className="flex min-w-0 items-start gap-2">
        <div className="min-w-0 flex-1">
          <SearchCombobox
            id={id}
            label={label}
            required={required}
            value={value?.id ?? ''}
            selectedLabel={
              value ? ticketReferenceDisplayName(value) : undefined
            }
            disabled={!enabled}
            remote
            {...(resource === 'aircraft-types'
              ? { minDropdownWidth: 240 }
              : {})}
            options={(current?.rows ?? []).map((row) => ({
              value: row.id,
              label: ticketReferenceDisplayName(row),
            }))}
            onSearchChange={setSearch}
            onOpenChange={setOpen}
            loading={!current}
            error={current?.error}
            footer={
              current?.error ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setAttempt((n) => n + 1)}
                >
                  تلاش دوباره
                </Button>
              ) : undefined
            }
            placeholder={
              needsCountry && !countryId
                ? 'ابتدا کشور را انتخاب کنید'
                : 'جست‌وجو و انتخاب…'
            }
            onValueChange={(id) =>
              onSelect(current?.rows.find((row) => row.id === id))
            }
          />
        </div>
        {value && !readOnly ? (
          <Button
            type="button"
            variant="ghost"
            aria-label={'پاک‌کردن ' + label}
            onClick={() => onSelect(undefined)}
          >
            پاک
          </Button>
        ) : null}
      </div>
    </div>
  );
}
