'use client';
import { useState, useEffect, useRef, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { MasterDataRecord } from '@nora/contracts';
import { masterDataApi } from '@/modules/master-data/api/client';
import { useAccessPermissions } from '@/modules/iam/access-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { useRouter, useSearchParams } from 'next/navigation';

const root = '/finance/accounting/general/base-information';
const symbols = [
  '﷼',
  '$',
  'C$',
  'R$',
  'T$',
  '€',
  '£',
  '₤',
  '元',
  '₡',
  'Kč',
  '₪',
  '¥',
  '〒',
  '₩',
  '₭',
  'ლ',
  'դր.',
  'ƒ',
  '৳',
  'ден',
  'ރ.',
  '₱',
  'zł',
  '₦',
  '฿',
  'лв',
  '₮',
  '₫',
  'дин.',
  '₧',
  '₨',
  'B/.',
  'S/.',
  'р.',
  'руб.',
  'Gs',
  '¤',
  'Bs',
  'Br',
  '₵',
  '¢',
  'Ft',
  'Rs.',
  'kr',
  '₥',
  'P',
  'Q',
  'R',
  'Rp',
  'RON',
  'S₣',
  'Д',
  'RM',
  'د.إ',
  'د.ک',
];
const rounding = [
  ['AUTO', 'گرد کردن اتوماتیک'],
  ['UP', 'گرد کردن به سمت بالا'],
  ['DOWN', 'گرد کردن به سمت پایین'],
] as const;
const fields = [
  ['name', 'عنوان'],
  ['minorName', 'عنوان واحد فرعی'],
  ['englishName', 'عنوان به زبان دوم'],
  ['minorEnglishName', 'عنوان واحد فرعی به زبان دوم'],
  ['exchangeUnit', 'واحد مبادله'],
  ['decimalDigits', 'تعداد ارقام اعشار'],
  ['roundingMethod', 'روش گرد کردن'],
  ['symbol', 'علامت'],
  ['code', 'حروف اختصاری'],
] as const;
const required = new Set([
  'name',
  'code',
  'symbol',
  'exchangeUnit',
  'roundingMethod',
]);
export const currencyListColumns = [
  ['name', 'عنوان'],
  ['code', 'حروف اختصاری'],
  ['exchangeUnit', 'واحد مبادله'],
  ['minorName', 'عنوان واحد فرعی'],
  ['symbol', 'علامت'],
  ['decimalDigits', 'تعداد ارقام اعشار'],
] as const;

export function GeneralCurrencyPage({ list }: { list: boolean }) {
  const params = useSearchParams(),
    router = useRouter(),
    id = params.get('recordId');
  const permissions = useAccessPermissions();
  const full = !!permissions?.includes('master_data.read');
  const [search, setSearch] = useState(''),
    [page, setPage] = useState(1);
  const result = useQuery({
    queryKey: ['accounting', 'general-currencies', full, page, search],
    queryFn: () =>
      masterDataApi.list(
        'currencies',
        {
          search,
          page,
          pageSize: 50,
          status: full ? 'all' : 'active',
          sortBy: 'code',
          sortDirection: 'asc',
        },
        full ? undefined : 'accounting',
      ),
    enabled: list,
  });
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
    <section dir="rtl" className="space-y-3">
      <h2>فهرست ارز</h2>
      <div className="flex items-center gap-2">
        <Input
          aria-label="جستجوی ارز"
          placeholder="جستجوی عنوان یا کد ارز"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <Button
          disabled={!full || !permissions?.includes('master_data.create')}
          onClick={() => go('currency')}
        >
          معرفی ارز
        </Button>
      </div>
      {result.isError ? (
        <p role="alert">{result.error.message}</p>
      ) : result.isPending ? (
        <p role="status">در حال دریافت…</p>
      ) : (
        <>
          <div className="overflow-auto">
            <table className="w-full border-collapse text-start text-sm">
              <thead>
                <tr>
                  {currencyListColumns.map(([k, l]) => (
                    <th className="border p-2 text-start" key={k}>
                      {l}
                    </th>
                  ))}
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {result.data.data.map((r) => (
                  <tr key={r.id} onDoubleClick={() => go('currency', r.id)}>
                    {currencyListColumns.map(([k]) => (
                      <td className="border p-2" key={k}>
                        {k === 'name' ? (
                          <button
                            className="text-primary underline"
                            onClick={() => go('currency', r.id)}
                          >
                            {r.name}
                          </button>
                        ) : k === 'code' ? (
                          r.code
                        ) : (
                          String(r.attributes[k] ?? '—')
                        )}
                      </td>
                    ))}
                    <td>{r.status === 'active' ? 'فعال' : 'غیرفعال'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!result.data.data.length && <p>ارزی برای نمایش وجود ندارد.</p>}
          <div className="flex gap-2">
            <Button disabled={page === 1} onClick={() => setPage(page - 1)}>
              قبلی
            </Button>
            <span>صفحه {page}</span>
            <Button
              disabled={page * 50 >= result.data.meta.total}
              onClick={() => setPage(page + 1)}
            >
              بعدی
            </Button>
          </div>
        </>
      )}
    </section>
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
        : key === 'code'
          ? (record?.code ?? '')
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
  initial.accountingNote = String(record?.attributes.accountingNote ?? '');
  const [values, setValues] = useState(initial),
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
  async function save(e: FormEvent) {
    e.preventDefault();
    const mode = (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
      'value',
    );
    if (!canSave || pending.current) return;
    const payload = {
      ...values,
      code: (values.code ?? '').trim().toUpperCase(),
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
        setValues({
          ...Object.fromEntries(fields.map(([key]) => [key, ''])),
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
      <div className="flex gap-2 border-b pb-2">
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
          disabled={!canSave || busy}
          className="grid gap-x-6 gap-y-2 border bg-surface p-3 md:grid-cols-2"
        >
          {fields.map(([k, l]) => (
            <label
              key={k}
              className="grid grid-cols-[8rem_minmax(0,1fr)] items-center gap-2 text-xs"
            >
              <span>
                {l}
                {required.has(k) ? ' *' : ''}
              </span>
              {k === 'roundingMethod' ? (
                <select
                  className="border p-2"
                  value={values[k]}
                  onChange={(e) => change(k, e.target.value)}
                >
                  {rounding.map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  list={k === 'symbol' ? 'general-currency-symbols' : undefined}
                  required={required.has(k)}
                  readOnly={k === 'code' && !!record}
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
                  maxLength={k === 'code' ? 3 : k === 'symbol' ? 16 : 160}
                  value={values[k]}
                  onChange={(e) => change(k, e.target.value)}
                />
              )}
            </label>
          ))}
          <datalist id="general-currency-symbols">
            {symbols.map((symbol) => (
              <option key={symbol} value={symbol} />
            ))}
          </datalist>
        </fieldset>
      )}
      {error && <p role="alert">{error}</p>}
      {saved && <p role="status">ارز ذخیره شد.</p>}
      <div className="flex gap-2">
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
    </form>
  );
}
