import { beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { AuthenticatedActor, FloatingTourSaleSet } from '@nora/contracts';
import { FloatingTourPricingService } from './floating-tour-pricing.service';
import { readFloatingWorkbook } from './floating-tour-import';
vi.mock('../database/database.service', () => ({ DatabaseService: class {} }));
vi.mock('../master-data/master-travel-directory', () => ({
  MasterTravelDirectory: class {},
}));
vi.mock('./package-tour-pricing.service', () => ({
  PackageTourPricingService: class {},
}));
const actor = {
  userId: 'user',
  branchIds: ['branch'],
  permissions: ['package_pricing.read', 'package_pricing.period.manage'],
} as unknown as AuthenticatedActor;
const definition = {
  name: 'Floating',
  originId: 'origin',
  destinationId: 'city',
  details: { version: 1, isFloating: true },
  hotelIds: [],
  transferOutbound: false,
  transferReturn: false,
  visa: false,
};
// Match the browser payload: dated imports send an empty monthly selection.
const options = {
  nights: 7,
  mode: 'DATED',
  calendar: 'PERSIAN',
  months: [],
  combined: false,
};
const files = unzipSync(
  readFileSync('../web/public/templates/floating-tour-price.xlsx'),
);
function workbook(date = '2026-08-01', hotel = 'Hotel One', price = '€300') {
  const data = [
    date,
    hotel,
    '',
    'UALL',
    'Standard',
    price,
    '',
    '',
    '',
    '',
    '50000000',
    '',
    '',
  ];
  const row =
    '<row r="2">' +
    data
      .map(
        (v, i) =>
          `<c r="${String.fromCharCode(65 + i)}2" t="inlineStr"><is><t>${v}</t></is></c>`,
      )
      .join('') +
    '</row>';
  return zipSync({
    ...files,
    'xl/worksheets/sheet1.xml': strToU8(
      strFromU8(files['xl/worksheets/sheet1.xml']!).replace(
        '</sheetData>',
        row + '</sheetData>',
      ),
    ),
  });
}
function fixture() {
  let state: { version: number; payload: FloatingTourSaleSet } | null = null;
  const imports: unknown[] = [];
  const client = {
    tourPackage: {
      findFirst: vi.fn(
        async ({ where }: { where: { branchId?: { in: string[] } } }) =>
          where.branchId?.in.includes('branch')
            ? { id: 'tour', branchId: 'branch', version: 1, definition }
            : null,
      ),
      findMany: vi.fn(async () => [
        { id: 'tour', branchId: 'branch', version: 1, definition },
      ]),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    floatingTourSaleCatalog: {
      findUnique: vi.fn(async () => state),
      create: vi.fn(
        async ({
          data,
        }: {
          data: { version: number; payload: FloatingTourSaleSet };
        }) => {
          state = { version: data.version, payload: data.payload };
          return state;
        },
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { version: number };
          data: { version: number; payload: FloatingTourSaleSet };
        }) => {
          if (state?.version !== where.version) return { count: 0 };
          state = { version: data.version, payload: data.payload };
          return { count: 1 };
        },
      ),
    },
    floatingTourSaleImport: {
      create: vi.fn(async ({ data }: { data: unknown }) => {
        imports.push(data);
        return data;
      }),
    },
  };
  const db = {
    client,
    $transaction: async <T>(fn: (tx: typeof client) => Promise<T>) => {
      const before = structuredClone(state);
      try {
        return await fn(client);
      } catch (e) {
        state = before;
        throw e;
      }
    },
  };
  Object.assign(client, { $transaction: db.$transaction });
  const directory = {
    floatingHotelReferences: vi.fn(async () => ({
      data: [
        {
          id: 'h1',
          name: 'Hotel One',
          englishName: 'Hotel One',
          cityId: 'excel-city-1',
        },
        {
          id: 'h2',
          name: 'Hotel Two',
          englishName: 'Hotel Two',
          cityId: 'excel-city-2',
        },
      ],
      meta: { total: 2 },
    })),
    hotelRatePackChoices: vi.fn(async () => ({
      data: [
        { id: 'h1', name: 'Hotel One', englishName: 'Hotel One' },
        { id: 'h2', name: 'Hotel Two', englishName: 'Hotel Two' },
      ],
      meta: { total: 2 },
    })),
  };
  const pricing = {
    buyRates: vi.fn(async () => ({ IRR: '1', EUR: '600000' })),
  };
  const service = new FloatingTourPricingService(
    db as never,
    directory as never,
    pricing as never,
  );
  return {
    service,
    client,
    directory,
    pricing,
    imports,
    getState: () => state,
  };
}
beforeEach(() => vi.clearAllMocks());
it('manages imported periods with permissions, optimistic versioning, audit and publication state', async () => {
  const f = fixture();
  const bytes = workbook();
  const preview = await f.service.preview('tour', bytes, options, actor);
  await f.service.commit(
    'tour',
    bytes,
    options,
    preview.expectedVersion,
    preview.digest,
    actor,
  );
  const command = {
    expectedVersion: 1,
    periodKey: 'dated:2026-08-01:7',
    action: 'STOP',
  };
  await expect(
    f.service.changePeriod('tour', command, {
      ...actor,
      permissions: ['package_pricing.read'],
    }),
  ).rejects.toThrow();
  await expect(
    f.service.changePeriod('tour', command, { ...actor, branchIds: ['other'] }),
  ).rejects.toThrow();
  const stopped = await f.service.changePeriod('tour', command, actor);
  expect(stopped.version).toBe(2);
  expect(stopped.dated[0]?.salesStopped).toBe(true);
  expect(f.imports).toHaveLength(2);
  expect(f.imports[1]).toMatchObject({
    actorUserId: actor.userId,
    payload: { operation: command, previous: { version: 1 } },
  });
  await expect(f.service.changePeriod('tour', command, actor)).rejects.toThrow(
    'نسخه قیمت تغییر کرده است.',
  );
  await expect(
    f.service.websiteProduct('tour', actor.branchIds, command.periodKey),
  ).rejects.toThrow();
  const reimport = await f.service.preview('tour', bytes, options, actor);
  const replaced = await f.service.commit(
    'tour',
    bytes,
    options,
    reimport.expectedVersion,
    reimport.digest,
    actor,
  );
  expect(replaced.dated[0]?.salesStopped).toBe(true);
  const resumed = await f.service.changePeriod(
    'tour',
    { ...command, expectedVersion: replaced.version, action: 'RESUME' },
    actor,
  );
  expect(resumed.dated[0]?.salesStopped).toBe(false);
  expect(
    (await f.service.websiteProduct('tour', actor.branchIds, command.periodKey))
      .dated,
  ).toHaveLength(1);
});
it('requires hotel resolution before issuing a commit digest for the same workbook', async () => {
  const f = fixture();
  const id = '12345678-1234-4234-8234-123456789abc';
  f.directory.hotelRatePackChoices.mockResolvedValue({
    data: [{ id, name: 'Hotel One', englishName: 'Hotel One' }],
    meta: { total: 1 },
  });
  const bytes = workbook('2026-08-01', 'Hotel Onne');
  const unresolved = await f.service.preview('tour', bytes, options, actor);
  expect(unresolved.hotelMatches?.[0]?.candidates).toEqual([
    { id, name: 'Hotel One' },
  ]);
  expect(unresolved.digest).toBe('');
  const selected = { ...options, hotelSelections: { '2:2': id } };
  const preview = await f.service.preview('tour', bytes, selected, actor);
  expect(preview.rows[0]?.stays[0]?.hotelId).toBe(id);
  await expect(
    f.service.commit(
      'tour',
      bytes,
      options,
      preview.expectedVersion,
      preview.digest,
      actor,
    ),
  ).rejects.toThrow();
  await f.service.commit(
    'tour',
    bytes,
    selected,
    preview.expectedVersion,
    preview.digest,
    actor,
  );
  expect(f.getState()?.payload.dated[0]?.stays[0]?.hotelId).toBe(id);
});
it('downloads a bounded combined template when combined mode is enabled in the form', async () => {
  const f = fixture();
  const template = readFloatingWorkbook(
    await f.service.template('tour', actor, '3'),
  );
  expect(template[1]?.[5]?.mergedRows).toEqual({ first: 2, last: 4 });
  await expect(f.service.template('tour', actor, '11')).rejects.toThrow();
  await expect(
    f.service.template('tour', { ...actor, permissions: [] }, '3'),
  ).rejects.toThrow();
});
it('previews and commits cities resolved from Excel independently of the saved route', async () => {
  const f = fixture();
  const combined = {
    ...definition,
    details: { ...definition.details, isCombined: true },
  };
  f.client.tourPackage.findFirst.mockResolvedValue({
    id: 'tour',
    branchId: 'branch',
    version: 1,
    definition: combined,
  } as never);
  const archive = unzipSync(workbook());
  const sheet = strFromU8(archive['xl/worksheets/sheet1.xml']!);
  const second = sheet
    .match(/<row r="2">.*?<\/row>/)![0]
    .replace(/r="([A-Z]*)2"/g, 'r="$13"')
    .replace('Hotel One', 'Hotel Two');
  const bytes = zipSync({
    ...archive,
    'xl/worksheets/sheet1.xml': strToU8(
      sheet.replace('</sheetData>', second + '</sheetData>'),
    ),
  });
  const input = { ...options, combined: true, destinationNights: [3, 4] };
  const p = await f.service.preview('tour', bytes, input, actor);
  expect(p.rows[0]!.stays.map((s) => [s.cityId, s.nights])).toEqual([
    ['excel-city-1', 3],
    ['excel-city-2', 4],
  ]);
  expect(f.directory.hotelRatePackChoices).not.toHaveBeenCalled();
  await f.service.commit(
    'tour',
    bytes,
    input,
    p.expectedVersion,
    p.digest,
    actor,
  );
  expect(f.getState()!.payload.dated[0]!.stays).toEqual(p.rows[0]!.stays);
  await expect(
    f.service.preview(
      'tour',
      bytes,
      { ...input, destinationNights: [2, 4] },
      actor,
    ),
  ).rejects.toThrow();
  await expect(
    f.service.preview(
      'tour',
      bytes,
      { ...input, destinationNights: [0, 7] },
      actor,
    ),
  ).rejects.toThrow();
});
it('lists floating definitions for site managers and projects only the selected sale period', async () => {
  const f = fixture();
  for (const date of ['2026-08-01', '2026-08-08']) {
    const bytes = workbook(date);
    const p = await f.service.preview('tour', bytes, options, actor);
    await f.service.commit(
      'tour',
      bytes,
      options,
      p.expectedVersion,
      p.digest,
      actor,
    );
  }
  f.client.tourPackage.findMany.mockResolvedValueOnce([
    {
      id: 'tour',
      branchId: 'branch',
      version: 1,
      definition,
      floatingSaleCatalog: { payload: f.getState()!.payload },
    },
  ] as never);
  const candidates = await f.service.websiteCandidates({
    ...actor,
    permissions: ['ticket_catalog.manage'],
  });
  expect(candidates.data[0]).toMatchObject({
    id: 'tour',
    canPublish: true,
    destinationIds: ['city'],
    periods: [{ key: 'dated:2026-08-01:7' }, { key: 'dated:2026-08-08:7' }],
  });
  expect(f.client.tourPackage.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        branchId: { in: ['branch'] },
        archivedAt: null,
        definition: { path: ['details', 'isFloating'], equals: true },
      },
    }),
  );
  const product = await f.service.websiteProduct(
    'tour',
    ['branch'],
    'dated:2026-08-01:7',
  );
  expect(product.dated).toHaveLength(1);
  expect(product.dated[0]).not.toHaveProperty('commission');
  expect(product.dated[0]).not.toHaveProperty('sourceRows');
  await expect(
    f.service.websiteProduct('tour', ['other'], 'dated:2026-08-01:7'),
  ).rejects.toThrow();
  await expect(
    f.service.websiteProduct('tour', ['branch'], 'dated:2026-08-15:7'),
  ).rejects.toThrow();
  await expect(f.service.websiteCandidates(actor)).rejects.toThrow();
});
it('downloads a blank template using native read and branch scope without writing prices', async () => {
  const f = fixture();
  const bytes = await f.service.template('tour', {
    ...actor,
    permissions: ['package_pricing.read'],
  });
  expect(unzipSync(bytes)['xl/workbook.xml']).toBeDefined();
  expect(f.client.floatingTourSaleCatalog.create).not.toHaveBeenCalled();
  await expect(
    f.service.template('tour', { ...actor, permissions: [] }),
  ).rejects.toThrow();
  await expect(
    f.service.template('tour', { ...actor, branchIds: ['other'] }),
  ).rejects.toThrow();
});
it('preview does not mutate data; commit stores sales-only data and an immutable import audit', async () => {
  const f = fixture(),
    bytes = workbook();
  const p = await f.service.preview('tour', bytes, options, actor);
  expect(f.getState()).toBeNull();
  expect(f.client.floatingTourSaleCatalog.create).not.toHaveBeenCalled();
  const result = await f.service.commit(
    'tour',
    bytes,
    options,
    p.expectedVersion,
    p.digest,
    actor,
  );
  expect(result.version).toBe(1);
  expect(result.dated[0]?.prices.double?.[0]?.amount).toBe('300');
  expect(f.imports).toHaveLength(1);
});
it('dates the floating flights from Excel and exposes the saved schedule to the site', async () => {
  const f = fixture();
  const bytes = workbook('2026-08-01');
  const airport = (suffix: string, code: string) => ({
    id: '10000000-0000-4000-8000-00000000000' + suffix,
    cityId: '20000000-0000-4000-8000-00000000000' + suffix,
    countryId: '30000000-0000-4000-8000-00000000000' + suffix,
    code,
    name: code,
  });
  const origin = airport('1', 'IKA');
  const destination = airport('2', 'AYT');
  const outbound = {
    carrierName: 'Airline',
    serviceNumber: '123',
    cabinClassCode: 'ECONOMY',
    departureClock: '23:30',
    arrivalClock: '02:00',
    originAirport: origin,
    destinationAirport: destination,
  };
  const input = {
    ...options,
    flightPattern: {
      outbound,
      inbound: {
        ...outbound,
        originAirport: destination,
        destinationAirport: origin,
      },
    },
  };
  const preview = await f.service.preview('tour', bytes, input, actor);
  const schedule = preview.rows[0]?.flightSchedule;
  expect(schedule).toMatchObject({
    startsOn: '2026-08-01',
    endsOn: '2026-08-08',
    outbound: { arrivalAt: '2026-08-01T22:30:00.000Z' },
    inbound: { departureAt: '2026-08-08T20:00:00.000Z' },
  });
  await f.service.commit(
    'tour',
    bytes,
    input,
    preview.expectedVersion,
    preview.digest,
    actor,
  );
  const product = await f.service.websiteProduct(
    'tour',
    ['branch'],
    'dated:2026-08-01:7',
  );
  expect(product.dated[0]?.flightSchedule).toEqual(schedule);
});
it('reimport replaces only touched date and nights while retaining all other periods', async () => {
  const f = fixture();
  for (const date of ['2026-08-01', '2026-08-10']) {
    const bytes = workbook(date);
    const p = await f.service.preview('tour', bytes, options, actor);
    await f.service.commit(
      'tour',
      bytes,
      options,
      p.expectedVersion,
      p.digest,
      actor,
    );
  }
  const bytes = workbook('2026-08-01', 'Hotel Two', '€250'),
    p = await f.service.preview('tour', bytes, options, actor);
  const result = await f.service.commit(
    'tour',
    bytes,
    options,
    p.expectedVersion,
    p.digest,
    actor,
  );
  expect(result.dated).toHaveLength(2);
  expect(
    result.dated.find((r) => r.startsOn === '2026-08-01')?.stays[0]?.hotelId,
  ).toBe('h2');
  expect(
    result.dated.find((r) => r.startsOn === '2026-08-10')?.stays[0]?.hotelId,
  ).toBe('h1');
});
it('monthly import replaces only the monthly set without inventing a year', async () => {
  const f = fixture(),
    bytes = workbook();
  const p = await f.service.preview('tour', bytes, options, actor);
  await f.service.commit(
    'tour',
    bytes,
    options,
    p.expectedVersion,
    p.digest,
    actor,
  );
  for (const months of [[8, 9], [10]]) {
    const input = { ...options, mode: 'MONTHLY', calendar: 'PERSIAN', months };
    const next = await f.service.preview('tour', bytes, input, actor);
    await f.service.commit(
      'tour',
      bytes,
      input,
      next.expectedVersion,
      next.digest,
      actor,
    );
  }
  const current = await f.service.get('tour', actor);
  expect(current.dated).toHaveLength(1);
  expect(current.monthly?.months).toEqual([10]);
  expect(current.monthly?.rows[0]?.startsOn).toBeNull();
  expect(current.monthly).not.toHaveProperty('year');
  const product = await f.service.websiteProduct(
    'tour',
    ['branch'],
    'monthly:PERSIAN:10:7',
  );
  expect(product.dated).toEqual([]);
  expect(product.monthly?.months).toEqual([10]);
  await expect(
    f.service.websiteProduct('tour', ['branch'], 'monthly:PERSIAN:8-9:7'),
  ).rejects.toThrow();
});
it('rejects unauthorized branches, missing permissions and stale previews or changed FX', async () => {
  const f = fixture(),
    bytes = workbook();
  await expect(
    f.service.preview('tour', bytes, options, { ...actor, permissions: [] }),
  ).rejects.toThrow();
  await expect(
    f.service.get('tour', { ...actor, branchIds: ['other'] }),
  ).rejects.toThrow();
  const p = await f.service.preview('tour', bytes, options, actor);
  f.pricing.buyRates.mockResolvedValue({ IRR: '1', EUR: '700000' });
  await expect(
    f.service.commit(
      'tour',
      bytes,
      options,
      p.expectedVersion,
      p.digest,
      actor,
    ),
  ).rejects.toThrow();
  expect(f.getState()).toBeNull();
  f.pricing.buyRates.mockResolvedValue({ IRR: '1', EUR: '600000' });
  await f.service.commit(
    'tour',
    bytes,
    options,
    p.expectedVersion,
    p.digest,
    actor,
  );
  await expect(
    f.service.commit(
      'tour',
      bytes,
      options,
      p.expectedVersion,
      p.digest,
      actor,
    ),
  ).rejects.toThrow();
  expect(f.imports).toHaveLength(1);
});
it('rolls back the current catalog when audit storage fails', async () => {
  const f = fixture(),
    bytes = workbook(),
    p = await f.service.preview('tour', bytes, options, actor);
  f.client.floatingTourSaleImport.create.mockRejectedValueOnce(
    new Error('audit unavailable'),
  );
  await expect(
    f.service.commit(
      'tour',
      bytes,
      options,
      p.expectedVersion,
      p.digest,
      actor,
    ),
  ).rejects.toThrow();
  expect(f.getState()).toBeNull();
});

it('rejects final confirmation when the tour definition changes before the transaction lock', async () => {
  const f = fixture(),
    bytes = workbook(),
    p = await f.service.preview('tour', bytes, options, actor);
  f.client.tourPackage.updateMany.mockResolvedValueOnce({ count: 0 });
  await expect(
    f.service.commit(
      'tour',
      bytes,
      options,
      p.expectedVersion,
      p.digest,
      actor,
    ),
  ).rejects.toThrow();
  expect(f.getState()).toBeNull();
  expect(f.imports).toHaveLength(0);
});

it('sorts by full DBL equivalent rather than the Excel order or the foreign component alone', async () => {
  const f = fixture(),
    base = unzipSync(workbook('2026-08-01', 'Hotel Two', '€400'));
  const row =
    '<row r="3"><c r="A3" t="inlineStr"><is><t>2026-08-01</t></is></c><c r="B3" t="inlineStr"><is><t>Hotel One</t></is></c><c r="E3" t="inlineStr"><is><t>Standard</t></is></c><c r="F3" t="inlineStr"><is><t>€200</t></is></c><c r="K3" t="inlineStr"><is><t>50000000</t></is></c></row>';
  const bytes = zipSync({
    ...base,
    'xl/worksheets/sheet1.xml': strToU8(
      strFromU8(base['xl/worksheets/sheet1.xml']!).replace(
        '</sheetData>',
        row + '</sheetData>',
      ),
    ),
  });
  const preview = await f.service.preview('tour', bytes, options, actor);
  expect(preview.rows.map((r) => r.stays[0]?.hotelId)).toEqual(['h1', 'h2']);
  expect(preview.exchangeRates.EUR).toBe('600000');
});
