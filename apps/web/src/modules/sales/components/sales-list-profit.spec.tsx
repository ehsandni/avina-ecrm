import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { canViewSalesListProfit } from '@nora/contracts';
import { visibleContractHeadings } from './contract-table-scroll';
import { ContractListProfit } from './sales-workspace';

it('adds exactly two headings after the seller for finance or accounting readers', () => {
  const headings = (permissions: string[]) =>
    visibleContractHeadings(canViewSalesListProfit(permissions));
  const ordinary = headings([
    'sales.contracts.read.all',
    'sales.payments.read',
    'documents.finance.read',
  ]);
  expect(ordinary.slice(2, 4)).toEqual(['فروشنده', 'شماره تلفن مشتری']);
  for (const permission of ['finance.read', 'finance.journal.read']) {
    const allowed = headings([permission]);
    expect(allowed.length).toBe(ordinary.length + 2);
    expect(allowed.slice(2, 6)).toEqual([
      'فروشنده',
      'پیش‌بینی سود',
      'سود',
      'شماره تلفن مشتری',
    ]);
  }
});
it('renders labels on compact rows and distinguishes losses, zero and incomplete purchases', () => {
  const html = renderToStaticMarkup(
    <table>
      <tbody>
        <tr>
          <ContractListProfit
            profit={{
              forecast: [
                { amount: '-1250.3', currencyCode: 'USD' },
                { amount: '0', currencyCode: 'IRR' },
              ],
              actual: null,
            }}
          />
        </tr>
      </tbody>
    </table>,
  );
  expect(html).toContain('پیش‌بینی سود');
  expect(html).toContain('data-contract-column="actual"');
  expect(html).toContain('-۱٬۲۵۰٫۳');
  expect(html).toContain('۰ ﷼');
  expect(html).toContain('—');
});
