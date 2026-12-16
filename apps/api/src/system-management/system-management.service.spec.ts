import { ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { SystemManagementService } from './system-management.service';

const actor = {
  userId: '00000000-0000-4000-8000-000000000001',
  sessionId: '00000000-0000-4000-8000-000000000002',
  permissions: ['system.settings.manage'] as never[],
  branchIds: ['00000000-0000-4000-8000-000000000003'],
};

const setting = (scopeKey: string, value: string) => ({
  id: `setting-${scopeKey}`,
  namespace: 'ui',
  key: 'system.name',
  valueType: 'STRING',
  scope: scopeKey.split(':')[0],
  scopeId: scopeKey.includes(':') ? scopeKey.split(':')[1] : null,
  scopeKey,
  activeVersion: 1,
  status: 'ACTIVE',
  updatedAt: new Date('2026-09-17T00:00:00.000Z'),
  versions: [
    {
      value,
      reason: 'initial configuration',
      createdByUserId: actor.userId,
      createdAt: new Date('2026-09-17T00:00:00.000Z'),
    },
  ],
});

it('limits dedicated insurance management to insurance in an assigned branch', async () => {
  const transaction = vi
    .fn()
    .mockRejectedValue(new Error('transaction reached'));
  const service = new SystemManagementService(
    { client: { $transaction: transaction } } as never,
    {} as never,
  );
  const manager = {
    ...actor,
    permissions: [
      'reservations.insurance.manage',
      'ui.deny.system.module.operations',
    ],
  } as never;
  const input = {
    namespace: 'operations',
    key: 'insurance-issuance',
    scope: 'BRANCH' as const,
    scopeId: actor.branchIds[0]!,
    valueType: 'JSON' as const,
    status: 'ACTIVE' as const,
    value: { schemaVersion: 1, countries: [] },
    reason: 'insurance settings',
    expectedVersion: 1,
  };
  await expect(service.writeSetting(input, manager, {})).rejects.toThrow(
    'transaction reached',
  );
  transaction.mockClear();
  for (const patch of [
    { key: 'other-setting' },
    { scope: 'GLOBAL' as const, scopeId: null },
    { scopeId: '00000000-0000-4000-8000-000000000004' },
  ]) {
    await expect(
      service.writeSetting({ ...input, ...patch } as never, manager, {}),
    ).rejects.toBeInstanceOf(ForbiddenException);
  }
  expect(transaction).not.toHaveBeenCalled();
});

describe('SystemManagementService', () => {
  it('blocks a denied setting change but treats a canonical no-op as non-mutating', async () => {
    const current = {
      ...setting('GLOBAL', 'fa-IR'),
      namespace: 'general',
      key: 'locale',
    };
    const transaction = {
      $queryRaw: vi.fn(),
      systemSetting: {
        findUnique: vi.fn().mockResolvedValue(current),
        update: vi.fn(),
        create: vi.fn(),
      },
      systemSettingVersion: { create: vi.fn() },
    };
    const database = {
      client: { $transaction: vi.fn((run) => run(transaction)) },
    };
    const service = new SystemManagementService(database as never, {} as never);
    const restricted = {
      ...actor,
      permissions: [
        ...actor.permissions,
        'ui.deny.field.system-settings.general.locale',
      ],
    };
    const input = {
      namespace: 'general',
      key: 'locale',
      valueType: 'STRING' as const,
      value: 'fa-IR',
      scope: 'GLOBAL' as const,
      status: 'ACTIVE' as const,
      reason: 'verified no-op',
      expectedVersion: 1,
    };
    await expect(
      service.writeSetting(input, restricted as never, {}),
    ).resolves.toMatchObject({ value: 'fa-IR' });
    await expect(
      service.writeSetting(
        { ...input, value: 'en-US' },
        restricted as never,
        {},
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(transaction.systemSetting.update).not.toHaveBeenCalled();
    expect(transaction.systemSettingVersion.create).not.toHaveBeenCalled();
  });
  it('resolves USER before BRANCH, LEGAL_ENTITY, and GLOBAL', async () => {
    const rows = [
      setting('GLOBAL', 'global'),
      setting('BRANCH:00000000-0000-4000-8000-000000000003', 'branch'),
      setting('USER:00000000-0000-4000-8000-000000000004', 'user'),
    ];
    const database = {
      client: { systemSetting: { findMany: vi.fn().mockResolvedValue(rows) } },
    };
    const service = new SystemManagementService(database as never, {} as never);
    const result = await service.resolveSetting({
      namespace: 'ui',
      key: 'system.name',
      userId: '00000000-0000-4000-8000-000000000004',
      branchId: '00000000-0000-4000-8000-000000000003',
    });
    expect(result?.value).toBe('user');
  });

  it('rejects a stale optimistic version before writing', async () => {
    const transaction = {
      $queryRaw: vi.fn(),
      systemSetting: {
        findUnique: vi.fn().mockResolvedValue({
          ...setting('GLOBAL', 'old'),
          activeVersion: 2,
        }),
      },
    };
    const database = {
      client: {
        $transaction: vi.fn((run) => run(transaction)),
      },
    };
    const service = new SystemManagementService(database as never, {} as never);
    await expect(
      service.writeSetting(
        {
          namespace: 'ui',
          key: 'system.name',
          valueType: 'STRING',
          value: 'new',
          scope: 'GLOBAL',
          reason: 'approved update',
          expectedVersion: 1,
        },
        actor,
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('stores a contract template through the Documents owner boundary', async () => {
    const uploaded = {
      id: '00000000-0000-4000-8000-000000000006',
      originalFileName: 'contract.docx',
      scanStatus: 'PENDING',
      sizeBytes: 1200,
    };
    const uploadSystemContractTemplate = vi.fn().mockResolvedValue(uploaded);
    const service = new SystemManagementService(
      {} as never,
      {} as never,
      { uploadSystemContractTemplate } as never,
    );
    const file = { originalname: 'contract.docx' } as never;

    await expect(
      service.uploadContractTemplate('قالب قرارداد فروش', file, actor, {}),
    ).resolves.toEqual(uploaded);
    expect(uploadSystemContractTemplate).toHaveBeenCalledWith(
      { title: 'قالب قرارداد فروش' },
      file,
      actor,
      {},
    );
  });

  it('returns an already-issued number for a repeated idempotency key', async () => {
    const issued = {
      scheme: { code: 'SALES-CONTRACT' },
      issuedValue: 'SC-1405-000001',
      sequenceValue: 1n,
      periodKey: '1405',
    };
    const transaction = {
      systemIssuedNumber: { findUnique: vi.fn().mockResolvedValue(issued) },
    };
    const database = {
      client: { $transaction: vi.fn((run) => run(transaction)) },
    };
    const service = new SystemManagementService(database as never, {} as never);
    const result = await service.issueNumber(
      '00000000-0000-4000-8000-000000000005',
      { idempotencyKey: 'request-0001' },
      actor,
      {},
    );
    expect(result.value).toBe('SC-1405-000001');
    expect(result.sequence).toBe('1');
  });

  it.each(['FIN-CODING-001-2', 'SALES-CONTRACT-YY-COMPANY'])(
    'keeps owner scheme %s private',
    async (code) => {
      const transaction = {
        systemIssuedNumber: { findUnique: vi.fn().mockResolvedValue(null) },
        systemNumberingScheme: {
          findUnique: vi.fn().mockResolvedValue({ code, isActive: true }),
        },
      };
      const database = {
        client: { $transaction: vi.fn((run) => run(transaction)) },
      };
      const service = new SystemManagementService(
        database as never,
        {} as never,
      );
      const schemeId = '00000000-0000-4000-8000-000000000005';
      const input = { idempotencyKey: 'request-0001' };
      await expect(
        service.issueNumber(schemeId, input, actor, {}),
      ).rejects.toMatchObject({ status: 404 });
      transaction.systemIssuedNumber.findUnique.mockResolvedValue({
        scheme: { code },
      });
      await expect(
        service.issueNumber(schemeId, input, actor, {}),
      ).rejects.toMatchObject({ status: 403 });
    },
  );

  it('reports a published but unreachable Worker port as UNAVAILABLE', async () => {
    const database = {
      client: { $queryRaw: vi.fn().mockResolvedValue([{ healthy: 1 }]) },
    };
    const service = new SystemManagementService(database as never, {} as never);
    const result = await service.health();
    expect(
      result.find(({ component }) => component === 'POSTGRESQL')?.status,
    ).toBe('HEALTHY');
    expect(result.find(({ component }) => component === 'REDIS')?.status).toBe(
      'UNAVAILABLE',
    );
  });

  it('uses the published Worker and Documents owner probes when available', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      json: async () => ({
        components: [
          {
            component: 'REDIS',
            status: 'HEALTHY',
            checkedAt: '2026-09-19T00:00:00.000Z',
            latencyMs: 4,
            detail: 'Redis confirmed by Worker.',
          },
          {
            component: 'WORKER',
            status: 'HEALTHY',
            checkedAt: '2026-09-19T00:00:00.000Z',
            latencyMs: 0,
            detail: 'Worker is running.',
          },
          {
            component: 'QUEUE',
            status: 'HEALTHY',
            checkedAt: '2026-09-19T00:00:00.000Z',
            latencyMs: 3,
            detail: 'Queue confirmed by Worker.',
          },
        ],
      }),
      ok: true,
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const database = {
        client: { $queryRaw: vi.fn().mockResolvedValue([{ healthy: 1 }]) },
      };
      const storageHealth = vi.fn().mockResolvedValue(undefined);
      const service = new SystemManagementService(
        database as never,
        {} as never,
        { storageHealth } as never,
      );

      const result = await service.health();

      expect(
        result.find(({ component }) => component === 'STORAGE'),
      ).toMatchObject({ status: 'HEALTHY' });
      expect(
        result.find(({ component }) => component === 'REDIS'),
      ).toMatchObject({ status: 'HEALTHY', latencyMs: 4 });
      expect(
        result.find(({ component }) => component === 'QUEUE'),
      ).toMatchObject({ status: 'HEALTHY', latencyMs: 3 });
      expect(storageHealth).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('routes an export retry to Reporting and audits the control-plane action', async () => {
    const retryExport = vi.fn().mockResolvedValue({ id: 'new-export' });
    const create = vi.fn().mockResolvedValue({});
    const database = { client: { systemAuditEvent: { create } } };
    const service = new SystemManagementService(
      database as never,
      {} as never,
      undefined,
      { retryExport } as never,
    );

    await expect(
      service.retryReportingExport(
        '00000000-0000-4000-8000-000000000005',
        { reason: 'رفع خطای موقت خروجی' },
        actor,
        { requestId: 'request-1' },
      ),
    ).resolves.toEqual({ id: 'new-export' });

    expect(retryExport).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000005',
      actor,
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'REPORTING_EXPORT_RETRY_REQUESTED',
          entityType: 'REPORTING_EXPORT',
          reason: 'رفع خطای موقت خروجی',
        }),
      }),
    );
  });
});

it('limits historical insurance rates to the requested branch and timestamp', async () => {
  const cutoff = new Date('2026-03-10');
  const findFirst = vi.fn().mockResolvedValue(null);
  const service: SystemManagementService = Object.assign(
    Object.create(SystemManagementService.prototype),
    { database: { client: { systemSettingVersion: { findFirst } } } },
  );
  const branch = actor.branchIds[0]!;
  expect(
    await service.branchSettingValueAt(
      'operations',
      'insurance-issuance',
      branch,
      cutoff,
    ),
  ).toBeUndefined();
  expect(findFirst).toHaveBeenCalledWith({
    where: {
      setting: {
        namespace: 'operations',
        key: 'insurance-issuance',
        scope: 'BRANCH',
        scopeId: branch,
        scopeKey: 'BRANCH:' + branch,
        status: 'ACTIVE',
      },
      createdAt: { lte: cutoff },
    },
    orderBy: { version: 'desc' },
    select: { value: true },
  });
});
