import { expect, it } from 'vitest';
import type { TicketPurchaseInboxItemV1 } from '@nora/contracts';
import { separateTicketPurchases } from './model';
import {
  createRegisteredFlightPurchasesXlsx,
  registeredFlightPurchases,
} from './registered-purchases';

it('exports only matching registered rows with unrounded amounts and blue Excel headers', () => {
  const purchase = {
    request: {
      id: 'offer',
      title: 'Flight 001',
      supplierDisplaySnapshot: 'Airline A',
      serviceDate: '2030-01-03',
    },
    currentCapacity: { total: 25, allocated: 2, destinationId: 'city-a' },
    stage: 'READY_FOR_PAYMENT',
    cost: {
      currencyCode: 'EUR',
      createdAt: '2026-12-15T10:00:00Z',
      seatCount: 1,
      unitCost: '123456789012345.1234',
      invoiceAmount: '123456789012345.1234',
      paidAmount: '0',
      remainingAmount: '123456789012345.1234',
    },
  } as TicketPurchaseInboxItemV1;
  const rows = separateTicketPurchases([
    purchase,
    {
      ...purchase,
      request: { ...purchase.request, id: 'without-cost', title: 'Unpriced' },
      stage: 'UNPRICED',
      cost: null,
    },
    {
      ...purchase,
      request: {
        ...purchase.request,
        id: 'different-currency',
        title: 'Other',
      },
      cost: { ...purchase.cost!, currencyCode: 'USD' },
    },
  ]);
  const matching = registeredFlightPurchases(rows, {
    supplier: 'Airline A',
    destination: 'city-a',
    currency: 'EUR',
  });
  expect(matching.map((row) => row.request.id)).toEqual(['offer']);
  const workbook = createRegisteredFlightPurchasesXlsx(
    matching,
    new Map([['city-a', 'Antalya']]),
    'fa',
  );
  const xml = new TextDecoder().decode(workbook);
  expect(xml).toContain('rgb="FF1D4ED8"');
  expect(xml).toContain('<c r="A1" s="2" t="inlineStr">');
  expect(xml).toContain('<autoFilter ref="A1:L2"/>');
  expect(xml).toContain('123456789012345.1234');
  expect(xml).toContain('Antalya');
  expect(xml).not.toContain('Unpriced');
  expect(xml).not.toContain('Other');
});
