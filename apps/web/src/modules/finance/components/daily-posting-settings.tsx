'use client';
import { useState } from 'react';
import {
  accountingDetailLevels,
  accountingFinancialEventLabels,
  isAccountingDetailLevelEnabled,
  type AccountingSnapshotV1,
  type DailyPostingRegister,
  type DailyPostingDefinition,
  type DailyPostingRuleLine,
} from '@nora/contracts';
import { DatePicker } from '@/components/ui/date-picker';
export type DailyCommand = (
  action: string,
  payload: Record<string, unknown>,
  version?: number,
) => Promise<void>;
export function kindName(kind: string) {
  const names: Record<string, string> = {
    TRADE_CORRECTION: 'اصلاح خرید و فروش',
    FUNDS_CORRECTION: 'اصلاح پرداخت و دریافت',
    GATEWAY_SETTLEMENT: 'تسویه بانکی درگاه',
    GUEST_GATEWAY_RECEIPT: 'وجوه درگاهی شناسایی‌نشده',
    GUEST_RECEIPT_ALLOCATION: 'انتقال وجوه شناسایی‌نشده به حساب مشتری',
  };
  const stage: Record<string, string> = {
    REGISTERED: 'ثبت',
    ISSUED: 'صدور',
    HANDED_OVER: 'تحویل',
    DEPOSITED: 'واگذاری',
    BOUNCED: 'برگشت بانکی',
    RETURNED: 'عودت',
    CANCELLED: 'لغو',
    REPLACED: 'تعویض',
    ORIGINAL_APPROVED: 'تأیید اصل',
  };
  for (const [prefix, title] of Object.entries({
    RECEIVABLE: 'چک دریافتی',
    PAYABLE: 'چک پرداختی',
    GUARANTEE: 'چک تضمین',
  })) {
    if (kind.startsWith(prefix + '_'))
      return (stage[kind.slice(prefix.length + 1)] ?? '') + ' ' + title;
  }
  return accountingFinancialEventLabels[kind] ?? names[kind] ?? kind;
}
const row = (side: string): DailyPostingRuleLine => ({
  accountId: '',
  component: 'amount',
  percent: '100',
  description: '',
  side,
  details: {},
});
export function DailyLineFields({
  book,
  line,
  change,
}: {
  book: AccountingSnapshotV1;
  line: DailyPostingRuleLine;
  change: (r: DailyPostingRuleLine) => void;
}) {
  const account = book.accounts.find((a) => a.id === line.accountId);
  return (
    <>
      <label>
        حساب معین
        <select
          value={line.accountId}
          onChange={(e) =>
            change({ ...line, accountId: e.target.value, details: {} })
          }
        >
          <option value="">انتخاب حساب</option>
          {book.accounts
            .filter((a) => a.active && a.level === 'SUBSIDIARY')
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} · {a.title}
              </option>
            ))}
        </select>
      </label>
      {account &&
        accountingDetailLevels
          .filter((n) => isAccountingDetailLevelEnabled(account.attributes, n))
          .map((n) => (
            <label key={n}>
              تفصیلی سطح {n}
              <select
                value={line.details['detail' + n + 'Id'] ?? ''}
                onChange={(e) =>
                  change({
                    ...line,
                    details: {
                      ...line.details,
                      ['detail' + n + 'Id']: e.target.value,
                    },
                  })
                }
              >
                <option value="">انتخاب تفصیلی</option>
                <option value="@customer">مشتری عملیات</option>
                <option value="@bank">حساب بانکی عملیات</option>
                {book.details
                  .filter((d) => d.active)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} · {d.title}
                    </option>
                  ))}
              </select>
            </label>
          ))}
      <label>
        شرح آرتیکل
        <input
          value={line.description}
          onChange={(e) => change({ ...line, description: e.target.value })}
        />
      </label>
    </>
  );
}
export function DailyPostingSettings({
  data,
  book,
  send,
  busy,
}: {
  data: DailyPostingRegister;
  book: AccountingSnapshotV1;
  send: DailyCommand;
  busy: boolean;
}) {
  const [policy, setPolicy] = useState(
    data.policy ?? {
      enabled: false,
      automatic: true,
      cutoff: '23:30',
      timeZone: 'Asia/Tehran',
      kinds: [],
      version: 0,
    },
  );
  const [code, setCode] = useState(''),
    [kind, setKind] = useState('CUSTOMER_RECEIPT'),
    [currency, setCurrency] = useState(book.book.baseCurrency),
    [date, setDate] = useState('');
  const fresh: DailyPostingDefinition = {
    typeId: null,
    enabled: true,
    noEntry: false,
    criteria: {},
    salesTreatment: '',
    lines: [row('debit'), row('credit')],
  };
  const [d, setD] = useState(fresh);
  const versions = data.rules.filter((r) => r.code === code),
    latest = versions[0];
  const approval = book.configurations.filter(
    (c) => c.kind === 'approval-policies' && c.active,
  );
  return (
    <section className="space-y-4">
      <fieldset className="grid gap-3 border p-3 md:grid-cols-3">
        <legend>تنظیمات دفتر {book.book.title}</legend>
        <label>
          <input
            type="checkbox"
            checked={policy.enabled}
            onChange={(e) =>
              setPolicy({ ...policy, enabled: e.target.checked })
            }
          />{' '}
          پذیرش عملیات جدید
        </label>
        <label>
          روش ثبت
          <select
            value={policy.automatic ? 'auto' : 'manual'}
            onChange={(e) =>
              setPolicy({ ...policy, automatic: e.target.value === 'auto' })
            }
          >
            <option value="auto">ثبت قطعی خودکار</option>
            <option value="manual">بررسی و ثبت دستی</option>
          </select>
        </label>
        <label>
          زمان مرز
          <input
            type="time"
            value={policy.cutoff}
            onChange={(e) => setPolicy({ ...policy, cutoff: e.target.value })}
          />
        </label>
        <label>
          منطقه زمانی دفتر
          <input
            dir="ltr"
            placeholder="Asia/Tehran"
            value={policy.timeZone}
            onChange={(e) => setPolicy({ ...policy, timeZone: e.target.value })}
          />
        </label>
        {(policy.cutoff !== '23:30' || policy.timeZone !== 'Asia/Tehran') && (
          <p className="md:col-span-3 text-sm text-amber-800" role="status">
            این تنظیم زمان سررسید عملیات دفتر را تعیین می‌کند. اگر سررسید بعد از
            ساعت ۲۳:۳۰ تهران باشد، عملیات در اجرای شب بعد بررسی می‌شود.
          </p>
        )}
        <details className="md:col-span-3">
          <summary>انتخاب عملیات مشمول ({policy.kinds.length})</summary>
          <div className="grid gap-2 sm:grid-cols-3">
            {data.postingKinds.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={policy.kinds.includes(k)}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      kinds: e.target.checked
                        ? [...policy.kinds, k]
                        : policy.kinds.filter((x) => x !== k),
                    })
                  }
                />{' '}
                {kindName(k)}
              </label>
            ))}
          </div>
        </details>
        <button
          disabled={busy}
          onClick={() =>
            void send('daily-policy', { ...policy }, data.policy?.version ?? 0)
          }
        >
          ذخیره تنظیمات دفتر
        </button>
      </fieldset>
      {approval.map((a) => (
        <label className="block" key={a.id}>
          <input
            disabled={busy}
            type="checkbox"
            checked={a.attributes.allowSelfApproval === true}
            onChange={(e) =>
              void send(
                'save-configuration',
                {
                  id: a.id,
                  code: a.code,
                  title: a.title,
                  active: a.active,
                  kind: a.kind,
                  attributes: {
                    ...a.attributes,
                    allowSelfApproval: e.target.checked,
                  },
                },
                a.version,
              )
            }
          />{' '}
          اجازه تأیید سند توسط سازنده در سیاست «{a.title}»
        </label>
      ))}
      <fieldset className="space-y-3 border p-3">
        <legend>قواعد صدور آرتیکل</legend>
        <label>
          انتخاب نسخه برای بازبینی
          <select
            defaultValue=""
            onChange={(e) => {
              const r = data.rules.find((x) => x.id === e.target.value);
              if (!r) {
                setCode('');
                setD(fresh);
                return;
              }
              setD(r.definition);
              setCode(r.code);
              setKind(r.kind);
              setCurrency(r.currency);
              setDate(
                new Intl.DateTimeFormat('sv-SE', {
                  timeZone: data.policy?.timeZone ?? 'UTC',
                  year: 'numeric',
                  month: '2-digit',
                  day: '2-digit',
                }).format(new Date(r.effectiveFrom)),
              );
            }}
          >
            <option value="">قاعده جدید</option>
            {data.rules.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code} · نسخه {r.version}
              </option>
            ))}
          </select>
        </label>
        <div className="grid gap-2 sm:grid-cols-3">
          <label>
            کد قاعده
            <input value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          <label>
            نوع عملیات
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              {data.postingKinds.map((k) => (
                <option key={k} value={k}>
                  {kindName(k)}
                </option>
              ))}
            </select>
          </label>
          <label>
            ارز عملیات
            <input
              dir="ltr"
              maxLength={3}
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            />
          </label>
          <label>
            شروع اعتبار
            <DatePicker value={date} onChange={setDate} />
          </label>
          <label>
            نوع سند دفتر
            <select
              value={d.typeId ?? ''}
              onChange={(e) => setD({ ...d, typeId: e.target.value })}
            >
              <option value="">انتخاب نوع سند</option>
              {book.configurations
                .filter((c) => c.kind === 'voucher-types' && c.active)
                .map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.title}
                  </option>
                ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={d.enabled}
              onChange={(e) => setD({ ...d, enabled: e.target.checked })}
            />{' '}
            نسخه فعال
          </label>
          {kind.startsWith('GUARANTEE_') && (
            <label>
              <input
                type="checkbox"
                checked={d.noEntry}
                onChange={(e) => setD({ ...d, noEntry: e.target.checked })}
              />{' '}
              تضمین فقط پیگیری شود
            </label>
          )}
          {kind === 'SALES_CONTRACT_CONFIRMED' && (
            <label>
              شناسایی درآمد
              <select
                value={d.salesTreatment}
                onChange={(e) => setD({ ...d, salesTreatment: e.target.value })}
              >
                <option value="">انتخاب سیاست مصوب</option>
                <option value="RECOGNIZED">طبق همین سند</option>
                <option value="DEFERRED">انتقالی تا ایفای تعهد</option>
              </select>
            </label>
          )}
        </div>
        <details>
          <summary>شرایط تطبیق با منبع</summary>
          {Object.entries({
            subtype: 'زیرنوع یا جهت اصلاح',
            site: 'سایت مبدأ',
            partyId: 'شناسه طرف حساب',
            accountId: 'شناسه حساب بانکی',
            issuerId: 'شناسه صادرکننده',
            source: 'ماژول منبع',
            method: 'روش پرداخت',
          }).map(([field, label]) => (
            <label key={field}>
              {label}
              <input
                value={d.criteria[field] ?? ''}
                onChange={(e) => {
                  const criteria = { ...d.criteria };
                  if (e.target.value) criteria[field] = e.target.value;
                  else delete criteria[field];
                  setD({ ...d, criteria });
                }}
              />
            </label>
          ))}
        </details>
        {!d.noEntry &&
          d.lines.map((l, i) => {
            const change = (next: DailyPostingRuleLine) =>
              setD({
                ...d,
                lines: d.lines.map((item, k) => (k === i ? next : item)),
              });
            return (
              <fieldset
                key={i}
                className="grid gap-2 rounded border p-2 sm:grid-cols-3"
              >
                <legend>آرتیکل {i + 1}</legend>
                <label>
                  جهت
                  <select
                    value={l.side}
                    onChange={(e) => change({ ...l, side: e.target.value })}
                  >
                    <option value="debit">بدهکار</option>
                    <option value="credit">بستانکار</option>
                  </select>
                </label>
                <label>
                  مبنای مبلغ
                  <select
                    value={l.component}
                    onChange={(e) =>
                      change({ ...l, component: e.target.value })
                    }
                  >
                    {Object.entries({
                      amount: 'مبلغ عملیات',
                      gross: 'ناخالص تسویه',
                      net: 'خالص تسویه',
                      fee: 'کارمزد واقعی',
                    }).map(([key, title]) => (
                      <option key={key} value={key}>
                        {title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  درصد
                  <input
                    inputMode="decimal"
                    value={l.percent}
                    onChange={(e) => change({ ...l, percent: e.target.value })}
                  />
                </label>
                <DailyLineFields book={book} line={l} change={change} />
                <button
                  onClick={() =>
                    setD({ ...d, lines: d.lines.filter((_, k) => k !== i) })
                  }
                >
                  حذف آرتیکل {i + 1}
                </button>
              </fieldset>
            );
          })}
        {!d.noEntry && (
          <button
            onClick={() => setD({ ...d, lines: [...d.lines, row('debit')] })}
          >
            افزودن آرتیکل
          </button>
        )}
        <button
          disabled={
            busy ||
            !date ||
            !code ||
            (kind === 'SALES_CONTRACT_CONFIRMED' &&
              d.enabled &&
              !d.salesTreatment)
          }
          onClick={() =>
            void send(
              'daily-rule',
              {
                code,
                kind,
                currency,
                effectiveFrom: date,
                definition: { ...d, lines: d.noEntry ? [] : d.lines },
              },
              latest?.version ?? 0,
            )
          }
        >
          تأیید و ذخیره نسخه قاعده
        </button>
      </fieldset>
    </section>
  );
}
