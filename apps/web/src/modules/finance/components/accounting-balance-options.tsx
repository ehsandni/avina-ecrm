'use client';
import { useState } from 'react';
import {
  accountingDetailLevels,
  type AccountingSnapshotV1,
} from '@nora/contracts';
import { DatePicker } from '@/components/ui/date-picker';

import { chartDetailLevelTitles } from '../accounting-chart-form';

const balanceAxes = [
  { id: 'GROUP', label: 'گروه حساب' },
  { id: 'GENERAL', label: 'حساب کل' },
  { id: 'SUBSIDIARY', label: 'حساب معین' },
  ...accountingDetailLevels.map((n) => ({
    id: 'DETAIL' + n,
    label: chartDetailLevelTitles[n],
  })),
];
type BalanceAxis = { id: string; label: string };
export function balanceAxisChoices(
  book: AccountingSnapshotV1,
  mode: string,
): BalanceAxis[] {
  return mode === 'type'
    ? [
        ...balanceAxes.slice(0, 3),
        ...book.configurations
          .filter((c) => c.kind === 'detail-types')
          .map((c) => ({ id: 'TYPE:' + c.id, label: c.title })),
      ]
    : balanceAxes;
}
const control = 'rounded border bg-background p-1.5 text-sm';
const action = 'rounded border px-2 py-1 text-sm disabled:opacity-40';

export function BalancePriorityPicker({
  value,
  change,
  choices,
}: {
  value: string[];
  choices: BalanceAxis[];
  change: (axes: string[]) => void;
}) {
  const [available, setAvailable] = useState(''),
    [selected, setSelected] = useState(''),
    [search, setSearch] = useState<string | null>(null);
  const axisTitle = (id: string) =>
    choices.find((item) => item.id === id)?.label ?? id;
  const index = value.indexOf(selected);
  function add(id: string) {
    if (id && !value.includes(id) && value.length < 12) {
      change([...value, id]);
      setSelected(id);
    }
  }
  function move(delta: number) {
    const next = [...value];
    if (index < 0 || index + delta < 0 || index + delta >= next.length) return;
    next.splice(index, 1);
    next.splice(index + delta, 0, selected);
    change(next);
  }
  function list(
    title: string,
    items: string[],
    active: string,
    pick: (v: string) => void,
    double?: (v: string) => void,
  ) {
    return (
      <div
        role="listbox"
        aria-label={title}
        className="h-40 overflow-auto rounded border bg-background"
      >
        {items.map((id) => (
          <button
            type="button"
            role="option"
            aria-selected={active === id}
            className={
              'block w-full border-b px-2 py-1 text-start text-sm ' +
              (active === id ? 'bg-primary/15 font-bold' : '')
            }
            key={id}
            onClick={() => pick(id)}
            onDoubleClick={() => double?.(id)}
          >
            {axisTitle(id)}
          </button>
        ))}
      </div>
    );
  }
  return (
    <fieldset dir="rtl" className="rounded border p-3 sm:col-span-2">
      <legend>اولویت‌بندی حساب‌ها</legend>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p>سطوح قابل انتخاب</p>
          {list(
            'سطوح قابل انتخاب',
            choices.map((a) => a.id),
            available,
            setAvailable,
            add,
          )}
          <button
            className={action}
            type="button"
            disabled={
              !available || value.includes(available) || value.length >= 12
            }
            onClick={() => add(available)}
          >
            افزودن به اولویت‌ها ←
          </button>
        </div>
        <div>
          <p>ترتیب گزارش</p>
          {search !== null && (
            <input
              autoFocus
              aria-label="جستجوی اولویت"
              className={control}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
          {list(
            'ترتیب گزارش',
            value.filter((id) => !search || axisTitle(id).includes(search)),
            selected,
            setSelected,
          )}
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              className={action}
              disabled={index < 0}
              onClick={() => {
                change(value.filter((id) => id !== selected));
                setSelected(value[index + 1] ?? value[index - 1] ?? '');
              }}
            >
              حذف
            </button>
            <button
              type="button"
              className={action}
              disabled={index < 1}
              onClick={() => move(-1)}
            >
              بالا
            </button>
            <button
              type="button"
              className={action}
              disabled={index < 0 || index === value.length - 1}
              onClick={() => move(1)}
            >
              پایین
            </button>
            <button
              type="button"
              className={action}
              onClick={() => setSearch(search === null ? '' : null)}
            >
              جستجو
            </button>
          </div>
        </div>
      </div>
    </fieldset>
  );
}

export const balanceStatusLabels = {
  POSTED: 'قطعی شده',
  APPROVED: 'بررسی شده',
  PENDING_APPROVAL: 'در انتظار بررسی',
  DRAFT: 'موقت',
};

export function BalanceSecondaryFilters({
  book,
  axes,
  choices,
  options,
  set,
}: {
  book: AccountingSnapshotV1;
  axes: string[];
  choices: BalanceAxis[];
  options: Record<string, string>;
  set: (key: string, value: string) => void;
}) {
  const pick = (
    key: string,
    label: string,
    items: { id: string; title: string }[],
  ) => (
    <label key={key} className="grid gap-1">
      {label}
      <select
        multiple
        aria-label={label}
        className={control}
        value={(options[key] ?? '').split(',').filter(Boolean)}
        onChange={(e) =>
          set(
            key,
            Array.from(e.target.selectedOptions, (o) => o.value).join(','),
          )
        }
      >
        {items.map((o) => (
          <option key={o.id} value={o.id}>
            {o.title}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-2 sm:col-span-2">
      {pick(
        'typeIds',
        'نوع سند',
        book.configurations.filter((c) => c.kind === 'voucher-types'),
      )}
      {pick(
        'statuses',
        'وضعیت سند',
        Object.entries(balanceStatusLabels).map(([id, title]) => ({
          id,
          title,
        })),
      )}
      {(['description', 'trackingNumber'] as const).map((key) => (
        <div className="grid gap-1" key={key}>
          <label>
            {key === 'description' ? 'شرح سند' : 'شماره پیگیری'}
            <input
              className={control}
              value={options[key] ?? ''}
              onChange={(event) => set(key, event.target.value)}
            />
          </label>
          <label>
            روش تطبیق
            <select
              className={control}
              value={
                options[key + 'Match'] ??
                (key === 'description' ? 'CONTAINS' : 'EXACT')
              }
              onChange={(event) => set(key + 'Match', event.target.value)}
            >
              <option value="EXACT">برابر باشد</option>
              <option value="CONTAINS">شامل باشد</option>
              <option value="STARTS">شروع شود با</option>
              <option value="ENDS">پایان یابد با</option>
            </select>
          </label>
        </div>
      ))}
      {axes.map((axis) =>
        pick(
          'only' + axis,
          choices.find((item) => item.id === axis)?.label ?? axis,
          (axis.startsWith('TYPE:')
            ? book.details.filter((detail) => detail.typeId === axis.slice(5))
            : axis.startsWith('DETAIL')
              ? book.details
              : book.accounts.filter((a) => a.level === axis)
          ).map((a) => ({ id: a.id, title: a.code + ' — ' + a.title })),
        ),
      )}
      <label>
        مبنای فیلتر مبلغ{' '}
        <select
          className={control}
          value={options.amountTarget ?? 'ROW'}
          onChange={(e) => set('amountTarget', e.target.value)}
        >
          <option value="ROW">مبلغ ردیف سند</option>
          <option value="BALANCE">مانده حساب</option>
        </select>
      </label>
      {Object.entries({
        minReference: 'از شماره عطف',
        maxReference: 'تا شماره عطف',
        minAuxiliary: 'از شماره فرعی',
        maxAuxiliary: 'تا شماره فرعی',
        issuerId: 'شناسه صادرکننده',
        reviewerId: 'شناسه بررسی‌کننده',
        minDebit:
          options.amountTarget === 'BALANCE'
            ? 'حداقل مانده بدهکار'
            : 'حداقل بدهکار ردیف',
        maxDebit:
          options.amountTarget === 'BALANCE'
            ? 'حداکثر مانده بدهکار'
            : 'حداکثر بدهکار ردیف',
        minCredit:
          options.amountTarget === 'BALANCE'
            ? 'حداقل مانده بستانکار'
            : 'حداقل بستانکار ردیف',
        maxCredit:
          options.amountTarget === 'BALANCE'
            ? 'حداکثر مانده بستانکار'
            : 'حداکثر بستانکار ردیف',
        currency: 'کد ارز',
      }).map(([key, label]) => (
        <label key={key} className="grid gap-1">
          {label}
          <input
            className={control}
            value={options[key] ?? ''}
            onChange={(e) =>
              set(
                key,
                key === 'currency'
                  ? e.target.value.toUpperCase()
                  : e.target.value,
              )
            }
          />
        </label>
      ))}
      <label>
        از تاریخ پیگیری
        <DatePicker
          value={options.trackingFrom ?? ''}
          onChange={(d) => set('trackingFrom', d)}
        />
      </label>
      <label>
        تا تاریخ پیگیری
        <DatePicker
          value={options.trackingTo ?? ''}
          onChange={(d) => set('trackingTo', d)}
        />
      </label>
      <label>
        مبنای مبلغ{' '}
        <select
          className={control}
          value={options.amountBasis ?? 'BASE'}
          onChange={(e) => set('amountBasis', e.target.value)}
        >
          <option value="BASE">ارز پایه دفتر</option>
          <option value="FOREIGN">ارز انتخاب‌شده</option>
          <option value="BOTH">ارز پایه و ارز انتخاب‌شده</option>
        </select>
      </label>
      {Object.entries({
        foreignOnly: 'فقط ردیف‌های ارزی',
        activeOnly: 'معین‌های فعال',
        traceableOnly: 'معین‌های دارای ویژگی پیگیری',
        withoutDetails: 'فقط ردیف‌های بدون تفصیلی',
      }).map(([key, label]) => (
        <label key={key}>
          <input
            type="checkbox"
            checked={options[key] === 'true'}
            onChange={(e) => set(key, e.target.checked ? 'true' : '')}
          />{' '}
          {label}
        </label>
      ))}
    </div>
  );
}

export function fiscalMonths(start: string, end: string) {
  const months: { title: string; start: string; end: string }[] = [];
  const fmt = new Intl.DateTimeFormat('fa-IR', {
    calendar: 'persian',
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
  });
  for (
    const d = new Date(start);
    Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) <= end;
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    const title = fmt.format(d),
      date = d.toISOString().slice(0, 10),
      last = months[months.length - 1];
    if (last?.title === title) last.end = date;
    else months.push({ title, start: date, end: date });
  }
  return months;
}
