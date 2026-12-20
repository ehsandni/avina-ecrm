import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { InboxPaymentPanels } from './inbox-payment-panels';
import {
  GatewayBankSettlements,
  settlementSummary,
} from './gateway-bank-settlements';
import { FinanceInboxApiError } from '../api/finance-inbox-api';

const scope = 'demo';
const baseProps = {
  scope,
  canManage: true,
  accounts: [],
  accountState: 'ready' as const,
};
function render(content: React.ReactNode, client = new QueryClient()) {
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>{content}</QueryClientProvider>,
  );
}

it('keeps the inbox compact and only exposes guest matching for the site book', () => {
  const html = render(<InboxPaymentPanels {...baseProps} guestBookId="nss" />);
  expect(html.match(/aria-expanded="false"/g)).toHaveLength(2);
  expect(
    html.match(/aria-label="رسیدهای پرداخت مهمان سایت نیایش"/g),
  ).toHaveLength(1);
  expect(html.match(/aria-label="تسویه‌های بانکی درگاه"/g)).toHaveLength(1);
  expect(html).not.toContain('حساب واریز بانک');
  expect(
    render(<InboxPaymentPanels {...baseProps} guestBookId={null} />),
  ).not.toContain('مهمان');
});
it('does not render a write form alongside rejected access', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retryOnMount: false } },
  });
  await client.prefetchQuery({
    queryKey: ['gateway-settlements', scope],
    retry: false,
    queryFn: async () => {
      throw new FinanceInboxApiError('blocked', 403);
    },
  });
  const html = render(<GatewayBankSettlements {...baseProps} open />, client);
  expect(html).toContain('مشاهده تسویه‌ها در این شرکت و دفتر مجاز نیست');
  expect(html).not.toContain('ثبت تسویه جدید');
  expect(html).not.toContain('<input');
});
it('distinguishes no bank, empty results and read-only settlement history', () => {
  const client = new QueryClient();
  client.setQueryData(['gateway-settlements', scope], { data: [] });
  const empty = render(<GatewayBankSettlements {...baseProps} open />, client);
  expect(empty).toContain('یک حساب بانکی فعال');
  expect(empty).toContain('تسویه‌ای ثبت نشده');
  expect(empty).not.toContain('یک واریز بانک می‌تواند');
  expect(empty).not.toContain('به‌روزرسانی تسویه‌ها');
  client.setQueryData(['gateway-settlements', scope], {
    data: [
      {
        id: 'one',
        status: 'NEW',
        amount: '1200',
        occurredAt: '2026-10-10',
        allocations: [],
        fee: '0',
        reference: 'ABC',
      },
    ],
  });
  const reader = render(
    <GatewayBankSettlements {...baseProps} open canManage={false} />,
    client,
  );
  expect(reader).toContain('فقط برای مشاهده');
  expect(reader).toContain('ABC');
  expect(reader).not.toContain('بررسی واریز');
  expect(
    render(<GatewayBankSettlements {...baseProps} open />, client),
  ).toContain('بررسی واریز');
});
it('matches localized gross, net and fees without floating point loss', () => {
  const rows = ['9007199254740993.0001', '2.1'].map((amount) => ({
    source: { amount },
    amount,
  }));
  expect(
    settlementSummary(rows, '۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۴٫۱', '١٫٠٠٠١'),
  ).toMatchObject({
    gross: '9007199254740995.1001',
    valid: true,
    difference: '1.0001',
  });
  const payment = [{ source: { amount: '1000' }, amount: '۱٬۰۰۰' }];
  expect(settlementSummary(payment, '980', '20').valid).toBe(true);
  expect(settlementSummary(payment, '980', '21').valid).toBe(false);
  expect(settlementSummary(payment, '1001', '').valid).toBe(false);
  expect(settlementSummary(payment, '980.00001', '').valid).toBe(false);
  expect(settlementSummary(payment, '0', '').valid).toBe(false);
  expect(
    settlementSummary([{ source: { amount: '900' }, amount: '901' }], '901', '')
      .valid,
  ).toBe(false);
});
