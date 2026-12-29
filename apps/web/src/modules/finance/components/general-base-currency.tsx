'use client';
import { useState, useEffect, useRef, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { MasterDataRecord } from '@nora/contracts';
import { masterDataApi } from '@/modules/master-data/api/client';
import { useAccessPermissions } from '@/modules/iam/access-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { useRouter, useSearchParams } from 'next/navigation';

import {
  currencySymbolCatalogue,
  currencyRoundingLabels,
} from '../accounting-currency-symbols';
import { SearchCombobox } from '@/components/ui/search-combobox';
import { GeneralCurrencyRegister } from './general-currency-register';
const root = '/finance/accounting/general/base-information';
const symbolOptions = currencySymbolCatalogue.map(([value, name, codes]) => ({
  value,
  label: (
    <>
      <bdi>{value}</bdi> — {name}
    </>
  ),
  searchText: codes,
}));
const customOption = { value: '__custom__', label: 'وارد کردن علامت دلخواه' };

const fields = [
  ['name', 'عنوان'],
  ['minorName', 'عنوان واحد فرعی'],
  ['englishName', 'عنوان به زبان دوم'],
  ['minorEnglishName', 'عنوان واحد فرعی به زبان دوم'],
  ['exchangeUnit', 'واحد مبادله'],
  ['decimalDigits', 'تعداد ارقام اعشار'],
  ['roundingMethod', 'روش گرد کردن'],
  ['symbol', 'علامت'],
  ['abbreviation', 'حروف اختصاری'],
] as const;
const required = new Set([
  'name',
  'abbreviation',
  'symbol',
  'exchangeUnit',
  'roundingMethod',
]);
export function GeneralCurrencyPage({ list }: { list: boolean }) {
  const params = useSearchParams(),
    router = useRouter(),
    id = params.get('recordId');
  const permissions = useAccessPermissions();
  const full = !!permissions?.includes('master_data.read');
  const detail = useQuery({
    queryKey: ['accounting', 'general-currency', id, full],
    queryFn: () =>
      masterDataApi.detail('currencies', id!, full ? undefined : 'accounting'),
    enabled: !list && !!id,
  });
  const go = (target: string, record?: string) => {
    const q = new URLSearchParams();
    if (params.get('bookId')) q.set('bookId', params.get('bookId')!);
    if (record) q.set('recordId', record);
    router.push(root + '/' + target + (q.size ? '?' + q : ''));
  };
  if (!list) {
    if (id && detail.isPending) return <p role="status">در حال دریافت ارز…</p>;
    if (id && detail.isError) return <p role="alert">{detail.error.message}</p>;
    return (
      <CurrencyForm
        key={id ?? 'new'}
        record={detail.data?.data}
        canSave={
          full &&
          !!permissions?.includes(
            id ? 'master_data.update' : 'master_data.create',
          )
        }
        onList={() => go('lists/currencies')}
        onOpen={(id) => go('currency', id)}
      />
    );
  }
  return (
    <GeneralCurrencyRegister
      full={full}
      canCreate={full && !!permissions?.includes('master_data.create')}
      canExport={!!permissions?.includes('finance.export')}
      onOpen={(id) => go('currency', id)}
    />
  );
}
function CurrencyForm({
  record,
  canSave,
  onList,
  onOpen,
}: {
  record: MasterDataRecord | undefined;
  canSave: boolean;
  onList: () => void;
  onOpen: (id: string) => void;
}) {
  const initial: Record<string, string> = {};
  for (const [key] of fields)
    initial[key] =
      key === 'name'
        ? (record?.name ?? '')
        : key === 'abbreviation'
          ? String(record?.attributes.abbreviation || record?.code || '')
          : String(
              record?.attributes[key] ??
                (
                  {
                    exchangeUnit: '1',
                    decimalDigits: '0',
                    roundingMethod: 'AUTO',
                  } as Record<string, string>
                )[key] ??
                '',
            );
  initial.code = record?.code ?? '';
  initial.accountingNote = String(record?.attributes.accountingNote ?? '');
  const [values, setValues] = useState(initial),
    [customSymbol, setCustomSymbol] = useState(
      !!initial.symbol &&
        !symbolOptions.some((option) => option.value === initial.symbol),
    ),
    [notes, setNotes] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false);
  const pending = useRef(false),
    version = useRef(record?.version),
    cache = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (canSave && !pending.current) formRef.current?.requestSubmit();
      }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [canSave]);
  function change(key: string, value: string) {
    setSaved(false);
    setValues((v) => ({ ...v, [key]: value }));
  }
  const abbreviation = (values.abbreviation ?? '').trim();
  const needsPostingCode = !!abbreviation && !/^[a-z]{3}$/i.test(abbreviation);
  async function save(e: FormEvent) {
    e.preventDefault();
    const mode = (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
      'value',
    );
    if (!canSave || pending.current) return;
    const payload = {
      ...values,
      abbreviation,
      code:
        record?.code ??
        (needsPostingCode ? (values.code ?? '') : abbreviation)
          .trim()
          .toUpperCase(),
    };
    if (
      !/^[A-Z]{3}$/.test(payload.code) ||
      [...required].some((k) => !values[k]?.trim())
    ) {
      setNotes(false);
      setError(
        'عنوان، علامت، واحد مبادله، روش گرد کردن و کد سه‌حرفی ارز را وارد کنید.',
      );
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const response = record
        ? await masterDataApi.update('currencies', record.id, {
            version: version.current!,
            values: payload,
          })
        : await masterDataApi.create('currencies', { values: payload });
      version.current = response.data.version;
      await cache.invalidateQueries({ queryKey: ['accounting'] });
      setSaved(true);
      if (mode === 'close') onList();
      else if (mode === 'new') {
        onOpen('');
        setCustomSymbol(false);
        setValues({
          ...Object.fromEntries(fields.map(([key]) => [key, ''])),
          code: '',
          exchangeUnit: '1',
          decimalDigits: '0',
          roundingMethod: 'AUTO',
          accountingNote: '',
        });
        setNotes(false);
      } else if (!record) onOpen(response.data.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ثبت ارز ناموفق بود.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <form ref={formRef} dir="rtl" className="space-y-3" onSubmit={save}>
      <h2>معرفی ارز</h2>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <Button disabled={!canSave || busy} type="submit">
          ذخیره
        </Button>
        <Button disabled={!canSave || busy} type="submit" value="new">
          ذخیره و جدید
        </Button>
        <Button disabled={!canSave || busy} type="submit" value="close">
          ذخیره و بستن
        </Button>
        <Button
          type="button"
          disabled={busy}
          variant="outline"
          onClick={onList}
        >
          فهرست ارز
        </Button>
      </div>
      <div className="flex flex-wrap gap-2 border-b pb-2">
        <Button
          type="button"
          variant="outline"
          aria-pressed={!notes}
          onClick={() => setNotes(false)}
        >
          اطلاعات اصلی
        </Button>
        <Button
          type="button"
          variant="outline"
          aria-pressed={notes}
          onClick={() => setNotes(true)}
        >
          یادداشت
        </Button>
      </div>
      {notes ? (
        <label className="grid gap-1">
          یادداشت
          <textarea
            maxLength={2000}
            className="border p-2"
            disabled={!canSave || busy}
            value={values.accountingNote}
            onChange={(e) => change('accountingNote', e.target.value)}
          />
        </label>
      ) : (
        <fieldset
          data-erp-currency-form=""
          disabled={!canSave || busy}
          className="grid gap-x-8 gap-y-1.5 border bg-slate-50 p-3 md:grid-cols-2"
        >
          {fields.map(([k, l]) => (
            <label
              key={k}
              className="grid grid-cols-1 items-center gap-2 text-xs sm:grid-cols-[8rem_minmax(0,1fr)]"
            >
              <span>
                {l}
                {required.has(k) ? ' *' : ''}
              </span>
              {k === 'roundingMethod' ? (
                <select
                  className="h-7 border bg-white px-2"
                  value={values[k]}
                  onChange={(e) => change(k, e.target.value)}
                >
                  {Object.entries(currencyRoundingLabels).map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              ) : k === 'symbol' ? (
                <div className="min-w-0">
                  <SearchCombobox
                    value={
                      customSymbol ? customOption.value : (values.symbol ?? '')
                    }
                    options={[...symbolOptions, customOption]}
                    optionLimit={symbolOptions.length + 1}
                    selectedLabel={
                      customSymbol ? customOption.label : values.symbol
                    }
                    className="!h-7 !rounded-sm !text-xs"
                    label="علامت ارز"
                    required
                    disabled={!canSave || busy}
                    onValueChange={(v) => {
                      setCustomSymbol(v === customOption.value);
                      change('symbol', v === customOption.value ? '' : v);
                    }}
                  />
                  {customSymbol && (
                    <Input
                      aria-label="علامت دلخواه"
                      maxLength={16}
                      required
                      value={values.symbol}
                      onChange={(e) => change('symbol', e.target.value)}
                    />
                  )}
                </div>
              ) : (
                <Input
                  className="!h-7 !min-h-0 !rounded-sm !px-2 !py-0"
                  required={required.has(k)}
                  type={
                    ['decimalDigits', 'exchangeUnit'].includes(k)
                      ? 'number'
                      : 'text'
                  }
                  min={k === 'exchangeUnit' ? 1 : 0}
                  max={
                    k === 'decimalDigits'
                      ? 6
                      : k === 'exchangeUnit'
                        ? 2147483647
                        : undefined
                  }
                  maxLength={k === 'abbreviation' ? 32 : 160}
                  value={values[k]}
                  onChange={(e) => change(k, e.target.value)}
                />
              )}
            </label>
          ))}
          {(needsPostingCode || (record && abbreviation !== record.code)) && (
            <label className="grid grid-cols-1 items-center gap-2 text-xs sm:grid-cols-[8rem_minmax(0,1fr)]">
              کد سه‌حرفی حسابداری
              <Input
                required
                dir="ltr"
                readOnly={!!record}
                pattern="[a-zA-Z]{3}"
                maxLength={3}
                value={values.code}
                onChange={(e) => change('code', e.target.value.toUpperCase())}
              />
            </label>
          )}
        </fieldset>
      )}
      {error && <p role="alert">{error}</p>}
      {saved && <p role="status">ارز ذخیره شد.</p>}
    </form>
  );
}
