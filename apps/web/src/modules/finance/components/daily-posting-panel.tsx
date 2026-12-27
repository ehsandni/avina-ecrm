'use client';
import { dailyBatchTitle, dailyBatchResult } from '../daily-posting-feedback';
import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import type {
  AccountingSnapshotV1,
  DailyPostingItem,
  DailyPostingRegister,
  DailyPostingRuleLine,
} from '@nora/contracts';
import { DatePicker } from '@/components/ui/date-picker';
import { formatSalesMoney } from '@/components/ui/money-input';
import { apiRequest } from '../api/finance-inbox-api';
import { useFinanceFiscalContext } from '../finance-fiscal-context';
import { FinanceSourceReferenceLinks } from './finance-source-references';
import { FinanceBoundProof } from './finance-bound-proof';
import {
  DailyLineFields,
  DailyPostingSettings,
  kindName,
  type DailyCommand,
} from './daily-posting-settings';

const states: Record<string, string> = {
  ISSUES: 'همه خطاها',
  READY: 'در انتظار نوبت',
  PREPARED: 'در انتظار تأیید نهایی',
  POSTED: 'ثبت قطعی',
  ERROR: 'خطای عملیات',
  BLOCKED: 'توقف ثبت',
  NO_ENTRY: 'بدون ثبت طبق قاعده',
  DEFERRED: 'انتقال به نوبت بعد',
  EMPTY: 'بدون عملیات',
  RUNNING: 'در حال اجرا',
};
const day = (value: string) =>
  new Intl.DateTimeFormat('fa-IR', {
    dateStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(value));
function EffectActions({
  item,
  book,
  send,
  canApprove,
  canPost,
  canReverse,
  busy,
}: {
  item: DailyPostingItem;
  book: AccountingSnapshotV1;
  send: DailyCommand;
  canApprove: boolean;
  canPost: boolean;
  canReverse: boolean;
  busy: boolean;
}) {
  const [reason, setReason] = useState(''),
    [accept, setAccept] = useState(false),
    [amount, setAmount] = useState(''),
    [direction, setDirection] = useState('DECREASE'),
    [date, setDate] = useState(''),
    [proof, setProof] = useState<{
      documentId: string;
      documentVersionId: string;
    } | null>(null);
  const [index, setIndex] = useState<number | null>(null),
    [line, setLine] = useState<DailyPostingRuleLine | null>(null);
  const [releaseOverride, setReleaseOverride] = useState(false);
  const run = { date: item.postingDate, category: item.category };
  return (
    <section className="space-y-2 border p-3">
      <FinanceSourceReferenceLinks references={item.references} />
      <p>
        شناسه مبدأ <bdi>{item.sourceId}</bdi> · مرجع پیگیری{' '}
        <bdi>{item.reference || '—'}</bdi>
      </p>
      {item.lastAttemptAt && (
        <p>آخرین تلاش {new Date(item.lastAttemptAt).toLocaleString('fa-IR')}</p>
      )}
      {item.originalId && (
        <a
          className="text-primary underline"
          href={'?effectId=' + item.originalId + '#daily-posting'}
        >
          مشاهده عملیات اصلی
        </a>
      )}
      <p>
        تاریخ عملیات {day(item.occurredAt)} · تأیید مالی{' '}
        {new Date(item.approvedAt).toLocaleString('fa-IR')} · نوبت اولیه{' '}
        {day(item.targetDate)} · نوبت ثبت {day(item.postingDate)}
      </p>
      <p>
        نسخه مبدأ {item.sourceVersion} · تعداد تلاش {item.attempts}{' '}
        {item.rule && ' · ' + item.rule.code + ' / ' + item.rule.version}
      </p>
      {item.error && <p role="alert">{item.error}</p>}
      {item.proposed.map((l) => (
        <div key={l.index} className="flex flex-wrap gap-3">
          <span>
            {book.accounts.find((a) => a.id === l.accountId)?.title} ·{' '}
            {l.description}
          </span>
          <span>
            بدهکار {formatSalesMoney(l.debit)} · بستانکار{' '}
            {formatSalesMoney(l.credit)}
          </span>
          {canApprove && item.state === 'PREPARED' && (
            <button
              onClick={() => {
                setIndex(l.index);
                setLine({
                  accountId: l.accountId ?? '',
                  description: l.description,
                  details: l.details,
                  side: l.debit === '0' ? 'credit' : 'debit',
                  component: 'amount',
                  percent: '100',
                });
              }}
            >
              ویرایش آرتیکل {l.index + 1}
            </button>
          )}
        </div>
      ))}
      {line && <DailyLineFields book={book} line={line} change={setLine} />}
      {(line || ['ERROR', 'BLOCKED', 'POSTED'].includes(item.state)) && (
        <label>
          علت اقدام
          <input value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      )}
      {line && (
        <button
          disabled={busy || !reason.trim()}
          onClick={() =>
            void send(
              'daily-override',
              {
                id: item.id,
                index,
                accountId: line.accountId,
                description: line.description,
                details: line.details,
                reason,
              },
              item.version,
            )
          }
        >
          ذخیره اصلاح آرتیکل
        </button>
      )}
      {['ERROR', 'BLOCKED'].includes(item.state) && (
        <>
          <label>
            <input
              type="checkbox"
              checked={accept}
              onChange={(e) => setAccept(e.target.checked)}
            />{' '}
            بررسی مجدد با نسخه جدید قاعده
          </label>
          {accept && !!item.override && (
            <label>
              <input
                type="checkbox"
                checked={releaseOverride}
                disabled={!canApprove}
                onChange={(e) => setReleaseOverride(e.target.checked)}
              />{' '}
              کنارگذاشتن اصلاح دستی نسخه قبلی
            </label>
          )}
          <button
            disabled={
              busy ||
              !reason.trim() ||
              (!!item.override && accept && !releaseOverride)
            }
            onClick={() =>
              void send(
                'daily-retry',
                {
                  id: item.id,
                  reason,
                  acceptRuleChange: accept,
                  releaseOverride,
                },
                item.version,
              )
            }
          >
            ارسال مجدد عملیات
          </button>
        </>
      )}
      {['READY', 'PREPARED'].includes(item.state) && (
        <button disabled={busy} onClick={() => void send('daily-run', run)}>
          اجرای نوبت این دسته
        </button>
      )}
      {item.state === 'PREPARED' && item.journal && canPost && (
        <button
          disabled={busy}
          onClick={() =>
            void send('daily-finalize', run, item.journal!.version)
          }
        >
          تأیید نهایی سند این دسته
        </button>
      )}
      {item.state === 'POSTED' && !item.originalId && canReverse && (
        <details>
          <summary>ثبت اصلاحیه همین عملیات</summary>
          <label>
            جهت اصلاح
            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
            >
              <option value="DECREASE">کاهش</option>
              <option value="INCREASE">افزایش</option>
            </select>
          </label>
          <label>
            مبلغ اصلاح ({item.currency})
            <input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label>
            زمان واقعی اصلاح
            <DatePicker includeTime value={date} onChange={setDate} />
          </label>
          <FinanceBoundProof
            branchId={book.book.branchId}
            sourceType="daily-posting-correction"
            sourceId={item.id}
            onSelect={setProof}
          />
          <button
            disabled={busy || !proof || !date || !amount || !reason.trim()}
            onClick={() =>
              void send(
                'daily-correct',
                {
                  id: item.id,
                  reason,
                  amount,
                  direction,
                  periodId: item.periodId,
                  occurredAt: date,
                  ...proof,
                },
                item.version,
              )
            }
          >
            تأیید و ثبت درخواست اصلاحیه
          </button>
        </details>
      )}
      {item.corrections.map((c) => (
        <p key={c.id}>
          <a
            className="text-primary underline"
            href={'?effectId=' + c.id + '#daily-posting'}
          >
            اصلاحیه · {formatSalesMoney(c.amount)} {item.currency} ·{' '}
            {states[c.state]}
          </a>
        </p>
      ))}
    </section>
  );
}
export function DailyPostingPanel({
  book,
  run,
  busy,
}: {
  book: AccountingSnapshotV1;
  busy: boolean;
  run: <T = unknown>(
    action: string,
    payload: Record<string, unknown>,
    version?: number,
  ) => Promise<T | undefined>;
}) {
  const fiscal = useFinanceFiscalContext();
  const params = useSearchParams();
  const showIssues = params?.get('daily') === 'errors';
  const fromInbox = params?.get('daily') === 'inbox';
  const effectId = params?.get('effectId') ?? '';
  const [open, setOpen] = useState(fromInbox || showIssues || !!effectId),
    [state, setState] = useState(showIssues ? 'ISSUES' : ''),
    [search, setSearch] = useState(''),
    [page, setPage] = useState(1),
    [selected, setSelected] = useState(effectId),
    [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: [
      'accounting',
      'daily-posting',
      book.book.id,
      fiscal?.key,
      state,
      search,
      page,
      effectId,
    ],
    queryFn: () =>
      apiRequest<DailyPostingRegister>(
        '/finance/accounting/books/' +
          book.book.id +
          '/daily-posting?' +
          new URLSearchParams({
            state,
            search,
            page: String(page),
            id: effectId,
          }),
      ),
    enabled: open && !fiscal?.loading,
  });
  const data = query.error || fiscal?.loading ? undefined : query.data;
  const send: DailyCommand = async (action, payload, version) => {
    setNotice('');
    const response = await run<{ state?: string; reason?: string }>(
      action,
      payload,
      version,
    );
    if (response) {
      const title = dailyBatchTitle(action);
      setNotice(
        response.reason ??
          (title
            ? dailyBatchResult(title, response).description
            : (states[response.state ?? ''] ?? 'ذخیره شد.')),
      );
      await query.refetch();
    }
  };
  const allowed = (permission: string) =>
    !!data?.permissions.includes('finance.' + permission);
  return (
    <section
      id="daily-posting"
      className="space-y-3 rounded border p-3"
      dir="rtl"
    >
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        ثبت روزانه و کارتابل خطاهای حسابداری
      </button>
      {open && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 p-2 text-sm text-slate-700">
            <span>
              اجرای خودکار هر شب ساعت ۲۳:۳۰ به وقت تهران است. پس از راه‌اندازی
              مجدد، نوبت‌های جامانده بررسی می‌شوند.
            </span>
            <button
              type="button"
              className="rounded border bg-white px-3 py-1 disabled:opacity-50"
              disabled={query.isFetching || fiscal?.loading}
              onClick={() => void query.refetch()}
            >
              به‌روزرسانی کارتابل
            </button>
          </div>
          {query.error && <p role="alert">{query.error.message}</p>}
          {query.isLoading && <p role="status">در حال دریافت کارتابل…</p>}
          {notice && <p role="status">{notice}</p>}
          {data && (
            <>
              <div className="flex flex-wrap gap-3">
                <label>
                  شماره قرارداد یا شناسه عملیات
                  <input
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                  />
                </label>
                <label>
                  وضعیت ثبت
                  <select
                    value={state}
                    onChange={(e) => {
                      setState(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">همه وضعیت‌ها</option>
                    {[
                      'ISSUES',
                      'READY',
                      'PREPARED',
                      'ERROR',
                      'BLOCKED',
                      'POSTED',
                      'NO_ENTRY',
                    ].map((k) => (
                      <option key={k} value={k}>
                        {states[k]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="overflow-auto">
                <table className="w-full text-start">
                  <thead>
                    <tr>
                      {[
                        'عملیات',
                        'شماره قرارداد',
                        'مبلغ',
                        'تاریخ هدف',
                        'وضعیت',
                        'سند',
                        '',
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((item) => (
                      <tr key={item.id}>
                        <td>{kindName(item.kind)}</td>
                        <td>{item.contractNumber ?? '—'}</td>
                        <td>
                          <bdi>
                            {formatSalesMoney(item.amount)} {item.currency}
                          </bdi>
                        </td>
                        <td>{day(item.targetDate)}</td>
                        <td>{states[item.state]}</td>
                        <td>{item.journal?.number ?? '—'}</td>
                        <td>
                          <button
                            onClick={() =>
                              setSelected(selected === item.id ? '' : item.id)
                            }
                          >
                            جزئیات عملیات
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!data.items.length && <p>عملیاتی با این مشخصات ثبت نشده است.</p>}
              <button disabled={page <= 1} onClick={() => setPage(page - 1)}>
                صفحه قبل
              </button>{' '}
              <button
                disabled={page * 50 >= data.total}
                onClick={() => setPage(page + 1)}
              >
                صفحه بعد
              </button>
              {data.items
                .filter((i) => i.id === selected)
                .map((item) => (
                  <EffectActions
                    key={item.id + '-' + item.version}
                    item={item}
                    book={book}
                    send={send}
                    canApprove={allowed('journal.approve')}
                    canPost={
                      allowed('journal.post') && allowed('journal.approve')
                    }
                    canReverse={
                      allowed('journal.reverse') && allowed('journal.approve')
                    }
                    busy={busy || !allowed('journal.create')}
                  />
                ))}
              <details>
                <summary>تاریخچه اجرای دفتر</summary>
                {data.runs.map((r) => (
                  <p key={r.id}>
                    {day(r.slot.documentDate)} ·{' '}
                    {r.slot.category === 'TRADE'
                      ? 'خرید و فروش'
                      : 'پرداخت و دریافت'}{' '}
                    · {states[r.result.state]} · ثبت {r.result.posted ?? 0} از{' '}
                    {r.result.selected ?? 0} · خطا {r.result.failed ?? 0}{' '}
                    {r.result.alreadyPosted
                      ? ' · قبلاً ثبت‌شده ' + r.result.alreadyPosted
                      : ''}
                    {r.result.deferred
                      ? ' · انتقال به نوبت بعد ' + r.result.deferred
                      : ''}
                    {r.result.retry ? ' · اجرای مجدد' : ''}
                    {r.result.number && ' · سند ' + r.result.number}{' '}
                    {r.result.reason}
                  </p>
                ))}
              </details>
              {allowed('account.manage') && allowed('journal.approve') && (
                <details>
                  <summary>تنظیمات و قواعد صدور دفتر</summary>
                  <DailyPostingSettings
                    key={book.book.id + '-' + (data.policy?.version ?? 0)}
                    book={book}
                    data={data}
                    send={send}
                    busy={busy}
                  />
                </details>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
