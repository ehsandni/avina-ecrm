import { beforeEach, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type { TicketPurchaseInboxItemV1 } from '@nora/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { TicketPurchaseWorkspace } from './workspace';
const fixture = vi.hoisted(() => ({
  rows: undefined as TicketPurchaseInboxItemV1[] | undefined,
  index: 0,
}));
vi.mock('react', async (original) => {
  const react = await original<typeof ReactModule>();
  return {
    ...react,
    useState: (initial: unknown) => {
      const index = fixture.index++;
      if (fixture.rows && index < 3)
        return [index === 0 ? fixture.rows : index === 1, vi.fn()];
      return react.useState(initial);
    },
  };
});
beforeEach(() => {
  fixture.rows = undefined;
  fixture.index = 0;
});

it('renders accessible flight-day bounds alongside existing search and purchase-status controls', () => {
  const html = renderToStaticMarkup(<TicketPurchaseWorkspace />);
  expect(html).toContain('aria-label="از تاریخ پرواز"');
  expect(html).toContain('aria-label="تا تاریخ پرواز"');
  expect(html).toContain('aria-label="جست‌وجوی پرواز"');
  expect(html).toContain('aria-label="وضعیت خرید"');
  expect(html).toContain('flightView=registered');
  expect(html).toContain('text-white!');
  expect(html).not.toContain('پس از ثبت قیمت، درخواست به مالی ارسال می‌شود');
  expect(html).not.toContain('role="alert"');
});

it('opens a dedicated price list with registered purchase filters and export', () => {
  const html = renderToStaticMarkup(<TicketPurchaseWorkspace registered />);
  expect(html).toContain('قیمت‌های ثبت‌شده خرید پرواز');
  expect(html).toContain('خروجی Excel');
  expect(html).toContain('بازگشت به خرید پرواز');
  expect(html).toContain('تأمین‌کننده');
  expect(html).toContain('مقصد');
  expect(html).toContain('ارز');
  expect(html).not.toContain('value="UNPRICED"');
});

function setPricedAndUnpricedFlights() {
  const purchase = {
    request: {
      id: 'priced',
      title: 'Flight 452',
      supplierDisplaySnapshot: 'Airline A',
      serviceDate: '2030-01-03',
      seatCount: 50,
      status: 'PENDING',
    },
    currentCapacity: { total: 50, allocated: 3, destinationId: 'city-a' },
    stage: 'READY_FOR_PAYMENT',
    cost: {
      currencyCode: 'EUR',
      createdAt: '2026-12-15T10:00:00Z',
      seatCount: 50,
      unitCost: '100',
      invoiceAmount: '5000',
      paidAmount: '1000',
      remainingAmount: '4000',
    },
  } as TicketPurchaseInboxItemV1;
  fixture.rows = [
    purchase,
    {
      ...purchase,
      request: { ...purchase.request, id: 'unpriced', title: 'Flight 666' },
      stage: 'UNPRICED',
      cost: null,
    },
  ];
}

it('displays the actual registered cost and payment columns while excluding unpriced flights', () => {
  setPricedAndUnpricedFlights();
  const html = renderToStaticMarkup(<TicketPurchaseWorkspace registered />);
  expect(html).toContain('Flight 452');
  expect(html).not.toContain('Flight 666');
  expect(html).toContain('5,000');
  expect(html).toContain('1,000');
  expect(html).toContain('4,000');
  expect(html).toContain('overflow-x-auto');
});

it('renders the unpriced purchase action in the purchase inbox', () => {
  setPricedAndUnpricedFlights();
  const inbox = renderToStaticMarkup(<TicketPurchaseWorkspace />);
  expect(inbox).toContain('Flight 666');
  expect(inbox).toMatch(/whitespace-nowrap[^"]*">ثبت نشده<\/span>/);
  expect(inbox).toMatch(/whitespace-nowrap[^"]*"[^>]*>ثبت<\/button>/);
});
