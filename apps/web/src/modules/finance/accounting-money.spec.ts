import { accountingReportingAmount } from '@nora/contracts';
import { describe, it, expect } from 'vitest';
import type { AccountingFxSnapshotV1, AccountingLineV1 } from '@nora/contracts';
import { journalDisplayTotals, manualFxAmounts } from './accounting-money';
describe('accounting display totals', () => {
  it('retains exact large amounts and Persian grouping', () =>
    expect(
      journalDisplayTotals([
        { debit: '۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳', credit: '0' },
        { debit: '0', credit: '9007199254740993' },
      ]).balanced,
    ).toBe(true));
  it('shows an exact signed difference and rejects malformed grouping', () => {
    expect(
      journalDisplayTotals([{ debit: '0.01', credit: '0.02' }]).difference,
    ).toBe('-0.01');
    expect(journalDisplayTotals([{ debit: '1,2', credit: '0' }]).valid).toBe(
      false,
    );
  });
});

describe('manual journal currency calculation', () => {
  const base = {
    debit: '0',
    credit: '0',
    foreignAmount: '2',
  } as AccountingLineV1;
  const fx = {
    rate: '840000',
    currencyPolicy: { baseDigits: 0, foreignDigits: 0, rounding: 'AUTO' },
  } as AccountingFxSnapshotV1;
  it('converts amount to the current posting side and keeps both sides distinct', () => {
    expect(manualFxAmounts(base, fx, 'IRR', 'foreignAmount')).toEqual({
      debit: '1680000',
    });
    expect(
      manualFxAmounts(
        { ...base, credit: '1', foreignAmount: '1200' },
        fx,
        'IRR',
        'foreignAmount',
      ),
    ).toEqual({ credit: '1008000000' });
    expect(
      manualFxAmounts({ ...base, credit: '1000000' }, fx, 'IRR', 'credit'),
    ).toEqual({ foreignAmount: '1' });
  });
  it('applies base precision and snapshot rounding without floating point loss', () => {
    const row = { ...base, foreignAmount: '9007199254740993.5' };
    expect(
      manualFxAmounts(row, { ...fx, rate: '1' }, 'IRR', 'foreignAmount'),
    ).toEqual({ debit: '9007199254740994' });
    expect(
      manualFxAmounts(
        { ...base, foreignAmount: '0.005' },
        {
          ...fx,
          rate: '1',
          currencyPolicy: { baseDigits: 2, foreignDigits: 3, rounding: 'AUTO' },
        },
        'EUR',
        'foreignAmount',
      ),
    ).toEqual({ debit: '0' });
    expect(
      manualFxAmounts(
        { ...base, foreignAmount: '12.50' },
        { ...fx, rate: '134400' },
        'IRR',
        'foreignAmount',
      ),
    ).toEqual({ debit: '1680000' });
  });
});

describe('reporting equivalents in a second currency', () => {
  it('rounds once at the target precision without losing large or fractional values', () => {
    expect(accountingReportingAmount('2100000', '960000', 2)).toBe('2.19');
    expect(accountingReportingAmount('840000', '960000', 2)).toBe('0.88');
    expect(accountingReportingAmount('99999999999999999999', '10', 2)).toBe(
      '9999999999999999999.9',
    );
    expect(
      accountingReportingAmount(
        '0.000000000000000001',
        '0.000000000000000002',
        0,
      ),
    ).toBe('1');
    expect(accountingReportingAmount('1', '0', 2)).toBeNull();
    expect(accountingReportingAmount('1', '3', 2, 'UP')).toBe('0.34');
    expect(accountingReportingAmount('2', '3', 2, 'DOWN')).toBe('0.66');
    expect(
      accountingReportingAmount('99999999999999999999', '0.01', 2),
    ).toBeNull();
  });
});
