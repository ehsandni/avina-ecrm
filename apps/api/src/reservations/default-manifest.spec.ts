import { inspectManifestTemplate } from '../common/manifest/workbook-template';
import type { ExecutionContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request, { type Response as SupertestResponse } from 'supertest';
import { AuthGuard } from '../iam/auth.guard';
import type { SalesServiceInput } from '@nora/contracts';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import {
  buildDefaultManifest,
  defaultManifestAge,
  type DefaultManifestRow,
} from './default-manifest';
import {
  ReservationManifestBatchController,
  ReservationManifestService,
} from './reservation-manifest';

const actor = {
  userId: 'user',
  branchIds: ['branch'],
  permissions: [
    'reservations.read',
    'reservations.documents.manage',
    'customers.read',
    'customers.sensitive.read',
  ],
} as never;
const range = {
  fromDate: '2026-10-01',
  toDate: '2026-10-01',
  includePreviouslyExported: true,
};
const sheet = (bytes: Uint8Array) =>
  strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']!);

function fixture(
  international = false,
  selectedTemplate: string | null = null,
) {
  const snapshot = {
    contractId: 'contract',
    contractNumber: 'SC-SYNTHETIC',
    serviceSelections: [] as SalesServiceInput[],
    passengerIds: ['p1', 'hotel-only'],
    passengerAssignments: [
      { customerId: 'p1', ageCategory: 'ADT', serviceClientKeys: ['flight'] },
      {
        customerId: 'hotel-only',
        ageCategory: 'ADT',
        serviceClientKeys: ['hotel'],
      },
    ],
    ticketSelections: [
      {
        serviceClientKey: 'flight',
        direction: 'OUTBOUND',
        offerId: 'offer',
        originId: 'origin',
        destinationId: 'destination',
        departureAt: '2026-09-30T22:00:00Z',
        arrivalAt: '2026-10-01T01:00:00Z',
        carrierNameSnapshot: 'Synthetic Air',
        serviceNumberSnapshot: 'TEST-1',
        cabinClassCode: 'BUSINESS',
      },
    ],
  };
  const intake = {
    id: 'intake',
    contractId: 'contract',
    contractVersion: 1,
    branchId: 'branch',
    salesOwnerUserId: 'seller',
    snapshot,
  };
  const workflow = {
    detail: vi.fn().mockResolvedValue({
      ...intake,
      workflow: { roomOrder: ['hotel-only', 'p1'], ageOverrides: {} },
    }),
  };
  const customers = {
    detail: vi.fn().mockResolvedValue({
      data: {
        displayName: 'Synthetic Passenger',
        firstName: 'علی',
        lastName: 'نمونه',
        nationalId: '0012345678',
        birthDate: '1990-01-01',
        gender: 'M',
        nationalityCode: 'IRN',
        ...(international || selectedTemplate
          ? {
              passportFirstName: 'ALI',
              passportLastName: 'EXAMPLE',
              passportNumber: 'X000123',
              passportExpiryDate: '2030-01-01',
              passportIssuingCountryCode: 'IRN',
              birthCountryCode: 'IRN',
            }
          : {}),
      },
    }),
  };
  const directory = {
    cityReference: vi.fn(async (id: string) => ({
      name: id,
      countryId: international && id === 'destination' ? 'tr' : 'ir',
    })),
    manifestTemplateById: vi.fn().mockResolvedValue({
      id: 'chosen',
      name: 'Synthetic Air — Destination',
      versionNumber: 2,
      fileReferenceId: 'file',
    }),
  };
  const finance = {
    readCustomerContract: vi.fn().mockResolvedValue({ approved: true }),
  };
  const database = {
    client: {
      reservationIntake: { findMany: vi.fn().mockResolvedValue([intake]) },
      reservationManifestExport: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
      },
      reservationManifestExportItem: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    },
  };
  const documents = { readManifestTemplateReference: vi.fn() };
  const tickets = {
    manifestInventory: vi.fn().mockResolvedValue([
      {
        offerId: 'offer',
        totalCapacity: 50,
        allocatedCapacity: 12,
        reservedCapacity: 3,
        remainingCapacity: 35,
      },
    ]),
    manifestSelection: vi.fn().mockResolvedValue(selectedTemplate),
  };
  const iam = {
    reservationResponsibilityNames: vi
      .fn()
      .mockResolvedValue(new Map([['seller', 'Synthetic Seller']])),
  };
  const service = new ReservationManifestService(
    workflow as never,
    customers as never,
    directory as never,
    finance as never,
    database as never,
    documents as never,
    tickets as never,
    undefined,
    undefined,
    iam as never,
  );
  return {
    service,
    iam,
    snapshot,
    workflow,
    customers,
    directory,
    finance,
    database,
    documents,
    tickets,
  };
}

describe('default ticket manifest', () => {
  it.each([undefined, 'REPORT', 'DEFAULT_MANIFEST'] as const)(
    'serves a downloadable binary workbook through the real HTTP ticket route (%s)',
    async (builtinTemplate) => {
      const f = fixture();
      const module = await Test.createTestingModule({
        controllers: [ReservationManifestBatchController],
        providers: [
          { provide: ReservationManifestService, useValue: f.service },
        ],
      })
        .overrideGuard(AuthGuard)
        .useValue({
          canActivate(context: ExecutionContext) {
            context.switchToHttp().getRequest().actor = actor;
            return true;
          },
        })
        .compile();
      const app = module.createNestApplication();
      app.setGlobalPrefix('api/v1');
      await app.init();
      try {
        const response = await request(app.getHttpServer())
          .post('/api/v1/reservations/manifests/tickets/offer.xlsx')
          .set('Idempotency-Key', 'synthetic-http-download')
          .send({ ...range, ...(builtinTemplate ? { builtinTemplate } : {}) })
          .buffer(true)
          .parse(
            (
              stream: SupertestResponse,
              done: (error: Error | null, body?: Buffer) => void,
            ) => {
              const chunks: Buffer[] = [];
              stream.on('data', (chunk: Buffer) => chunks.push(chunk));
              stream.on('end', () => done(null, Buffer.concat(chunks)));
              stream.on('error', done);
            },
          )
          .expect(201);
        expect(response.headers['content-type']).toContain(
          builtinTemplate === 'DEFAULT_MANIFEST'
            ? 'application/vnd.ms-excel.sheet.macroEnabled.12'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        expect(response.headers['content-disposition']).toMatch(
          builtinTemplate === 'DEFAULT_MANIFEST'
            ? /^attachment; filename=".*\.xlsm"$/
            : /^attachment; filename=".*\.xlsx"$/,
        );
        expect(response.headers['x-nora-manifest-contracts']).toBe('1');
        expect(response.headers['x-nora-manifest-passengers']).toBe('1');
        expect(Buffer.isBuffer(response.body)).toBe(true);
        expect(sheet(response.body)).toContain(
          builtinTemplate === 'DEFAULT_MANIFEST' ? 'SURENAME' : 'SC-SYNTHETIC',
        );
      } finally {
        await app.close();
      }
    },
    30000,
  );
  it('exports domestic names and national ID without requiring passport details, and only assigned passengers', async () => {
    const f = fixture();
    const result = await f.service.exportTicket('offer', range, 'key', actor);
    const xml = sheet(result.bytes);
    expect(result.passengerCount).toBe(1);
    for (const value of [
      'نام قرارداد',
      'SC-SYNTHETIC',
      'نام خانوادگی',
      'علی',
      'نمونه',
      '2026-10-01',
      'TEST-1',
      'SYNTHETIC AIR',
      'ADULT',
      'IRN',
      '1990/01/01',
      'MR',
      'DESTINATION',
      '>B<',
      '0012345678',
    ]) {
      expect(xml).toContain(value);
    }
    expect(xml).not.toContain('شماره پاسپورت');
    expect(xml).toContain('A1:N2');
    expect(f.customers.detail).toHaveBeenCalledExactlyOnceWith(
      'p1',
      actor,
      undefined,
      'customer-verification',
    );
    expect(f.documents.readManifestTemplateReference).not.toHaveBeenCalled();
    expect(
      f.database.client.reservationManifestExport.create,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ passengerCount: 1, contractCount: 1 }),
      }),
    );
  });

  it('uses Blue Accent 1 Darker 25% headers and centers default cells in a left-to-right sheet', async () => {
    const result = await fixture().service.exportTicket(
      'offer',
      range,
      'key',
      actor,
    );
    const files = unzipSync(result.bytes);
    const styles = strFromU8(files['xl/styles.xml']!);
    expect(styles).toContain('fgColor rgb="FF2F5496"');
    expect(styles).toContain('color rgb="FFFFFFFF"');
    expect(styles).toContain('fontId="1" fillId="2"');
    expect(
      styles.match(
        /<alignment horizontal="center" vertical="center" wrapText="1"\/>/g,
      ),
    ).toHaveLength(2);
    const layout = sheet(result.bytes);
    expect(layout).toContain('rightToLeft="0"');
    expect(layout).toContain('<col min="3" max="3" width="36"');
    expect(layout).toContain('<col min="14" max="14" width="36"');
    expect(sheet(result.bytes)).toContain('s="1" t="inlineStr"');
  });

  it.each(['CHD', 'CHD_2_TO_6', 'CHD_6_TO_12', 'INF'])(
    'exports the assigned %s age and female title',
    async (age) => {
      const f = fixture();
      f.snapshot.passengerAssignments[0]!.ageCategory = age;
      const customer = (await f.customers.detail()).data;
      f.customers.detail.mockResolvedValue({
        data: { ...customer, birthDate: null, gender: 'F' },
      });
      const result = await f.service.exportTicket('offer', range, 'key', actor);
      expect(sheet(result.bytes)).toContain(
        age.startsWith('CHD') ? 'CHILD' : 'INFANT',
      );
      expect(sheet(result.bytes)).toContain('>MRS<');
    },
  );

  it('keeps the operational age override ahead of the contract age', async () => {
    const f = fixture();
    const intake = await f.workflow.detail();
    f.workflow.detail.mockResolvedValue({
      ...intake,
      workflow: { ...intake.workflow, ageOverrides: { p1: 'CHILD' } },
    });
    expect(
      sheet((await f.service.exportTicket('offer', range, 'key', actor)).bytes),
    ).toContain('CHILD');
  });
  it.each([
    ['2024-10-02', 'INFANT'],
    ['2024-10-01', 'CHILD'],
    ['2014-10-02', 'CHILD'],
    ['2014-10-01', 'ADULT'],
  ])(
    'uses flight-day age instead of a stale adult assignment for %s',
    async (birthDate, expected) => {
      const f = fixture();
      const customer = (await f.customers.detail()).data;
      f.customers.detail.mockResolvedValue({
        data: { ...customer, birthDate },
      });
      const xml = sheet(
        (await f.service.exportTicket('offer', range, 'key', actor)).bytes,
      );
      expect(xml).toContain('>' + expected + '<');
    },
  );

  it.each([
    ['2024-10-02', 'INFANT'],
    ['2024-10-01', 'CHILD'],
    ['2014-10-02', 'CHILD'],
    ['2014-10-01', 'ADULT'],
  ])('derives legacy age on the actual travel day for %s', (birth, label) => {
    expect(defaultManifestAge(undefined, birth, '2026-10-01')).toBe(label);
  });

  it.each(['BUS', 'TRAIN'] as const)(
    'lists and exports %s with the proper columns and only assigned passengers',
    async (kind) => {
      const f = fixture();
      f.snapshot.ticketSelections = [];
      f.snapshot.serviceSelections = [
        {
          clientKey: 'ground',
          kind,
          titleSnapshot: 'Synthetic Transport',
          metadata: {
            date: '2026-10-01',
            pickup: 'تهران',
            dropoff: 'شیراز',
            carrierName: 'Synthetic Operator',
            serviceNumber: 'GROUND-1',
            cabinClass: 'VIP',
          },
        },
      ];
      f.snapshot.passengerAssignments[0]!.serviceClientKeys = ['ground'];
      f.snapshot.passengerAssignments[0]!.ageCategory = 'CHD';
      const person = (await f.customers.detail()).data;
      f.customers.detail.mockResolvedValue({
        data: { ...person, birthDate: '2018-01-01' },
      });
      const cards = await f.service.listTickets(range, actor);
      expect(cards).toHaveLength(1);
      expect(cards[0]).toMatchObject({
        transportType: kind,
        originName: 'تهران',
        destinationName: 'شیراز',
        passengerCount: 1,
        template: { id: 'default' },
      });
      const result = await f.service.exportTicket(
        cards[0]!.offerId,
        { ...range, includePreviouslyExported: false },
        'key',
        actor,
      );
      const xml = sheet(result.bytes);
      for (const value of [
        'مقصد',
        'شیراز',
        'تاریخ حرکت',
        'GROUND-1',
        'SYNTHETIC OPERATOR',
        'CHILD',
        'MR',
        '0012345678',
      ])
        expect(xml).toContain(value);
      expect(xml).toContain(kind === 'BUS' ? 'شرکت اتوبوسرانی' : 'شرکت ریلی');
      expect(xml).toContain(kind === 'BUS' ? 'کلاس اتوبوس' : 'کلاس قطار');
      expect(xml).not.toContain('ایرلاین');
      expect(xml).not.toContain('کلاس پروازی');
      expect(f.tickets.manifestSelection).not.toHaveBeenCalled();
      expect(f.directory.cityReference).not.toHaveBeenCalled();
      expect(
        f.database.client.reservationManifestExportItem.findMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            export: {
              idempotencyKey: {
                startsWith: 'ticket:' + cards[0]!.offerId + ':',
              },
            },
          }),
        }),
      );
      expect(result.passengerCount).toBe(1);
    },
  );

  it('omits hotel-only passengers from flight manifest cards', async () => {
    const f = fixture();
    f.snapshot.passengerAssignments[0]!.serviceClientKeys = ['hotel'];
    const cards = await f.service.listTickets(range, actor);
    expect(cards.every((c) => c.passengerCount === 0)).toBe(true);
  });

  it('exports ground contracts without finance approval', async () => {
    const f = fixture();
    f.snapshot.passengerAssignments[0]!.serviceClientKeys = ['ground'];
    f.snapshot.ticketSelections = [];
    f.snapshot.serviceSelections = [
      {
        clientKey: 'ground',
        kind: 'BUS',
        titleSnapshot: 'Bus',
        metadata: { date: '2026-10-01', pickup: 'A', dropoff: 'B' },
      },
    ];
    f.finance.readCustomerContract.mockResolvedValue({ approved: false });
    const [card] = await f.service.listTickets(range, actor);
    const result = await f.service.exportTicket(
      card!.offerId,
      range,
      'key',
      actor,
    );
    expect(result.contractCount).toBe(1);
    expect(f.finance.readCustomerContract).not.toHaveBeenCalled();
  });

  it('adds passport columns for international routes', async () => {
    const result = await fixture(true).service.exportTicket(
      'offer',
      range,
      'key',
      actor,
    );
    const xml = sheet(result.bytes);
    expect(xml).toContain('A1:P2');
    for (const value of [
      'شماره پاسپورت',
      'تاریخ انقضای پاسپورت',
      'X000123',
      '2030/01/01',
      'ALI',
      'EXAMPLE',
    ])
      expect(xml).toContain(value);
  });

  it('exports incomplete passengers as empty cells and lists their Excel row and missing columns', async () => {
    const f = fixture(true);
    f.customers.detail.mockResolvedValue({
      data: { firstName: 'علی' },
    } as never);
    const result = await f.service.exportTicket('offer', range, 'key', actor);
    const files = unzipSync(result.bytes);
    const warnings = strFromU8(files['xl/worksheets/nora-empty-cells.xml']!);
    expect(warnings).toContain('شماره پاسپورت');
    expect(warnings).toContain('>2<');
    expect(sheet(result.bytes)).not.toContain('undefined');
    expect(
      f.database.client.reservationManifestExport.create,
    ).toHaveBeenCalledOnce();
  });
  it('lists inventory and exports pending contracts without consulting Finance', async () => {
    const f = fixture();
    f.finance.readCustomerContract.mockResolvedValue({ approved: false });
    const [card] = await f.service.listTickets(range, actor);
    expect(card).toMatchObject({
      contractCount: 1,
      passengerCount: 1,
      totalCapacity: 50,
      allocatedCapacity: 12,
      reservedCapacity: 3,
      remainingCapacity: 35,
      template: { id: 'default' },
      unavailableReason: null,
    });
    const result = await f.service.exportTicket(
      'offer',
      range,
      'pending',
      actor,
    );
    expect(result).toMatchObject({
      contractCount: 1,
      passengerCount: 1,
      skippedFinanceCount: 0,
    });
    expect(f.finance.readCustomerContract).not.toHaveBeenCalled();
    expect(f.customers.detail).toHaveBeenCalled();
  });

  it('includes every reservation intake regardless of finance status', async () => {
    const f = fixture();
    const first = await f.workflow.detail();
    const pending = {
      ...first,
      id: 'pending-intake',
      contractId: 'pending-contract',
      snapshot: { ...first.snapshot, contractNumber: 'PENDING-CONTRACT' },
    };
    f.database.client.reservationIntake.findMany.mockResolvedValue([
      first,
      pending,
    ] as never);
    f.workflow.detail.mockImplementation(async (id?: string) =>
      id === 'pending-intake' ? pending : first,
    );
    const [card] = await f.service.listTickets(range, actor);
    expect(card).toMatchObject({ contractCount: 2, passengerCount: 2 });
    const result = await f.service.exportTicket('offer', range, 'mixed', actor);
    expect(result).toMatchObject({
      contractCount: 2,
      passengerCount: 2,
      skippedFinanceCount: 0,
    });
    expect(sheet(result.bytes)).toContain('PENDING-CONTRACT');
    expect(f.finance.readCustomerContract).not.toHaveBeenCalled();
  });

  it('uses the explicitly chosen clean workbook through Documents', async () => {
    const f = fixture(false, 'chosen');
    const template = await readFile(
      join(__dirname, 'templates', 'iran-airtour-antalya-pax-list.xlsx'),
    );
    f.documents.readManifestTemplateReference.mockResolvedValue({
      stream: Readable.from([template]),
    });
    const result = await f.service.exportTicket('offer', range, 'key', actor);
    expect(f.tickets.manifestSelection).toHaveBeenCalledWith('offer', [
      'branch',
    ]);
    expect(f.directory.manifestTemplateById).toHaveBeenCalledWith(
      'chosen',
      '2026-10-01',
    );
    expect(f.documents.readManifestTemplateReference).toHaveBeenCalledWith(
      'file',
      actor,
    );
    expect(sheet(result.bytes)).toContain('X000123');
    expect(result.passengerCount).toBe(1);
  });

  it('marks only an invalid selected template unavailable and never silently exports the default', async () => {
    const f = fixture(false, 'chosen');
    f.directory.manifestTemplateById.mockRejectedValue(
      new Error('قالب انتخاب‌شده منقضی شده است.'),
    );
    const cards = await f.service.listTickets(range, actor);
    expect(cards[0]).toMatchObject({
      template: null,
      unavailableReason: 'قالب انتخاب‌شده منقضی شده است.',
    });
    await expect(
      f.service.exportTicket('offer', range, 'key', actor),
    ).rejects.toThrow('منقضی');
    expect(f.customers.detail).not.toHaveBeenCalled();
    expect(f.documents.readManifestTemplateReference).not.toHaveBeenCalled();
  });

  it('includes assigned flight passengers missing from a partial hotel room order', async () => {
    const f = fixture();
    const intake = await f.workflow.detail();
    f.workflow.detail.mockResolvedValue({
      ...intake,
      workflow: { roomOrder: ['hotel-only'], ageOverrides: {} },
    });
    const result = await f.service.exportTicket('offer', range, 'key', actor);
    expect(result.passengerCount).toBe(1);
    expect(sheet(result.bytes)).toContain('0012345678');
  });

  it('skips previously exported contracts for a new-only request', async () => {
    const f = fixture();
    f.database.client.reservationManifestExportItem.findMany.mockResolvedValue([
      { intakeId: 'intake' },
    ] as never);
    await expect(
      f.service.exportTicket(
        'offer',
        { ...range, includePreviouslyExported: false },
        'key',
        actor,
      ),
    ).rejects.toThrow('قرارداد جدید');
    expect(f.customers.detail).not.toHaveBeenCalled();
  });

  it('preserves zero-prefixed identifiers and escapes formula-like text in a large workbook', () => {
    const row: DefaultManifestRow = {
      contractName: '=HYPERLINK("x")',
      destination: 'Synthetic Destination',
      firstName: '<&>',
      lastName: 'EXAMPLE',
      flightDate: '2026-10-01',
      ticket: 'TEST',
      airline: 'Synthetic',
      ageCategory: 'CHILD',
      nationality: 'IRN',
      birthDate: '2018-02-03',
      gender: '',
      cabinClass: 'ECONOMY',
      nationalId: '0012345678',
      passportNumber: '',
      passportExpiryDate: '2030-04-05',
    };
    const xml = sheet(
      buildDefaultManifest(
        Array.from({ length: 100 }, () => row),
        false,
      ),
    );
    expect(xml).toContain('A1:N101');
    expect(xml).toContain('0012345678');
    expect(xml).toContain('SYNTHETIC DESTINATION');
    expect(xml).toContain('SYNTHETIC');
    expect(xml).toContain('>Y<');
    expect(xml).toContain('2018/02/03');
    const international = sheet(buildDefaultManifest([row], true));
    expect(international).toContain('2030/04/05');
    expect(international).not.toContain('2030-04-05');
    expect(xml).toContain('IRN');
    expect(xml).toContain('&lt;&amp;&gt;');
    expect(xml).toContain('=HYPERLINK(&quot;X&quot;)');
    expect(xml).not.toContain('<f>');
    expect(() => buildDefaultManifest([], false)).toThrow('مسافری');
  });
});

it('keeps return new-only history independent from outbound exports', async () => {
  const f = fixture();
  const outbound = f.snapshot.ticketSelections[0]!;
  f.snapshot.ticketSelections.push({
    ...outbound,
    serviceClientKey: 'return-flight',
    direction: 'RETURN',
    offerId: 'return-offer',
    originId: 'destination',
    destinationId: 'origin',
  });
  f.snapshot.passengerAssignments[0]!.serviceClientKeys.push('return-flight');
  await f.service.exportTicket(
    'offer',
    { ...range, includePreviouslyExported: false },
    'out-key',
    actor,
  );
  await f.service.exportTicket(
    'return-offer',
    { ...range, includePreviouslyExported: false },
    'return-key',
    actor,
  );
  expect(
    f.database.client.reservationManifestExportItem.findMany,
  ).toHaveBeenLastCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        export: { idempotencyKey: { startsWith: 'ticket:return-offer:' } },
      }),
    }),
  );
  expect(
    f.database.client.reservationManifestExport.create,
  ).toHaveBeenCalledTimes(2);
});

it('loads route choices before search without reading passengers or Finance', async () => {
  const f = fixture();
  await expect(f.service.listRoutes(actor)).resolves.toEqual([
    {
      originName: 'origin',
      destinationName: 'destination',
      originId: 'origin',
      destinationId: 'destination',
      originCityName: 'origin',
      destinationCityName: 'destination',
      originCountryId: 'ir',
      destinationCountryId: 'ir',
      originCountryName: '',
      destinationCountryName: '',
    },
  ]);
  expect(f.customers.detail).not.toHaveBeenCalled();
  expect(f.finance.readCustomerContract).not.toHaveBeenCalled();
  expect(f.database.client.reservationIntake.findMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: { branchId: { in: ['branch'] } } }),
  );
  await expect(
    f.service.listRoutes({ ...(actor as object), permissions: [] } as never),
  ).rejects.toThrow('مجوز');
});

it('validates and renders an explicit published template without changing the ticket selection', async () => {
  const f = fixture();
  const id = '10000000-0000-4000-8000-000000000009';
  f.documents.readManifestTemplateReference.mockResolvedValue({
    stream: Readable.from([
      await readFile(
        join(__dirname, 'templates', 'iran-airtour-antalya-pax-list.xlsx'),
      ),
    ]),
  });
  await f.service.exportTicket(
    'offer',
    { ...range, manifestTemplateId: id },
    'override',
    actor,
  );
  expect(f.directory.manifestTemplateById).toHaveBeenCalledWith(
    id,
    '2026-10-01',
  );
  expect(f.documents.readManifestTemplateReference).toHaveBeenCalled();
  await expect(
    f.service.exportTicket(
      'offer',
      { ...range, manifestTemplateId: '../file' },
      'invalid',
      actor,
    ),
  ).rejects.toThrow();
  f.directory.manifestTemplateById.mockRejectedValue(new Error('inactive'));
  await expect(
    f.service.exportTicket(
      'offer',
      { ...range, manifestTemplateId: id },
      'inactive',
      actor,
    ),
  ).rejects.toThrow('inactive');
});

it('exports the requested PNL default as XLSM even when the offer has a custom template', async () => {
  const f = fixture(true, 'chosen');
  f.snapshot.passengerAssignments[0]!.ageCategory = 'CHD_6_12';
  const person = (await f.customers.detail()).data;
  f.customers.detail.mockResolvedValue({
    data: { ...person, birthDate: '2018-01-01' },
  });
  const output = await f.service.exportTicket(
    'offer',
    { ...range, builtinTemplate: 'DEFAULT_MANIFEST' },
    'pnl',
    actor,
  );
  expect(output.fileExtension).toBe('xlsm');
  expect(f.documents.readManifestTemplateReference).not.toHaveBeenCalled();
  expect(f.tickets.manifestSelection).not.toHaveBeenCalled();
  const layout = inspectManifestTemplate(output.bytes);
  expect(layout.parsed[1]?.cells[3]?.value).toBe('CHILD');
  expect(layout.parsed[1]?.cells[0]?.value).toBe('ALI');
});
it('appends the contract owner seller to Report, bypasses custom selection and separates idempotency by builtin format', async () => {
  const f = fixture(true, 'chosen');
  const result = await f.service.exportTicket(
    'offer',
    { ...range, builtinTemplate: 'REPORT' },
    'same',
    actor,
  );
  expect(result.fileExtension).toBe('xlsx');
  expect(sheet(result.bytes)).toContain('SYNTHETIC SELLER');
  expect(sheet(result.bytes)).toContain('فروشنده');
  expect(f.iam.reservationResponsibilityNames).toHaveBeenCalledWith(
    ['seller'],
    'branch',
    actor,
  );
  await f.service.exportTicket(
    'offer',
    { ...range, builtinTemplate: 'DEFAULT_MANIFEST' },
    'same',
    actor,
  );
  const keys =
    f.database.client.reservationManifestExport.findUnique.mock.calls.map(
      (args) => args[0]?.where.actorUserId_idempotencyKey.idempotencyKey,
    );
  expect(keys[0]).not.toBe(keys[1]);
  await expect(
    f.service.exportTicket(
      'offer',
      { ...range, builtinTemplate: 'WRONG' } as never,
      'bad',
      actor,
    ),
  ).rejects.toThrow();
  await expect(
    f.service.exportTicket(
      'offer',
      {
        ...range,
        builtinTemplate: 'REPORT',
        manifestTemplateId: '00000000-0000-0000-0000-000000000001',
      },
      'bad',
      actor,
    ),
  ).rejects.toThrow();
});
