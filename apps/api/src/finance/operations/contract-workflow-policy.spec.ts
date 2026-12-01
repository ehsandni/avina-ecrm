import { describe, it, expect } from 'vitest';
import { evaluateContractWorkflow } from './contract-workflow-policy';
const base: Parameters<typeof evaluateContractWorkflow>[0] = {
  terms: {
    version: 2,
    mode: 'DEPOSIT',
    channel: 'PHONE',
    plans: [
      {
        currencyCode: 'IRR',
        downPayment: '300000000',
        balanceDueAt: '2027-01-01',
        installments: [],
      },
    ],
  },
  status: 'CONFIRMED',
  departureDate: new Date('2027-01-05T00:00:00Z'),
  balances: [
    {
      currencyCode: 'IRR',
      amount: '1000000000',
      confirmedPaid: '0',
      outstanding: '1000000000',
    },
  ],
  checks: [],
  deadlineAt: null,
  grants: [],
  revoked: [],
  now: new Date('2026-12-01T12:00:00Z'),
};
const paid = [
  {
    ...base.balances[0]!,
    confirmedPaid: '300000000',
    outstanding: '700000000',
  },
];
const check = {
  required: true,
  status: 'REGISTERED',
  imageStatus: 'APPROVED',
  originalStatus: 'PENDING',
  originalReceivedAt: null,
};
describe('operational Finance authority', () => {
  it('opens deposit reservation after real receipt and releases documents after the exact remaining receipt', () => {
    expect(evaluateContractWorkflow(base)).toMatchObject({
      reservationAllowed: false,
      releaseAllowed: false,
    });
    expect(evaluateContractWorkflow({ ...base, balances: paid })).toMatchObject(
      { reservationAllowed: true, issueAllowed: true, releaseAllowed: false },
    );
    expect(
      evaluateContractWorkflow({
        ...base,
        balances: [
          { ...paid[0]!, confirmedPaid: '1000000000', outstanding: '0' },
        ],
      }).releaseAllowed,
    ).toBe(true);
  });
  it('keeps issue, reservation, release and repayment permissions independent', () => {
    expect(
      evaluateContractWorkflow({ ...base, grants: ['DOCUMENT_ISSUE'] }),
    ).toMatchObject({
      issueAllowed: true,
      reservationAllowed: false,
      releaseAllowed: false,
    });
    expect(
      evaluateContractWorkflow({
        ...base,
        grants: ['RESERVATION_WITHOUT_DEPOSIT'],
      }),
    ).toMatchObject({
      reservationAllowed: true,
      issueAllowed: false,
      releaseAllowed: false,
    });
    expect(
      evaluateContractWorkflow({ ...base, grants: ['DOCUMENT_RELEASE'] }),
    ).toMatchObject({ releaseAllowed: true, reservationAllowed: false });
    expect(base.balances[0]!.outstanding).toBe('1000000000');
  });
  it('requires all images and independent original approvals for installment delivery', () => {
    const installment = {
      ...base,
      balances: paid,
      terms: { ...base.terms, mode: 'INSTALLMENTS' as const },
    };
    expect(
      evaluateContractWorkflow({
        ...installment,
        checks: [check, { ...check, imageStatus: 'PENDING' }],
      }).reservationAllowed,
    ).toBe(false);
    expect(
      evaluateContractWorkflow({ ...installment, checks: [check, check] }),
    ).toMatchObject({ reservationAllowed: true, releaseAllowed: false });
    expect(
      evaluateContractWorkflow({
        ...installment,
        checks: [
          {
            ...check,
            originalReceivedAt: new Date('2026-12-01T10:00:00Z'),
            originalStatus: 'APPROVED',
          },
        ],
      }).releaseAllowed,
    ).toBe(true);
  });
  it.each(['2027-01-05', '2027-01-06'])(
    'requires a verified guarantee and separate authority for an open balance due %s',
    (balanceDueAt) => {
      const late = {
        ...base,
        balances: paid,
        terms: {
          ...base.terms,
          plans: [{ ...base.terms.plans[0]!, balanceDueAt }],
        },
      };
      const original = {
        ...check,
        originalStatus: 'APPROVED',
        originalReceivedAt: base.now,
      };
      expect(
        evaluateContractWorkflow({
          ...late,
          grants: ['RESERVATION_START', 'DOCUMENT_ISSUE'],
          checks: [check],
        }),
      ).toMatchObject({
        reservationAllowed: false,
        issueAllowed: false,
        guaranteeStatus: 'ORIGINALS_PENDING',
      });
      expect(
        evaluateContractWorkflow({ ...late, checks: [original] }),
      ).toMatchObject({ reservationAllowed: false, issueAllowed: false });
      expect(
        evaluateContractWorkflow({
          ...late,
          checks: [original],
          grants: ['RESERVATION_START'],
        }),
      ).toMatchObject({
        reservationAllowed: true,
        issueAllowed: false,
        releaseAllowed: false,
      });
      expect(
        evaluateContractWorkflow({
          ...late,
          checks: [original],
          grants: ['DOCUMENT_ISSUE'],
        }),
      ).toMatchObject({
        reservationAllowed: false,
        issueAllowed: true,
        releaseAllowed: false,
      });
      expect(
        evaluateContractWorkflow({
          ...late,
          balances: [
            { ...paid[0]!, confirmedPaid: paid[0]!.amount, outstanding: '0' },
          ],
        }),
      ).toMatchObject({
        reservationAllowed: true,
        issueAllowed: true,
        releaseAllowed: true,
        guaranteeStatus: 'NOT_REQUIRED',
      });
    },
  );
  it('only considers an unpaid balance in the currency of the deferred agreement', () => {
    const otherCurrency = {
      currencyCode: 'EUR',
      confirmedPaid: '10',
      outstanding: '90',
      amount: '100',
    };
    const terms = {
      ...base.terms,
      plans: [
        { ...base.terms.plans[0]!, balanceDueAt: '2027-01-06' },
        { ...base.terms.plans[0]!, currencyCode: 'EUR', downPayment: '10' },
      ],
    };
    const paidRials = {
      ...paid[0]!,
      confirmedPaid: paid[0]!.amount,
      outstanding: '0',
    };
    expect(
      evaluateContractWorkflow({
        ...base,
        terms,
        balances: [paidRials, otherCurrency],
      }),
    ).toMatchObject({
      reservationAllowed: true,
      releaseAllowed: false,
      guaranteeStatus: 'NOT_REQUIRED',
    });
  });
  it('shows rejected active guarantees as needing correction and ignores replaced images', () => {
    const installment = {
      ...base,
      terms: { ...base.terms, mode: 'INSTALLMENTS' as const },
      grants: ['INSTALLMENTS_WITHOUT_DEPOSIT' as const],
    };
    const rejected = { ...check, imageStatus: 'REJECTED' };
    expect(
      evaluateContractWorkflow({ ...installment, checks: [rejected] }),
    ).toMatchObject({
      guaranteeStatus: 'CORRECTION_REQUIRED',
      reservationAllowed: false,
    });
    expect(
      evaluateContractWorkflow({
        ...installment,
        checks: [{ ...rejected, status: 'REPLACED' }, check],
      }),
    ).toMatchObject({
      guaranteeStatus: 'ORIGINALS_PENDING',
      reservationAllowed: true,
    });
  });
  it('recognizes timely physical delivery despite later Finance approval and expiration only adds followup', () => {
    const input = {
      ...base,
      terms: { ...base.terms, mode: 'INSTALLMENTS' as const },
      balances: paid,
      deadlineAt: new Date('2026-12-02T13:00:00Z'),
      now: new Date('2026-12-02T15:00:00Z'),
    };
    const timely = {
      ...check,
      originalReceivedAt: new Date('2026-12-02T12:00:00Z'),
    };
    expect(
      evaluateContractWorkflow({ ...input, checks: [timely] }),
    ).toMatchObject({
      guaranteeStatus: 'FINANCE_REVIEW_PENDING',
      originalsReceivedOnTime: true,
      releaseAllowed: false,
    });
    expect(
      evaluateContractWorkflow({ ...input, checks: [check] }),
    ).toMatchObject({
      guaranteeStatus: 'OVERDUE',
      releaseAllowed: false,
      reservationAllowed: true,
      cancellationAuthorized: false,
    });
    expect(input.status).toBe('CONFIRMED');
  });
  it('rechecks cancellation and explicit revocation even after full payment or an exceptional grant', () => {
    expect(
      evaluateContractWorkflow({
        ...base,
        status: 'CANCELLED',
        grants: ['DOCUMENT_RELEASE'],
      }).releaseAllowed,
    ).toBe(false);
    expect(
      evaluateContractWorkflow({
        ...base,
        grants: ['DOCUMENT_RELEASE'],
        revoked: ['DOCUMENT_RELEASE'],
      }).releaseAllowed,
    ).toBe(false);
  });
});
