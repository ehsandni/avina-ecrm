import { describe, expect, it } from 'vitest';
import {
  balancePriorities,
  groupedBalance,
} from './accounting.balance-priorities';
const node = (id: string | null) => ({
  id,
  code: id ?? '',
  title: id ?? 'تعیین نشده',
});
const bucket = (ids: (string | null)[], debit: string, credit: string) => ({
  path: ids.map(node),
  debit,
  credit,
  priorDebit: '2',
  priorCredit: '1',
});
describe('ordered trial balance', () => {
  it('rejects duplicate, empty and unknown axes and keeps independent detail levels', () => {
    for (const input of ['', 'GROUP,GROUP', 'DETAIL13', 'DROP'])
      expect(() => balancePriorities(input)).toThrow();
    expect(balancePriorities('DETAIL8,GENERAL,DETAIL4')).toEqual([
      'DETAIL8',
      'GENERAL',
      'DETAIL4',
    ]);
  });
  it('renders nested groups, includes unassigned amounts, and sums only visible leaves exactly once', () => {
    const r = groupedBalance(
      [
        bucket(['a', 'b', 'x'], '9007199254740993.01', '0'),
        bucket(['a', 'b', null], '0', '0.01'),
        bucket(['a', 'c', 'x'], '5', '0'),
        bucket(['z', 'c', 'x'], '0', '2'),
      ],
      ['GROUP', 'SUBSIDIARY', 'DETAIL4'],
      {},
    ).table!;
    expect(r.rows.map((x) => x.kind)).toEqual([
      'group',
      'group',
      'item',
      'item',
      'subtotal',
      'group',
      'item',
      'subtotal',
      'subtotal',
      'group',
      'group',
      'item',
      'subtotal',
      'subtotal',
    ]);
    expect(r.rows[3]?.scope).toEqual(['a', 'b', null]);
    expect(r.rows[8]?.values.slice(2)).toEqual([
      '9007199254740998.01',
      '0.01',
      '9007199254740998.01',
      '0.01',
    ]);
    expect(r.totals.slice(2)).toEqual([
      '9007199254740998.01',
      '2.01',
      '9007199254740998.01',
      '2.01',
    ]);
  });
  it('shows base and foreign totals in independent columns for the same selected rows', () => {
    const r = groupedBalance(
      [
        {
          ...bucket(['a', 'b'], '0', '125'),
          fx: { priorDebit: '0', priorCredit: '0', debit: '0', credit: '2.5' },
        },
      ],
      ['GENERAL', 'DETAIL4'],
      { balanceType: 'CREDIT', currency: 'EUR', amountBasis: 'BOTH' },
    ).table;
    expect(r.totals.slice(2)).toEqual([
      '0',
      '125',
      '0',
      '125',
      '0',
      '2.5',
      '0',
      '2.5',
    ]);
    expect(r.rows[2]?.values.slice(2)).toEqual(r.totals.slice(2));
  });
  it('filters before constructing group headers and subtotals', () => {
    const r = groupedBalance(
      [bucket(['a', 'b'], '0', '5'), bucket(['c', 'd'], '7', '0')],
      ['DETAIL4', 'SUBSIDIARY'],
      { balanceType: 'DEBIT', structure: '6' },
    ).table!;
    expect(r.rows.map((x) => x.kind)).toEqual(['group', 'item', 'subtotal']);
    expect(r.rows[0]?.scope).toEqual(['c']);
    expect(r.totals.slice(2)).toEqual(['2', '1', '7', '0', '8', '0']);
  });
});
