import { afterEach, expect, test, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { WorkbenchPerformanceResponseV1 } from '@nora/contracts';
import { previewPerformance } from './performance-preview';
import { MonthlySales } from './workbench-performance';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
test('preview currency switch changes line coordinates and preserves monthly and route totals', () => {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubGlobal('location', {
    hostname: 'localhost',
    search: '?previewWorkbench=1',
  });
  const response = {
    generatedAt: '2026-12-26T09:00:00Z',
    period: { days: 30 },
    hr: {
      status: 'ready',
      data: { employee: { personnelCode: 'DEMO-WB-1224' }, shifts: [] },
    },
    sales: { status: 'ready', data: {} },
  } as unknown as WorkbenchPerformanceResponseV1;
  const result = previewPerformance(response);
  if (result.sales.status !== 'ready') throw Error('Expected sales');
  const sales = result.sales.data.monthly!;
  const points = (currency: string) =>
    renderToStaticMarkup(
      <MonthlySales
        sales={sales}
        currency={currency}
        onCurrencyChange={() => {}}
      />,
    ).match(/points="[^"]+"/g);
  expect(points('IRR')).not.toEqual(points('USD'));
  for (const [period, key] of [
    [sales.current, 'amounts'],
    [sales.previous, 'previousAmounts'],
  ] as const)
    for (const amount of period.amounts) {
      expect(
        period.daily.reduce(
          (sum, day) =>
            sum +
            Number(
              day.amounts.find((a) => a.currencyCode === amount.currencyCode)!
                .amount,
            ),
          0,
        ),
      ).toBe(Number(amount.amount));
      expect(
        sales.routes.reduce(
          (sum, route) =>
            sum +
            Number(
              route[key].find((a) => a.currencyCode === amount.currencyCode)!
                .amount,
            ),
          0,
        ),
      ).toBe(Number(amount.amount));
    }
});
