'use client';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  AccountingReportV1,
  AccountingBalanceTableRowV1,
} from '@nora/contracts';
import { formatReportMoney as money } from '@/modules/reports/model/report-money-format';
import { sumDecimalAmounts } from '../model/finance-core';

type Table = NonNullable<AccountingReportV1['table']>;
export function balancePages(table: Table, separate: boolean) {
  const pages: { rows: AccountingBalanceTableRowV1[]; sums: string[] }[] = [];
  let sums = table.totals.slice(2).map(() => '0'),
    groups: AccountingBalanceTableRowV1[] = [];
  for (const row of table.rows) {
    let page = pages[pages.length - 1];
    const group = row.kind === 'group',
      depth = row.scope?.length ?? 0;
    if (group) groups = groups.slice(0, depth - 1);
    if (
      !page ||
      (separate &&
        depth === 1 &&
        (group || row.kind === 'item') &&
        page.rows.length) ||
      (page.rows.length >= 30 && row.kind !== 'subtotal')
    ) {
      page = { rows: [...groups], sums: [...sums] };
      pages.push(page);
    }
    page.rows.push(row);
    if (group) groups.push(row);
    if (row.kind === 'subtotal') groups.pop();
    if (row.kind === 'item') {
      sums = sums.map((n, i) => sumDecimalAmounts([n, row.values[i + 2]!])!);
      page.sums = sums;
    }
  }
  return pages.length ? pages : [{ rows: [], sums }];
}
const btn = 'rounded border px-2 py-1 disabled:opacity-40';
export function BalancePreview({
  table,
  title,
  subtitle,
  separate,
  browse,
  back,
  download,
}: {
  table: Table;
  title: string;
  subtitle: string;
  separate: boolean;
  browse: (r: AccountingBalanceTableRowV1) => void;
  back: () => void;
  download: React.ReactNode;
}) {
  const pages = useMemo(() => balancePages(table, separate), [table, separate]),
    [current, select] = useState(1),
    [zoom, setZoom] = useState('100');
  const page = Math.min(current, pages.length);
  const [printing, setPrinting] = useState(false);
  function print() {
    setPrinting(true);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        window.addEventListener('afterprint', () => setPrinting(false), {
          once: true,
        });
        window.print();
      }),
    );
  }
  function sheet(n: number) {
    const sheet = pages[n - 1]!;
    return (
      <article
        className="balance-sheet space-y-3 rounded border bg-background p-3"
        key={n}
        dir="rtl"
      >
        <header className="border-b pb-2">
          <h3 className="font-bold">{title}</h3>
          <p>{subtitle}</p>
          <small>
            صفحه {n} از {pages.length}
          </small>
        </header>
        <table
          className="w-full border-collapse text-sm"
          aria-label="گزارش تراز"
        >
          <thead>
            <tr>
              {table.headers.slice(0, 2).map((h) => (
                <th key={h} rowSpan={2}>
                  {h}
                </th>
              ))}
              {table.headers
                .slice(2)
                .filter((_, i) => !(i % 2))
                .map((h) => (
                  <th key={h} colSpan={2}>
                    {h.split(' — ')[0]}
                  </th>
                ))}
            </tr>
            <tr>
              {table.headers.slice(2).map((h) => (
                <th key={h}>{h.split(' — ')[1]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row) =>
              row.kind === 'group' ? (
                <tr key={row.accountId} className="bg-muted font-bold">
                  <td colSpan={table.headers.length}>
                    <button
                      type="button"
                      className="text-primary underline"
                      onClick={() => browse(row)}
                    >
                      {row.values[1]}
                    </button>
                  </td>
                </tr>
              ) : (
                <tr
                  key={row.accountId}
                  className={
                    row.kind === 'subtotal' ? 'bg-muted font-bold' : ''
                  }
                >
                  {row.values.map((v, i) => (
                    <td key={i} dir={i > 1 ? 'ltr' : undefined}>
                      {i === 1 && row.scope ? (
                        <button
                          type="button"
                          className="text-primary underline"
                          onClick={() => browse(row)}
                        >
                          {v}
                        </button>
                      ) : i > 1 ? (
                        money(v)
                      ) : (
                        v
                      )}
                    </td>
                  ))}
                </tr>
              ),
            )}
            {!sheet.rows.length && (
              <tr>
                <td colSpan={table.headers.length}>
                  در این محدوده گردش مطابق فیلترها وجود ندارد.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={2}>
                {n === pages.length ? 'جمع کل' : 'جمع تا پایان صفحه'}
              </th>
              {sheet.sums.map((v, i) => (
                <th key={i} dir="ltr">
                  {money(v)}
                </th>
              ))}
            </tr>
          </tfoot>
        </table>
      </article>
    );
  }
  return (
    <section className="space-y-3">
      <style>
        {
          '.balance-sheet th,.balance-sheet td{border:1px solid #aeb8ca;padding:.3em;text-align:start}.balance-sheet th{background:#edf1f7;color:#15233a}@media print{body:has(>.balance-print)>:not(.balance-print){display:none!important}.balance-print{display:block!important}.balance-print .balance-sheet{break-after:page}.balance-print .balance-sheet:last-child{break-after:auto}}'
        }
      </style>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn} onClick={back}>
          بازگشت به تنظیمات
        </button>
        {download}
        <button type="button" className={btn} onClick={print}>
          چاپ گزارش
        </button>
        <select
          aria-label="بزرگ‌نمایی"
          value={zoom}
          onChange={(e) => setZoom(e.target.value)}
        >
          {['75', '100', '125', '150'].map((z) => (
            <option key={z} value={z}>
              {z}%
            </option>
          ))}
        </select>
        <button className={btn} disabled={page <= 1} onClick={() => select(1)}>
          اول
        </button>
        <button
          className={btn}
          disabled={page <= 1}
          onClick={() => select(page - 1)}
        >
          قبلی
        </button>
        <label>
          صفحه{' '}
          <input
            aria-label="شماره صفحه"
            className="w-16 border"
            type="number"
            min={1}
            max={pages.length}
            value={page}
            onChange={(e) =>
              select(
                Math.max(
                  1,
                  Math.min(pages.length, Number(e.target.value) || 1),
                ),
              )
            }
          />{' '}
          از {pages.length}
        </label>
        <button
          className={btn}
          disabled={page >= pages.length}
          onClick={() => select(page + 1)}
        >
          بعدی
        </button>
        <button
          className={btn}
          disabled={page >= pages.length}
          onClick={() => select(pages.length)}
        >
          آخر
        </button>
      </div>
      <div className="overflow-auto">
        <div style={{ zoom: Number(zoom) / 100 }}>{sheet(page)}</div>
      </div>
      {printing &&
        createPortal(
          <div className="balance-print hidden">
            {pages.map((_, i) => sheet(i + 1))}
          </div>,
          document.body,
        )}
    </section>
  );
}
