import type { FinanceInboxItemV1 } from '@nora/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { AccessPermissionsProvider } from '@/modules/iam/access-context';
import {
  AdvanceFacts,
  AdvanceOperations,
  advancePaymentInput,
  advancePaymentLabel,
  needsBankPayee,
  type OperationalRevision,
} from './finance-employee-advance';

const approvedAt = '2027-03-19T10:00:00.000Z';
const payment: OperationalRevision = {
  id: 'payment-a',
  action: 'PAY',
  reason: '',
  createdAt: '2027-03-21T11:00:00.000Z',
  transferAt: '2027-03-20T20:30:00.000Z',
  paidAmount: '9007199254740993',
  paymentReference: 'TEST-001',
  actorName: 'ثبت‌کننده آزمایشی',
};
const pay = 'finance.payment.create';
const reverse = 'finance.journal.reverse';
const manage = 'finance.request.manage';

it('requires a verified payee for every advance from a bank while preserving other payment paths', () => {
  expect(needsBankPayee(true, 'BANK', 'CASH')).toBe(true);
  expect(needsBankPayee(true, 'BANK', 'OTHER')).toBe(true);
  expect(needsBankPayee(true, 'CASH', 'CASH')).toBe(false);
  expect(needsBankPayee(false, 'BANK', 'CASH')).toBe(false);
  expect(needsBankPayee(true, 'CASH', 'BANK_TRANSFER')).toBe(true);
  expect(needsBankPayee(false, 'CASH', 'BANK_TRANSFER')).toBe(true);
});

function render(
  permissions: string[],
  status: string,
  revisions: OperationalRevision[],
  disabled = false,
) {
  const act = vi.fn();
  const html = renderToStaticMarkup(
    <AccessPermissionsProvider value={permissions}>
      <AdvanceOperations
        revisions={revisions}
        status={status}
        disabled={disabled}
        act={act}
      />
    </AccessPermissionsProvider>,
  );
  expect(act).not.toHaveBeenCalled();
  return html;
}

it('distinguishes advance result labels from the financial review status and unrelated HR rows', () => {
  const row = {
    kind: 'OPERATIONAL_REQUEST',
    operationSubtype: 'EMPLOYEE_ADVANCE',
    status: 'APPROVED',
  } as FinanceInboxItemV1;
  expect(advancePaymentLabel(row)).toBe('در انتظار پرداخت');
  expect(advancePaymentLabel({ ...row, status: 'PAID' })).toBe('پرداخت‌شده');
  expect(
    advancePaymentLabel({
      ...row,
      employeeAdvanceLastAction: 'PAYMENT_FAILED',
    }),
  ).toBe('پرداخت ناموفق');
  expect(
    advancePaymentLabel({
      ...row,
      status: 'CANCELLED',
      employeeAdvanceLastAction: 'REVERSE',
    }),
  ).toBe('پرداخت برگشت‌خورده');
  expect(advancePaymentLabel({ ...row, kind: 'HR_REFERRAL' })).toBeNull();
  expect(
    advancePaymentLabel({ ...row, operationSubtype: 'PETTY_CASH_ADVANCE' }),
  ).toBeNull();
});

it('renders authorized advance facts with exact rial amounts, excluding the internal workbench key', () => {
  const html = renderToStaticMarkup(
    <AdvanceFacts
      advance={{
        workbenchRequestId: 'private-test-id',
        personnelCode: 'TEST-STAFF',
        companyName: 'شرکت آزمایشی',
        branchName: 'شعبه آزمایشی',
        unitName: 'واحد آزمایشی',
        requestedAmount: '9007199254740993',
        requestedAt: '2027-03-18T18:00:00.000Z',
        approvedAt,
        approvedByName: 'تأییدکننده آزمایشی',
      }}
    />,
  );
  for (const text of [
    'TEST-STAFF',
    'شرکت آزمایشی',
    'شعبه آزمایشی',
    'واحد آزمایشی',
    '9,007,199,254,740,993',
    'تاریخ تأیید منابع انسانی',
    'تأییدکننده آزمایشی',
  ])
    expect(html).toContain(text);
  expect(html).not.toContain('private-test-id');
});

it('requires a new reference and a valid actual Tehran minute, independent of workstation time zone', () => {
  const input = (amount: string, at: string, ref = 'TEST-002') =>
    advancePaymentInput(
      amount,
      '9007199254740993.0000',
      at,
      approvedAt,
      ref,
      [payment],
      Date.parse('2027-03-21T12:00:00.000Z'),
    );
  const midnight = '2027-03-21T00:00';
  expect(input('9007199254740993', midnight).transferAt).toBe(
    payment.transferAt,
  );
  expect(input('1', '2027-03-20T23:59').transferAt).toBe(
    '2027-03-20T20:29:00.000Z',
  );
  for (const value of ['0', '0.1', '-1', '9007199254740994'])
    expect(input(value, midnight).error).toBeTruthy();
  for (const time of [
    '2027-03-19T13:29',
    '2027-03-21T15:31',
    '2027-02-31T12:10',
    'wrong',
  ])
    expect(input('1', time).error).toBeTruthy();
  expect(input('1', midnight, ' TEST-001 ').error).toBeTruthy();
  expect(input('1', midnight, '  ').transferAt).toBeUndefined();
  expect(input('1', '').transferAt).toBeUndefined();
});

it('limits failures and cancellations to authorized unpaid states and disables commands without a reason', () => {
  expect(render([pay], 'APPROVED', [])).toContain('ثبت پرداخت ناموفق');
  expect(render([pay], 'NEW', [])).not.toContain('ثبت پرداخت ناموفق');
  expect(render([manage], 'NEW', [])).toContain('لغو درخواست');
  expect(render([manage], 'APPROVED', [payment])).not.toContain('لغو درخواست');
  expect(
    render([pay, manage], 'APPROVED', [], true).match(/disabled=""/g),
  ).toHaveLength(2);
  expect(render([], 'APPROVED', [])).not.toContain('<button');
});

it('limits reversal to an unreversed transfer and requires both permissions even after another reversal', () => {
  for (const permissions of [[], [pay], [reverse], [pay, manage]]) {
    expect(render(permissions, 'PAID', [payment])).not.toContain('<button');
  }
  const second = { ...payment, id: 'payment-b', paymentReference: 'TEST-002' };
  const reversal = {
    id: 'reversal-a',
    action: 'REVERSE',
    reversesPaymentId: payment.id,
    createdAt: payment.createdAt,
    reason: 'test',
  };
  const html = render([pay, reverse], 'CANCELLED', [payment, second, reversal]);
  expect(html.match(/<button/g)).toHaveLength(1);
  expect(html).toContain('پرداخت برگشت‌خورده');
  expect(html).toContain('TEST-002');
  expect(html).toContain('ثبت‌کننده آزمایشی');
  expect(
    render([pay, reverse], 'CANCELLED', [payment, reversal]),
  ).not.toContain('<button');
});
