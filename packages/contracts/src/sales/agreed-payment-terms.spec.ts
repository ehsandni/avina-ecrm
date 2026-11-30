import { describe, expect, it } from 'vitest';
import {
  validateAgreedPaymentTerms,
  type SalesAgreedPaymentTerms,
} from './agreed-payment-terms';
import {
  salesChequeComponents,
  validateSalesChequePayments,
} from './cheque-terms';
const price = [
  {
    type: 'BASE' as const,
    title: 'خرید سفر',
    amount: '1000000000',
    currencyCode: 'IRR',
  },
];
const deposit: SalesAgreedPaymentTerms = {
  version: 2,
  mode: 'DEPOSIT',
  channel: 'PHONE',
  plans: [
    {
      currencyCode: 'IRR',
      downPayment: '300000000',
      balanceDueAt: '2027-01-02',
      installments: [],
    },
  ],
};
describe('versioned agreed payment terms', () => {
  it('keeps a negotiated deposit independent of actual receipt and adds no formula fee', () => {
    expect(salesChequeComponents(price, deposit)).toEqual(price);
    expect(() => validateSalesChequePayments(price, [], deposit)).not.toThrow();
    expect(() =>
      validateAgreedPaymentTerms(
        { ...deposit, plans: [{ ...deposit.plans[0]!, downPayment: '1' }] },
        price,
      ),
    ).not.toThrow();
  });
  it('rejects noninstallment deposits at the website boundary', () => {
    expect(() =>
      validateAgreedPaymentTerms({ ...deposit, channel: 'WEBSITE' }, price),
    ).toThrow('کانال');
  });
  it('accepts explicitly agreed installments and checks the exact remaining currency units', () => {
    const terms: SalesAgreedPaymentTerms = {
      ...deposit,
      mode: 'INSTALLMENTS',
      plans: [
        {
          ...deposit.plans[0]!,
          balanceDueAt: null,
          installments: [
            { amount: '200000000', dueAt: '2026-12-01' },
            { amount: '500000000', dueAt: '2027-01-01' },
          ],
        },
      ],
    };
    expect(() => validateAgreedPaymentTerms(terms, price)).not.toThrow();
    expect(() =>
      validateAgreedPaymentTerms(
        {
          ...terms,
          plans: [
            {
              ...terms.plans[0]!,
              installments: [{ amount: '699999999.9999', dueAt: '2027-01-01' }],
            },
          ],
        },
        price,
      ),
    ).toThrow('جمع اقساط');
  });
  it('validates dates and complete multicurrency plans', () => {
    expect(() =>
      validateAgreedPaymentTerms(
        {
          ...deposit,
          plans: [{ ...deposit.plans[0]!, balanceDueAt: '2027-02-30' }],
        },
        price,
      ),
    ).toThrow('تاریخ');
    expect(() =>
      validateAgreedPaymentTerms(deposit, [
        ...price,
        { ...price[0]!, amount: '200', currencyCode: 'EUR' },
      ]),
    ).toThrow('همه ارزها');
    expect(() =>
      validateAgreedPaymentTerms({ ...deposit, mode: 'FULL_PAYMENT' }, price),
    ).toThrow('یکجا');
  });
});
