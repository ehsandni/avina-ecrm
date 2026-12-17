import { it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CompanyBalanceTable } from './company-balances';

it('shows separate rows with exact amounts and distinguishes missing periods from zero', () => {
  const books = ['نیایش', 'جهان باستان', 'قسطی رو'].map((company, i) => ({
    company,
    id: String(i),
    title: 'دفتر',
    currency: 'IRR',
    hasPeriod: i !== 2,
    debit: '1250000',
    credit: '0',
    accounts: [
      {
        id: String(i),
        title: 'بانک',
        code: '111005',
        level: 'SUBSIDIARY',
        debit: '1250000',
        credit: '0',
        balance: '1250000',
      },
    ],
  }));
  const html = renderToStaticMarkup(
    <CompanyBalanceTable data={{ books, years: [] }} changeYear={() => {}} />,
  );
  expect(html.match(/111005/g)).toHaveLength(3);
  expect(html).toContain('1,250,000');
  expect(html).toContain('دورهٔ متناظر ندارد');
  expect(html).toContain('فقط مشاهده');
  expect(html).not.toContain('ذخیره');
});
