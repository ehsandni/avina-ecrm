import { expect, it } from 'vitest';
import type { WorkbenchRequestItemV1 as Row } from '@nora/contracts';
import { requestPersonLabel } from './request-people';
import { requestStage } from './request-progress';
import { compareRequests } from './workbench-own-requests';

it('prioritizes the assigned unpaid queue and orders ordinary requests newest first', () => {
  const items = Array.from(
    { length: 6 },
    (_, index) =>
      ({
        createdAt: new Date(2026, 11, index + 1).toISOString(),
        financePaid: index % 3 === 0,
        financeAwaitingPayment: index % 3 === 1,
      }) as Row,
  );
  expect([...items].reverse().sort(compareRequests)).toEqual(
    [1, 4, 5, 2, 0, 3].map((index) => items[index]),
  );
  expect(requestStage(items[0]!).label).toBe('پرداخت شده');
  expect(requestStage(items[1]!).label).toBe('در انتظار پرداخت');
});

it('keeps the position and person without the organization prefix', () => {
  const row = {
    senderName: 'الف',
    senderJobTitle: 'مدیر شرکت / منابع انسانی',
    recipientName: 'ب',
    recipientJobTitle: 'کارشناس فروش',
  } as Row;
  expect(requestPersonLabel(row, 'sender')).toBe('مدیر منابع انسانی الف');
  expect(requestPersonLabel(row, 'recipient')).toBe('کارشناس فروش ب');
});
