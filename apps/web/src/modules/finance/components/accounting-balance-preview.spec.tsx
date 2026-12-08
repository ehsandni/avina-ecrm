import { expect, it } from 'vitest';
import { balancePages } from './accounting-balance-preview';
import { fiscalMonths } from './accounting-balance-options';
it('carries forward exact cumulative sums across page and account breaks', () => {
  const header = {
    accountId: 'g',
    kind: 'group' as const,
    scope: ['g'],
    values: ['', 'group'],
  };
  const item = {
    accountId: 'i',
    kind: 'item' as const,
    scope: ['g', 'i'],
    values: ['1', 'i', '0.1', '0'],
  };
  const sum = {
    accountId: 's',
    kind: 'subtotal' as const,
    values: ['', 'sum', '3', '0'],
  };
  const rows = [
    header,
    ...Array.from({ length: 30 }, () => item),
    sum,
    { ...header, accountId: 'h', scope: ['h'] },
    item,
  ];
  const pages = balancePages(
    { structure: '2', headers: [], rows, totals: ['', '', '3.1', '0'] },
    true,
  );
  expect(pages).toHaveLength(3);
  expect(pages[1]?.rows[0]).toBe(header);
  expect(pages.map((p) => p.sums)).toEqual([
    ['2.9', '0'],
    ['3', '0'],
    ['3.1', '0'],
  ]);
});
it('clips Persian months to the actual book period', () => {
  const months = fiscalMonths('2026-03-19', '2026-03-24');
  expect(months.map((m) => [m.start, m.end])).toEqual([
    ['2026-03-19', '2026-03-20'],
    ['2026-03-21', '2026-03-24'],
  ]);
});
