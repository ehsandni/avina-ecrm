import { expect, it, vi } from 'vitest';
import {
  buildHotelOnlyPackageCompositions,
  packageRoomIdentity,
  packageRoomCode,
  packageRoomToRial,
  publishedSaleTotals,
  tourPriceFields,
  type AuthenticatedActor,
  type FloatingTourSaleRow,
  type PackageTourHotelPurchaseRowV1,
  type TourDepartureV1,
} from '@nora/contracts';
import { PackageTourPricingService } from './package-tour-pricing.service';
import { charterExcelSales } from './charter-excel-pricing';
import { charterPassengerRates } from './charter-passenger-rates';
import { floatingPrices } from './floating-tour-import';

vi.mock('../database/database.service', () => ({ DatabaseService: class {} }));
vi.mock('./package-pricing.service', () => ({
  PackagePricingService: class {},
}));

const actor = {
  permissions: ['sales.contracts.create'],
  branchIds: ['branch'],
} as AuthenticatedActor;
const startsOn = '2030-01-05',
  endsOn = '2030-01-06';
const tour = {
  id: 'tour',
  branchId: 'branch',
  version: 1,
  startsOn,
  endsOn,
  outbound: { cabinClassCode: 'ECONOMY' },
} as TourDepartureV1;

function fixture(
  currency: 'EUR' | 'USD' | 'TRY' | 'IRR',
  bed: boolean,
  child: string | undefined,
  business = false,
  infantFlight = '0',
  supplement?: string,
  personNights = 0,
) {
  const checkOut = personNights ? '2030-01-10' : endsOn;
  const rate = (
    adults: number,
    amount: string,
    composition: string,
    min?: number,
    maxExclusive?: number,
  ) => ({
    adults,
    amount: personNights && adults === 2 && min === undefined ? '100' : amount,
    ...(personNights ? { amountBasis: 'PERSON_NIGHT' as const } : {}),
    composition,
    childAges: min === undefined ? [] : [{ min, maxExclusive: maxExclusive! }],
    currencyCode: currency,
    board: 'BB',
    startsOn,
    endsOnExclusive: checkOut,
  });
  const row: PackageTourHotelPurchaseRowV1 = {
    id: 'rate',
    version: 1,
    batchId: 'batch',
    hotelId: 'hotel',
    hotelName: 'Hotel',
    brokerId: 'broker',
    brokerName: 'Broker',
    basePerNight: '0',
    currencyCode: currency,
    factors: {},
    roomRates: [
      {
        roomTypeId: 'room',
        roomTypeName: 'Standard',
        factor: '1',
        maxAdults: 3,
        maxChildren: 1,
        occupancyRates: [
          rate(1, '400', 'SGL'),
          rate(2, '600', 'DBL'),
          rate(3, '800', 'TPL'),
          rate(
            supplement === undefined ? 2 : 0,
            supplement ?? '700',
            bed ? 'CHD W BED' : 'CHD NO BED',
            2,
            12,
          ),
          rate(2, '620', '2AD+INF', 0, 2),
        ],
      },
    ],
  };
  const calculation = {
    adjustment: {
      direction: 'increase' as const,
      mode: 'percent' as const,
      value: '0',
    },
    adultFlight: { amount: '500000000', currencyCode: 'IRR' },
    childFlight: { amount: child || '500000000', currencyCode: 'IRR' },
    businessUplift: {
      amount: business ? '10000000' : '0',
      currencyCode: 'IRR',
    },
    businessCabin: business,
    commissionPercent: '20',
  };
  const roomPrices = buildHotelOnlyPackageCompositions({
    row,
    checkIn: startsOn,
    checkOut,
    currencyCode: currency,
    calculation,
  });
  const fields = tourPriceFields({
    adultFlightSale: '500000000',
    adultFlightSaleCurrencyCode: 'IRR',
    businessUplift: calculation.businessUplift.amount,
    businessUpliftCurrencyCode: 'IRR',
    commissionPercent: '20',
  })
    .filter((f) => child !== undefined || f.kind !== 'childFlight')
    .map((f) =>
      f.kind === 'childFlight'
        ? { ...f, amount: child! }
        : f.kind === 'infantFlight'
          ? { ...f, amount: infantFlight }
          : f,
    );
  const publication = {
    id: 'manual',
    currencyCode: currency,
    priceFields: fields,
    roomPrices,
  };
  const currentTour: TourDepartureV1 = {
    ...tour,
    endsOn: checkOut,
    outbound: {
      ...tour.outbound,
      cabinClassCode: business ? 'BUSINESS' : 'ECONOMY',
    },
  };
  const service = new PackageTourPricingService(
    {
      client: {
        packagePricingTourDraft: {
          findMany: vi
            .fn()
            .mockResolvedValue([
              { batchId: 'batch', publications: [publication] },
            ]),
        },
      },
    } as never,
    {
      tourCostGrid: vi.fn().mockResolvedValue({
        tour: currentTour,
        purchaseBatches: [
          {
            id: 'batch',
            branchId: 'branch',
            currencyCode: currency,
            rows: [row],
          },
        ],
      }),
    } as never,
  );
  const cell = (value: string) => ({ value, format: '', numeric: false });
  const prices = floatingPrices({
    dbl: cell(`300 ${currency}`),
    sgl: cell(`400 ${currency}`),
    extra: cell(`200 ${currency}`),
    [bed ? 'chd w bed' : 'child no bed']: cell(
      `${supplement ?? '100'} ${currency}`,
    ),
    infant: cell(`20 ${currency} + ${infantFlight} IRR`),
    'flight per person': cell(`${business ? '510000000' : '500000000'} IRR`),
    'flight child w bed': cell(child ? child + ' IRR' : ''),
    commission: cell('999 IRR'),
  });
  const excelRows: FloatingTourSaleRow[] = [
    {
      sourceRows: [2],
      startsOn,
      endsOn: checkOut,
      nights: personNights || 1,
      ...prices,
      stays: [
        {
          hotelId: 'hotel',
          hotelName: 'Hotel',
          cityId: 'city',
          location: 'City',
          room: 'Standard',
          service: 'BB',
          nights: personNights || 1,
        },
      ],
    },
  ];
  const excel = charterExcelSales(excelRows, currentTour, [
    {
      id: 'hotel',
      name: 'Hotel',
      englishName: 'Hotel',
      cityId: 'city',
      roomTypes: [{ id: 'room', name: 'Standard', code: 'STD' }],
    },
  ]).map((sale) => ({ ...sale, publicationId: 'excel' }));
  return { service, publication, row, excel };
}

const totals = (money: readonly { currencyCode: string; amount: string }[]) =>
  publishedSaleTotals([{ prices: money }]);
it.each([
  ['EUR', true, '450000000'],
  ['EUR', true, ''],
  ['EUR', true, undefined],
  ['EUR', true, '0'],
  ['EUR', false, '450000000'],
  ['IRR', false, '450000000'],
  ['IRR', true, '450000000'],
  ['USD', true, '450000000'],
  ['TRY', false, '450000000'],
] as const)(
  'manual and Excel agree for every passenger and room (%s, bed=%s, child=%s)',
  async (currency, bed, child) => {
    const f = fixture(currency, bed, child);
    const actual = await f.service.saleCatalog('tour', actor, 'branch', true);
    const fromExcel = charterPassengerRates(f.excel);
    expect(actual.passengerRates).toHaveLength(5);
    expect(actual.passengerRates!.map((p) => p.kind).sort()).toEqual(
      fromExcel.map((p) => p.kind).sort(),
    );
    for (const p of actual.passengerRates!) {
      expect(totals(p.total), p.kind).toEqual(
        totals(fromExcel.find((e) => e.kind === p.kind)!.total),
      );
      expect(p.hotel).toEqual([]);
      expect(p.flight).toEqual([]);
    }
    expect(actual.passengerRates).toEqual(fromExcel);
    for (const sale of actual.data) {
      const identity = packageRoomIdentity(sale.roomCode)!;
      const other = f.excel.find((s) => {
        const e = packageRoomIdentity(s.roomCode)!;
        return (
          identity.adults === e.adults &&
          JSON.stringify(identity.childAges) === JSON.stringify(e.childAges)
        );
      })!;
      expect(totals(sale.prices)).toEqual(totals(other.prices));
    }
    expect(
      actual.passengerRates!.find((p) => p.kind === 'double')!.total,
    ).toEqual(
      expect.arrayContaining([
        {
          currencyCode: 'IRR',
          amount: currency === 'IRR' ? '500000300' : '500000000',
        },
      ]),
    );
  },
);

it('applies business uplift only once per adult and never adds commission to the sale', async () => {
  const f = fixture('EUR', true, '450000000', true);
  const a = await f.service.saleCatalog('tour', actor, 'branch', true);
  const rates = charterPassengerRates(f.excel);
  for (const p of a.passengerRates!)
    expect(totals(p.total)).toEqual(
      totals(rates.find((r) => r.kind === p.kind)!.total),
    );
  f.publication.priceFields = f.publication.priceFields.map((p) =>
    p.kind === 'commission' ? { ...p, mode: 'fixed', amount: '999999999' } : p,
  );
  expect(await f.service.saleCatalog('tour', actor, 'branch', true)).toEqual(a);
});

it('matches the explicit mixed infant amount in Excel without an adult or child airfare', async () => {
  const f = fixture('EUR', true, '450000000', false, '50000000');
  const actual = await f.service.saleCatalog('tour', actor, 'branch', true);
  const infant = actual.passengerRates!.find((p) => p.kind === 'infant');
  expect(infant).toEqual(
    charterPassengerRates(f.excel).find((p) => p.kind === 'infant'),
  );
  expect(totals(infant!.total)).toEqual([
    { currencyCode: 'EUR', amount: '20.00' },
    { currencyCode: 'IRR', amount: '50000000' },
  ]);
});

it('does not invent missing passenger groups just because airfare is present', async () => {
  const f = fixture('EUR', true, '450000000');
  f.publication.roomPrices = f.publication.roomPrices.filter((p) => {
    const identity = packageRoomIdentity(p.roomCode)!;
    return identity.adults === 2 && !identity.childAges.length;
  });
  const result = await f.service.saleCatalog('tour', actor, 'branch', true);
  expect(result.data).toHaveLength(1);
  expect(result.passengerRates!.map((p) => p.kind)).toEqual(['double']);
});

it('retains the original no-bed fare policy after conversion and later source label changes', async () => {
  const f = fixture('EUR', false, '450000000');
  const child = f.publication.roomPrices.find(
    (p) => p.currencyAmounts[0]?.childFare === 'WITHOUT_BED',
  )!;
  expect(child).toBeDefined();
  const converted = packageRoomToRial(child, { EUR: '100' });
  expect(converted.currencyAmounts[0]?.childFare).toBe('WITHOUT_BED');
  f.publication.roomPrices = f.publication.roomPrices.map((p) =>
    packageRoomToRial(p, { EUR: '100' }),
  );
  f.row.roomRates[0]!.occupancyRates!.forEach((r) => {
    r.composition = 'changed';
  });
  const result = await f.service.saleCatalog('tour', actor, 'branch', true);
  expect(
    result.passengerRates!.find((r) => r.kind === 'childWithoutBed')!.total,
  ).toEqual([{ currencyCode: 'IRR', amount: '450010000' }]);
});

it('prices wide hotel age bands at flight boundaries without rewriting the saved band', async () => {
  const f = fixture('EUR', true, '450000000', false, '50000000');
  f.publication.roomPrices = f.publication.roomPrices.filter((p) => {
    const identity = packageRoomIdentity(p.roomCode)!;
    return !identity.childAges.length || identity.childAges[0]!.min === 2;
  });
  const child = f.publication.roomPrices.find(
    (p) => packageRoomIdentity(p.roomCode)!.childAges.length,
  )!;
  child.roomCode = packageRoomCode({
    ...packageRoomIdentity(child.roomCode)!,
    childAges: [{ min: 0, maxExclusive: 15 }],
  });
  const frozen = child.roomCode;
  const result = await f.service.saleCatalog('tour', actor, 'branch', true);
  const quote = (age: number) =>
    result.data.find(
      (p) => packageRoomIdentity(p.roomCode)!.childAges[0]?.min === age,
    )!;
  expect(totals(quote(0).prices)).toEqual([
    { currencyCode: 'EUR', amount: '700.00' },
    { currencyCode: 'IRR', amount: '1050000000' },
  ]);
  expect(totals(quote(2).prices)).toEqual([
    { currencyCode: 'EUR', amount: '700.00' },
    { currencyCode: 'IRR', amount: '1450000000' },
  ]);
  expect(totals(quote(12).prices)).toEqual([
    { currencyCode: 'EUR', amount: '700.00' },
    { currencyCode: 'IRR', amount: '1500000000' },
  ]);
  expect(child.roomCode).toBe(frozen);
});

it.each([
  [true, '0'],
  [true, '100'],
  [false, '0'],
  [false, '100'],
] as const)(
  'uses the single child supplement (%s, %s) once in passenger and room prices',
  async (bed, amount) => {
    const f = fixture('EUR', bed, '450000000', false, '0', amount);
    const saved = f.publication.roomPrices.find(
      (p) => packageRoomIdentity(p.roomCode)?.adults === 0,
    );
    expect(saved?.hotelPurchase).toBe(Number(amount).toFixed(2));
    const result = await f.service.saleCatalog('tour', actor, 'branch', true);
    const child = result.passengerRates!.find(
      (p) => p.kind === (bed ? 'childWithBed' : 'childWithoutBed'),
    )!;
    expect(totals(child.total)).toEqual(
      totals(
        charterPassengerRates(f.excel).find((p) => p.kind === child.kind)!
          .total,
      ),
    );
    const room = result.data.find(
      (p) => packageRoomIdentity(p.roomCode)?.childAges[0]?.min === 2,
    )!;
    expect(packageRoomIdentity(room.roomCode)?.adults).toBe(2);
    expect(totals(room.prices)).toEqual(
      totals(
        f.excel.find(
          (p) => packageRoomIdentity(p.roomCode)?.childAges[0]?.min === 2,
        )!.prices,
      ),
    );
    expect(
      result.data.every((p) => packageRoomIdentity(p.roomCode)!.adults > 0),
    ).toBe(true);
  },
);

it('publishes the full 2160 EUR double as 1080 EUR and one airfare per adult', async () => {
  const f = fixture('EUR', true, '450000000', false, '0', '0');
  const dbl = f.publication.roomPrices.find((p) => {
    const room = packageRoomIdentity(p.roomCode)!;
    return room.adults === 2 && !room.childAges.length;
  })!;
  dbl.currencyAmounts[0]!.sale = '2160.00';
  const catalog = await f.service.saleCatalog('tour', actor, 'branch', true);
  expect(
    totals(catalog.passengerRates!.find((p) => p.kind === 'double')!.total),
  ).toEqual([
    { currencyCode: 'EUR', amount: '1080.00' },
    { currencyCode: 'IRR', amount: '500000000' },
  ]);
  expect(
    totals(catalog.data.find((p) => p.roomCode === dbl.roomCode)!.prices),
  ).toEqual([
    { currencyCode: 'EUR', amount: '2160.00' },
    { currencyCode: 'IRR', amount: '1000000000' },
  ]);
});

it('publishes the full five-night per-person double fare without halving it again', async () => {
  const f = fixture('EUR', true, '450000000', false, '0', undefined, 5);
  const actual = await f.service.saleCatalog('tour', actor, 'branch', true);
  const double = actual.passengerRates!.find((p) => p.kind === 'double')!;
  expect(double.total).toEqual(
    expect.arrayContaining([
      { currencyCode: 'EUR', amount: '500' },
      { currencyCode: 'IRR', amount: '500000000' },
    ]),
  );
  const room = actual.data.find((r) => {
    const identity = packageRoomIdentity(r.roomCode)!;
    return identity.adults === 2 && !identity.childAges.length;
  })!;
  expect(room.prices).toEqual(
    expect.arrayContaining([
      { currencyCode: 'EUR', amount: '1000.00' },
      { currencyCode: 'IRR', amount: '1000000000' },
    ]),
  );
});

it('publishes the two configured companion fields as bookable per-passenger rates without a hotel tariff', async () => {
  const f = fixture('EUR', true, '450000000', false, '59900000');
  f.publication.roomPrices = f.publication.roomPrices.filter(
    (p) => packageRoomIdentity(p.roomCode)!.childAges[0]?.min !== 0,
  );
  expect(
    (await f.service.saleCatalog('tour', actor, 'branch', true)).passengerRates,
  ).not.toContainEqual(expect.objectContaining({ kind: 'childWithoutBed' }));

  f.publication.priceFields = f.publication.priceFields.map((field) =>
    field.kind === 'childNoBed' ? { ...field, amount: '509000000' } : field,
  );
  const { data, passengerRates } = await f.service.saleCatalog(
    'tour',
    actor,
    'branch',
    true,
  );
  expect(passengerRates?.map((rate) => rate.kind)).toEqual(
    expect.arrayContaining([
      'double',
      'single',
      'childWithBed',
      'childWithoutBed',
      'infant',
    ]),
  );
  for (const [kind, label, min, maxExclusive, amount] of [
    ['childWithoutBed', 'کودک بدون تخت', 2, 6, '509000000'],
    ['infant', 'نوزاد', 0, 2, '59900000'],
  ] as const) {
    expect(passengerRates?.find((rate) => rate.kind === kind)).toMatchObject({
      childAgeMin: min,
      childAgeMaxExclusive: maxExclusive,
      total: [{ currencyCode: 'IRR', amount }],
    });
    const quote = data.find((room) =>
      packageRoomIdentity(room.roomCode)?.board.endsWith(' · ' + label),
    );
    expect(packageRoomIdentity(quote!.roomCode)).toMatchObject({
      adults: 2,
      childAges: [{ min, maxExclusive }],
    });
    expect(quote?.prices).toEqual([
      { currencyCode: 'EUR', amount: '600.00' },
      { currencyCode: 'IRR', amount: String(1000000000 + Number(amount)) },
    ]);
  }
  const mixed = data.filter(
    (sale) =>
      packageRoomIdentity(sale.roomCode)?.childAges[0]?.maxExclusive === 2 &&
      packageRoomIdentity(sale.roomCode)?.childAges.length === 2,
  );
  expect(mixed).toHaveLength(2);
  for (const sale of mixed) {
    const identity = packageRoomIdentity(sale.roomCode)!;
    expect(identity.adults).toBe(2);
    expect(identity.childAges).toEqual([
      { min: 0, maxExclusive: 2 },
      { min: 2, maxExclusive: identity.board.includes('بدون تخت') ? 6 : 12 },
    ]);
    const child = data.find(
      (row) =>
        row.roomCode ===
        packageRoomCode({ ...identity, childAges: [identity.childAges[1]!] }),
    )!;
    expect(sale.prices).toEqual(
      publishedSaleTotals([
        child,
        { prices: [{ currencyCode: 'IRR', amount: '59900000' }] },
      ]),
    );
  }
  const mixedBeds = data.filter(
    (sale) =>
      packageRoomIdentity(sale.roomCode)?.board ===
      'BB · کودک با تخت + کودک بدون تخت',
  );
  expect(mixedBeds).toHaveLength(1);
  expect(packageRoomIdentity(mixedBeds[0]!.roomCode)).toMatchObject({
    adults: 2,
    childAges: [
      { min: 2, maxExclusive: 6 },
      { min: 2, maxExclusive: 12 },
    ],
  });
  expect(mixedBeds[0]!.prices).toEqual([
    { currencyCode: 'EUR', amount: '700.00' },
    { currencyCode: 'IRR', amount: '1959000000' },
  ]);
  expect((await f.service.saleCatalog('tour', actor)).data).toEqual(data);
});

it('keeps the existing hotel no-bed and infant rates when package supplements are also configured', async () => {
  const f = fixture('EUR', false, '450000000', false, '59900000');
  const before = await f.service.saleCatalog('tour', actor, 'branch', true);
  f.publication.priceFields = f.publication.priceFields.map((field) =>
    field.kind === 'childNoBed' ? { ...field, amount: '509000000' } : field,
  );
  expect(await f.service.saleCatalog('tour', actor, 'branch', true)).toEqual(
    before,
  );
});
