import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { SalesContractProfitV1 } from '@nora/contracts';
import { formatSalesMoney } from '@/components/ui/money-input';
import { ContractProfit, ContractProfitDetails } from './contract-profit';

const value: SalesContractProfitV1 = {
  version: 1,
  complete: false,
  missingServiceKeys: ['return'],
  missingServiceTitles: ['بلیط برگشت'],
  totals: [
    {
      currencyCode: 'IRR',
      salesAmount: '450000000',
      purchaseAmount: '0',
      profitAmount: null,
    },
    {
      currencyCode: 'USD',
      salesAmount: '100',
      purchaseAmount: '0',
      profitAmount: null,
    },
  ],
  costs: [
    {
      serviceClientKeys: ['hotel'],
      serviceTitles: ['هتل'],
      source: 'RESERVATIONS',
      referenceId: 'synthetic',
      amount: '12.50',
      currencyCode: 'EUR',
    },
  ],
};

it('frames separate currencies and isolates numeric direction without inventing incomplete profit', () => {
  const html = renderToStaticMarkup(<ContractProfitDetails value={value} />);
  expect(html).toContain('dir="rtl"');
  expect(html.match(/سود اولیه/g)).toHaveLength(2);
  expect(html.match(/aria-label="سود قرارداد به /g)).toHaveLength(2);
  expect(html.match(/هزینهٔ اولیه در دسترس نیست/g)).toHaveLength(2);
  expect(html).not.toContain('٪');
  expect(html).toContain(`<bdi dir="ltr"`);
  expect(html).toContain(formatSalesMoney('450000000'));
  expect(html).toContain('IRR');
  expect(html).toContain('USD');
  expect(html.match(/در انتظار تکمیل هزینه‌ها/g)).toHaveLength(2);
  expect(html).toContain('role="status"');
  expect(html).toContain('<li>بلیط برگشت</li>');
  expect(html).toContain('خرید رزرواسیون');
  expect(html).toContain(formatSalesMoney('12.50'));
});

it('preserves signed and large exact amounts and both cost sources', () => {
  const html = renderToStaticMarkup(
    <ContractProfitDetails
      value={{
        ...value,
        complete: true,
        totals: [
          {
            currencyCode: 'USD',
            salesAmount: '9007199254740993.25',
            purchaseAmount: '9007199254740994.50',
            profitAmount: '-1.25',
          },
        ],
        costs: [{ ...value.costs[0]!, source: 'FINANCE_TICKET' }],
      }}
    />,
  );
  expect(html).toContain(formatSalesMoney('9007199254740993.25'));
  expect(html).toContain(formatSalesMoney('-1.25'));
  expect(html).not.toContain('در انتظار تکمیل هزینه‌ها');
  expect(html).not.toContain('role="status"');
  expect(html).toContain('خرید بلیت ثبت‌شده در مالی');
});

it('shows an always-open titled section while loading financial data', () => {
  const html = renderToStaticMarkup(<ContractProfit id="synthetic" />);
  expect(html).toContain('<h3');
  expect(html).toContain('role="status"');
  expect(html).not.toContain('aria-expanded');
  expect(html).not.toContain('<table');
});

it('stacks tiles inside narrow dialogs and isolates long numbers', () => {
  const css = readFileSync(
    new URL('./contract-profit.module.css', import.meta.url),
    'utf8',
  );
  expect(css).toContain('overflow-wrap: anywhere');
  expect(css).toContain('@container');
  expect(css).toContain('font-variant-numeric: tabular-nums');
  expect(css).toContain('container-type: inline-size');
});

it.each([
  ['89', '44.5', '24', 'افزایش سود', '+24'],
  ['-20', '-10', '-85', 'کاهش سود', '-85'],
  ['65', '32.5', '0', 'تغییری نکرده', '0'],
  [null, null, null, 'در انتظار تکمیل هزینه‌ها', ''],
] as const)(
  'shows initial and actual margins with signed variance for %s',
  (profitAmount, actualMarginPercent, profitDifference, label, amount) => {
    const html = renderToStaticMarkup(
      <ContractProfitDetails
        value={{
          ...value,
          complete: profitAmount !== null,
          totals: [
            {
              currencyCode: 'EUR',
              salesAmount: '200',
              purchaseAmount:
                profitAmount === null
                  ? '0'
                  : String(200 - Number(profitAmount)),
              profitAmount,
              comparison: {
                initialPurchaseAmount: '135',
                initialProfitAmount: '65',
                initialMarginPercent: '32.5',
                actualMarginPercent,
                profitDifference,
              },
            },
          ],
        }}
      />,
    );
    expect(html).toContain('سود ثانویه (واقعی)');
    expect(html).toContain('32.5٪');
    expect(html).toContain('135');
    expect(html).toContain(label);
    if (actualMarginPercent === null)
      expect(html).not.toContain('data-direction');
    else {
      expect(html).toContain(actualMarginPercent + '٪');
      expect(html).toContain('>' + amount + '</bdi>');
    }
  },
);
