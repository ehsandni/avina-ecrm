import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { expect, it, vi } from 'vitest';
import {
  matchingPublishedRooms,
  type AuthenticatedActor,
  type TourDepartureV1,
} from '@nora/contracts';
import { CharterExcelPricingService } from './charter-excel-pricing.service';

vi.mock('../database/database.service', () => ({ DatabaseService: class {} }));
vi.mock('../master-data/master-travel-directory', () => ({
  MasterTravelDirectory: class {},
}));
vi.mock('./package-pricing.service', () => ({
  PackagePricingService: class {},
}));

const actor = {
  userId: 'publisher',
  branchIds: ['branch'],
  permissions: ['package_pricing.period.manage'],
} as unknown as AuthenticatedActor;
const tour = {
  id: 'departure',
  version: 2,
  startsOn: '2026-12-24',
  endsOn: '2026-12-29',
  remainingCapacity: 4,
  returnOfferId: 'return',
  outbound: { supplyType: 'COMPANY', version: 3 },
  returning: { supplyType: 'COMPANY', version: 2 },
  package: { version: 1, destinationId: 'city' },
} as unknown as TourDepartureV1;

function workbook(date = tour.startsOn) {
  const files = unzipSync(
    readFileSync('../web/public/templates/floating-tour-price.xlsx'),
  );
  const name = 'xl/worksheets/sheet1.xml';
  const cells = [
    date,
    'Hotel One',
    '',
    'STD',
    'BB',
    '€100',
    '€175',
    '€60',
    '',
    '',
    '50000000 IRR',
  ];
  const row = `<row r="2">${cells.map((value, i) => `<c r="${String.fromCharCode(65 + i)}2" t="inlineStr"><is><t>${value}</t></is></c>`).join('')}</row>`;
  files[name] = strToU8(
    strFromU8(files[name]!).replace('</sheetData>', row + '</sheetData>'),
  );
  return Buffer.from(zipSync(files));
}

function fixture(
  departure = tour,
  purchaseBatches: { rows: unknown[] }[] = [],
  roomTypes = [{ id: 'room', name: 'Standard', code: 'STD' }],
) {
  let stored: Record<string, unknown> | null = null;
  const prices = {
    findFirst: vi.fn(async () => stored),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      stored = { ...data, id: 'publication' };
      return stored;
    }),
  };
  const tx = { packagePricingCharterExcelVersion: prices, $queryRaw: vi.fn() };
  const db = {
    client: {
      ...tx,
      $transaction: (callback: (input: typeof tx) => unknown) => callback(tx),
    },
  };
  const pricing = {
    tourCostGrid: vi.fn(async () => ({
      tour: departure,
      nights: 5,
      purchaseBatches,
    })),
  };
  const directory = {
    floatingHotelReferences: vi.fn(async () => ({
      data: [
        {
          id: 'hotel',
          name: 'Hotel One',
          englishName: 'Hotel One',
          cityId: 'city',
        },
      ],
      meta: { total: 1, pageSize: 100 },
    })),
    assignImportedRoomTypes: vi.fn(async () => [{ id: 'created-room' }]),
    hotelRatePackChoices: vi.fn(async () => ({
      data: [
        {
          id: 'hotel',
          name: 'Hotel One',
          englishName: 'Hotel One',
          roomTypes: [...roomTypes],
        },
      ],
      meta: { total: 1, pageSize: 100 },
    })),
  };
  const service = new CharterExcelPricingService(
    db as never,
    pricing as never,
    directory as never,
  );
  return { service, prices, directory, tx };
}

it('publishes a real floating-format workbook into matching dated Sales room prices', async () => {
  const { service } = fixture();
  const bytes = workbook();
  const preview = await service.preview(tour.id, bytes, {}, actor);
  expect(preview.rows[0]?.sourceRows).toEqual([2]);
  expect(await service.catalog(tour)).toEqual([]);
  expect(
    (await service.commit(tour.id, bytes, {}, preview.digest, actor)).version,
  ).toBe(1);
  const rows = await service.catalog(tour);
  expect(
    matchingPublishedRooms(rows, {
      hotelId: 'hotel',
      roomTypeId: 'room',
      checkIn: tour.startsOn,
      checkOut: tour.endsOn,
      adults: 2,
      childAges: [8],
    })[0],
  ).toMatchObject({
    publicationId: 'publication',
    prices: [
      { currencyCode: 'EUR', amount: '260.00' },
      { currencyCode: 'IRR', amount: '150000000' },
    ],
  });
  expect(await service.catalog({ ...tour, version: 3 })).toEqual([]);
  await expect(
    service.commit(tour.id, bytes, {}, preview.digest, actor),
  ).rejects.toThrow('پیش‌نمایش');
});

it('ignores workbook departure dates while still rejecting existing hotel costs', async () => {
  const { service, prices } = fixture();
  await expect(
    service.preview(tour.id, workbook('2026-12-25'), {}, actor),
  ).resolves.toMatchObject({
    rows: [
      expect.objectContaining({ startsOn: tour.startsOn, endsOn: tour.endsOn }),
    ],
  });
  await expect(
    fixture(tour, [{ rows: [{}] }]).service.preview(
      tour.id,
      workbook(),
      {},
      actor,
    ),
  ).rejects.toThrow('نرخ خرید');
  expect(prices.create).not.toHaveBeenCalled();
});

it('rejects full flights, a non-charter return, and missing pricing permission', async () => {
  await expect(
    fixture({ ...tour, remainingCapacity: 0 }).service.preview(
      tour.id,
      workbook(),
      {},
      actor,
    ),
  ).rejects.toThrow('ظرفیت');
  await expect(
    fixture({
      ...tour,
      returning: { ...tour.returning!, supplyType: 'FLOATING' },
    }).service.preview(tour.id, workbook(), {}, actor),
  ).rejects.toThrow('چارتر');
  await expect(
    fixture().service.preview(
      tour.id,
      workbook(),
      {},
      { ...actor, permissions: [] },
    ),
  ).rejects.toThrow();
});

it('saves edited Excel amounts and updates the catalog without uploading the workbook again', async () => {
  const { service, prices } = fixture();
  const bytes = workbook();
  const preview = await service.preview(tour.id, bytes, {}, actor);
  const index = preview.rows[0]!.prices.double!.findIndex(
    (price) => price.currency === 'EUR',
  );
  const price = { row: 0, group: 'double', index };
  const saved = await service.commit(
    tour.id,
    bytes,
    {},
    preview.digest,
    actor,
    [{ ...price, amount: '110.25' }],
  );
  expect(saved.rows[0]?.prices.double?.[index]?.amount).toBe('110.25');
  await expect(service.edit(tour.id, 0, [], actor)).rejects.toThrow();
  await expect(
    service.edit(tour.id, 1, [{ ...price, amount: '-1' }], actor),
  ).rejects.toThrow('قیمت فروش معتبر نیست.');
  const result = await service.edit(
    tour.id,
    1,
    [{ ...price, amount: '120' }],
    actor,
  );
  expect(result.version).toBe(2);
  expect(result.rows[0]?.prices.double?.[index]?.amount).toBe('120');
  const catalog = await service.catalog(tour);
  expect(
    catalog.some((sale) =>
      sale.prices.some(
        (money) => money.currencyCode === 'EUR' && money.amount === '240.00',
      ),
    ),
  ).toBe(true);
  expect(prices.create).toHaveBeenCalledTimes(2);
});

it('converts an already published version using buy rates without mutating its original prices', async () => {
  const { service, prices } = fixture();
  const bytes = workbook();
  const preview = await service.preview(tour.id, bytes, {}, actor);
  const saved = await service.commit(tour.id, bytes, {}, preview.digest, actor);
  const original = JSON.stringify(saved.rows);
  await expect(
    service.edit(tour.id, saved.version, [], actor, {}),
  ).rejects.toThrow('نرخ خرید');
  expect(prices.create).toHaveBeenCalledTimes(1);
  const result = await service.edit(tour.id, saved.version, [], actor, {
    EUR: '600000',
    IRR: '1',
  });
  expect(result.version).toBe(2);
  expect(result.rows[0]?.prices.double).toEqual([
    { currency: 'IRR', amount: '110000000' },
  ]);
  expect(JSON.stringify(saved.rows)).toBe(original);

  await expect(
    service.edit(tour.id, saved.version, [], actor, { EUR: '600000' }),
  ).rejects.toThrow();
});

it('keeps canonical room identity when the hotel already has duplicate display-name assignments', async () => {
  const { service, directory } = fixture(
    tour,
    [],
    [
      { id: 'legacy', name: 'STD', code: 'OLD_CODE' },
      { id: 'canonical', name: 'STD', code: 'STD' },
    ],
  );
  const bytes = workbook();
  const preview = await service.preview(tour.id, bytes, {}, actor);
  await service.commit(tour.id, bytes, {}, preview.digest, actor);
  expect(directory.assignImportedRoomTypes).not.toHaveBeenCalled();
  expect(
    matchingPublishedRooms(await service.catalog(tour), {
      hotelId: 'hotel',
      roomTypeId: 'canonical',
      checkIn: tour.startsOn,
      checkOut: tour.endsOn,
      adults: 2,
      childAges: [],
    }),
  ).toHaveLength(1);
});

it('previews an unassigned room without writing and publishes using the assigned room ID', async () => {
  const { service, directory, tx } = fixture(tour, [], []);
  const bytes = workbook();
  const preview = await service.preview(tour.id, bytes, {}, actor);
  expect(directory.assignImportedRoomTypes).not.toHaveBeenCalled();
  await expect(
    service.commit(tour.id, bytes, {}, '0'.repeat(64), actor),
  ).rejects.toThrow('پیش‌نمایش');
  expect(directory.assignImportedRoomTypes).not.toHaveBeenCalled();
  await service.commit(tour.id, bytes, {}, preview.digest, actor);
  expect(directory.assignImportedRoomTypes).toHaveBeenCalledExactlyOnceWith(
    tx,
    [
      expect.objectContaining({
        hotelId: 'hotel',
        name: 'STD',
        context: expect.stringContaining('ردیف'),
      }),
    ],
    actor.userId,
  );
  expect(
    matchingPublishedRooms(await service.catalog(tour), {
      hotelId: 'hotel',
      roomTypeId: 'created-room',
      checkIn: tour.startsOn,
      checkOut: tour.endsOn,
      adults: 2,
      childAges: [],
    }),
  ).toHaveLength(1);
});

it.each(['', 'not-a-date', '2035-09-01'])(
  'ignores a legacy departure date %s and accepts an omitted date column',
  async (date) => {
    const { service } = fixture();
    const preview = await service.preview(tour.id, workbook(date), {}, actor);
    expect(preview.rows[0]!.startsOn).toBe(tour.startsOn);
    const files = unzipSync(workbook(date));
    const key = 'xl/worksheets/sheet1.xml';
    files[key] = strToU8(
      strFromU8(files[key]!).replace(/<c r="A[0-9]+"[\s\S]*?<\/c>/g, ''),
    );
    expect(
      (await service.preview(tour.id, Buffer.from(zipSync(files)), {}, actor))
        .rows[0]!.startsOn,
    ).toBe(tour.startsOn);
  },
);
it('rejects nights that do not match tickets before writing', async () => {
  const f = fixture();
  await expect(
    f.service.preview(tour.id, workbook(), {}, actor, {
      nights: 4,
      combined: false,
    }),
  ).rejects.toThrow('بلیت');
  await expect(
    f.service.preview(tour.id, workbook(), {}, actor, {
      nights: 5,
      combined: true,
      destinationNights: [2, 2],
    }),
  ).rejects.toThrow('بلیت');
  expect(f.prices.create).not.toHaveBeenCalled();
});
it('provides a left-to-right charter template without a departure date column', async () => {
  const f = fixture();
  const files = unzipSync(await f.service.template(tour.id, actor, '3'));
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
  expect(sheet).toContain('rightToLeft="0"');
  expect(sheet).not.toContain('departure_date');
  expect(sheet).toContain('A2');
  expect(sheet).toContain('A4');
});

it('stores combined city stays from Excel with each configured night count and ticket-owned dates', async () => {
  const f = fixture();
  const hotels = [
    {
      id: 'hotel',
      name: 'Hotel One',
      englishName: 'Hotel One',
      cityId: 'city',
    },
    {
      id: 'hotel-two',
      name: 'Hotel Two',
      englishName: 'Hotel Two',
      cityId: 'city-two',
    },
  ];
  f.directory.floatingHotelReferences.mockResolvedValue({
    data: hotels,
    meta: { total: 2, pageSize: 100 },
  });
  f.directory.hotelRatePackChoices.mockResolvedValue({
    data: hotels.map((hotel) => ({
      ...hotel,
      roomTypes: [{ id: 'room', name: 'Standard', code: 'STD' }],
    })),
    meta: { total: 2, pageSize: 100 },
  });
  const files = unzipSync(workbook('invalid ignored date'));
  const key = 'xl/worksheets/sheet1.xml';
  const xml = strFromU8(files[key]!);
  const source = xml.match(/<row r="2">[\s\S]*?<\/row>/)![0];
  const second = source
    .replaceAll('2"', '3"')
    .replace('Hotel One', 'Hotel Two');
  files[key] = strToU8(xml.replace('</sheetData>', second + '</sheetData>'));
  const bytes = Buffer.from(zipSync(files));
  const options = {
    mode: 'DATED',
    nights: 5,
    combined: true,
    destinationNights: [2, 3],
  };
  const generated = unzipSync(await f.service.template(tour.id, actor, '2'));
  let generatedSheet = strFromU8(generated[key]!);
  for (const [ref, value] of Object.entries({
    A2: 'Hotel One&#10;Hotel Two',
    C2: 'STD',
    D2: 'BB',
    E2: '100 EUR',
  })) {
    generatedSheet = generatedSheet.replace(
      new RegExp('(<c r="' + ref + '"[^>]*><is><t>).*?(</t></is></c>)'),
      '$1' + value + '$2',
    );
  }
  generated[key] = strToU8(generatedSheet);
  const generatedPreview = await f.service.preview(
    tour.id,
    Buffer.from(zipSync(generated)),
    {},
    actor,
    options,
  );
  expect(generatedPreview.rows).toHaveLength(1);
  expect(generatedPreview.rows[0]!.sourceRows).toEqual([2]);
  expect(generatedPreview.rows[0]!.prices.double).toEqual([
    { currency: 'EUR', amount: '100' },
  ]);
  expect(generatedPreview.rows[0]!.stays.map((stay) => stay.nights)).toEqual([
    2, 3,
  ]);
  const preview = await f.service.preview(tour.id, bytes, {}, actor, options);
  expect(
    preview.rows[0]!.stays.map((stay) => [stay.cityId, stay.nights]),
  ).toEqual([
    ['city', 2],
    ['city-two', 3],
  ]);
  await expect(
    f.service.commit(tour.id, bytes, {}, preview.digest, actor, undefined, {
      ...options,
      destinationNights: [3, 2],
    }),
  ).rejects.toThrow('پیش‌نمایش');
  await f.service.commit(
    tour.id,
    bytes,
    {},
    preview.digest,
    actor,
    undefined,
    options,
  );
  const sales = await f.service.catalog(tour);
  expect(
    sales[0]!.stays?.map((stay) => [stay.cityId, stay.checkIn, stay.checkOut]),
  ).toEqual([
    ['city', '2026-12-24', '2026-12-26'],
    ['city-two', '2026-12-26', '2026-12-29'],
  ]);
  expect(tour.package.details?.isCombined).toBeUndefined();
});

it('extends legacy catalogs from saved prices without rewriting their quotes', async () => {
  const { service, prices } = fixture();
  const bytes = workbook();
  const preview = await service.preview(tour.id, bytes, {}, actor);
  await service.commit(tour.id, bytes, {}, preview.digest, actor);
  const publication = (await prices.findFirst()) as unknown as {
    rows: {
      rows: { prices: Record<string, unknown> }[];
      sales: { roomCode: string; prices: unknown[] }[];
    };
  };
  // Simulate a historical publication created before mixed companions existed.
  const old = publication.rows.sales.filter(
    (sale) => !sale.roomCode.includes('نوزاد'),
  );
  publication.rows.sales = old;
  publication.rows.rows[0]!.prices.infant = [
    { currency: 'IRR', amount: '12345' },
  ];
  const before = JSON.stringify(publication.rows);
  const catalog = await service.catalog(tour);
  expect(catalog.slice(0, old.length)).toEqual(
    old.map((sale) => ({ ...sale, publicationId: 'publication' })),
  );
  expect(
    catalog.some((sale) => sale.roomTypeName?.includes('کودک با تخت + نوزاد')),
  ).toBe(true);
  expect(JSON.stringify(publication.rows)).toBe(before);
  expect(prices.create).toHaveBeenCalledTimes(1);
});
