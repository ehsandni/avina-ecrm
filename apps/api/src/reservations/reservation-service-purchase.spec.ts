import { BadRequestException } from '@nestjs/common';
import type { SalesReservationRequestV1 } from '@nora/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  ReservationServicePurchaseService,
  hotelPassengerPurchase,
  purchasableReservationService,
  validateServicePurchase,
} from './reservation-service-purchase.service';

const valid = {
  version: 1 as const,
  expectedVersion: 0,
  serviceClientKey: 'hotel-1',
  supplierOrganizationId: '11111111-1111-4111-8111-111111111111',
  amount: '1250000',
  currencyCode: 'IRR',
};

it('validates and prices only the actual unnamed legacy hotel guest ordinals', () => {
  const snapshot = {
    passengerIds: [],
    passengerAssignments: [],
    serviceSelections: [
      {
        clientKey: 'hotel-1',
        kind: 'HOTEL',
        metadata: {
          legacyServicePartiesV2: JSON.stringify({
            'hotel-1': { adults: 2, children: 1, infants: 0 },
          }),
        },
      },
    ],
    hotelSelection: {
      serviceClientKey: 'hotel-1',
      checkInDate: '2026-10-01',
      checkOutDate: '2026-10-07',
    },
  } as unknown as SalesReservationRequestV1;
  const prices = [
    { guestIndex: 0, nightlyAmount: '10' },
    { guestIndex: 2, nightlyAmount: '5' },
  ];
  expect(() =>
    validateServicePurchase({
      ...valid,
      amount: '90',
      legacyGuestPrices: prices,
    }),
  ).not.toThrow();
  expect(hotelPassengerPurchase(snapshot, 'hotel-1', [], prices)).toMatchObject(
    {
      amount: '90',
      passengerPrices: [],
      legacyGuestPrices: [
        {
          guestIndex: 0,
          ageCategory: 'ADT',
          passengerName: 'مسافر 1',
          totalAmount: '60',
        },
        { guestIndex: 2, ageCategory: 'CHD', totalAmount: '30' },
      ],
    },
  );
  for (const invalid of [
    [{ guestIndex: 3, nightlyAmount: '10' }],
    [prices[0]!, prices[0]!],
  ])
    expect(() =>
      hotelPassengerPurchase(snapshot, 'hotel-1', [], invalid),
    ).toThrow(BadRequestException);
  expect(() =>
    hotelPassengerPurchase(
      { ...snapshot, passengerIds: ['real'] } as never,
      'hotel-1',
      [],
      prices,
    ),
  ).toThrow(BadRequestException);
  expect(() =>
    validateServicePurchase({
      ...valid,
      legacyGuestPrices: prices,
      passengerPrices: [
        { customerId: valid.supplierOrganizationId, nightlyAmount: '10' },
      ],
    }),
  ).toThrow(BadRequestException);
});

describe('service purchase validation', () => {
  it('accepts explicit zero only when hotel/transfer scope permits it, keeping blank and negative invalid', () => {
    expect(() =>
      validateServicePurchase(
        {
          ...valid,
          amount: '0',
          pricingCalculation: { baseAmount: '0', factor: '2' },
        },
        true,
      ),
    ).not.toThrow();
    expect(() =>
      validateServicePurchase(
        {
          ...valid,
          amount: '0',
          passengerPrices: [
            { customerId: valid.supplierOrganizationId, nightlyAmount: '0' },
          ],
        },
        true,
      ),
    ).not.toThrow();
    for (const amount of ['', '-1'])
      expect(() =>
        validateServicePurchase({ ...valid, amount }, true),
      ).toThrow();
  });
  it.each(['0', '10'])(
    'persists legacy guest purchase amount %s and rejects a forged total before writing',
    async (nightlyAmount) => {
      const snapshot = {
        passengerIds: [],
        serviceSelections: [
          {
            clientKey: 'hotel-1',
            kind: 'HOTEL',
            metadata: {
              legacyServicePartiesV2: JSON.stringify({
                'hotel-1': { adults: 2, children: 0, infants: 0 },
              }),
            },
          },
        ],
        hotelSelection: {
          serviceClientKey: 'hotel-1',
          checkInDate: '2026-10-01',
          checkOutDate: '2026-10-07',
        },
      };
      const create = vi.fn().mockImplementation(async ({ data }) => ({
        ...data,
        id: 'saved',
        createdAt: new Date(),
      }));
      const transaction = {
        $queryRaw: vi.fn(),
        reservationIntake: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        reservationServicePurchase: {
          create,
          findFirst: vi.fn().mockResolvedValue(null),
        },
      };
      const database = {
        client: {
          reservationIntake: {
            findUnique: vi
              .fn()
              .mockResolvedValue({ branchId: 'branch', snapshot }),
          },
          reservationServicePurchase: {
            findUnique: vi.fn().mockResolvedValue(null),
          },
          $transaction: async (
            work: (tx: typeof transaction) => Promise<unknown>,
          ) => work(transaction),
        },
      };
      const directory = {
        brokerReference: vi.fn().mockResolvedValue({
          id: valid.supplierOrganizationId,
          name: 'Broker',
        }),
        currencyReference: vi.fn().mockResolvedValue({ code: 'IRR' }),
      };
      const service = new ReservationServicePurchaseService(
        database as never,
        directory as never,
      );
      const actor = {
        userId: 'user',
        branchIds: ['branch'],
        permissions: ['reservations.read', 'reservations.hotel_purchase.write'],
      } as never;
      const purchase = {
        ...valid,
        amount: nightlyAmount === '0' ? '0' : '60',
        coveredServiceClientKeys: ['hotel-1'],
        legacyGuestPrices: [{ guestIndex: 0, nightlyAmount }],
      };
      await expect(
        service.recordBatch(
          'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          {
            version: 1,
            expectedVersion: 0,
            purchases: [{ ...purchase, amount: '1' }],
          },
          actor,
          'tampered',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(create).not.toHaveBeenCalled();
      await service.recordBatch(
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        { version: 1, expectedVersion: 0, purchases: [purchase] },
        actor,
        'valid',
      );
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            amount: nightlyAmount === '0' ? '0' : '60',
            passengerPrices: {
              legacyGuests: [
                expect.objectContaining({
                  guestIndex: 0,
                  passengerName: 'مسافر 1',
                  totalAmount: nightlyAmount === '0' ? '0' : '60',
                }),
              ],
            },
          }),
        }),
      );
    },
  );
  it('accepts a positive service purchase with broker and currency', () => {
    expect(() => validateServicePurchase(valid)).not.toThrow();
  });

  it('rejects zero amounts and malformed currencies', () => {
    expect(() => validateServicePurchase({ ...valid, amount: '0' })).toThrow(
      BadRequestException,
    );
    expect(() =>
      validateServicePurchase({ ...valid, currencyCode: 'irr' }),
    ).toThrow(BadRequestException);
  });
  it('accepts fractional formula inputs and rejects mixed or invalid formulas', () => {
    expect(() =>
      validateServicePurchase({
        ...valid,
        pricingCalculation: { baseAmount: '0.0001', factor: '0.1' },
      }),
    ).not.toThrow();
    expect(() =>
      validateServicePurchase({
        ...valid,
        pricingCalculation: { baseAmount: '100', factor: '0' },
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      validateServicePurchase({
        ...valid,
        pricingCalculation: { baseAmount: '100', factor: '2' },
        transferUnitAmount: '100',
      }),
    ).toThrow(BadRequestException);
  });
});

it('calculates and preserves a nightly hotel total for every assigned passenger', () => {
  expect(
    hotelPassengerPurchase(
      {
        passengerIds: [
          '11111111-1111-4111-8111-111111111111',
          '22222222-2222-4222-8222-222222222222',
        ],
        passengerAssignments: [
          {
            customerId: '11111111-1111-4111-8111-111111111111',
            displayNameSnapshot: 'مسافر اول',
            ageCategory: 'ADL',
            serviceClientKeys: ['hotel-1'],
          },
          {
            customerId: '22222222-2222-4222-8222-222222222222',
            displayNameSnapshot: 'مسافر دوم',
            ageCategory: 'CHD',
            serviceClientKeys: ['hotel-1'],
          },
        ],
        hotelSelection: {
          serviceClientKey: 'hotel-1',
          checkInDate: '2026-10-01',
          checkOutDate: '2026-10-04',
        },
      } as never,
      'hotel-1',
      [
        {
          customerId: '11111111-1111-4111-8111-111111111111',
          nightlyAmount: '100',
        },
        {
          customerId: '22222222-2222-4222-8222-222222222222',
          nightlyAmount: '50',
        },
      ],
    ),
  ).toMatchObject({
    amount: '450',
    passengerPrices: [
      { passengerName: 'مسافر اول', nights: 3, totalAmount: '300' },
      { passengerName: 'مسافر دوم', nights: 3, totalAmount: '150' },
    ],
  });
});

it('rejects a ticket purchase from the Reservations broker route', async () => {
  const database = {
    client: {
      reservationIntake: {
        findUnique: vi.fn().mockResolvedValue({
          branchId: 'branch-1',
          snapshot: {
            serviceSelections: [
              {
                clientKey: 'flight-1',
                kind: 'FLIGHT',
                titleSnapshot: 'Flight',
              },
            ],
          },
        }),
      },
    },
  };
  const directory = { brokerReference: vi.fn() };
  const service = new ReservationServicePurchaseService(
    database as never,
    directory as never,
  );
  await expect(
    service.record(
      '11111111-1111-4111-8111-111111111111',
      {
        ...valid,
        serviceClientKey: 'flight-1',
      },
      {
        userId: 'user-1',
        branchIds: ['branch-1'],
        permissions: ['reservations.read', 'reservations.hotel_purchase.write'],
      } as never,
      'ticket-purchase',
    ),
  ).rejects.toBeInstanceOf(BadRequestException);
  expect(directory.brokerReference).not.toHaveBeenCalled();
});

it('accepts the hotel embedded in a legacy reservation snapshot', () => {
  expect(
    purchasableReservationService(
      {
        serviceSelections: [],
        hotelSelection: {
          serviceClientKey: 'hotel-legacy',
          hotelNameSnapshot: 'Royal Wings',
        },
      } as never,
      'hotel-legacy',
    ),
  ).toMatchObject({
    clientKey: 'hotel-legacy',
    kind: 'HOTEL',
    titleSnapshot: 'Royal Wings',
  });
});

it.each([false, true, 'split', 'partial', 'unsent', 'zero'])(
  'records hotel and both transfer directions atomically (formula=%s)',
  async (mode) => {
    const partial = mode === 'partial';
    const zero = mode === 'zero';
    const formula = partial || mode === 'unsent' || zero ? false : mode;
    const hotelAmount = zero ? '0' : partial ? '300' : '450';
    const create = vi.fn().mockResolvedValue({});
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const database = {
      client: {
        reservationIntake: {
          findUnique: vi.fn().mockResolvedValue({
            branchId: 'branch-1',
            snapshot: {
              passengerIds: [],
              passengerAssignments: [
                {
                  customerId: '11111111-1111-4111-8111-111111111111',
                  displayNameSnapshot: 'مسافر اول',
                  ageCategory: 'ADL',
                  serviceClientKeys: ['hotel', 'outbound', 'return'],
                },
                {
                  customerId: '22222222-2222-4222-8222-222222222222',
                  displayNameSnapshot: 'مسافر دوم',
                  ageCategory: 'CHD',
                  serviceClientKeys: ['hotel', 'return'],
                },
              ],
              serviceSelections: [
                { clientKey: 'hotel', kind: 'HOTEL', titleSnapshot: 'Hotel' },
                {
                  clientKey: 'outbound',
                  kind: 'TRANSFER',
                  titleSnapshot: 'Outbound',
                },
                {
                  clientKey: 'return',
                  kind: 'TRANSFER',
                  titleSnapshot: 'Return',
                },
              ],
              hotelSelection: {
                serviceClientKey: 'hotel',
                hotelNameSnapshot: 'Royal Wings',
                checkInDate: '2026-10-01',
                checkOutDate: '2026-10-04',
              },
            },
            workflowRevisions:
              mode === 'unsent'
                ? []
                : [
                    {
                      state: {
                        sentSupplierFormSettings: {
                          text: {
                            checkIn: '2026-10-02',
                            checkOut: '2026-10-10',
                          },
                        },
                      },
                    },
                  ],
          }),
        },
        reservationServicePurchase: {
          findUnique: vi.fn().mockResolvedValue(null),
        },
        $transaction: vi.fn(async (run: (tx: unknown) => Promise<unknown>) =>
          run({
            $queryRaw: vi.fn().mockResolvedValue([]),
            reservationIntake: { updateMany },
            reservationServicePurchase: {
              create,
              findFirst: vi.fn().mockResolvedValue(null),
            },
          }),
        ),
      },
    };
    const directory = {
      brokerReference: vi.fn(async (id: string) => ({ id, name: 'کارگزار' })),
      currencyReference: vi.fn().mockResolvedValue({ code: 'IRR' }),
    };
    const hotelSavings = {
      version: 1,
      status: 'AVAILABLE',
      referenceAmount: '500',
      actualAmount: hotelAmount,
      savingsAmount: partial ? '200' : '50',
      currencyCode: 'IRR',
    };
    const savings = { quote: vi.fn().mockResolvedValue(hotelSavings) };
    const service = new ReservationServicePurchaseService(
      database as never,
      directory as never,
      savings as never,
    );
    const purchases = [
      {
        serviceClientKey: 'hotel',
        coveredServiceClientKeys: ['hotel'],
        supplierOrganizationId: valid.supplierOrganizationId,
        amount: hotelAmount,
        currencyCode: 'IRR',
        pricingCalculation: { baseAmount: '100', factor: '1.5' },
      },
      {
        serviceClientKey: 'outbound',
        coveredServiceClientKeys: ['outbound', 'return'],
        supplierOrganizationId: valid.supplierOrganizationId,
        amount: '50',
        currencyCode: 'IRR',
        pricingCalculation: {
          baseAmount: '25',
          factor: '2',
          chargeablePassengerCount: 2,
        },
      },
    ];
    if (formula === 'split') {
      purchases[1]!.coveredServiceClientKeys = ['outbound'];
      purchases.push({
        ...purchases[1]!,
        serviceClientKey: 'return',
        coveredServiceClientKeys: ['return'],
        supplierOrganizationId: '33333333-3333-4333-8333-333333333333',
        currencyCode: 'USD',
        amount: '90',
        pricingCalculation: {
          baseAmount: '30',
          factor: '3',
          chargeablePassengerCount: 3,
        },
      });
    }
    if (formula) {
      await expect(
        service.recordBatch(
          'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          {
            version: 1,
            expectedVersion: 0,
            purchases: purchases.map((p) => ({ ...p, amount: '1' })),
          },
          {
            userId: 'user-1',
            branchIds: ['branch-1'],
            permissions: [
              'reservations.read',
              'reservations.hotel_purchase.write',
            ],
          } as never,
          'tampered',
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(create).not.toHaveBeenCalled();
    }
    const result = await service.recordBatch(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      {
        version: 1,
        expectedVersion: 0,
        purchases: formula
          ? purchases
          : [
              {
                serviceClientKey: 'hotel',
                coveredServiceClientKeys: ['hotel'],
                supplierOrganizationId: valid.supplierOrganizationId,
                amount: hotelAmount,
                currencyCode: 'IRR',
                passengerPrices: [
                  {
                    customerId: '11111111-1111-4111-8111-111111111111',
                    nightlyAmount: zero ? '0' : '100',
                  },
                  {
                    customerId: '22222222-2222-4222-8222-222222222222',
                    nightlyAmount: zero ? '0' : '50',
                  },
                ].slice(0, partial ? 1 : 2),
              },
              {
                serviceClientKey: 'outbound',
                coveredServiceClientKeys: ['outbound', 'return'],
                supplierOrganizationId: valid.supplierOrganizationId,
                amount: zero ? '0' : '80',
                currencyCode: 'IRR',
                transferUnitAmount: zero ? '0' : '40',
              },
            ],
      },
      {
        userId: 'user-1',
        branchIds: ['branch-1'],
        permissions: ['reservations.read', 'reservations.hotel_purchase.write'],
      } as never,
      'batch-test',
    );
    expect(result.data.batchId).toMatch(/^[0-9a-f-]{36}$/);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { purchaseVersion: { increment: formula === 'split' ? 3 : 2 } },
      }),
    );
    expect(create).toHaveBeenCalledTimes(formula === 'split' ? 3 : 2);
    const hotel = create.mock.calls[0]![0].data;
    const transfer = create.mock.calls[1]![0].data;
    expect(hotel.passengerPrices.hotelSavings).toEqual(hotelSavings);
    expect(transfer.passengerPrices.hotelSavings).toBeUndefined();
    if (!formula)
      expect(hotel.passengerPrices.passengers).toHaveLength(partial ? 1 : 2);
    expect(savings.quote).toHaveBeenLastCalledWith(
      expect.anything(),
      'branch-1',
      'IRR',
      expect.anything(),
      hotelAmount,
    );
    expect(hotel.batchId).toBe(transfer.batchId);
    expect(hotel.amount).toBe(hotelAmount);
    expect(hotel.serviceTitleSnapshot).toBe('Royal Wings');
    expect(transfer.serviceTitleSnapshot).toBe(
      formula === 'split' ? 'Outbound' : 'ترانسفر رفت‌وبرگشت',
    );
    if (formula === 'split') {
      const back = create.mock.calls[2]![0].data;
      expect(back.amount).toBe('90');
      expect(back.currencyCode).toBe('USD');
      expect(back.supplierOrganizationId).not.toBe(
        transfer.supplierOrganizationId,
      );
      expect(back.coveredServiceClientKeys).toEqual(['return']);
      expect(back.batchId).toBe(hotel.batchId);
    }
    expect(transfer.amount).toBe(zero ? '0' : formula ? '50' : '80');
    if (formula) {
      expect(hotel.passengerPrices).toEqual({
        hotelSavings,
        calculation: {
          baseAmount: '100',
          factor: '1.5',
          nights: 3,
          totalAmount: '450',
        },
      });
      expect(transfer.passengerPrices).toEqual({
        calculation: {
          baseAmount: '25',
          factor: '2',
          chargeablePassengerCount: 2,
          nights: 1,
          totalAmount: '50',
        },
      });
    } else expect(transfer.passengerPrices).toHaveLength(2);
  },
);

it('records transfer-only split purchases without stay dates and rejects invalid coverage/counts before writing', async () => {
  const create = vi.fn().mockResolvedValue({});
  const db = {
    client: {
      reservationIntake: {
        findUnique: vi.fn().mockResolvedValue({
          branchId: 'branch-1',
          snapshot: {
            passengerIds: [],
            serviceSelections: [
              { clientKey: 'out', kind: 'TRANSFER', titleSnapshot: 'Out' },
              { clientKey: 'back', kind: 'TRANSFER', titleSnapshot: 'Back' },
            ],
          },
          workflowRevisions: [],
        }),
      },
      reservationServicePurchase: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      $transaction: vi.fn(async (run: (tx: unknown) => Promise<unknown>) =>
        run({
          $queryRaw: vi.fn(),
          reservationIntake: {
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          },
          reservationServicePurchase: {
            create,
            findFirst: vi.fn().mockResolvedValue(null),
          },
        }),
      ),
    },
  };
  const service = new ReservationServicePurchaseService(
    db as never,
    {
      brokerReference: vi.fn(async (id: string) => ({
        id,
        name: id,
        source: 'BROKER',
      })),
      currencyReference: vi.fn(),
    } as never,
  );
  const actor = {
    userId: 'actor',
    branchIds: ['branch-1'],
    permissions: ['reservations.read', 'reservations.hotel_purchase.write'],
  } as never;
  const rows = ['out', 'back'].map((key) => ({
    serviceClientKey: key,
    coveredServiceClientKeys: [key],
    supplierOrganizationId: valid.supplierOrganizationId,
    amount: '75',
    currencyCode: 'IRR',
    pricingCalculation: {
      baseAmount: '25',
      factor: '3',
      chargeablePassengerCount: 3,
    },
  }));
  for (const purchases of [
    [rows[0]!],
    [rows[0]!, { ...rows[1]!, coveredServiceClientKeys: ['out', 'back'] }],
    [
      rows[0]!,
      {
        ...rows[1]!,
        pricingCalculation: {
          baseAmount: '25',
          factor: '1.5',
          chargeablePassengerCount: 1.5,
        },
      },
    ],
    [rows[0]!, { ...rows[1]!, amount: '225' }],
  ]) {
    await expect(
      service.recordBatch(
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        { version: 1, expectedVersion: 0, purchases },
        actor,
        'invalid',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  }
  await service.recordBatch(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    { version: 1, expectedVersion: 0, purchases: rows },
    actor,
    'valid',
  );
  expect(create).toHaveBeenCalledTimes(2);
  expect(create.mock.calls[0]![0].data.amount).toBe('75');
  expect(create.mock.calls[0]![0].data.supplierOrganizationId).toBeNull();
  expect(create.mock.calls[0]![0].data.supplierBrokerId).toBe(
    valid.supplierOrganizationId,
  );
  expect(create.mock.calls[0]![0].data.passengerPrices.calculation.nights).toBe(
    1,
  );
});

it('rejects manual insurance charges before finance payment creation', async () => {
  const create = vi
    .fn()
    .mockResolvedValue({ id: 'insurance-cost', version: 1 });
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const db = {
    client: {
      reservationIntake: {
        findUnique: vi.fn().mockResolvedValue({
          branchId: 'branch',
          snapshot: {
            serviceSelections: [
              {
                clientKey: 'insurance',
                kind: 'INSURANCE',
                titleSnapshot: 'Policy',
              },
            ],
          },
          workflowRevisions: [],
        }),
      },
      reservationServicePurchase: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      $transaction: vi.fn(async (run: (tx: unknown) => Promise<unknown>) =>
        run({
          $queryRaw: vi.fn(),
          reservationIntake: { updateMany },
          reservationServicePurchase: {
            create,
            findFirst: vi.fn().mockResolvedValue(null),
          },
        }),
      ),
    },
  };
  const directory = {
    brokerReference: vi.fn().mockResolvedValue({
      id: valid.supplierOrganizationId,
      source: 'BROKER',
      name: 'Insurer broker',
    }),
    currencyReference: vi.fn(),
  };
  const service = new ReservationServicePurchaseService(
    db as never,
    directory as never,
  );
  const actor = {
    userId: 'actor',
    branchIds: ['branch'],
    permissions: ['reservations.read', 'reservations.hotel_purchase.write'],
  } as never;
  await expect(
    service.record(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      { ...valid, serviceClientKey: 'insurance' },
      actor,
      'insurance-cost-key',
    ),
  ).rejects.toThrow('هزینه بیمه از API بیمه دریافت می‌شود.');
  expect(create).not.toHaveBeenCalled();
  expect(updateMany).not.toHaveBeenCalled();
});

it('records floating actual cost through the same authorized, scoped CAS and idempotency purchase path', async () => {
  const create = vi.fn().mockResolvedValue({ id: 'floating-cost', version: 1 });
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const audit = vi.fn().mockResolvedValue({});
  const db = {
    client: {
      reservationIntake: {
        findUnique: vi.fn().mockResolvedValue({
          branchId: 'branch',
          contractId: 'contract',
          snapshot: {
            serviceSelections: [
              {
                clientKey: 'floating',
                kind: 'FLIGHT',
                metadata: { contractFlightVersion: 1 },
                titleSnapshot: 'Policy',
              },
            ],
          },
          workflowRevisions: [],
        }),
      },
      reservationServicePurchase: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      $transaction: vi.fn(async (run: (tx: unknown) => Promise<unknown>) =>
        run({
          $queryRaw: vi.fn().mockResolvedValue([{ id: 'contract' }]),
          salesContract: {
            findFirst: vi.fn().mockResolvedValue({
              id: 'contract',
              version: 1,
              branchId: 'branch',
              status: 'SENT_TO_RESERVATIONS',
              priceComponents: [
                {
                  type: 'BASE',
                  title: 'Ticket',
                  amount: '1250000',
                  currencyCode: 'IRR',
                },
              ],
              payments: [
                {
                  id: 'receipt',
                  amount: '1250000',
                  currencyCode: 'IRR',
                  status: 'SUBMITTED',
                  refunds: [],
                  allocations: [],
                },
              ],
              receiptAllocations: [],
            }),
          },
          financeOperationalRequest: {
            findMany: vi.fn().mockResolvedValue([]),
          },
          auditEvent: { create: audit },
          reservationIntake: { updateMany },
          reservationServicePurchase: {
            create,
            findFirst: vi.fn().mockResolvedValue(null),
          },
        }),
      ),
    },
  };
  const directory = {
    brokerReference: vi.fn().mockResolvedValue({
      id: valid.supplierOrganizationId,
      source: 'BROKER',
      name: 'Insurer broker',
    }),
    currencyReference: vi.fn(),
  };
  const service = new ReservationServicePurchaseService(
    db as never,
    directory as never,
    undefined,
    undefined,
    undefined,
    {
      agencyPurchaseReference: vi.fn().mockResolvedValue({
        id: valid.supplierOrganizationId,
        source: 'ORGANIZATION',
        name: 'Agency',
      }),
    } as never,
  );
  const actor = {
    userId: 'actor',
    branchIds: ['branch'],
    permissions: ['reservations.read', 'reservations.hotel_purchase.write'],
  } as never;
  await expect(
    service.record(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      { ...valid, serviceClientKey: 'floating' },
      actor,
      'reservation-denied',
    ),
  ).rejects.toThrow();
  expect(create).not.toHaveBeenCalled();
  await expect(
    service.record(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      { ...valid, serviceClientKey: 'floating' },
      actor,
      'wrong-contract',
      'other',
    ),
  ).rejects.toThrow();
  expect(create).not.toHaveBeenCalled();
  await expect(
    service.record(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      { ...valid, serviceClientKey: 'floating' },
      actor,
      'floating-cost-key',
      'contract',
    ),
  ).resolves.toMatchObject({ data: { id: 'floating-cost' } });
  expect(audit).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        action: 'reservations.ticket_purchase.authorized',
        metadata: expect.objectContaining({
          policy: 'COST_RECORD_BEFORE_SETTLEMENT_V1',
          contractId: 'contract',
          contractVersion: 1,
        }),
      }),
    }),
  );
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        serviceKind: 'FLIGHT',
        amount: '1250000',
        currencyCode: 'IRR',
        supplierOrganizationId: valid.supplierOrganizationId,
        supplierBrokerId: null,
      }),
    }),
  );
  expect(updateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        purchaseVersion: 0,
        branchId: { in: ['branch'] },
      }),
    }),
  );
  await expect(
    service.record(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      {
        ...valid,
        serviceClientKey: 'floating',
        passengerPrices: [
          { customerId: valid.supplierOrganizationId, nightlyAmount: '1' },
        ],
      },
      actor,
      'bad',
    ),
  ).rejects.toThrow();
});

it('single hotel purchase uses contractual nights even after different form-only dates are sent', async () => {
  const guest = '11111111-1111-4111-8111-111111111111';
  const create = vi.fn().mockResolvedValue({ id: 'purchase', version: 1 });
  const snapshot = {
    passengerIds: [guest, '22222222-2222-4222-8222-222222222222'],
    serviceSelections: [
      { clientKey: 'hotel-1', kind: 'HOTEL', titleSnapshot: 'Hotel' },
    ],
    hotelSelection: {
      serviceClientKey: 'hotel-1',
      checkInDate: '2026-10-01',
      checkOutDate: '2026-10-04',
    },
  };
  const db = {
    client: {
      reservationIntake: {
        findUnique: vi.fn().mockResolvedValue({
          branchId: 'branch-1',
          snapshot,
          workflowRevisions: [
            {
              state: {
                sentSupplierFormSettings: {
                  text: { checkIn: '2026-10-02', checkOut: '2026-10-10' },
                },
              },
            },
          ],
        }),
      },
      reservationServicePurchase: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      $transaction: vi.fn(async (fn: (tx: unknown) => unknown) =>
        fn({
          $queryRaw: vi.fn(),
          reservationIntake: {
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          },
          reservationServicePurchase: {
            create,
            findFirst: vi.fn().mockResolvedValue(null),
          },
        }),
      ),
    },
  };
  const directory = {
    brokerReference: vi.fn().mockResolvedValue({
      id: valid.supplierOrganizationId,
      name: 'Synthetic broker',
    }),
    currencyReference: vi.fn().mockResolvedValue({ code: 'IRR' }),
  };
  const service = new ReservationServicePurchaseService(
    db as never,
    directory as never,
  );
  await service.record(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    {
      ...valid,
      amount: '300',
      passengerPrices: [{ customerId: guest, nightlyAmount: '100' }],
    },
    {
      userId: 'user',
      branchIds: ['branch-1'],
      permissions: ['reservations.read', 'reservations.hotel_purchase.write'],
    } as never,
    'isolated-form',
  );
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        amount: '300',
        passengerPrices: expect.arrayContaining([
          expect.objectContaining({ nights: 3, totalAmount: '300' }),
        ]),
      }),
    }),
  );
  expect(snapshot.hotelSelection.checkInDate).toBe('2026-10-01');
});

it('accepts a nonempty hotel guest subset but rejects duplicate and foreign guests', () => {
  const snapshot = {
    passengerIds: ['one', 'two', 'not-hotel'],
    passengerAssignments: [
      {
        customerId: 'one',
        displayNameSnapshot: 'One',
        serviceClientKeys: ['hotel'],
      },
      {
        customerId: 'two',
        displayNameSnapshot: 'Two',
        serviceClientKeys: ['hotel'],
      },
      { customerId: 'not-hotel', serviceClientKeys: ['flight'] },
    ],
    hotelSelection: {
      serviceClientKey: 'hotel',
      checkInDate: '2026-10-01',
      checkOutDate: '2026-10-08',
    },
  } as never;
  const price = { customerId: 'one', nightlyAmount: '12.3456' };
  expect(hotelPassengerPurchase(snapshot, 'hotel', [price])).toEqual({
    amount: '86.4192',
    passengerPrices: [
      {
        customerId: 'one',
        passengerName: 'One',
        nightlyAmount: '12.3456',
        nights: 7,
        totalAmount: '86.4192',
      },
    ],
  });
  expect(() => hotelPassengerPurchase(snapshot, 'hotel', [])).toThrow();
  expect(() =>
    hotelPassengerPurchase(snapshot, 'hotel', [price, price]),
  ).toThrow();
  expect(() =>
    hotelPassengerPurchase(snapshot, 'hotel', [
      { ...price, customerId: 'not-hotel' },
    ]),
  ).toThrow();
});

it('does not allow Reservations to record a Sales-owned floating hotel-only purchase', async () => {
  const transaction = vi.fn();
  const service = new ReservationServicePurchaseService(
    {
      client: {
        reservationIntake: {
          findUnique: vi.fn().mockResolvedValue({
            contractId: 'contract',
            branchId: 'branch',
            snapshot: {
              serviceSelections: [
                {
                  clientKey: 'hotel-1',
                  kind: 'HOTEL',
                  metadata: { purchaseSupplyType: 'FLOATING' },
                },
              ],
            },
          }),
        },
        $transaction: transaction,
      },
    } as never,
    {} as never,
  );
  await expect(
    service.record(
      '11111111-1111-4111-8111-111111111112',
      valid,
      {
        userId: 'reservation',
        branchIds: ['branch'],
        permissions: ['reservations.read', 'reservations.hotel_purchase.write'],
      } as never,
      'hotel-owner',
    ),
  ).rejects.toThrow('مجوز ثبت خرید خدمات وجود ندارد.');
  expect(transaction).not.toHaveBeenCalled();
});
