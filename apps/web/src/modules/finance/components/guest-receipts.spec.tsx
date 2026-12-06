import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { it, expect } from 'vitest';
import { GuestReceipts } from './guest-receipts';
it('renders a pending guest payment separately from the contract inbox using the active fiscal scope', () => {
  const client = new QueryClient();
  client.setQueryData(['finance-guest-receipts', 'nss-1405', '', 1, false], {
    data: [
      {
        id: 'one',
        number: 'NSS-P-00000001',
        amount: '300000',
        payer: 'پرداخت‌کننده آزمایشی',
        status: 'PENDING',
      },
    ],
    more: false,
  });
  const render = (scope: string) =>
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <GuestReceipts bookId="book" scope={scope} canApprove={false} />
      </QueryClientProvider>,
    );
  expect(render('nss-1405')).toContain('در انتظار تطبیق و تخصیص به قرارداد');
  expect(render('nss-1405')).toContain('۳۰۰٬۰۰۰ ریال');
  expect(render('nss-1404')).not.toContain('NSS-P-00000001');
});
