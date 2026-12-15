'use client';
import { useState, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../api/finance-inbox-api';
import { FinanceBoundProof } from './finance-bound-proof';
import { Button } from '@/components/ui/button';

type Row = {
  id: string;
  branchId: string;
  number: string;
  payer: string;
  declared: string;
  site: string;
  amount: string;
  free: string;
  bankSettled: string;
  tracking: string;
  terminal: string;
  bankReference: string;
  verifiedAt: string;
  status: keyof typeof statuses;
  accounting: string | null;
  allocations: {
    id: string;
    number: string;
    customer: string;
    amount: string;
    reason: string;
    reviewer: string;
    at: string;
    accounting: string | null;
  }[];
};
type Target = {
  id: string;
  contractNumber: string;
  customerName: string;
  customerId: string;
  version: number;
  outstanding: string;
};
type Proof = { documentId: string; documentVersionId: string };
const statuses = {
  PENDING: 'در انتظار تطبیق و تخصیص به قرارداد',
  PARTIAL: 'تخصیص جزئی',
  ALLOCATED: 'تخصیص کامل',
  NATIVE: 'در مسیر دریافت سفارش ثبت شده',
};
const base = '/finance/guest-receipts';
const fieldClass =
  'mt-1 block w-full max-w-xl rounded-md border bg-background px-3 py-2 text-sm';
function money(value: string) {
  const [whole, fraction] = value.split('.');
  return (
    BigInt(whole!).toLocaleString('fa-IR') +
    (fraction
      ? '٫' + fraction.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!)
      : '') +
    ' ریال'
  );
}
const accountingLabel = (state: string | null) =>
  ({
    READY: 'آماده بررسی ثبت',
    BLOCKED: 'نیازمند بررسی مالی',
    ERROR: 'خطای ثبت',
    PREPARED: 'پیش‌نویس',
    POSTED: 'ثبت قطعی',
  })[state ?? ''] ??
  (state || 'وارد صف ثبت نشده');
const failure = (e: unknown) =>
  e instanceof Error ? e.message : 'دریافت اطلاعات ناموفق بود.';

function GuestReview({
  row,
  bookId,
  scope,
  done,
}: {
  row: Row;
  bookId: string;
  scope: string;
  done: () => Promise<unknown>;
}) {
  const [number, setNumber] = useState(row.declared),
    [lookup, setLookup] = useState(''),
    [targetId, select] = useState(''),
    [amount, setAmount] = useState(''),
    [reason, explain] = useState(''),
    [proof, attach] = useState<Proof>(),
    [reviewed, review] = useState(false),
    [busy, wait] = useState(false),
    [message, report] = useState('');
  const key = useRef({ payload: '', id: '' });
  const targets = useQuery({
    queryKey: ['guest-contracts', scope, row.id, lookup],
    queryFn: () =>
      apiRequest<{ data: Target[] }>(
        base +
          '/' +
          row.id +
          '/contracts?' +
          new URLSearchParams({ number: lookup }),
      ),
    enabled: !!lookup,
  });
  const chosen = targets.data?.data.find((t) => t.id === targetId);
  async function submit(sync: boolean) {
    if (busy) return;
    wait(true);
    report('');
    try {
      if (sync) {
        const result = await apiRequest<{ state: string | null }>(
          base + '/' + row.id + '/accounting',
          { method: 'POST' },
        );
        report(
          result.state
            ? accountingLabel(result.state)
            : 'دفتر، دوره و تنظیم فعال ثبت این عملیات را بررسی کنید.',
        );
      } else {
        if (
          !chosen ||
          !reviewed ||
          reason.trim().length < 10 ||
          !/^[1-9]\d*$/.test(amount)
        )
          throw Error('قرارداد، مبلغ ریالی، مدرک و علت تطبیق را بررسی کنید.');
        const payload = {
          bookId,
          contractId: chosen.id,
          customerId: chosen.customerId,
          version: chosen.version,
          amount,
          expectedFree: row.free,
          reason,
          currency: 'IRR',
          evidenceReviewed: reviewed,
          ...proof,
        };
        const serial = JSON.stringify(payload);
        if (key.current.payload !== serial)
          key.current = { payload: serial, id: crypto.randomUUID() };
        await apiRequest(base + '/' + row.id + '/allocate', {
          method: 'POST',
          body: JSON.stringify({ ...payload, operationId: key.current.id }),
        });
        select('');
        review(false);
        setAmount('');
        explain('');
        report('تخصیص ثبت شد.');
        await targets.refetch();
      }
      await done();
    } catch (e) {
      report(failure(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="space-y-3 rounded border p-3">
      {row.status !== 'NATIVE' && (
        <Button disabled={busy} onClick={() => void submit(true)}>
          بررسی ثبت حسابداری
        </Button>
      )}
      {['PARTIAL', 'PENDING'].includes(row.status) && (
        <>
          <label className="block">
            شماره قرارداد مقصد{' '}
            <input
              className={fieldClass}
              value={number}
              maxLength={40}
              onChange={(e) => {
                setNumber(e.target.value);
                select('');
                setLookup('');
                review(false);
              }}
            />
          </label>
          <Button
            disabled={busy || !number.trim()}
            onClick={() => {
              setLookup(number.trim());
              if (lookup === number.trim()) void targets.refetch();
            }}
          >
            جست‌وجوی قرارداد
          </Button>
          {targets.isError && <p role="alert">{failure(targets.error)}</p>}
          {targets.data &&
            (targets.data.data.length ? (
              <label className="block">
                قرارداد و مشتری
                <select
                  className={fieldClass}
                  value={targetId}
                  onChange={(e) => {
                    select(e.target.value);
                    review(false);
                  }}
                >
                  <option value="">انتخاب کنید</option>
                  {targets.data.data.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.contractNumber} · {t.customerName} · مانده{' '}
                      {money(t.outstanding)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p>قرارداد قابل تخصیص با مانده ریالی در این دفتر پیدا نشد.</p>
            ))}
          {chosen && (
            <>
              <label className="block">
                مبلغ تخصیص (ریال){' '}
                <input
                  className={fieldClass}
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) =>
                    setAmount(
                      e.target.value.replace(/[۰-۹]/g, (d) =>
                        String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)),
                      ),
                    )
                  }
                />
              </label>
              <label className="block">
                علت تطبیق{' '}
                <textarea
                  className={fieldClass}
                  value={reason}
                  maxLength={500}
                  onChange={(e) => explain(e.target.value)}
                />
              </label>
              <details>
                <summary>مدرک تکمیلی تطبیق</summary>
                <FinanceBoundProof
                  branchId={row.branchId}
                  sourceType="guest_receipt"
                  sourceId={row.id}
                  onSelect={attach}
                />
                {proof && <p>مدرک انتخاب شد.</p>}
              </details>
              <label className="block">
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(e) => review(e.target.checked)}
                />{' '}
                رسید بانکی و ارتباط آن با این مشتری و قرارداد را بررسی کردم.
              </label>
              <Button
                disabled={
                  busy || !reviewed || reason.trim().length < 10 || !amount
                }
                onClick={() => void submit(false)}
              >
                ثبت تخصیص به قرارداد
              </Button>
            </>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
export function GuestReceipts({
  scope,
  bookId,
  canApprove,
  active = true,
}: {
  active?: boolean;
  scope: string;
  bookId: string;
  canApprove: boolean;
}) {
  const [search, find] = useState(''),
    [page, turn] = useState(1),
    [prior, before] = useState(false),
    [open, show] = useState('');
  const rows = useQuery({
    enabled: active,
    retry: false,
    queryKey: ['finance-guest-receipts', scope, search, page, prior],
    queryFn: () =>
      apiRequest<{ data: Row[]; more: boolean }>(
        base +
          '?' +
          new URLSearchParams({
            search,
            page: String(page),
            prior: String(prior),
          }),
      ),
  });
  return (
    <section
      className="space-y-4 border-t p-4 text-sm"
      aria-label="رسیدهای پرداخت مهمان سایت"
    >
      <p className="text-sm leading-6 text-muted-foreground">
        شماره قرارداد اعلامی را با مدرک پرداخت بررسی کنید. فقط مبلغ تخصیص‌یافته
        از مانده قرارداد کم می‌شود.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 basis-72">
          جست‌وجوی قرارداد اعلامی، پرداخت‌کننده یا مرجع{' '}
          <input
            className={fieldClass}
            value={search}
            maxLength={100}
            onChange={(e) => {
              find(e.target.value);
              turn(1);
              show('');
            }}
          />
        </label>
        <label className="flex min-h-10 items-center gap-2">
          <input
            type="checkbox"
            checked={prior}
            onChange={(e) => {
              before(e.target.checked);
              turn(1);
              show('');
            }}
          />{' '}
          رسیدهای دوره‌های قبل
        </label>
      </div>
      {rows.isPending ? (
        <p>در حال دریافت رسیدها…</p>
      ) : rows.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 text-destructive"
        >
          {failure(rows.error)}{' '}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void rows.refetch()}
          >
            تلاش مجدد
          </Button>
        </div>
      ) : !rows.data?.data.length ? (
        <p className="rounded-xl border border-dashed bg-muted/40 p-4 text-center text-muted-foreground">
          رسیدی برای این انتخاب وجود ندارد.
        </p>
      ) : (
        rows.data.data.map((r) => (
          <article key={r.id} className="space-y-2 border-t pt-2">
            <button
              type="button"
              className="w-full rounded-lg bg-muted/60 p-3 text-start font-semibold hover:bg-muted"
              aria-expanded={open === r.id}
              onClick={() => show(open === r.id ? '' : r.id)}
            >
              {r.number} · {r.payer} · {money(r.amount)} · {statuses[r.status]}
            </button>
            {open === r.id && (
              <>
                <p>
                  قرارداد اعلامی {r.declared} · مانده آزاد {money(r.free)} ·
                  تسویه بانکی تأییدشده {money(r.bankSettled)}
                </p>
                <p>
                  مرجع بانک {r.bankReference} · پیگیری {r.tracking} · پایانه{' '}
                  {r.terminal} ·{' '}
                  {new Date(r.verifiedAt).toLocaleString('fa-IR', {
                    timeZone: 'Asia/Tehran',
                  })}
                </p>
                <p>حسابداری دریافت · {accountingLabel(r.accounting)}</p>
                {r.allocations.map((a) => (
                  <p key={a.id}>
                    قرارداد {a.number} · {a.customer} · {money(a.amount)} ·{' '}
                    {a.reason} · {a.reviewer} ·{' '}
                    {new Date(a.at).toLocaleDateString('fa-IR', {
                      timeZone: 'Asia/Tehran',
                    })}{' '}
                    · {accountingLabel(a.accounting)}
                  </p>
                ))}
                {canApprove && (
                  <GuestReview
                    row={r}
                    bookId={bookId}
                    scope={scope}
                    done={rows.refetch}
                  />
                )}
              </>
            )}
          </article>
        ))
      )}
      {(page > 1 || rows.data?.more) && (
        <div className="flex gap-2">
          <Button
            disabled={page === 1}
            onClick={() => {
              show('');
              turn(page - 1);
            }}
          >
            قبلی
          </Button>
          <span>{page.toLocaleString('fa-IR')}</span>
          <Button
            disabled={!rows.data?.more}
            onClick={() => {
              show('');
              turn(page + 1);
            }}
          >
            بعدی
          </Button>
        </div>
      )}
    </section>
  );
}
