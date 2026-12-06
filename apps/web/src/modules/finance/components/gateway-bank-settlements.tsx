'use client';
import { useState, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { FinanceSettlementAccountV1 } from '@nora/contracts';
import { FinanceContractWorkflowPanel } from './finance-contract-workflow';
import { DatePicker } from '@/components/ui/date-picker';
import { Button } from '@/components/ui/button';
import { FinanceBoundProof } from './finance-bound-proof';
import { apiRequest } from '../api/finance-inbox-api';
type Source = {
  paymentId?: string;
  websiteReceiptId?: string;
  contract: string;
  reference: string;
  amount: string;
};
type Row = {
  id: string;
  accountId: string;
  reference: string;
  amount: string;
  currencyCode: string;
  fee: string | null;
  version: number;
  status: string;
  allocations: { id: string; amount: string }[];
};
const base = '/finance/gateway-bank-settlements';
export function GatewayBankSettlements({
  accounts,
  scope,
  canManage,
}: {
  accounts: readonly FinanceSettlementAccountV1[];
  scope: string;
  canManage: boolean;
}) {
  const [open, setOpen] = useState(false),
    [accountId, account] = useState(''),
    [search, find] = useState(''),
    [reference, ref] = useState(''),
    [amount, value] = useState(''),
    [fee, charge] = useState(''),
    [date, when] = useState(''),
    [reason, explain] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const [proof, attach] = useState<{
      documentId: string;
      documentVersionId: string;
    }>(),
    [rows, select] = useState<{ source: Source; amount: string }[]>([]);
  const [id, newId] = useState(() => crypto.randomUUID()),
    decision = useRef({ key: '', id: '' });
  const chosen = accounts.find((a) => a.id === accountId);
  const [selectedContract, setContract] = useState('');
  const alerts = useQuery({
    queryKey: ['guarantee-followups', scope],
    queryFn: () =>
      apiRequest<{
        data: { contractId: string; contractNumber: string; reason: string }[];
      }>('/finance/contract-workflow/followups'),
    refetchInterval: 60000,
  });
  const list = useQuery({
    queryKey: ['gateway-settlements', scope],
    queryFn: () => apiRequest<{ data: Row[] }>(base),
    enabled: open,
  });
  const receipts = useQuery({
    queryKey: ['gateway-receipts', scope, accountId, search],
    queryFn: () =>
      apiRequest<{ data: Source[] }>(
        base + '/receipts?' + new URLSearchParams({ accountId, search }),
      ),
    enabled: open && !!chosen && canManage,
  });
  const sourceId = (r: Source) => r.paymentId ?? r.websiteReceiptId!;
  async function save(row?: Row, action?: string) {
    if (busy) return;
    wait(true);
    fail('');
    try {
      if (row) {
        const key = JSON.stringify([row.id, action, reason, row.version]);
        if (key !== decision.current.key)
          decision.current = { key, id: crypto.randomUUID() };
        await apiRequest(base + '/' + row.id + '/decision', {
          method: 'POST',
          body: JSON.stringify({
            operationId: decision.current.id,
            action,
            expectedVersion: row.version,
            reason,
          }),
        });
      } else {
        if (!chosen || !proof || !date)
          throw Error('حساب، تاریخ و مدرک تسویه لازم است.');
        await apiRequest(base, {
          method: 'POST',
          body: JSON.stringify({
            operationId: id,
            accountId,
            reference,
            amount,
            currencyCode: chosen.currencyCode,
            fee: fee || null,
            occurredAt: new Date(date).toISOString(),
            reason,
            ...proof,
            allocations: rows.map(({ source, amount }) => ({
              paymentId: source.paymentId,
              websiteReceiptId: source.websiteReceiptId,
              amount,
            })),
          }),
        });
        newId(crypto.randomUUID());
        ref('');
        value('');
        charge('');
        select([]);
        attach(undefined);
      }
      explain('');
      await list.refetch();
    } catch (e) {
      fail(e instanceof Error ? e.message : 'ثبت تسویه ناموفق بود.');
    } finally {
      wait(false);
    }
  }
  return (
    <section className="rounded-lg border p-3" dir="rtl">
      {alerts.data?.data.map((a) => (
        <Button
          key={a.contractId}
          variant="outline"
          onClick={() =>
            setContract(selectedContract === a.contractId ? '' : a.contractId)
          }
        >
          {a.contractNumber} · {a.reason}
        </Button>
      ))}
      {selectedContract && (
        <FinanceContractWorkflowPanel contractId={selectedContract} />
      )}
      <Button
        variant="outline"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        تسویه‌های بانکی درگاه
      </Button>
      {open && (
        <div className="grid gap-3 p-2">
          {canManage && (
            <>
              <label>
                حساب واریز بانک
                <select
                  value={accountId}
                  onChange={(e) => {
                    account(e.target.value);
                    select([]);
                    attach(undefined);
                    newId(crypto.randomUUID());
                  }}
                >
                  <option value="">انتخاب حساب</option>
                  {accounts
                    .filter((a) => a.kind === 'BANK' && a.isActive)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.title} · {a.currencyCode}
                      </option>
                    ))}
                </select>
              </label>
              {chosen && (
                <>
                  <label>
                    جست‌وجوی شماره قرارداد یا مرجع پرداخت
                    <input
                      value={search}
                      onChange={(e) => find(e.target.value)}
                    />
                  </label>
                  <select
                    aria-label="افزودن دریافت مشتری"
                    value=""
                    onChange={(e) => {
                      const source = receipts.data?.data.find(
                        (r) => sourceId(r) === e.target.value,
                      );
                      if (source)
                        select([...rows, { source, amount: source.amount }]);
                    }}
                  >
                    <option value="">افزودن دریافت مشتری</option>
                    {receipts.data?.data
                      .filter(
                        (s) =>
                          !rows.some((r) => sourceId(r.source) === sourceId(s)),
                      )
                      .map((s) => (
                        <option key={sourceId(s)} value={sourceId(s)}>
                          {s.contract} · {s.reference} · {s.amount}
                        </option>
                      ))}
                  </select>
                  {rows.map((r, i) => (
                    <label key={sourceId(r.source)}>
                      {r.source.contract} · مبلغ تخصیص
                      <input
                        value={r.amount}
                        onChange={(e) =>
                          select(
                            rows.map((x, j) =>
                              i === j ? { ...x, amount: e.target.value } : x,
                            ),
                          )
                        }
                      />
                      <Button
                        onClick={() => select(rows.filter((_, j) => j !== i))}
                      >
                        حذف ردیف
                      </Button>
                    </label>
                  ))}
                  <label>
                    شماره مرجع واریز
                    <input
                      value={reference}
                      onChange={(e) => ref(e.target.value)}
                    />
                  </label>
                  <label>
                    مبلغ واقعی واریز
                    <input
                      value={amount}
                      onChange={(e) => value(e.target.value)}
                    />
                  </label>
                  <label>
                    کارمزد اعلام‌شده بانک
                    <input
                      value={fee}
                      onChange={(e) => charge(e.target.value)}
                    />
                  </label>
                  <div>
                    <label htmlFor="gateway-settlement-date">زمان واریز</label>
                    <DatePicker
                      id="gateway-settlement-date"
                      includeTime
                      value={date}
                      onChange={when}
                    />
                  </div>
                  <FinanceBoundProof
                    key={id}
                    branchId={chosen.branchId}
                    sourceType="gateway_bank_settlement"
                    sourceId={id}
                    onSelect={attach}
                  />
                </>
              )}
              <label>
                توضیح ثبت یا تصمیم مالی
                <input
                  value={reason}
                  onChange={(e) => explain(e.target.value)}
                />
              </label>
              {chosen && (
                <Button
                  disabled={
                    busy ||
                    !reason.trim() ||
                    !rows.length ||
                    !proof ||
                    !amount ||
                    !reference ||
                    !date
                  }
                  onClick={() => void save()}
                >
                  ثبت تسویه برای بررسی
                </Button>
              )}
            </>
          )}
          {list.data?.data.map((row) => (
            <div key={row.id}>
              {row.reference} · {row.amount} {row.currencyCode} ·{' '}
              {
                (
                  {
                    NEW: 'در انتظار بررسی',
                    APPROVED: 'تأییدشده',
                    REJECTED: 'ردشده',
                  } as Record<string, string>
                )[row.status]
              }{' '}
              · {row.allocations.length} تخصیص{' '}
              {row.status === 'NEW' && canManage && (
                <>
                  <Button
                    disabled={busy || !reason.trim()}
                    onClick={() => void save(row, 'APPROVE')}
                  >
                    تأیید واریز
                  </Button>
                  <Button
                    disabled={busy || !reason.trim()}
                    onClick={() => void save(row, 'REJECT')}
                  >
                    رد
                  </Button>
                </>
              )}
            </div>
          ))}
          {(error || list.error || receipts.error) && (
            <p role="alert">
              {error || list.error?.message || receipts.error?.message}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
