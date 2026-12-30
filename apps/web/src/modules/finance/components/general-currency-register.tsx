'use client';
import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { MasterDataRecord } from '@nora/contracts';
import { masterDataApi } from '@/modules/master-data/api/client';
import { currencyRoundingLabels } from '../accounting-currency-symbols';
import { normalizeOptionSearch } from '@/components/ui/search-combobox';
import { Button } from '@/components/ui/button';
import { exportAccountingRows } from '../accounting-view-export';

export const currencyListColumns = [
  ['name', 'عنوان'],
  ['abbreviation', 'حروف اختصاری'],
  ['exchangeUnit', 'واحد مبادله'],
  ['minorName', 'عنوان واحد فرعی'],
  ['symbol', 'علامت'],
  ['decimalDigits', 'تعداد ارقام اعشار'],
  ['roundingMethod', 'روش گرد کردن'],
] as const;
type Key = (typeof currencyListColumns)[number][0];
export function currencyCell(row: MasterDataRecord, key: Key) {
  if (key === 'name') return row.name;
  if (key === 'abbreviation')
    return String(row.attributes.abbreviation || row.code);
  const value = String(row.attributes[key] ?? '');
  if (key === 'roundingMethod')
    return (
      currencyRoundingLabels[value as keyof typeof currencyRoundingLabels] ??
      value
    );
  return value;
}
export async function fetchCurrencyRegister(
  full: boolean,
  signal: AbortSignal,
) {
  const rows = new Map<string, MasterDataRecord>();
  for (let page = 1; ; page++) {
    const response = await masterDataApi.list(
      'currencies',
      {
        page,
        pageSize: 100,
        search: '',
        status: full ? 'all' : 'active',
        sortBy: 'code',
        sortDirection: 'asc',
      },
      full ? undefined : 'accounting',
      signal,
    );
    for (const row of response.data) rows.set(row.id, row);
    if (!response.data.length || page * 100 >= response.meta.total)
      return Array.from(rows.values());
  }
}
const compare = new Intl.Collator('fa', { numeric: true });
export function GeneralCurrencyRegister({
  full,
  canCreate,
  canExport,
  onOpen,
}: {
  full: boolean;
  canCreate: boolean;
  canExport: boolean;
  onOpen: (id?: string) => void;
}) {
  const result = useQuery({
    queryKey: ['accounting', 'general-currencies', full],
    queryFn: ({ signal }) => fetchCurrencyRegister(full, signal),
  });
  const [filters, setFilters] = useState<Partial<Record<Key, string>>>({}),
    [search, setSearch] = useState(''),
    [page, setPage] = useState(1);
  const [group, setGroup] = useState<Key | ''>(''),
    [sort, setSort] = useState<{ key: Key; desc: boolean } | null>(null);
  const [hidden, setHidden] = useState<Key[]>([]),
    [selected, setSelected] = useState(''),
    [error, setError] = useState('');
  const columns = currencyListColumns.filter(([key]) => !hidden.includes(key));
  const rows = (result.data ?? [])
    .filter((row) => {
      const term = normalizeOptionSearch(search);
      return (
        (!term ||
          [
            row.code,
            ...currencyListColumns.map(([key]) => currencyCell(row, key)),
          ].some((v) => normalizeOptionSearch(v).includes(term))) &&
        currencyListColumns.every(([key]) =>
          normalizeOptionSearch(currencyCell(row, key)).includes(
            normalizeOptionSearch(filters[key] ?? ''),
          ),
        )
      );
    })
    .sort((a, b) => {
      if (group) {
        const order = compare.compare(
          currencyCell(a, group),
          currencyCell(b, group),
        );
        if (order) return order;
      }
      return sort
        ? compare.compare(
            currencyCell(a, sort.key),
            currencyCell(b, sort.key),
          ) * (sort.desc ? -1 : 1)
        : 0;
    });
  const pages = Math.max(1, Math.ceil(rows.length / 50)),
    current = Math.min(page, pages),
    visible = rows.slice((current - 1) * 50, current * 50);
  function changeGroup(value: Key | '') {
    setGroup(value);
    setPage(1);
  }
  async function download(format: 'xlsx' | 'pdf') {
    setError('');
    try {
      await exportAccountingRows(
        [
          columns.map(([, label]) => label),
          ...rows.map((row) => columns.map(([key]) => currencyCell(row, key))),
        ],
        format,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خطا در تهیه خروجی');
    }
  }
  return (
    <section
      dir="rtl"
      className="space-y-2 text-xs"
      data-accounting-currencies=""
    >
      <h2 className="font-bold">فهرست ارز</h2>
      <div className="border bg-surface px-2 py-1 font-medium">
        لیست تمام ارزها
      </div>
      <details className="border p-1">
        <summary className="cursor-pointer">فیلتر</summary>
        <input
          className="m-1 border px-2"
          aria-label="جستجوی ارز"
          placeholder="جستجوی ارز"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </details>
      <label
        className="flex items-center gap-2 border border-dashed p-2"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const k = currencyListColumns.find(
            ([key]) => key === e.dataTransfer.getData('text/plain'),
          );
          if (k) changeGroup(k[0]);
        }}
      >
        گروه‌بندی بر اساس{' '}
        <select
          value={group}
          onChange={(e) => changeGroup(e.target.value as Key | '')}
        >
          <option value="">بدون گروه‌بندی</option>
          {currencyListColumns.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div
        className="flex flex-wrap items-center gap-2 border bg-surface p-1"
        data-currency-tools=""
      >
        <Button size="sm" disabled={!canCreate} onClick={() => onOpen()}>
          معرفی ارز
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!rows.some((row) => row.id === selected)}
          onClick={() => onOpen(selected)}
        >
          باز کردن
        </Button>
        <button onClick={() => void result.refetch()}>بازخوانی</button>
        <button
          onClick={() => {
            setFilters({});
            setSearch('');
            setPage(1);
          }}
        >
          پاک کردن فیلترها
        </button>
        <details className="relative">
          <summary>ستون‌ها</summary>
          <div className="absolute z-10 grid w-36 gap-1 border bg-white p-2">
            {currencyListColumns.map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={!hidden.includes(key)}
                  disabled={columns.length === 1 && columns[0]?.[0] === key}
                  onChange={() =>
                    setHidden((h) =>
                      h.includes(key)
                        ? h.filter((k) => k !== key)
                        : [...h, key],
                    )
                  }
                />{' '}
                {label}
              </label>
            ))}
          </div>
        </details>
        {canExport && (
          <>
            {(['xlsx', 'pdf'] as const).map((format) => (
              <button
                key={format}
                disabled={!rows.length}
                onClick={() => void download(format)}
              >
                {format === 'xlsx' ? 'اکسل' : 'PDF'}
              </button>
            ))}
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {result.isError ? (
        <p role="alert">{result.error.message}</p>
      ) : result.isPending ? (
        <p role="status">در حال دریافت ارزها…</p>
      ) : (
        <>
          <div className="h-[55vh] min-h-60 overflow-auto border">
            <table className="w-full min-w-[50rem] border-collapse text-start">
              <thead className="sticky top-0 bg-slate-100">
                <tr>
                  {columns.map(([key, label]) => (
                    <th
                      className="border p-1 text-start"
                      draggable
                      onDragStart={(e) =>
                        e.dataTransfer.setData('text/plain', key)
                      }
                      aria-sort={
                        sort?.key === key
                          ? sort.desc
                            ? 'descending'
                            : 'ascending'
                          : 'none'
                      }
                      key={key}
                    >
                      <button
                        onClick={() => {
                          setSort({
                            key,
                            desc: sort?.key === key && !sort.desc,
                          });
                          setPage(1);
                        }}
                      >
                        {label}
                      </button>
                    </th>
                  ))}
                </tr>
                <tr>
                  {columns.map(([key, label]) => (
                    <th key={key} className="border p-0.5">
                      <input
                        className="w-full border px-1"
                        aria-label={'فیلتر ' + label}
                        value={filters[key] ?? ''}
                        onChange={(e) => {
                          setFilters({ ...filters, [key]: e.target.value });
                          setPage(1);
                        }}
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((row, index) => (
                  <Fragment key={row.id}>
                    {group &&
                      (index === 0 ||
                        currencyCell(row, group) !==
                          currencyCell(visible[index - 1]!, group)) && (
                        <tr>
                          <th
                            colSpan={columns.length}
                            className="bg-slate-200 text-start"
                          >
                            {currencyCell(row, group) || 'بدون مقدار'}
                          </th>
                        </tr>
                      )}
                    <tr
                      tabIndex={0}
                      aria-selected={row.id === selected}
                      className={
                        row.id === selected
                          ? 'bg-amber-100'
                          : 'even:bg-slate-50 hover:bg-blue-50'
                      }
                      onClick={() => setSelected(row.id)}
                      onDoubleClick={() => onOpen(row.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') onOpen(row.id);
                        if (e.key === ' ') {
                          e.preventDefault();
                          setSelected(row.id);
                        }
                      }}
                    >
                      {columns.map(([key]) => (
                        <td className="border px-2 py-1" key={key}>
                          <bdi>{currencyCell(row, key)}</bdi>
                        </td>
                      ))}
                    </tr>
                  </Fragment>
                ))}
                {!rows.length && (
                  <tr>
                    <td className="p-3" colSpan={columns.length}>
                      ارزی برای نمایش وجود ندارد.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3">
            <button
              disabled={current === 1}
              onClick={() => setPage(current - 1)}
            >
              قبلی
            </button>
            <span>
              صفحه {current} از {pages}
            </span>
            <button
              disabled={current === pages}
              onClick={() => setPage(current + 1)}
            >
              بعدی
            </button>
            <span>{rows.length} مورد</span>
          </div>
        </>
      )}
    </section>
  );
}
