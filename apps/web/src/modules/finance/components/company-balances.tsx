'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAccessActor } from '@/modules/iam/access-context';
import { apiRequest } from '../api/finance-inbox-api';

type Account = {
  id: string;
  code: string;
  title: string;
  level: string;
  debit: string;
  credit: string;
  balance: string;
};
export type Overview = {
  years: { key: string; title: string; from: string; to: string }[];
  selected?: string;
  books: {
    id: string;
    title: string;
    company: string;
    currency: string;
    hasPeriod: boolean;
    debit: string;
    credit: string;
    accounts: Account[];
  }[];
};
const levels = [
  ['SUBSIDIARY', 'معین'],
  ['GENERAL', 'کل'],
  ['GROUP', 'گروه'],
];
function money(value: string) {
  const [whole, fraction] = value.split('.');
  return (
    <bdi dir="ltr" className="tabular-nums">
      {whole?.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
      {fraction ? '.' + fraction : ''}
    </bdi>
  );
}
export function CompanyBalances() {
  const actor = useAccessActor();
  const [year, setYear] = useState('');
  const query = useQuery({
    queryKey: ['finance-company-balances', actor?.userId, year],
    queryFn: () =>
      apiRequest<Overview>(
        '/finance/accounting/company-balances' +
          (year ? '?year=' + encodeURIComponent(year) : ''),
      ),
    retry: false,
  });
  if (query.isError)
    return (
      <div role="alert">
        دریافت حساب‌های شرکت‌ها ممکن نشد.{' '}
        <button
          onClick={() => {
            setYear('');
            void query.refetch();
          }}
        >
          تلاش دوباره
        </button>
      </div>
    );
  if (!query.data) return <p role="status">در حال دریافت حساب‌های شرکت‌ها…</p>;
  return <CompanyBalanceTable data={query.data} changeYear={setYear} />;
}
export function CompanyBalanceTable({
  data,
  changeYear,
}: {
  data: Overview;
  changeYear: (key: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState('SUBSIDIARY');
  const [book, setBook] = useState('');
  const field = 'rounded-lg border bg-background px-3 py-2 text-sm';
  const normalize = (text: string) =>
    text
      .replace(/[۰-۹]/g, (x) => String(x.charCodeAt(0) - 1776))
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک')
      .trim()
      .toLowerCase();
  return (
    <section
      dir="rtl"
      className="min-w-0 space-y-4 rounded-2xl border bg-background p-4 shadow-sm"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">
            دفتر مرکزی · حساب‌های همهٔ شرکت‌ها
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            فقط مشاهده · گردش اسناد قطعی هر دفتر به ارز پایهٔ همان دفتر
          </p>
        </div>
        <select
          aria-label="سال مالی"
          className={field}
          value={data.selected ?? ''}
          onChange={(e) => changeYear(e.target.value)}
        >
          {data.years.map((y) => (
            <option key={y.key} value={y.key}>
              {y.title} · {y.from} تا {y.to}
            </option>
          ))}
        </select>
      </header>
      {!data.books.length ? (
        <p>دفتری در محدودهٔ دسترسی شما وجود ندارد.</p>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            {data.books.map((b) => (
              <button
                type="button"
                aria-pressed={book === b.id}
                key={b.id}
                onClick={() => setBook(book === b.id ? '' : b.id)}
                className="rounded-xl border bg-primary/5 p-3 text-start text-sm aria-pressed:border-primary"
              >
                <strong>{b.company}</strong> · {b.currency}
                {b.hasPeriod ? (
                  <div className="mt-2 flex flex-wrap justify-between gap-2">
                    <span>بدهکار {money(b.debit)}</span>
                    <span>بستانکار {money(b.credit)}</span>
                  </div>
                ) : (
                  <p>دورهٔ متناظر ندارد</p>
                )}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="جستجوی حساب"
              className={field + ' min-w-0 flex-1'}
              placeholder="جستجوی کد، عنوان حساب یا شرکت"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              aria-label="سطح حساب"
              className={field}
              value={level}
              onChange={(e) => setLevel(e.target.value)}
            >
              {levels.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
            <button
              className={field}
              onClick={() => {
                setSearch('');
                setBook('');
              }}
            >
              همهٔ شرکت‌ها
            </button>
          </div>
          <div className="max-h-[55vh] overflow-auto rounded-xl border">
            <table className="w-full whitespace-nowrap text-right text-sm">
              <thead className="sticky top-0 bg-muted">
                <tr>
                  {[
                    'شرکت / دفتر',
                    'کد',
                    'عنوان حساب',
                    'ارز',
                    'گردش بدهکار',
                    'گردش بستانکار',
                    'مانده بدهکار',
                    'مانده بستانکار',
                  ].map((t) => (
                    <th className="p-3" key={t}>
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.books
                  .filter((b) => !book || b.id === book)
                  .map((b) => {
                    const rows = b.accounts.filter(
                      (a) =>
                        a.level === level &&
                        normalize(
                          [b.company, b.title, a.code, a.title].join(' '),
                        ).includes(normalize(search)),
                    );
                    return rows.length ? (
                      rows.map((a) => (
                        <tr
                          className="border-t even:bg-muted/30 [&>td]:p-2"
                          key={b.id + a.id}
                        >
                          <td>
                            {b.company} · {b.title}
                          </td>
                          <td>{a.code}</td>
                          <td>{a.title}</td>
                          <td>{b.currency}</td>
                          {b.hasPeriod ? (
                            <>
                              <td>{money(a.debit)}</td>
                              <td>{money(a.credit)}</td>
                              <td>
                                {money(
                                  a.balance.startsWith('-') ? '0' : a.balance,
                                )}
                              </td>
                              <td>
                                {money(
                                  a.balance.startsWith('-')
                                    ? a.balance.slice(1)
                                    : '0',
                                )}
                              </td>
                            </>
                          ) : (
                            <td colSpan={4}>دورهٔ متناظر ندارد</td>
                          )}
                        </tr>
                      ))
                    ) : (
                      <tr key={b.id}>
                        <td className="p-3 text-muted-foreground" colSpan={8}>
                          {b.company} · حسابی با این انتخاب وجود ندارد.
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
