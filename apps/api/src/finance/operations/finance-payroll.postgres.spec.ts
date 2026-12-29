import type {
  EmployeeAdvancePaymentRequestV1,
  EmployeeAdvancePaymentResultV1,
} from '@nora/contracts';
import { HrWorkbenchRequestUnits } from '../../hr/hr-workbench-request-units';
import { FinanceEmployeeAdvancePublicService } from './employee-advance.public';
import { EmployeeAdvanceDelivery } from './employee-advance-delivery';
import { FinanceFiscalStorage } from '../fiscal-context/finance-fiscal-storage';
import { FinanceInboxService } from '../finance-inbox.service';
import { readFinanceHistory } from '../finance-history';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createDatabaseClient, type DatabaseClient } from '@nora/database';
import type { AuthenticatedActor } from '@nora/contracts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FinancePayrollService } from './finance-payroll.service';
import { HrPayrollFinancePublicService } from '../../hr/hr-payroll-finance-public.service';
import { HrService } from '../../hr/hr.service';
import { MasterProcurementDirectory } from '../../master-data/master-procurement-directory';
import { HrPayrollWorksheetService } from '../../hr/hr-payroll-worksheet.service';
import { PAYROLL_DEFAULT_RATES, emptyPayrollRow } from '@nora/contracts';

const enabled = process.env.NORA_RUN_FINANCE_POSTGRES_TESTS === '1';
const databaseName = `nora_finance_test_${randomUUID().replaceAll('-', '')}`;
let created = false;
let client: DatabaseClient;
async function sql(database: string, input: string) {
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = `/${database}`;
  const PgClient = createRequire(
    resolve(process.cwd(), '../../packages/database/package.json'),
  )('pg').Client as new (options: { connectionString: string }) => {
    connect(): Promise<void>;
    query(text: string): Promise<unknown>;
    end(): Promise<void>;
  };
  const connection = new PgClient({ connectionString: url.toString() });
  try {
    await connection.connect();
    await connection.query(input);
  } finally {
    await connection.end();
  }
}
describe.skipIf(!enabled)('Salary workflow isolated real PostgreSQL', () => {
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (
      !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      !(
        url.port === '5432' ||
        (url.port === '55494' &&
          url.username === 'qa' &&
          url.pathname === '/accounting_design_qa')
      ) ||
      !/^nora_finance_test_[a-f0-9]{32}$/.test(databaseName)
    )
      throw new Error('Isolated local Finance test database required');
    await sql('postgres', `CREATE DATABASE "${databaseName}";`);
    created = true;
    const root = resolve(
      process.cwd(),
      '../../packages/database/prisma/migrations',
    );
    await sql(
      databaseName,
      readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((entry) =>
          readFileSync(resolve(root, entry.name, 'migration.sql'), 'utf8'),
        )
        .join('\n'),
    );
    url.pathname = `/${databaseName}`;
    // SQL-based fixture bootstrap must also provide the accounting cutover
    // normally recorded by Prisma deploy. This database is disposable.
    await sql(
      databaseName,
      `CREATE TABLE _prisma_migrations (
      migration_name text NOT NULL, finished_at timestamptz, rolled_back_at timestamptz
    ); INSERT INTO _prisma_migrations (migration_name, finished_at)
      VALUES ('20261018120000_financial_accounting_events', now());`,
    );
    client = createDatabaseClient(url.toString());
  }, 120000);
  afterAll(async () => {
    await client?.$disconnect();
    if (created && /^nora_finance_test_[a-f0-9]{32}$/.test(databaseName))
      await sql('postgres', `DROP DATABASE "${databaseName}" WITH (FORCE);`);
  }, 60000);
  it('atomically submits a private worksheet once, follows Finance decisions and blocks self-approval/payment/reopening', async () => {
    vi.stubEnv(
      'HR_PRIVATE_ENCRYPTION_KEY_BASE64',
      Buffer.alloc(32, 7).toString('base64'),
    );
    try {
      const f = await fixture();
      const editorUser = await client.user.create({
        data: {
          username: randomUUID(),
          displayName: 'Synthetic HR editor',
          passwordHash: 'not-a-login-hash',
        },
      });
      const editor = {
        ...f.actor,
        userId: editorUser.id,
        permissions: ['hr.read', 'hr.manage', 'hr.approve', 'hr.sensitive'],
      } as AuthenticatedActor;
      // The author confirms submission; Finance still requires another actor for final approval.
      const reviewer = editor;
      const hr = new HrPayrollWorksheetService({ client } as never);
      const created = await hr.create(
        { branchId: editor.branchIds[0], period: '1405-09' },
        editor,
      );
      const snapshot = {
        rates: { ...PAYROLL_DEFAULT_RATES },
        rows: [
          {
            ...emptyPayrollRow(randomUUID()),
            name: 'Synthetic worksheet employee',
            agreed: '1000',
            advance: '50',
          },
        ],
      };
      await hr.update(created.id, { version: 1, snapshot }, editor);
      // Failure after the HR CAS must roll back the entire submission, not leave an orphaned pending sheet.
      await expect(
        hr.transition(
          created.id,
          { version: 2 },
          { ...reviewer, userId: randomUUID() },
          true,
        ),
      ).rejects.toThrow();
      expect(await hr.status(created.id, editor)).toMatchObject({
        status: 'DRAFT',
        version: 2,
      });
      expect(
        await client.financeOperationalRequest.count({
          where: { hrRecordId: created.id },
        }),
      ).toBe(0);
      const submitted = await Promise.all([
        hr.transition(created.id, { version: 2 }, reviewer, true),
        hr.transition(created.id, { version: 2 }, reviewer, true),
      ]);
      expect(submitted.map((r) => r.status)).toEqual([
        'PENDING_FINANCE',
        'PENDING_FINANCE',
      ]);
      const requestId = submitted[0]!.financeRequestId!;
      const request = await client.financeOperationalRequest.findUniqueOrThrow({
        where: { id: requestId },
      });
      expect(request).toMatchObject({
        kind: 'PAYROLL_WORKSHEET',
        amount: expect.objectContaining({ toString: expect.any(Function) }),
        sourceVersion: 3,
        payrollEmployeeId: null,
        status: 'NEW',
      });
      expect(request.amount.toString()).toBe('950');
      expect(
        await client.financeOperationalRequest.count({
          where: { hrRecordId: created.id },
        }),
      ).toBe(1);
      expect(
        await client.financeOperationalRevision.count({ where: { requestId } }),
      ).toBe(1);
      await expect(
        hr.transition(created.id, { version: 3 }, reviewer, false),
      ).rejects.toThrow();
      await expect(
        hr.status(created.id, { ...editor, branchIds: [randomUUID()] }),
      ).rejects.toThrow();
      await f.service.action(
        requestId,
        {
          operationId: randomUUID(),
          expectedVersion: 1,
          action: 'REVIEW',
          reason: '',
        },
        f.actor,
      );
      await expect(
        f.service.action(
          requestId,
          {
            operationId: randomUUID(),
            expectedVersion: 2,
            action: 'APPROVE',
            reason: '',
          },
          { ...f.actor, userId: reviewer.userId },
        ),
      ).rejects.toThrow();
      await f.service.action(
        requestId,
        {
          operationId: randomUUID(),
          expectedVersion: 2,
          action: 'APPROVE',
          reason: '',
        },
        f.actor,
      );
      expect(await hr.status(created.id, editor)).toMatchObject({
        status: 'APPROVED',
        version: 3,
      });
      expect(
        (await hr.transition(created.id, { version: 2 }, reviewer, true))
          .status,
      ).toBe('APPROVED');
      await expect(
        hr.transition(created.id, { version: 3 }, reviewer, false),
      ).rejects.toThrow();
      await expect(
        f.service.action(
          requestId,
          {
            operationId: randomUUID(),
            expectedVersion: 3,
            action: 'PAY',
            reason: '',
            paidAmount: '950',
            accountId: f.account.id,
            methodId: f.method.id,
            transferAt: '2026-10-27T10:00:00.000Z',
            paymentReference: 'SYNTHETIC-NO-PAYMENT',
          },
          f.actor,
        ),
      ).rejects.toThrow('این درخواست فقط برای تأیید مالی است');
      expect(
        await client.financeOperationalRevision.count({
          where: { requestId, action: 'PAY' },
        }),
      ).toBe(0);
      const corrected = await hr.create(
        { branchId: editor.branchIds[0], period: '1405-08' },
        editor,
      );
      await hr.update(corrected.id, { version: 1, snapshot }, editor);
      await hr.transition(corrected.id, { version: 2 }, reviewer, true);
      await f.service.action(
        corrected.id,
        {
          operationId: randomUUID(),
          expectedVersion: 1,
          action: 'CORRECTION_REQUIRED',
          reason: 'Synthetic correction',
        },
        f.actor,
      );
      expect((await hr.status(corrected.id, editor)).status).toBe(
        'CORRECTION_REQUIRED',
      );
      await hr.transition(corrected.id, { version: 3 }, reviewer, false);
      expect((await hr.status(corrected.id, editor)).status).toBe('DRAFT');
      await hr.update(
        corrected.id,
        {
          version: 4,
          snapshot: {
            ...snapshot,
            rows: [{ ...snapshot.rows[0]!, agreed: '2000' }],
          },
        },
        editor,
      );
      await hr.transition(corrected.id, { version: 5 }, reviewer, true);
      expect(
        await client.financeOperationalRequest.findUnique({
          where: { hrRecordId: corrected.id },
        }),
      ).toMatchObject({ status: 'NEW', sourceVersion: 6, version: 3 });
      await f.service.action(
        corrected.id,
        {
          operationId: randomUUID(),
          expectedVersion: 3,
          action: 'REJECT',
          reason: 'Synthetic rejection',
        },
        f.actor,
      );
      expect((await hr.status(corrected.id, editor)).status).toBe('REJECTED');
      await hr.transition(corrected.id, { version: 6 }, reviewer, false);
      expect((await hr.status(corrected.id, editor)).status).toBe('DRAFT');
    } finally {
      vi.unstubAllEnvs();
    }
  }, 60000);
  async function fixture() {
    const suffix = randomUUID();
    const user = await client.user.create({
      data: {
        username: suffix,
        displayName: 'Synthetic finance reviewer',
        passwordHash: 'synthetic-not-a-login-hash',
      },
    });
    const branch = await client.branch.create({
      data: { code: suffix, name: 'Synthetic isolated branch' },
    });
    const employee = await client.hrEmployee.create({
      data: {
        personnelCode: suffix,
        branchId: branch.id,
        name: 'Synthetic employee',
        kind: 'کارمند',
        unit: 'Test',
        position: 'Test',
        grade: 'Test',
        startedAt: new Date('2026-01-01'),
      },
    });
    const source = await client.hrRecord.create({
      data: {
        code: suffix,
        branchId: branch.id,
        employeeId: employee.id,
        section: 'payroll',
        tab: 'paymentRequests',
        values: [employee.name, '2026-10', '100.125', '2026-10-28'],
        status: 'تأییدشده',
        data: { currency: 'IRR' },
        amounts: {
          create: { field: 'field2', amount: '100.125', currency: 'IRR' },
        },
      },
    });
    const account = await client.financeSettlementAccount.create({
      data: {
        branchId: branch.id,
        title: 'Synthetic cash',
        kind: 'CASH',
        currencyCode: 'IRR',
        createdByUserId: user.id,
      },
    });
    const method = await client.masterPaymentMethod.create({
      data: {
        code: suffix.slice(0, 32).toUpperCase(),
        name: 'Synthetic method',
        channel: 'CASH',
        direction: 'PAYMENT',
        createdByUserId: user.id,
        updatedByUserId: user.id,
      },
    });
    const actor = {
      userId: user.id,
      branchIds: [branch.id],
      permissions: [
        'finance.read',
        'finance.request.manage',
        'finance.payment.create',
      ],
    } as unknown as AuthenticatedActor;
    const hr = new HrPayrollFinancePublicService(
      {} as never,
      { client } as never,
    );
    const projection = await hr.approvedSource(source.id, actor.branchIds);
    vi.spyOn(hr, 'submit').mockResolvedValue(projection);
    const service = new FinancePayrollService(
      { client } as never,
      hr,
      undefined,
      undefined,
      new MasterProcurementDirectory({ client } as never),
    );
    const result = await service.submit({}, randomUUID(), actor);
    return { service, hr, actor, source, result, account, method, employee };
  }
  const command = (expectedVersion: number, action: string) => ({
    operationId: randomUUID(),
    expectedVersion,
    action,
  });
  it('replays submission, prevents duplicate employee-period cases, and seals approved HR input', async () => {
    const f = await fixture();
    expect(await f.service.submit({}, randomUUID(), f.actor)).toEqual(f.result);
    expect(
      await client.financeOperationalRequest.count({
        where: { hrRecordId: f.source.id },
      }),
    ).toBe(1);
    await expect(
      client.hrRecord.update({
        where: { id: f.source.id },
        data: { values: ['changed'] },
      }),
    ).rejects.toThrow();
    const duplicate = await client.hrRecord.create({
      data: {
        code: randomUUID(),
        branchId: f.source.branchId,
        employeeId: f.employee.id,
        section: 'payroll',
        tab: 'paymentRequests',
        values: [f.employee.name, '2026-10', '100.125', '2026-10-28'],
        status: 'تأییدشده',
        data: { currency: 'IRR' },
        amounts: {
          create: { field: 'field2', amount: '100.125', currency: 'IRR' },
        },
      },
    });
    vi.mocked(f.hr.submit).mockResolvedValue(
      await f.hr.approvedSource(duplicate.id, f.actor.branchIds),
    );
    await expect(f.service.submit({}, randomUUID(), f.actor)).rejects.toThrow(
      'قبلاً',
    );
  }, 60000);
  it('serializes competing payments, supports exact partial settlement and safe replay', async () => {
    const f = await fixture();
    await f.service.action(f.result.requestId, command(1, 'REVIEW'), f.actor);
    await expect(
      f.service.action(f.result.requestId, command(2, 'APPROVE'), f.actor),
    ).rejects.toThrow('شخص دیگری');
    const checker = await client.user.create({
      data: {
        username: randomUUID(),
        displayName: 'Synthetic independent reviewer',
        passwordHash: 'not-a-login-hash',
      },
    });
    await f.service.action(f.result.requestId, command(2, 'APPROVE'), {
      ...f.actor,
      userId: checker.id,
    });
    const pay = {
      ...command(3, 'PAY'),
      paidAmount: '40.025',
      accountId: f.account.id,
      methodId: f.method.id,
      transferAt: '2026-10-04T10:00:00.000Z',
    };
    const otherPay = { ...pay, operationId: randomUUID() };
    const concurrent = await Promise.allSettled([
      f.service.action(f.result.requestId, pay, f.actor),
      f.service.action(f.result.requestId, otherPay, f.actor),
    ]);
    expect(
      concurrent.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const winner = concurrent[0]!.status === 'fulfilled' ? pay : otherPay;
    expect(
      await f.service.action(f.result.requestId, winner, f.actor),
    ).toMatchObject({ status: 'PAYING', remainingAmount: '60.1', version: 4 });
    await expect(
      f.service.action(
        f.result.requestId,
        {
          ...pay,
          operationId: randomUUID(),
          expectedVersion: 4,
          paidAmount: '60.1001',
        },
        f.actor,
      ),
    ).rejects.toThrow();
    expect(
      await f.service.action(
        f.result.requestId,
        {
          ...pay,
          operationId: randomUUID(),
          expectedVersion: 4,
          paidAmount: '60.1',
        },
        f.actor,
      ),
    ).toMatchObject({ status: 'PAID', remainingAmount: '0', version: 5 });
    expect(
      await client.financeOperationalRevision.count({
        where: { requestId: f.result.requestId, action: 'PAY' },
      }),
    ).toBe(2);
    await expect(
      client.financeOperationalRevision.update({
        where: { id: winner.operationId },
        data: { reason: 'rewritten' },
      }),
    ).rejects.toThrow();
  }, 60000);
  it('requires review then approval, rejects wrong branch and missing payment permission', async () => {
    const f = await fixture();
    await expect(
      f.service.action(f.result.requestId, command(1, 'APPROVE'), f.actor),
    ).rejects.toThrow();
    await expect(
      f.service.detail(f.result.requestId, { ...f.actor, branchIds: [] }),
    ).rejects.toThrow();
    await expect(
      f.service.action(f.result.requestId, command(1, 'PAY'), {
        ...f.actor,
        permissions: ['finance.read'],
      }),
    ).rejects.toThrow();
    await expect(
      f.service.action(
        f.result.requestId,
        command(1, 'CORRECTION_REQUIRED'),
        f.actor,
      ),
    ).rejects.toThrow('عملیات یا علت معتبر');
    await expect(
      f.service.action(
        f.result.requestId,
        {
          ...command(1, 'CORRECTION_REQUIRED'),
          reason: 'مبلغ پرداخت نیاز به اصلاح دارد',
        },
        f.actor,
      ),
    ).resolves.toMatchObject({ status: 'CORRECTION_REQUIRED' });
  }, 60000);
  it('replaces a returned unpaid salary source with a new approved input without rewriting history', async () => {
    const f = await fixture();
    await f.service.action(
      f.result.requestId,
      { ...command(1, 'CORRECTION_REQUIRED'), reason: 'مبلغ اصلاح شود' },
      f.actor,
    );
    const revised = await client.hrRecord.create({
      data: {
        code: randomUUID(),
        branchId: f.source.branchId,
        employeeId: f.employee.id,
        section: 'payroll',
        tab: 'paymentRequests',
        values: [f.employee.name, '2026-10', '120.5', '2026-10-28'],
        status: 'تأییدشده',
        data: { currency: 'IRR' },
        amounts: {
          create: { field: 'field2', amount: '120.5', currency: 'IRR' },
        },
      },
    });
    vi.mocked(f.hr.submit).mockResolvedValue(
      await f.hr.approvedSource(revised.id, f.actor.branchIds),
    );
    expect(await f.service.submit({}, randomUUID(), f.actor)).toMatchObject({
      requestId: f.result.requestId,
      sourceId: revised.id,
      status: 'NEW',
    });
    expect(await f.service.detail(f.result.requestId, f.actor)).toMatchObject({
      amount: '120.5',
      remainingAmount: '120.5',
      version: 3,
    });
    expect(
      await client.financeOperationalRevision.count({
        where: { requestId: f.result.requestId },
      }),
    ).toBe(3);
    expect(
      (await client.hrRecord.findUniqueOrThrow({ where: { id: f.source.id } }))
        .values,
    ).toEqual(f.source.values);
  }, 60000);
  it('creates and replays a manual operational case through the currency owner', async () => {
    const f = await fixture();
    const master = new MasterProcurementDirectory({ client } as never);
    vi.spyOn(master, 'assertCurrency').mockResolvedValue(undefined);
    const service = new FinancePayrollService(
      { client } as never,
      f.hr,
      undefined,
      undefined,
      master,
    );
    const input = {
      operationId: randomUUID(),
      branchId: f.actor.branchIds[0],
      kind: 'COMMISSION',
      title: 'کمیسیون مصوب',
      party: 'همکار آزمایشی',
      amount: '10.125',
      currencyCode: 'IRR',
      dueAt: '2026-10-28',
    };
    const first = await service.createManual(input, f.actor);
    expect(await service.createManual(input, f.actor)).toEqual(first);
    expect(master.assertCurrency).toHaveBeenCalledWith('IRR');
    await expect(
      service.createManual({ ...input, amount: '11' }, f.actor),
    ).rejects.toThrow();
    expect(
      await client.financeOperationalRevision.count({
        where: { requestId: first.requestId },
      }),
    ).toBe(1);
  }, 60000);
  it('executes the real HR approval command and safely retries the same salary-table submission', async () => {
    const f = await fixture();
    const hrOwner = new HrService(
      { client } as never,
      {} as never,
      {} as never,
      {
        master: { assertCurrency: vi.fn().mockResolvedValue(undefined) },
      } as never,
    );
    const hr = new HrPayrollFinancePublicService(hrOwner, { client } as never);
    const service = new FinancePayrollService({ client } as never, hr);
    const actor = {
      ...f.actor,
      permissions: [
        ...f.actor.permissions,
        'hr.manage',
        'hr.approve',
        'hr.sensitive',
      ],
    } as AuthenticatedActor;
    const input = {
      employeeId: f.employee.id,
      period: '2026-11',
      amount: '1000.25',
      currencyCode: 'IRR',
      dueAt: '2026-11-28',
    };
    const key = randomUUID();
    const first = await service.submit(input, key, actor);
    expect(await service.submit(input, key, actor)).toEqual(first);
    expect(
      await client.hrRecordAmount.findFirst({
        where: { recordId: first.sourceId, field: 'field2' },
      }),
    ).toMatchObject({ currency: 'IRR' });
    expect(
      await client.financeOperationalRequest.findUnique({
        where: { id: first.requestId },
      }),
    ).toMatchObject({
      party: f.employee.name,
      payrollPeriod: '2026-11',
      status: 'NEW',
    });
  }, 60000);
  it('links one verified advance to the existing inbox, records actual transfers once and delivers compensations independently', async () => {
    const f = await fixture();
    const db = { client } as never;
    const branchId = f.employee.branchId;
    const reviewer = await client.user.create({
      data: {
        username: randomUUID(),
        displayName: 'Synthetic HR',
        passwordHash: 'disabled',
      },
    });
    const requester = await client.user.create({
      data: {
        username: randomUUID(),
        displayName: 'Synthetic requester',
        passwordHash: 'disabled',
      },
    });
    const unit = await client.hrRecord.create({
      data: {
        code: randomUUID(),
        branchId,
        section: 'organization',
        tab: 'units',
        values: ['Test'],
        status: 'فعال',
      },
    });
    await client.hrEmployee.update({
      where: { id: f.employee.id },
      data: { userId: requester.id, status: 'فعال' },
    });
    const entity = await client.legalEntity.create({
      data: {
        code: 'QA' + randomUUID().slice(0, 7).toUpperCase(),
        persianName: 'Synthetic company',
      },
    });
    const company = {
      id: entity.id,
      code: entity.code,
      title: entity.persianName,
    };
    const book = await client.accountingBook.create({
      data: {
        branchId,
        legalEntityId: company.id,
        code: company.code,
        title: company.title,
        baseCurrency: 'IRR',
        allowsPosting: true,
      },
    });
    const year = await client.accountingConfiguration.create({
      data: {
        bookId: book.id,
        kind: 'fiscal-years',
        code: 'QA',
        title: 'Test',
        attributes: {},
      },
    });
    const period = await client.accountingPeriod.create({
      data: {
        bookId: book.id,
        fiscalYearId: year.id,
        startDate: '2024-01-01',
        endDate: '2099-12-31',
        isDefault: true,
      },
    });
    const fiscal = {
      ...period,
      status: 'OPEN' as const,
      yearActive: true,
      code: 'QA',
      title: 'Test',
    };
    const actor = {
      ...f.actor,
      permissions: [...f.actor.permissions, 'finance.journal.reverse'],
    } as AuthenticatedActor;
    const scope = {
      actorId: actor.userId,
      mode: 'default' as const,
      companySelection: company.code,
      issuerCompanyId: company.id,
      company,
      isAggregate: false,
      bookId: book.id,
      bookVersion: 1,
      defaultPeriodId: fiscal.id,
      periods: [fiscal],
      period: fiscal,
    };
    const hr = {
      ...actor,
      userId: reviewer.id,
      permissions: ['hr.manage', 'hr.approve', 'hr.sensitive'],
    } as unknown as AuthenticatedActor;
    const self = { ...actor, userId: requester.id, permissions: [] };
    const service = new FinanceEmployeeAdvancePublicService(
      db,
      { current: async () => ({ company, isAggregate: false }) } as never,
      new HrWorkbenchRequestUnits(db),
    );
    const input = async (): Promise<EmployeeAdvancePaymentRequestV1> => {
      const id = randomUUID(),
        trackingNumber = 'TEST-' + id.slice(0, 8);
      await client.customerAffairsTicket.create({
        data: {
          id,
          trackingNumber,
          branchId,
          subject: 'Synthetic advance',
          description: 'Synthetic',
          channel: 'CHAT',
          contactOccurredAt: new Date(),
          category: 'WORKBENCH_ADVANCE',
          serviceType: 'INTERNAL_REQUEST',
          impact: 'NORMAL',
          urgency: 'LOW',
          priority: 'NORMAL',
          customerOwnerUserId: requester.id,
          executionOwnerUserId: reviewer.id,
          executionUnit: 'Test',
          references: [],
          slaPolicyVersion: 'test',
          firstResponseDueAt: new Date(Date.now() + 3600000),
          resolutionDueAt: new Date(Date.now() + 86400000),
          nextAction: 'Review',
          nextActionAt: new Date(),
          createdByUserId: requester.id,
          updatedByUserId: reviewer.id,
          status: 'RESOLVED',
          resolutionOutcome: 'WORKBENCH_HR:APPROVED',
        },
      });
      return {
        requestId: id,
        trackingNumber,
        branchId,
        branchName: 'Test',
        companyId: company.id,
        employeeId: f.employee.id,
        requesterUserId: requester.id,
        organizationUnitId: unit.id,
        requestedAmount: '35000000',
        approvedAmount: '30000000',
        currencyCode: 'IRR',
        requestedAt: '2025-12-01T10:00:00Z',
        approvedAt: '2025-12-02T10:00:00Z',
        approvedByUserId: reviewer.id,
        approvedByName: reviewer.displayName,
        status: 'APPROVED',
        sourceVersion: 2,
        deliveryKey: 'advance-finance:' + id,
        idempotencyKey: randomUUID(),
      };
    };
    const submit = (s: EmployeeAdvancePaymentRequestV1) =>
      service.submitApprovedAdvance(
        s.requestId,
        { readApproved: async () => s },
        hr,
      );
    const first = await input();
    await expect(
      service.submitApprovedAdvance(
        first.requestId,
        { readApproved: async () => null },
        hr,
      ),
    ).rejects.toThrow();
    await expect(
      submit({ ...first, branchId: randomUUID() }),
    ).rejects.toThrow();
    await expect(
      submit({ ...first, companyId: randomUUID() }),
    ).rejects.toThrow();
    expect(await client.financeEmployeeAdvance.count()).toBe(0);
    const [one, replay] = await Promise.all([
      submit(first),
      submit({ ...first, idempotencyKey: randomUUID() }),
    ]);
    expect(one).toEqual(replay);
    expect(one).toMatchObject({
      paymentStatus: 'PENDING_PAYMENT',
      paidAmount: '0',
    });
    const id = one.financeRequestId;
    await expect(submit({ ...first, approvedAmount: '1' })).rejects.toThrow();
    await expect(
      service.getAdvanceStatus(first.requestId, {
        ...self,
        userId: reviewer.id,
      }),
    ).rejects.toThrow();
    await expect(
      service.getAdvanceStatus(first.requestId, { ...actor, branchIds: [] }),
    ).rejects.toThrow();
    // Simulate an older API attempting to process this new subtype without its transaction guard.
    await expect(
      client.financeOperationalRequest.update({
        where: { id },
        data: { status: 'APPROVED' },
      }),
    ).rejects.toThrow();
    const month = {
      employeeId: f.employee.id,
      branchId,
      companyId: company.id,
      period: '1404-11',
    };
    await expect(service.getMonthlyPaidTotal(month, self)).rejects.toThrow();
    expect((await service.getMonthlyPaidTotal(month, hr)).paidAmount).toBe('0');
    const storage = new FinanceFiscalStorage();
    const empty = async () => [];
    const inbox = new FinanceInboxService(
      { financeInbox: empty } as never,
      { readFinanceInbox: empty } as never,
      { list: empty } as never,
      {} as never,
      db,
      {
        listFinanceTicketPurchases: empty,
        listFinanceInvoiceSources: empty,
        listFinanceCorrections: empty,
      } as never,
      { queueStates: async () => new Map() } as never,
    );
    const queue = () =>
      inbox.page(
        {
          category: 'PAYMENT',
          approvalGroup: 'PENDING',
          search: first.trackingNumber,
        },
        actor,
      );
    expect(
      (await storage.run({ ...scope, bookId: randomUUID() }, queue)).items,
    ).toHaveLength(0);
    await storage.run(scope, async () => {
      const page = await queue();
      expect(page.items).toMatchObject([
        {
          operationSubtype: 'EMPLOYEE_ADVANCE',
          source: 'HR',
          sourceReference: id,
          kind: 'OPERATIONAL_REQUEST',
          status: 'NEW',
          dueAt: null,
          employeeAdvanceLastAction: 'CREATE',
        },
      ]);
      const act = (body: unknown, requestId = id) =>
        f.service.action(requestId, body, actor);
      await act(command(1, 'REVIEW'));
      await act(command(2, 'APPROVE'));
      await act({
        ...command(3, 'PAYMENT_FAILED'),
        reason: 'Synthetic bank failure',
      });
      expect(await service.getAdvanceStatus(first.requestId, hr)).toMatchObject(
        { paymentStatus: 'PAYMENT_FAILED', paidAmount: '0' },
      );
      const pay = {
        ...command(4, 'PAY'),
        paidAmount: '10000000',
        accountId: f.account.id,
        methodId: f.method.id,
        transferAt: '2026-02-01T12:00:00Z',
        paymentReference: 'TEST-101',
      };
      await expect(act({ ...pay, paidAmount: '30000001' })).rejects.toThrow();
      await expect(act({ ...pay, paidAmount: '0.3' })).rejects.toThrow();
      const other = { ...pay, operationId: randomUUID() };
      const concurrent = await Promise.allSettled([act(pay), act(other)]);
      expect(concurrent.filter((x) => x.status === 'fulfilled')).toHaveLength(
        1,
      );
      const winner = concurrent[0]!.status === 'fulfilled' ? pay : other;
      expect(await act(winner)).toMatchObject({
        status: 'PAYING',
        remainingAmount: '20000000',
      });
      await expect(act({ ...pay, ...command(5, 'PAY') })).rejects.toThrow();
      const final = {
        ...pay,
        ...command(5, 'PAY'),
        paidAmount: '20000000',
        paymentReference: 'TEST-102',
      };
      expect(await act(final)).toMatchObject({
        status: 'PAID',
        remainingAmount: '0',
      });
      const own = await service.getAdvanceStatus(first.requestId, self);
      expect(own).toMatchObject({
        paymentStatus: 'PAID',
        cumulativePaidAmount: '30000000',
      });
      expect(own).not.toHaveProperty('paymentReference');
      expect(own).not.toHaveProperty('paidByUserId');
      const second = await submit(await input());
      await act(command(1, 'REVIEW'), second.financeRequestId);
      await act(command(2, 'APPROVE'), second.financeRequestId);
      await act(
        {
          ...pay,
          ...command(3, 'PAY'),
          paidAmount: '20000000',
          paymentReference: 'TEST-103',
        },
        second.financeRequestId,
      );
      expect(await service.getMonthlyPaidTotal(month, hr)).toMatchObject({
        netAmount: '50000000',
        paidAmount: '50000000',
      });
      const cancellation = await submit(await input());
      await act(
        { ...command(1, 'CANCEL'), reason: 'Void before transfer' },
        cancellation.financeRequestId,
      );
      expect(
        await client.financeAccountingEvent.count({
          where: { requestId: cancellation.financeRequestId },
        }),
      ).toBe(0);
      const reverse = {
        ...command(6, 'REVERSE'),
        originalPaymentId: final.operationId,
        reason: 'Synthetic return',
      };
      await act(reverse);
      await act(reverse);
      await expect(
        act({ ...reverse, ...command(7, 'REVERSE') }),
      ).rejects.toThrow();
      expect(
        await client.financeAccountingEvent.count({ where: { requestId: id } }),
      ).toBe(3);
      expect(await service.getMonthlyPaidTotal(month, hr)).toMatchObject({
        paidAmount: '50000000',
      });
      const history = await readFinanceHistory(
        db,
        {} as never,
        {} as never,
        { source: 'OPERATIONAL', requestId: id },
        actor,
      );
      expect(history.items).toHaveLength(2);
      expect(
        history.items
          .filter((item) => item.title.includes('پرداخت برگشت‌خورده'))
          .map((item) => item.id),
      ).toEqual([final.operationId]);
      const movements = await service.listEmployeePayments(
        { ...month, from: '2025-01-01T00:00:00Z', to: '2100-01-01T00:00:00Z' },
        hr,
      );
      expect(
        movements.filter((x) => x.paymentStatus === 'REVERSED'),
      ).toMatchObject([
        { paymentId: final.operationId, paidAmount: '20000000' },
      ]);
      const tail = await service.listPaymentResults(first.requestId, 5, hr);
      expect(tail.map((x) => x.version)).toEqual([6, 7]);
      expect(tail[1]?.cumulativePaidAmount).toBe('10000000');
      expect(
        (
          await client.financeOperationalRequest.findUniqueOrThrow({
            where: { id: f.result.requestId },
          })
        ).status,
      ).toBe('NEW');
    });
    const delivery = new EmployeeAdvanceDelivery(db);
    const received = new Set<string>();
    const failOnce = vi.fn(async (event: EmployeeAdvancePaymentResultV1) => {
      const firstAttempt = received.size === 0;
      received.add(event.eventId);
      if (firstAttempt) throw new Error('Simulate lost acknowledgement');
    });
    try {
      delivery.register('workbench', failOnce);
      await vi.waitFor(
        () => expect(failOnce.mock.calls.length).toBeGreaterThan(0),
        { timeout: 5000 },
      );
      await vi.waitFor(
        async () => {
          await delivery.deliver('workbench');
          expect(
            await client.financeEmployeeAdvance.findUniqueOrThrow({
              where: { requestId: id },
            }),
          ).toMatchObject({
            workbenchDeliveredVersion: 7,
            hrDeliveredVersion: 0,
          });
          expect(received.size).toBe(13);
        },
        { timeout: 10000 },
      );
      expect(failOnce).toHaveBeenCalledTimes(14);
    } finally {
      delivery.onModuleDestroy();
    }
  }, 60000);
});
