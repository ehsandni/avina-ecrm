'use client';
import { useState, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import type { AccountingSnapshotV1 } from '@nora/contracts';
import {
  useAccessActor,
  useAccessPermissions,
} from '@/modules/iam/access-context';
import { masterDataApi } from '@/modules/master-data/api/client';
import { accountingApi } from '../api/accounting-api';
import { Button } from '@/components/ui/button';
import {
  CurrencyRateActions,
  editableCurrencyRate,
} from '@/modules/master-data/components/master-data-currency-rate-actions';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/form-controls';
import { SearchCombobox } from '@/components/ui/search-combobox';
type Run = <T>(
  action: string,
  payload: Record<string, unknown>,
  version?: number,
) => Promise<T | undefined>;
export function GeneralRates({
  book,
  run,
}: {
  book: AccountingSnapshotV1;
  run: Run;
}) {
  const actor = useAccessActor();
  const params = useSearchParams(),
    perms = useAccessPermissions() ?? [],
    cache = useQueryClient();
  const dateParam = params.get('date') ?? '';
  const [page, setPage] = useState(1),
    [from, setFrom] = useState(params.get('currency') ?? ''),
    [to, setTo] = useState(book.book.baseCurrency),
    [start, setStart] = useState(dateParam),
    [end, setEnd] = useState(dateParam),
    [rate, setRate] = useState(''),
    [source, setSource] = useState(''),
    [inverse, setInverse] = useState(false),
    [selected, setSelected] = useState<Record<string, unknown> | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [historySearch, setHistorySearch] = useState(
    params.get('currency') ?? '',
  );
  const [rejectId, setRejectId] = useState(''),
    [rejectReason, setRejectReason] = useState('');
  const pending = useRef(false);
  const codes = useQuery({
    queryKey: ['accounting', 'journal-currencies', book.book.id],
    queryFn: () =>
      accountingApi.analytical<{ value: string; label: string }[]>(
        book.book.id,
        'journal-currencies',
        {},
      ),
  });
  const history = useQuery({
    queryKey: ['accounting', 'reference-rates', page, historySearch],
    queryFn: () =>
      masterDataApi.currencyRateHistory({
        page,
        pageSize: 30,
        search: historySearch,
        rateType: 'REFERENCE',
      }),
    retry: false,
  });
  const options = [
    { value: book.book.baseCurrency, label: book.book.baseCurrency },
    ...(codes.data ?? []),
  ];
  async function act(fn: () => Promise<unknown>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await fn();
      if (result !== undefined) {
        await cache.invalidateQueries({ queryKey: ['accounting'] });
        setNotice('عملیات ثبت شد.');
        setRejectId('');
        setRejectReason('');
        setSelected(null);
        setRate('');
        setSource('');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ثبت انجام نشد.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function pick(row: Record<string, unknown>) {
    const direct = row.toCurrencyCode === book.book.baseCurrency;
    setSelected(row);
    setFrom(String(direct ? row.fromCurrencyCode : row.toCurrencyCode));
    setTo(book.book.baseCurrency);
    setRate(direct ? editableCurrencyRate(String(row.rate)) : '');
    setStart(dateParam || String(row.validFrom).slice(0, 10));
    setEnd(dateParam || String(row.validTo ?? row.validFrom).slice(0, 10));
    setSource('');
    setError('');
  }
  const local = !!selected;
  return (
    <section dir="rtl" className="space-y-4">
      <h2>معرفی نسبت تبدیل ارز</h2>
      <form
        className="grid gap-3 rounded border p-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (
            !start ||
            !end ||
            end < start ||
            !from ||
            !to ||
            from === to ||
            (!rate && !local)
          ) {
            setError('جفت ارز، نرخ و بازه اعتبار را بررسی کنید.');
            return;
          }
          let validFrom = start + 'T00:00:00.000Z',
            validTo = end + 'T23:59:59.999Z';
          if (selected) {
            const refStart = String(selected.validFrom),
              refEnd = selected.validTo ? String(selected.validTo) : '';
            if (
              start < refStart.slice(0, 10) ||
              (refEnd && end > refEnd.slice(0, 10))
            ) {
              setError('تاریخ انتخابی خارج از اعتبار نرخ مرجع است.');
              return;
            }
            if (Date.parse(validFrom) < Date.parse(refStart))
              validFrom = refStart;
            if (refEnd && Date.parse(validTo) > Date.parse(refEnd))
              validTo = refEnd;
          }
          void act(() =>
            selected
              ? run('save-fx', {
                  referenceRateId: selected.id,
                  currency: from,
                  rate: rate || null,
                  useReferenceRate: !rate,
                  validFrom,
                  validTo,
                  source: 'نرخ مرجع مرکزی',
                  overrideReason: source,
                })
              : masterDataApi.create('exchange-rates', {
                  values: {
                    fromCurrencyCode: from,
                    toCurrencyCode: to,
                    rate,
                    rateType: 'REFERENCE',
                    source,
                    allowInverse: String(inverse),
                    observedAt: validFrom,
                    validFrom,
                    validTo,
                  },
                }),
          );
        }}
      >
        <h3 className="sm:col-span-2">
          {local
            ? 'نرخ پیشنهادی برای ' + book.book.title
            : 'ثبت نرخ مرجع مرکزی'}
        </h3>
        <SearchCombobox
          label="ارز"
          value={from}
          options={options}
          disabled={local}
          onValueChange={setFrom}
        />
        <SearchCombobox
          label="ارز مبنا"
          value={to}
          options={options}
          disabled={local}
          onValueChange={setTo}
        />
        <label>
          از تاریخ
          <DatePicker required value={start} onChange={setStart} />
        </label>
        <label>
          تا تاریخ
          <DatePicker required value={end} onChange={setEnd} />
        </label>
        <label>
          نرخ هر یک واحد ارز
          <Input
            dir="ltr"
            inputMode="decimal"
            required={!local}
            value={rate}
            onChange={(e) => setRate(e.target.value)}
          />
        </label>
        <label>
          {local ? 'علت تغییر نرخ مرجع' : 'شرح / منبع'}
          <Input
            required={!local}
            value={source}
            maxLength={160}
            onChange={(e) => setSource(e.target.value)}
          />
        </label>
        {!local && (
          <label>
            <input
              type="checkbox"
              checked={inverse}
              onChange={(e) => setInverse(e.target.checked)}
            />{' '}
            امکان محاسبه معکوس
          </label>
        )}
        <div>
          <Button
            disabled={
              busy ||
              !(local
                ? perms.includes('finance.account.manage')
                : perms.includes('master_data.create') &&
                  perms.includes('master_data.currency_rate.create'))
            }
            type="submit"
          >
            {local ? 'ارسال برای تأیید دفتر' : 'ثبت نرخ مرجع'}
          </Button>
          {local && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setSelected(null);
                setRate('');
                setSource('');
              }}
            >
              انصراف
            </Button>
          )}
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {codes.error && <p role="alert">{codes.error.message}</p>}
      <h3>نرخ‌های مرجع مرکزی</h3>
      <Input
        aria-label="جستجوی نرخ مرجع"
        placeholder="جستجوی ارز یا منبع نرخ"
        value={historySearch}
        onChange={(e) => {
          setHistorySearch(e.target.value);
          setPage(1);
        }}
      />
      {history.error ? (
        <p role="alert">{history.error.message}</p>
      ) : (
        <div className="overflow-auto">
          <table className="w-full text-start text-sm">
            <thead>
              <tr>
                {[
                  'ارز',
                  'ارز مبنا',
                  'نسبت تبدیل',
                  'اعتبار از',
                  'اعتبار تا',
                  'شرح',
                  'معکوس',
                  'وضعیت',
                  'عملیات',
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {history.data?.data.map((r) => (
                <tr key={String(r.id)}>
                  {[
                    'fromCurrencyCode',
                    'toCurrencyCode',
                    'rate',
                    'validFrom',
                    'validTo',
                    'source',
                    'allowInverse',
                    'status',
                  ].map((k) => (
                    <td className="border p-1" key={k}>
                      {k.startsWith('valid')
                        ? String(r[k] ?? '').slice(0, 10)
                        : k === 'allowInverse'
                          ? r[k]
                            ? 'بله'
                            : 'خیر'
                          : k === 'status'
                            ? ((
                                {
                                  DRAFT: 'پیش‌نویس',
                                  APPROVED: 'مصوب',
                                  REJECTED: 'ردشده',
                                } as Record<string, string>
                              )[String(r[k])] ?? String(r[k]))
                            : String(r[k] ?? '')}
                    </td>
                  ))}
                  <td>
                    {r.status === 'DRAFT' &&
                      perms.includes('master_data.currency_rate.create') &&
                      r.createdByUserId === actor?.userId && (
                        <CurrencyRateActions
                          record={{
                            id: String(r.id),
                            rate: String(r.rate),
                            source: String(r.source),
                            version: Number(r.version),
                            rateType: 'REFERENCE',
                            fromCurrencyCode: String(r.fromCurrencyCode),
                            toCurrencyCode: String(r.toCurrencyCode),
                            observedAt: String(r.observedAt),
                          }}
                          onSaved={() =>
                            history.refetch().then(() => undefined)
                          }
                        />
                      )}
                    {r.status === 'DRAFT' &&
                      r.createdByUserId !== actor?.userId &&
                      perms.includes('master_data.currency_rate.approve') &&
                      (rejectId === String(r.id) ? (
                        <div>
                          <Input
                            aria-label="علت رد نرخ"
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                          />
                          <Button
                            disabled={busy || !rejectReason.trim()}
                            onClick={() =>
                              void act(() =>
                                masterDataApi.decideCurrencyRate(
                                  String(r.id),
                                  'reject',
                                  Number(r.version),
                                  rejectReason,
                                ),
                              )
                            }
                          >
                            ثبت رد
                          </Button>
                          <Button
                            variant="outline"
                            onClick={() => setRejectId('')}
                          >
                            انصراف
                          </Button>
                        </div>
                      ) : (
                        <Button
                          variant="outline"
                          disabled={busy}
                          onClick={() => {
                            setRejectId(String(r.id));
                            setRejectReason('');
                          }}
                        >
                          رد نرخ
                        </Button>
                      ))}
                    {r.status === 'DRAFT' ? (
                      <Button
                        disabled={
                          busy ||
                          r.createdByUserId === actor?.userId ||
                          !perms.includes('master_data.currency_rate.approve')
                        }
                        onClick={() =>
                          void act(() =>
                            masterDataApi.decideCurrencyRate(
                              String(r.id),
                              'approve',
                              Number(r.version),
                              'تأیید نرخ مرجع',
                            ),
                          )
                        }
                      >
                        تأیید مرجع
                      </Button>
                    ) : r.status === 'APPROVED' &&
                      (r.toCurrencyCode === book.book.baseCurrency ||
                        (r.allowInverse &&
                          r.fromCurrencyCode === book.book.baseCurrency)) ? (
                      <Button
                        disabled={
                          busy || !perms.includes('finance.account.manage')
                        }
                        onClick={() => pick(r)}
                      >
                        انتخاب برای دفتر
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Button disabled={page === 1} onClick={() => setPage(page - 1)}>
            قبلی
          </Button>
          <Button
            disabled={!history.data || page * 30 >= history.data.meta.total}
            onClick={() => setPage(page + 1)}
          >
            بعدی
          </Button>
        </div>
      )}
      <h3>نرخ‌های دفتر {book.book.title}</h3>
      <table className="w-full text-sm">
        <thead>
          <tr>
            {['ارز', 'نرخ', 'اعتبار از', 'اعتبار تا', 'شرح', 'وضعیت'].map(
              (t) => (
                <th key={t}>{t}</th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {book.fxRates.map((r) => (
            <tr key={r.id}>
              {[
                r.currency,
                r.rate,
                r.validFrom.slice(0, 10),
                r.validTo.slice(0, 10),
                r.source,
              ].map((v, i) => (
                <td key={i} className="border p-1">
                  {v}
                </td>
              ))}
              <td>
                {r.status === 'APPROVED' ? (
                  'مصوب'
                ) : (
                  <Button
                    disabled={
                      busy ||
                      r.makerId === actor?.userId ||
                      !perms.includes('finance.journal.approve')
                    }
                    onClick={() =>
                      void act(() => run('approve-fx', { id: r.id }, r.version))
                    }
                  >
                    تأیید مستقل دفتر
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
