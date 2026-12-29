'use client';
import { useState, type FormEvent } from 'react';
import {
  TicketPercent,
  Copy,
  RefreshCw,
  Check,
  ChartNoAxesCombined,
  Plus,
  ChevronDown,
  ShieldCheck,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/overlays';
import { DatePicker } from '@/components/ui/date-picker';
import { Button } from '@/components/ui/button';
import { salesApi } from '../api/client';
import { useAccessActor } from '@/modules/iam/access-context';

const labels = {
  active: 'فعال',
  pending: 'در انتظار تأیید',
  used: 'مصرف کامل',
  held: 'رزرو شده',
  disabled: 'غیرفعال',
  expired: 'منقضی',
};
const sites = {
  'jahan-bastan': 'جهان باستان',
  nss: 'نیایش سیر',
  ghestiroo: 'قسطی‌رو',
};
const services = {
  ALL: 'همه خدمات',
  TOUR: 'تور',
  FLIGHT: 'بلیط',
  HOTEL: 'هتل',
};
type Item = {
  code: string;
  seller: string;
  name: string;
  kind: string;
  value: string;
  ceiling: string;
  service: keyof typeof services;
  created: string;
  expires: string;
  uses: number;
  used: number;
  held: number;
  spent: string;
  sales: string;
  state: keyof typeof labels;
};
type Panel = {
  data: Item[];
  manager: boolean;
  limits: {
    id: string;
    name: string;
    monthly: string | null;
    automatic: string | null;
    daily: string;
    today: string;
    day: string;
  }[];
};
type Usage = {
  number: string | null;
  name: string | null;
  site: keyof typeof sites;
  paid: string | null;
  reserved: string;
  gross: string;
  discount: string;
  net: string;
};
function randomCode() {
  return (
    'TR-' +
    Array.from(crypto.getRandomValues(new Uint8Array(5)), (x) =>
      x.toString(16).padStart(2, '0'),
    )
      .join('')
      .toUpperCase()
  );
}
const money = (n: string | bigint) => (Number(n) / 10).toLocaleString('fa-IR');
const date = (v: string) =>
  new Date(v).toLocaleString('fa-IR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Tehran',
  });
const field =
  'w-full min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/40';
const box = 'rounded-2xl border border-border p-4';
function amount(data: FormData, key: string) {
  return String(BigInt(String(data.get(key) || 0)) * 10n);
}
function Amount({
  title,
  id,
  initial = '',
  min = 1,
}: {
  title: string;
  id: string;
  initial?: string;
  min?: number;
}) {
  return (
    <label>
      {title}
      <input
        dir="ltr"
        type="number"
        step="1"
        min={min}
        max="900000000000000"
        required
        defaultValue={initial}
        name={id}
        className={field}
      />
    </label>
  );
}
export function SalesCoupons() {
  const actor = useAccessActor();
  const [open, setOpen] = useState(false),
    [report, setReport] = useState(false),
    [panel, setPanel] = useState<Panel>(),
    [code, setCode] = useState(''),
    [percent, setPercent] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [note, setNote] = useState(''),
    [filter, setFilter] = useState(''),
    [owner, setOwner] = useState(''),
    [state, setState] = useState(''),
    [details, setDetails] = useState<{ code: string; data: Usage[] }>(),
    [selected, setSelected] = useState('');
  const policy = panel?.limits.find((l) => l.id === selected);
  const items = (panel?.data ?? []).filter(
    (r) =>
      (!owner || r.seller === owner) &&
      (!filter ||
        (r.name + ' ' + r.code)
          .toLowerCase()
          .includes(filter.trim().toLowerCase())) &&
      (!state ||
        r.state === state ||
        (state === 'unused' && !r.used) ||
        (state === 'redeemed' && r.used > 0)),
  );
  const summary = [
    ['تعداد کد', items.length],
    ['دفعات استفاده', items.reduce((s, r) => s + r.used, 0)],
    ['تخفیف مصرف‌شده', money(items.reduce((s, r) => s + BigInt(r.spent), 0n))],
    ['فروش خالص', money(items.reduce((s, r) => s + BigInt(r.sales), 0n))],
  ];
  async function task(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNote('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'درخواست انجام نشد.');
    } finally {
      setBusy(false);
    }
  }
  async function reload() {
    setPanel(await salesApi.coupons<Panel>());
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNote('کد ' + value + ' کپی شد.');
    } catch {
      setNote('کد را دستی کپی کنید ' + value);
    }
  }
  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    void task(async () => {
      if (!d.get('expires')) throw new Error('تاریخ انقضا را انتخاب کنید.');
      const result = await salesApi.coupons<{
        code: string;
        approved: boolean;
      }>('', {
        code,
        kind: percent ? 'PERCENT' : 'AMOUNT',
        value: percent ? d.get('value') : amount(d, 'value'),
        ceiling: amount(d, 'ceiling'),
        minimum: amount(d, 'minimum'),
        uses: d.get('uses'),
        perCustomer: d.get('perCustomer'),
        service: d.get('service'),
        expires: new Date(String(d.get('expires')) + ':00+03:30').toISOString(),
      });
      if (result.approved) await copy(result.code);
      else setNote('کد ' + result.code + ' ساخته شد و منتظر تأیید مدیر است.');
      setCode(randomCode());
      setFilter('');
      setState('');
      setOwner('');
      setReport(true);
      setDetails(undefined);
      await reload();
    });
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setOpen(true);
          setPanel(undefined);
          setDetails(undefined);
          setReport(false);
          setCode(randomCode());
          void task(reload);
        }}
      >
        <TicketPercent className="size-4" />
        کد تخفیف
      </Button>
      <DialogContent className="max-w-4xl" dir="rtl">
        <DialogTitle className="flex items-center gap-2">
          <TicketPercent className="size-6 text-primary" />
          کدهای تخفیف فروش
        </DialogTitle>
        <DialogDescription>
          نیایش سیر، جهان باستان و قسطی‌رو · مبالغ به تومان
        </DialogDescription>
        <div className="grid gap-4 text-sm">
          <div className="flex gap-2 rounded-xl bg-muted p-1">
            {['ساخت کد', 'مدیریت و گزارش'].map((t, i) => (
              <button
                type="button"
                key={t}
                aria-pressed={report === !!i}
                disabled={busy}
                onClick={() => {
                  setReport(!!i);
                  setNote('');
                  setError('');
                  if (i) void task(reload);
                }}
                className={
                  'flex flex-1 items-center justify-center gap-2 rounded-lg py-2 font-bold ' +
                  (report === !!i
                    ? 'bg-background text-primary shadow-sm'
                    : 'text-muted-foreground')
                }
              >
                {i ? <ChartNoAxesCombined size={17} /> : <Plus size={17} />}
                {t}
              </button>
            ))}
          </div>
          {error && (
            <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
              {error}
            </p>
          )}
          {note && (
            <p
              role="status"
              className="rounded-xl bg-emerald-50 p-3 text-emerald-800"
            >
              {note}
            </p>
          )}
          {!report ? (
            <form onSubmit={create} className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="sm:col-span-2">
                  کد تخفیف
                  <div className="flex gap-2">
                    <input
                      className={field + ' font-mono font-bold tracking-widest'}
                      required
                      dir="ltr"
                      value={code}
                      minLength={4}
                      maxLength={32}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCode(randomCode())}
                    >
                      <RefreshCw size={15} />
                      تولید
                    </Button>
                  </div>
                </label>
                <label>
                  نوع خدمت
                  <select name="service" className={field}>
                    {Object.entries(services).map(([v, t]) => (
                      <option key={v} value={v}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  نوع تخفیف
                  <select
                    className={field}
                    value={percent ? 'p' : 'a'}
                    onChange={(e) => setPercent(e.target.value === 'p')}
                  >
                    <option value="a">مبلغ ثابت</option>
                    <option value="p">درصدی</option>
                  </select>
                </label>
                {percent ? (
                  <>
                    <label>
                      درصد
                      <input
                        name="value"
                        className={field}
                        type="number"
                        min={1}
                        max={99}
                        required
                      />
                    </label>
                    <Amount id="ceiling" title="حداکثر تخفیف هر خرید" />
                  </>
                ) : (
                  <Amount id="value" title="مبلغ تخفیف" />
                )}
                <Amount
                  id="minimum"
                  title="حداقل مبلغ خرید"
                  initial="0"
                  min={0}
                />
                <div>
                  <label htmlFor="coupon-expiry">
                    اعتبار تا (به وقت تهران)
                  </label>
                  <DatePicker
                    id="coupon-expiry"
                    name="expires"
                    aria-label="اعتبار تا (به وقت تهران)"
                    includeTime
                    withinDialog
                    required
                  />
                </div>
                <label>
                  سقف کل سه سایت
                  <input
                    name="uses"
                    type="number"
                    min={1}
                    max={100000}
                    defaultValue={1}
                    required
                    className={field}
                  />
                </label>
                <label>
                  حداکثر دفعات هر مشتری
                  <input
                    className={field}
                    required
                    name="perCustomer"
                    type="number"
                    defaultValue={1}
                    min={1}
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <span className="text-xs text-muted-foreground">
                  کدهای بالاتر از سقف مجاز پس از تأیید مدیر فعال می‌شوند.
                </span>
                <Button type="submit" disabled={busy}>
                  <Copy size={16} />
                  ساخت و کپی کد
                </Button>
              </div>
            </form>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {summary.map(([t, v]) => (
                  <div key={t} className="rounded-xl bg-primary/5 p-3">
                    <span className="text-xs text-muted-foreground">{t}</span>
                    <strong className="mt-1 block text-base text-primary">
                      {v}
                    </strong>
                  </div>
                ))}
              </div>
              {panel?.manager && (
                <details className={box}>
                  <summary className="cursor-pointer font-bold">
                    <ShieldCheck size={16} className="inline" /> سهمیه فروشندگان
                  </summary>
                  <form
                    className="mt-3 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const d = new FormData(e.currentTarget);
                      void task(async () => {
                        await salesApi.coupons('/limits', {
                          seller: selected,
                          monthly: amount(d, 'monthly'),
                          automatic: amount(d, 'automatic'),
                        });
                        await reload();
                        setNote('سهمیه ذخیره شد.');
                      });
                    }}
                  >
                    <label>
                      فروشنده
                      <select
                        required
                        value={selected}
                        onChange={(e) => setSelected(e.target.value)}
                        className={field}
                      >
                        <option value="">انتخاب کنید</option>
                        {panel.limits.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Amount
                      key={'m' + selected}
                      id="monthly"
                      min={0}
                      title="سقف ماهانه"
                      initial={String(Number(policy?.monthly ?? 0) / 10)}
                    />
                    <Amount
                      key={'a' + selected}
                      id="automatic"
                      min={0}
                      title="سقف بدون تأیید"
                      initial={String(Number(policy?.automatic ?? 0) / 10)}
                    />
                    <Button type="submit" disabled={busy}>
                      ذخیره سهمیه
                    </Button>
                  </form>
                </details>
              )}
              <div className="flex flex-wrap gap-2">
                <input
                  placeholder="جست‌وجوی کد یا فروشنده"
                  type="search"
                  className={field + ' flex-1 basis-44'}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                {panel?.manager && (
                  <select
                    aria-label="فروشنده"
                    value={owner}
                    onChange={(e) => setOwner(e.target.value)}
                    className={field + ' max-w-48'}
                  >
                    <option value="">همه فروشندگان</option>
                    {panel.limits.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  aria-label="وضعیت کد"
                  value={state}
                  className={field + ' max-w-44'}
                  onChange={(e) => setState(e.target.value)}
                >
                  <option value="">همه وضعیت‌ها</option>
                  {Object.entries({
                    ...labels,
                    redeemed: 'دارای مصرف',
                    unused: 'بدون مصرف',
                  }).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div className="overflow-auto rounded-xl border">
                <table className="w-full whitespace-nowrap text-start text-xs">
                  <thead className="bg-muted">
                    <tr>
                      {[
                        'کد و فروشنده',
                        'تخفیف',
                        'اعتبار تا',
                        'مصرف / سقف',
                        'وضعیت',
                        'عملیات',
                      ].map((t) => (
                        <th key={t} className="p-3 text-start">
                          {t}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((r) => (
                      <tr key={r.code} className="border-t hover:bg-primary/5">
                        <td className="p-3">
                          <button
                            type="button"
                            className="flex items-center gap-1 font-mono text-sm font-bold text-primary"
                            onClick={() => void copy(r.code)}
                          >
                            <Copy size={13} />
                            {r.code}
                          </button>
                          {r.name}
                          {panel?.manager &&
                            panel.limits
                              .filter((entry) => entry.id === r.seller)
                              .map((entry) => (
                                <details
                                  key={entry.id + entry.day + entry.daily}
                                  className="mt-2 text-xs"
                                >
                                  <summary className="cursor-pointer text-primary">
                                    سقف امروز · {money(entry.daily)} تومان
                                  </summary>
                                  <p className="my-2">
                                    مصرف و رزرو امروز · {money(entry.today)}{' '}
                                    تومان
                                  </p>
                                  {actor && actor.userId !== entry.id && (
                                    <form
                                      className="grid gap-2 min-w-48"
                                      onSubmit={(event) => {
                                        event.preventDefault();
                                        const form = new FormData(
                                          event.currentTarget,
                                        );
                                        void task(async () => {
                                          await salesApi.coupons(
                                            '/daily-limit',
                                            {
                                              seller: entry.id,
                                              day: entry.day,
                                              daily: amount(form, 'daily'),
                                            },
                                          );
                                          await reload();
                                          setNote('سهمیه ذخیره شد.');
                                        });
                                      }}
                                    >
                                      <Amount
                                        id="daily"
                                        min={
                                          Math.floor(Number(entry.daily) / 10) +
                                          1
                                        }
                                        title="سقف جدید امروز به تومان"
                                      />
                                      <Button
                                        type="submit"
                                        size="sm"
                                        disabled={busy}
                                      >
                                        افزایش سقف امروز
                                      </Button>
                                    </form>
                                  )}
                                </details>
                              ))}
                        </td>
                        <td className="p-2">
                          {r.kind === 'PERCENT'
                            ? r.value + '٪ تا ' + money(r.ceiling)
                            : money(r.value)}
                          <div className="text-muted-foreground">
                            {services[r.service]}
                          </div>
                        </td>
                        <td>{date(r.expires)}</td>
                        <td dir="ltr" className="text-center">
                          {r.used} / {r.uses}
                          {r.held > 0 && <div dir="rtl">{r.held} رزرو</div>}
                        </td>
                        <td>
                          <span
                            className={
                              'rounded-full px-2 py-1 ' +
                              (r.state === 'active'
                                ? 'bg-emerald-50 text-emerald-800'
                                : r.state === 'pending'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-muted')
                            }
                          >
                            {labels[r.state]}
                          </span>
                        </td>
                        <td className="p-2">
                          <div className="flex gap-2">
                            <button
                              disabled={busy}
                              className="text-primary"
                              onClick={() =>
                                void task(async () =>
                                  setDetails({
                                    code: r.code,
                                    ...(await salesApi.coupons<{
                                      data: Usage[];
                                    }>('/' + r.code)),
                                  }),
                                )
                              }
                            >
                              جزئیات
                              <ChevronDown className="inline" size={14} />
                            </button>
                            {panel?.manager && r.state === 'pending' && (
                              <button
                                disabled={busy}
                                className="text-emerald-700"
                                onClick={() =>
                                  void task(async () => {
                                    await salesApi.coupons(
                                      '/' + r.code + '/approve',
                                      {},
                                    );
                                    await reload();
                                  })
                                }
                              >
                                <Check className="inline" size={13} />
                                تأیید
                              </button>
                            )}
                            {['active', 'pending', 'held'].includes(
                              r.state,
                            ) && (
                              <button
                                disabled={busy}
                                className="text-red-600"
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      'کد ' + r.code + ' غیرفعال شود؟',
                                    )
                                  )
                                    void task(async () => {
                                      await salesApi.coupons(
                                        '/' + r.code + '/disable',
                                        {},
                                      );
                                      await reload();
                                    });
                                }}
                              >
                                غیرفعال
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!items.length && (
                  <p className="p-6 text-center text-muted-foreground">
                    {busy ? 'در حال دریافت…' : 'کدی با این مشخصات وجود ندارد.'}
                  </p>
                )}
              </div>
              {details && (
                <section className={box}>
                  <h3 className="font-bold">سوابق {details.code}</h3>
                  {!details.data.length && <p>هنوز استفاده نشده است.</p>}
                  {details.data.map((r, i) => (
                    <div
                      key={i}
                      className="mt-2 grid gap-2 border-t pt-3 sm:grid-cols-2"
                    >
                      <span>
                        {sites[r.site]} · {r.name} ·{' '}
                        {r.number || 'در انتظار قرارداد'}
                      </span>
                      <span>
                        {r.paid ? 'پرداخت‌شده' : 'رزرو موقت'} ·{' '}
                        {date(r.paid || r.reserved)}
                      </span>
                      <p>
                        قبل از تخفیف {money(r.gross)} · تخفیف{' '}
                        {money(r.discount)}
                      </p>
                      <strong>مبلغ نهایی {money(r.net)}</strong>
                    </div>
                  ))}
                </section>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
