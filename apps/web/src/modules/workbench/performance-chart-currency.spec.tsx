import { expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MonthlySales } from './workbench-performance';

test('recalculates the chart, percentage, legend and tooltips for the selected currency', () => {
  const amounts = (irr: number, usd: number) => [
    { currencyCode: 'IRR', amount: String(irr) },
    { currencyCode: 'USD', amount: String(usd) },
  ];
  const period = (irr: number, usd: number) => ({
    contracts: 1,
    people: 1,
    amounts: amounts(irr, usd),
    throughElapsedDay: amounts(irr, usd),
    daily: [{ day: 1, amounts: amounts(irr, usd) }],
  });
  const sales = {
    currentLabel: 'current',
    previousLabel: 'previous',
    elapsedDay: 1,
    current: period(2000, 30),
    previous: period(1000, 60),
    routes: [],
  };
  const chart = (currency: string) =>
    renderToStaticMarkup(
      <MonthlySales
        sales={sales}
        currency={currency}
        onCurrencyChange={() => {}}
      />,
    ).split('<figure')[1]!;
  const irr = chart('IRR'),
    usd = chart('USD');
  expect(irr).toContain('۲٬۰۰۰');
  expect(irr).toContain('﷼');
  expect(irr).toContain('۱۰۰٪');
  expect(irr).toContain('بیشتر از همین بازه در ماه قبل');
  expect(usd).toContain('۳۰');
  expect(usd).toContain('$');
  expect(usd).toContain('۵۰٪');
  expect(usd).toContain('کمتر از همین بازه در ماه قبل');
  expect(usd).not.toContain('۲٬۰۰۰');
  expect(usd).not.toContain('﷼');
  expect(irr.match(/points="[^"]+"/g)).not.toEqual(
    usd.match(/points="[^"]+"/g),
  );
});
