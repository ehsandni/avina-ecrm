'use client';
import { useCallback, useState } from 'react';
import {
  agencySignRoles,
  type AgencySign,
  type AgencySignRole,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { agencyClient } from '../api/agency-client';
import {
  signTitle,
  siteTitle,
  digits,
  type AgencySalesClient,
  type Activation,
} from '../api/agency-sales';
import {
  ActivationLinks,
  SalesError,
  useAgencyAction,
  useSalesLoad,
} from './agency-sales-ui';

type Mode = 'PASSWORD' | 'ACTIVATE' | 'DISABLE' | 'ENABLE';
const changeLabel = {
  PASSWORD: 'تغییر رمز',
  ACTIVATE: 'لینک فعال‌سازی',
  DISABLE: 'غیرفعال‌سازی',
  ENABLE: 'فعال‌سازی',
};
export function AgencyAccounts({
  id,
  client,
  changed,
}: {
  id: string;
  client: AgencySalesClient;
  changed: () => void;
}) {
  const { data, error, refresh } = useSalesLoad(
    useCallback(() => client.signs(id), [client, id]),
  );
  const [fullName, setName] = useState(''),
    [mobile, setMobile] = useState(''),
    [role, setRole] = useState<AgencySignRole>('MANAGER');
  const [activation, setActivation] = useState<Activation>(),
    [password, setPassword] = useState('');
  const [target, setTarget] = useState<{ row: AgencySign; action: Mode }>();
  const [done, setDone] = useState('');
  const action = useAgencyAction();
  const issue = () =>
    action.run(async () => {
      setDone('');
      setActivation(
        await client.issue(id, { fullName: fullName.trim(), mobile, role }),
      );
      setName('');
      setMobile('');
      setRole('SALES');
      refresh();
      changed();
    });
  const apply = () =>
    action.run(async () => {
      if (!target) return;
      setDone('');
      const res = await client.change(
        id,
        target.row,
        target.action,
        target.action === 'PASSWORD' ? password : undefined,
      );
      setActivation(res);
      setTarget(undefined);
      setPassword('');
      setDone('تغییرات ساین ذخیره شد.');
      refresh();
      changed();
    });
  return (
    <div className="grid gap-3">
      <div className="grid items-end gap-3 rounded-xl border p-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          نام و نام خانوادگی
          <Input
            maxLength={120}
            value={fullName}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          موبایل
          <Input
            dir="ltr"
            inputMode="tel"
            value={mobile}
            maxLength={11}
            onChange={(e) => setMobile(digits(e.target.value))}
            placeholder="09xxxxxxxxx"
          />
        </label>
        <label className="grid gap-1 text-sm">
          نقش
          <select
            className="h-10 rounded-lg border bg-background px-2"
            value={role}
            onChange={(e) => setRole(e.target.value as AgencySignRole)}
          >
            {agencySignRoles.map((r) => (
              <option
                key={r}
                value={r}
                disabled={!data?.length && r !== 'MANAGER'}
              >
                {signTitle[r]}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={
            !data ||
            action.busy ||
            !fullName.trim() ||
            !/^09\d{9}$/.test(mobile)
          }
          onClick={() => void issue()}
        >
          ایجاد ساین
        </Button>
      </div>
      <SalesError message={error || action.error} />
      {done && (
        <p role="status" className="text-sm text-emerald-700">
          {done}
        </p>
      )}
      {activation && <ActivationLinks value={activation} />}
      {data?.map((row) => (
        <section key={row.id} className="grid gap-2 rounded-xl border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <b>
              {row.fullName} · {signTitle[row.role]}
            </b>
            <span>
              {row.active
                ? row.activated
                  ? 'فعال'
                  : 'در انتظار فعال‌سازی'
                : 'غیرفعال'}
            </span>
          </div>
          <div className="flex flex-wrap gap-3 text-sm text-muted-foreground">
            <bdi>{row.username}</bdi>
            <bdi>{row.mobile}</bdi>
          </div>
          <div className="flex flex-wrap gap-2">
            {(row.active
              ? (['PASSWORD', 'ACTIVATE', 'DISABLE'] as const)
              : (['ENABLE'] as const)
            ).map((mode) => (
              <Button
                type="button"
                size="sm"
                key={mode}
                variant="outline"
                disabled={action.busy}
                onClick={() => {
                  setPassword('');
                  setTarget({ row, action: mode });
                  setActivation(undefined);
                }}
              >
                {changeLabel[mode]}
              </Button>
            ))}
          </div>
          {target?.row.id === row.id && (
            <div className="grid gap-2 border-t pt-2 text-sm">
              <b>
                {changeLabel[target.action]} برای <bdi>{row.username}</bdi>
              </b>
              {target.action === 'PASSWORD' && (
                <label>
                  رمز جدید
                  <Input
                    type="password"
                    dir="ltr"
                    autoComplete="new-password"
                    value={password}
                    maxLength={200}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
              )}
              <p className="text-xs leading-6 text-muted-foreground">
                {target.action === 'ACTIVATE'
                  ? 'رمز و لینک قبلی باطل می‌شوند. '
                  : ''}
                با تأیید، نشست‌های قبلی این ساین بسته می‌شوند.
              </p>
              <div className="flex gap-2">
                <Button disabled={action.busy} onClick={() => void apply()}>
                  تأیید
                </Button>
                <Button
                  variant="outline"
                  disabled={action.busy}
                  onClick={() => {
                    setTarget(undefined);
                    setPassword('');
                  }}
                >
                  انصراف
                </Button>
              </div>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function MatchAgency({ select }: { select: (id: string) => void }) {
  const [search, setSearch] = useState('');
  const { data, error } = useSalesLoad(
    useCallback(
      () =>
        agencyClient.list({ search, status: 'active', page: 1, pageSize: 20 }),
      [search],
    ),
  );
  return (
    <div className="grid gap-2">
      <Input
        aria-label="جست‌وجوی پرونده آژانس"
        placeholder="نام یا کد آژانس"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          select('');
        }}
      />
      <select
        key={search}
        aria-label="پرونده آژانس"
        className="h-10 min-w-0 rounded-lg border bg-background px-2"
        defaultValue=""
        onChange={(e) => select(e.target.value)}
      >
        <option value="">انتخاب پرونده پس از بررسی مدارک</option>
        {data?.data.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} · {a.code}
          </option>
        ))}
      </select>
      <SalesError message={error} />
    </div>
  );
}
export function AgencyRequests({
  client,
  changed,
}: {
  client: AgencySalesClient;
  changed: () => void;
}) {
  const [status, setStatus] = useState('PENDING'),
    [selected, setSelected] = useState(''),
    [org, setOrg] = useState('');
  const [activation, setActivation] = useState<Activation>();
  const action = useAgencyAction();
  const { data, error, refresh } = useSalesLoad(
    useCallback(() => client.requests(status), [client, status]),
  );
  const resolve = (decision: 'APPROVED' | 'REJECTED') =>
    action.run(async () => {
      setActivation(
        await client.resolve(
          selected,
          decision,
          decision === 'APPROVED' ? org : undefined,
        ),
      );
      setSelected('');
      refresh();
      changed();
    });
  return (
    <section className="grid gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">درخواست‌های همکاری و ساین</h2>
        <select
          aria-label="وضعیت درخواست"
          className="h-10 rounded-lg border bg-background px-3 text-sm"
          value={status}
          onChange={(e) => {
            setSelected('');
            setStatus(e.target.value);
          }}
        >
          <option value="PENDING">در انتظار بررسی</option>
          <option value="APPROVED">تأییدشده</option>
          <option value="REJECTED">ردشده</option>
        </select>
      </div>
      <SalesError message={error || action.error} />
      {activation && <ActivationLinks value={activation} />}
      {data?.length === 0 && (
        <p className="py-4 text-center text-sm text-muted-foreground">
          درخواستی در این وضعیت نیست.
        </p>
      )}
      {data?.map((r) => (
        <article key={r.id} className="grid gap-2 border-t py-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b>
              {r.agencyName} ·{' '}
              {r.kind === 'JOIN' ? 'درخواست همکاری' : 'ساین همکار'}
            </b>
            <span>
              {siteTitle[r.site]} ·{' '}
              {new Date(r.createdAt).toLocaleDateString('fa-IR')}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span>{r.fullName}</span>
            <bdi>{r.mobile}</bdi>
            <span>{signTitle[r.requestedRole]}</span>
            {r.status === 'PENDING' && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setSelected(r.id);
                  setOrg(r.organizationId ?? '');
                }}
              >
                بررسی درخواست
              </Button>
            )}
          </div>
          <p className="whitespace-pre-line break-words text-muted-foreground">
            {r.note}
          </p>
          {selected === r.id && (
            <div className="grid gap-2 rounded-xl bg-muted/40 p-3">
              {!r.organizationId && <MatchAgency select={setOrg} />}
              <p>
                با تأیید، ساین در پرونده انتخابی ایجاد می‌شود. نام پایه و شرکت
                را ابتدا در فهرست آژانس‌ها مشخص کنید.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={action.busy || !org}
                  onClick={() => void resolve('APPROVED')}
                >
                  تأیید و صدور ساین
                </Button>
                <Button
                  variant="outline"
                  disabled={action.busy}
                  onClick={() => void resolve('REJECTED')}
                >
                  رد درخواست
                </Button>
                <Button variant="outline" onClick={() => setSelected('')}>
                  بستن
                </Button>
              </div>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
