'use client';
import { useMemo, useState } from 'react';
import { hotelRateColumnColors } from '../foundation/reservation-xlsx';
import type { ImportedOccupancy } from './occupancy-import';

export function HotelMatrixPreview({
  sheet,
  rows,
}: {
  sheet: readonly (readonly string[])[];
  rows: readonly ImportedOccupancy[];
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const headers = sheet[0] ?? [];
  const { records, prices } = useMemo(() => {
    const validRows = new Set(rows.map((row) => row.sourceRow));
    const prices = new Map(
      rows
        .filter(
          (row) =>
            row.adults === 2 &&
            !row.childAges.length &&
            row.sourceColumn !== undefined,
        )
        .map((row) => [
          JSON.stringify([row.sourceRow, row.sourceColumn]),
          row.manualPricing?.perPersonDouble
            ? row.manualPricing.baseAmount
            : row.amount,
        ]),
    );
    return {
      prices,
      records: sheet
        .slice(1)
        .map((cells, index) => ({ cells, sourceRow: index + 2 }))
        .filter((record) => validRows.has(record.sourceRow)),
    };
  }, [rows, sheet]);
  const query = search.trim().toLocaleLowerCase();
  const filtered = records.filter(
    (record) =>
      !query ||
      [record.sourceRow, ...record.cells]
        .join(' ')
        .toLocaleLowerCase()
        .includes(query),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 30));
  const currentPage = Math.min(page, pages - 1);
  return (
    <section className="space-y-3" aria-label="جدول نرخ هتل از اکسل">
      <label className="block">
        جست‌وجو در جدول اکسل
        <input
          className="mt-1 w-full rounded border p-2"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(0);
          }}
        />
      </label>
      <p role="status">
        {filtered.length.toLocaleString('fa-IR')} ردیف؛ صفحه{' '}
        {(currentPage + 1).toLocaleString('fa-IR')} از{' '}
        {pages.toLocaleString('fa-IR')}
      </p>
      <div className="max-h-[32rem] overflow-auto rounded-lg border" dir="ltr">
        <table
          className="w-full whitespace-nowrap text-left text-sm"
          aria-label="قیمت هر نفر در جدول اکسل"
        >
          <thead className="sticky top-0">
            <tr>
              {headers.map((header, index) => (
                <th
                  key={index}
                  className="px-3 py-3"
                  style={{
                    backgroundColor: `#${hotelRateColumnColors[index % 8]![0]}`,
                    color: '#fff',
                  }}
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered
              .slice(currentPage * 30, (currentPage + 1) * 30)
              .map(({ cells, sourceRow }) => (
                <tr key={sourceRow}>
                  {headers.map((_, index) => {
                    const price = prices.get(
                      JSON.stringify([sourceRow, index]),
                    );
                    return (
                      <td
                        key={index}
                        className={`border-t px-3 py-2${index >= 6 && price === undefined ? ' text-muted-foreground' : ''}`}
                        title={
                          index >= 6 && price === undefined
                            ? 'بدون نرخ معتبر؛ ثبت نمی‌شود.'
                            : undefined
                        }
                        style={{
                          backgroundColor: `#${hotelRateColumnColors[index % 8]![1]}`,
                          color:
                            index >= 6 && price === undefined
                              ? '#475569'
                              : '#0F172A',
                        }}
                      >
                        {index < 6
                          ? cells[index] || '—'
                          : (price ?? (cells[index]?.trim() || '—'))}
                      </td>
                    );
                  })}
                </tr>
              ))}
            {!filtered.length && (
              <tr>
                <td className="p-3" colSpan={headers.length}>
                  نرخ سالمی مطابق جست‌وجو پیدا نشد.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex gap-4">
        <button
          type="button"
          disabled={currentPage === 0}
          onClick={() => setPage(currentPage - 1)}
        >
          صفحه قبلی
        </button>
        <button
          type="button"
          disabled={currentPage + 1 >= pages}
          onClick={() => setPage(currentPage + 1)}
        >
          صفحه بعدی
        </button>
      </div>
    </section>
  );
}
