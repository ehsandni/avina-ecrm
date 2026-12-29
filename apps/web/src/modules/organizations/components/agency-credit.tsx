'use client';
import { useState, useCallback } from 'react';
import { asAgencyToman, type AgencyCompany } from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import type { AgencySalesClient, WalletSummary } from '../api/agency-sales';
import {
  RialField,
  SalesError,
  useAgencyAction,
  useSalesLoad,
} from './agency-sales-ui';

function Grant({
  company,
  row,
  client,
  id,
  refresh,
}: {
  company: AgencyCompany;
  row: WalletSummary;
  client: AgencySalesClient;
  id: string;
  refresh: () => void;
}) {
  const [amount, setAmount] = useState(''),
    [note, setNote] = useState(''),
    [key, setKey] = useState(''),
    [done, setDone] = useState('');
  const { run, busy, error } = useAgencyAction();
  const apply = () =>
    run(async () => {
      await client.grant(id, {
        companyId: company.id,
        key,
        amount,
        note: note.trim(),
      });
      setDone('اعتبار دستی ثبت شد.');
      setKey('');
      setAmount('');
      setNote('');
      refresh();
    });
  return (
    <div className="grid gap-3 border-t pt-3">
      <div className="grid items-start gap-2 sm:grid-cols-2">
        <RialField
          disabled={Boolean(key)}
          label="اعتبار دستی جدید"
          value={amount}
          onChange={(v) => {
            setDone('');
            setAmount(v);
          }}
        />
        <label className="grid gap-1 text-sm font-semibold">
          بابت
          <Input
            disabled={Boolean(key)}
            value={note}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      </div>
      {key ? (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          <p>
            افزایش موجودی {company.persianName} به مبلغ {asAgencyToman(amount)}{' '}
            و رسیدن مانده به{' '}
            {asAgencyToman(String(BigInt(amount) + BigInt(row.balance)))} را
            تأیید می‌کنید؟
          </p>
          <div className="mt-2 flex gap-2">
            <Button disabled={busy} onClick={() => void apply()}>
              تأیید افزایش اعتبار
            </Button>
            <Button
              disabled={busy}
              variant="outline"
              onClick={() => setKey('')}
            >
              انصراف
            </Button>
          </div>
        </div>
      ) : (
        <Button
          className="justify-self-start"
          disabled={!/^[1-9]\d{0,15}$/.test(amount) || note.trim().length < 3}
          onClick={() => setKey(crypto.randomUUID())}
        >
          افزایش اعتبار
        </Button>
      )}
      <SalesError message={error} />
      {done && (
        <p role="status" className="text-sm text-emerald-700">
          {done}
        </p>
      )}
    </div>
  );
}
export function AgencyCredit({
  client,
  id,
  companies,
  manage,
}: {
  client: AgencySalesClient;
  id: string;
  companies: AgencyCompany[];
  manage: boolean;
}) {
  const { data, error, refresh } = useSalesLoad(
    useCallback(() => client.wallets(id), [client, id]),
  );
  return (
    <div className="grid gap-3">
      <p className="text-sm leading-7 text-muted-foreground">
        اعتبار هر شرکت فقط در همان شرکت قابل استفاده است. ابتدا شارژ آنلاین
        آژانس و سپس اعتبار دستی مصرف می‌شود.
      </p>
      <SalesError message={error} />
      {data?.length === 0 && <p>ابتدا شرکت‌های مجاز را انتخاب کنید.</p>}
      {data?.map((row) => {
        const company = companies.find((c) => c.id === row.companyId);
        return (
          <section
            className="grid gap-3 rounded-xl border p-3"
            key={row.companyId}
          >
            <div className="flex flex-wrap justify-between gap-2">
              <b>
                {company?.persianName ?? 'شرکت غیرفعال'}{' '}
                {!row.enabled && '· دسترسی بسته'}
              </b>
              <b className="text-primary">مانده {asAgencyToman(row.balance)}</b>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
              {(
                [
                  ['شارژ آنلاین', row.onlineIn],
                  ['اعتبار دستی', row.manualIn],
                  ['مصرف خالص', row.spent],
                  ['مانده قابل استفاده', row.balance],
                ] as const
              ).map(([label, v]) => (
                <div key={label} className="grid gap-1">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-bold">
                    {BigInt(v).toLocaleString('fa-IR')} ریال
                  </dd>
                  <dd className="text-xs">{asAgencyToman(v)}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap gap-3 rounded-lg bg-muted/50 p-2 text-xs">
              <span>مانده آنلاین {asAgencyToman(row.onlineBalance)}</span>
              <span>مانده دستی {asAgencyToman(row.manualBalance)}</span>
            </div>
            {manage && row.enabled && company && (
              <Grant
                company={company}
                row={row}
                refresh={refresh}
                client={client}
                id={id}
              />
            )}
          </section>
        );
      })}
    </div>
  );
}
