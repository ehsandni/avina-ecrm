'use client';
import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Landmark, ReceiptText } from 'lucide-react';
import type { FinanceSettlementAccountV1 } from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { apiRequest } from '../api/finance-inbox-api';
import { FinanceContractWorkflowPanel } from './finance-contract-workflow';
import { GatewayBankSettlements } from './gateway-bank-settlements';
import { GuestReceipts } from './guest-receipts';

function ContractFollowups({ scope }: { scope: string }) {
  const [selectedContract, setContract] = useState('');
  const alerts = useQuery({
    queryKey: ['guarantee-followups', scope],
    queryFn: () =>
      apiRequest<{
        data: { contractId: string; contractNumber: string; reason: string }[];
      }>('/finance/contract-workflow/followups'),
    refetchInterval: 60000,
  });
  if (!alerts.data?.data.length && !selectedContract) return null;
  return (
    <div className="flex flex-wrap gap-2">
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
    </div>
  );
}

const panels = [
  {
    id: 'guest',
    title: 'رسیدهای پرداخت مهمان سایت نیایش',
    hint: 'تطبیق پرداخت‌کننده و تخصیص رسید به قرارداد',
    icon: ReceiptText,
    color: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-200',
  },
  {
    id: 'bank',
    title: 'تسویه‌های بانکی درگاه',
    hint: 'تطبیق واریز بانک با پرداخت‌های آنلاین و کارمزد',
    icon: Landmark,
    color: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200',
  },
] as const;

export function InboxPaymentPanels({
  scope,
  guestBookId,
  accounts,
  accountState,
  canManage,
}: {
  scope: string;
  guestBookId: string | null;
  accounts: readonly FinanceSettlementAccountV1[];
  accountState: 'loading' | 'ready' | 'error';
  canManage: boolean;
}) {
  const [active, setActive] = useState<'guest' | 'bank' | null>(null);
  const uid = useId();
  return (
    <>
      <ContractFollowups scope={scope} />
      <section
        aria-label="تطبیق پرداخت‌های آنلاین"
        dir="rtl"
        className="min-w-0 overflow-hidden rounded-2xl border bg-surface text-foreground shadow-sm"
      >
        <div
          className={
            guestBookId ? 'grid gap-px bg-border sm:grid-cols-2' : 'grid'
          }
        >
          {panels.map(({ id, title, hint, icon: Icon, color }) => {
            if (id === 'guest' && !guestBookId) return null;
            const expanded = active === id;
            return (
              <button
                key={id}
                type="button"
                aria-label={title}
                aria-expanded={expanded}
                aria-controls={uid + id}
                onClick={() => setActive(expanded ? null : id)}
                className="flex min-w-0 items-center gap-3 bg-surface p-4 text-start transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary aria-expanded:bg-muted"
              >
                <span className={'shrink-0 rounded-xl p-2.5 ' + color}>
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold">{title}</span>
                  <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                    {hint}
                  </span>
                </span>
                <ChevronDown
                  aria-hidden
                  className={
                    'size-4 shrink-0 transition-transform ' +
                    (expanded
                      ? 'rotate-180 text-primary'
                      : 'text-muted-foreground')
                  }
                />
              </button>
            );
          })}
        </div>
        {guestBookId && (
          <div id={uid + 'guest'} hidden={active !== 'guest'}>
            <GuestReceipts
              scope={scope}
              bookId={guestBookId}
              canApprove={canManage}
              active={active === 'guest'}
            />
          </div>
        )}
        <div id={uid + 'bank'} hidden={active !== 'bank'}>
          <GatewayBankSettlements
            scope={scope}
            accounts={accounts}
            accountState={accountState}
            canManage={canManage}
            open={active === 'bank'}
          />
        </div>
      </section>
    </>
  );
}
