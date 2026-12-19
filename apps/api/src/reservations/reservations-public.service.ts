import type {
  TravelWorkflowStateV1 as HotelFormWorkflowState,
  SalesReservationRequestV1 as HotelFormSourceSnapshot,
} from '@nora/contracts';
import { ContractCompanyScope } from '../sales/contract-company-scope.public';
import type { AuthenticatedActor } from '@nora/contracts';
import { isOptionalOperationReason } from '@nora/contracts';
import { TicketPublicService } from '../ticket-catalog/ticket-public.service';
import { InsuranceSettingsService } from '../integrations/insurance/insurance-settings';
import { contractInsuranceCosts } from './insurance/contract-insurance-costs';
import type { SalesContractDetail } from '@nora/contracts';
import { InsuranceAutomation } from './insurance/insurance-automation';
import { ForbiddenException, Optional } from '@nestjs/common';
import {
  hotelPurchaseSavingsEvidence,
  moneyDecimal,
  moneyUnits,
} from '@nora/contracts';
import {
  parsePurchaseQuery,
  type PurchaseQueryInput,
  type PurchaseFlightFacts,
  type PurchaseServiceRow,
  type PurchaseInboxSummary,
} from './reservation-purchase-query';
import { purchaseSelectionSql } from './reservation-purchase-selection';
import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  PartnerPurchaseSourceV1,
  ReservationArrangementUpdateV1,
  ReservationIntakeV1,
  ReservationServicePurchaseCalculationV1,
  SalesReservationRequestV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import { DatabaseService } from '../database/database.service';

const intakeInclude = {
  workflowRevisions: { orderBy: { version: 'desc' }, take: 1 },
  arrangements: { orderBy: { version: 'desc' }, take: 1 },
  hotelPurchases: {
    orderBy: { version: 'desc' },
    distinct: ['currencyCode'],
    select: {
      id: true,
      version: true,
      amount: true,
      currencyCode: true,
      actorUserId: true,
      createdAt: true,
    },
  },
  servicePurchases: {
    orderBy: { version: 'desc' },
    include: {
      purchaseReview: {
        select: {
          revisions: {
            orderBy: { version: 'desc' },
            take: 1,
            select: { toStatus: true, reason: true, createdAt: true },
          },
        },
      },
      financeRevisions: {
        orderBy: { version: 'desc' },
        include: {
          account: { select: { title: true, bankId: true } },
          paymentMethod: { select: { name: true } },
        },
      },
    },
  },
} satisfies Prisma.ReservationIntakeInclude;

export type ContractPurchaseAmounts = Pick<
  ReservationIntakeV1,
  'snapshot' | 'purchaseSnapshot'
> & {
  hotelPurchases?: readonly {
    id: string;
    amount: string;
    currencyCode: string;
  }[];
  servicePurchases?: readonly (Pick<
    NonNullable<ReservationIntakeV1['servicePurchases']>[number],
    | 'id'
    | 'serviceClientKey'
    | 'serviceKind'
    | 'serviceTitle'
    | 'amount'
    | 'currencyCode'
    | 'coveredServiceClientKeys'
    | 'hotelStayKey'
  > & { roomPrices?: readonly unknown[] })[];
};

type IntakePurchase = Prisma.ReservationIntakeGetPayload<{
  include: typeof intakeInclude;
}>['servicePurchases'][number];

const financeIntakeSelect = {
  id: true,
  contractId: true,
  branchId: true,
  snapshot: true,
  servicePurchases: {
    orderBy: { version: 'desc' },
    select: {
      id: true,
      batchId: true,
      version: true,
      serviceClientKey: true,
      coveredServiceClientKeys: true,
      serviceTitleSnapshot: true,
      serviceKind: true,
      supplierNameSnapshot: true,
      amount: true,
      currencyCode: true,
      passengerPrices: true,
      actorUserId: true,
      createdAt: true,
    },
  },
} satisfies Prisma.ReservationIntakeSelect;

function latestPurchases<
  Purchase extends Pick<
    IntakePurchase,
    | 'id'
    | 'batchId'
    | 'currencyCode'
    | 'serviceClientKey'
    | 'coveredServiceClientKeys'
  >,
>(purchases: readonly Purchase[]): Purchase[] {
  const latestServicePurchases = new Map<string, Purchase>();
  const totalPurchase = purchases.find(
    (p) => p.serviceClientKey === 'contract-total-purchase',
  );
  for (const purchase of purchases) {
    if (purchase.serviceClientKey === 'contract-total-purchase') {
      if (
        totalPurchase?.batchId
          ? purchase.batchId === totalPurchase.batchId
          : purchase.id === totalPurchase?.id
      )
        latestServicePurchases.set('total:' + purchase.currencyCode, purchase);
      continue;
    }
    const covered = Array.isArray(purchase.coveredServiceClientKeys)
      ? purchase.coveredServiceClientKeys.filter(
          (key): key is string => typeof key === 'string',
        )
      : [purchase.serviceClientKey];
    for (const key of covered)
      if (!latestServicePurchases.has(key))
        latestServicePurchases.set(key, purchase);
  }
  return [
    ...new Map(
      [...latestServicePurchases.values()].map((purchase) => [
        purchase.id,
        purchase,
      ]),
    ).values(),
  ];
}

type LatestFinanceRevision = Pick<
  IntakePurchase['financeRevisions'][number],
  'purchaseId' | 'version' | 'status' | 'cumulativePaid' | 'remainingAmount'
>;

function purchaseBalance(
  amount: Prisma.Decimal,
  revision: LatestFinanceRevision | undefined,
) {
  const legacyPaid = revision?.status === 'PAID' && !revision.cumulativePaid;
  return {
    paidAmount: legacyPaid
      ? amount.toString()
      : (revision?.cumulativePaid?.toString() ?? '0'),
    remainingAmount: legacyPaid
      ? '0'
      : (revision?.remainingAmount?.toString() ?? amount.toString()),
  };
}

function present(
  row: Prisma.ReservationIntakeGetPayload<{ include: typeof intakeInclude }>,
): ReservationIntakeV1 & {
  workflow: unknown;
  salesOwnerUserId: string | null;
} {
  const arrangement = row.arrangements[0];
  return {
    purchaseSnapshot: ((
      row.workflowRevisions?.[0]?.state as unknown as
        HotelFormWorkflowState | undefined
    )?.outputSourceSnapshot ??
      row.snapshot) as unknown as HotelFormSourceSnapshot,
    workflow: row.workflowRevisions?.[0]?.state ?? null,
    salesOwnerUserId: row.salesOwnerUserId,
    purchaseVersion: row.purchaseVersion,
    hotelPurchases: row.hotelPurchases.map((cost) => ({
      ...cost,
      amount: cost.amount.toString(),
      createdAt: cost.createdAt.toISOString(),
    })),
    servicePurchases: latestPurchases(row.servicePurchases).map((purchase) => {
      const finance = purchase.financeRevisions[0];
      const decision = purchase.purchaseReview?.revisions[0];
      return {
        id: purchase.id,
        ...(decision &&
        (decision.toStatus === 'APPROVED' ||
          decision.toStatus === 'REJECTED' ||
          decision.toStatus === 'CORRECTION_REQUIRED')
          ? {
              purchaseReview: {
                status: decision.toStatus,
                reason: decision.reason,
                decidedAt: decision.createdAt.toISOString(),
              },
            }
          : {}),
        batchId: purchase.batchId,
        coveredServiceClientKeys: Array.isArray(
          purchase.coveredServiceClientKeys,
        )
          ? purchase.coveredServiceClientKeys.filter(
              (key): key is string => typeof key === 'string',
            )
          : [purchase.serviceClientKey],
        version: purchase.version,
        serviceClientKey: purchase.serviceClientKey,
        serviceKind: purchase.serviceKind,
        serviceTitle: purchase.serviceTitleSnapshot,
        supplierOrganizationId:
          purchase.supplierBrokerId ?? purchase.supplierOrganizationId!,
        supplierName: purchase.supplierNameSnapshot,
        amount: purchase.amount.toString(),
        currencyCode: purchase.currencyCode,
        ...(!Array.isArray(purchase.passengerPrices) &&
        purchase.passengerPrices &&
        typeof purchase.passengerPrices === 'object' &&
        typeof purchase.passengerPrices.hotelStayKey === 'string'
          ? { hotelStayKey: purchase.passengerPrices.hotelStayKey }
          : {}),
        ...(!Array.isArray(purchase.passengerPrices) &&
        purchase.passengerPrices &&
        typeof purchase.passengerPrices === 'object' &&
        'roomPurchase' in purchase.passengerPrices
          ? {
              roomPurchase: purchase.passengerPrices
                .roomPurchase as unknown as NonNullable<
                NonNullable<
                  ReservationIntakeV1['servicePurchases']
                >[number]['roomPurchase']
              >,
            }
          : {}),
        ...(!Array.isArray(purchase.passengerPrices) &&
        purchase.passengerPrices &&
        typeof purchase.passengerPrices === 'object' &&
        'hotelTransferCounts' in purchase.passengerPrices
          ? {
              hotelTransferRoundTrip:
                (
                  purchase.passengerPrices as {
                    hotelTransferRoundTrip?: boolean;
                  }
                ).hotelTransferRoundTrip ?? false,
              hotelTransferCounts: purchase.passengerPrices
                .hotelTransferCounts as unknown as {
                outbound: number;
                returning: number;
              },
            }
          : {}),
        ...(!Array.isArray(purchase.passengerPrices) &&
        purchase.passengerPrices &&
        typeof purchase.passengerPrices === 'object' &&
        'roomPrices' in purchase.passengerPrices
          ? {
              roomPrices: purchase.passengerPrices
                .roomPrices as unknown as NonNullable<
                NonNullable<
                  ReservationIntakeV1['servicePurchases']
                >[number]['roomPrices']
              >,
              hotelStayKey: (
                purchase.passengerPrices as { hotelStayKey: string }
              ).hotelStayKey,
            }
          : {}),
        ...(!Array.isArray(purchase.passengerPrices) &&
        purchase.passengerPrices &&
        typeof purchase.passengerPrices === 'object' &&
        'calculation' in purchase.passengerPrices
          ? {
              pricingCalculation: purchase.passengerPrices
                .calculation as unknown as ReservationServicePurchaseCalculationV1,
            }
          : {}),
        ...(hotelPurchaseSavingsEvidence(purchase.passengerPrices)
          ? {
              hotelSavings: hotelPurchaseSavingsEvidence(
                purchase.passengerPrices,
              )!,
            }
          : {}),
        ...(!Array.isArray(purchase.passengerPrices) &&
        purchase.passengerPrices &&
        typeof purchase.passengerPrices === 'object' &&
        'legacyGuests' in purchase.passengerPrices
          ? {
              legacyGuestPrices: purchase.passengerPrices
                .legacyGuests as unknown as NonNullable<
                NonNullable<
                  ReservationIntakeV1['servicePurchases']
                >[number]['legacyGuestPrices']
              >,
            }
          : {}),
        passengerPrices: Array.isArray(purchase.passengerPrices)
          ? (purchase.passengerPrices as unknown as {
              customerId: string;
              passengerName: string;
              nightlyAmount?: string;
              nights?: number;
              unitAmount?: string;
              totalAmount: string;
            }[])
          : ((
              purchase.passengerPrices as unknown as {
                passengers?: NonNullable<
                  ReservationIntakeV1['servicePurchases']
                >[number]['passengerPrices'];
              } | null
            )?.passengers ?? []),
        actorUserId: purchase.actorUserId,
        createdAt: purchase.createdAt.toISOString(),
        finance: finance
          ? {
              version: finance.version,
              status: finance.status,
              bankId: finance.account?.bankId ?? finance.bankId,
              accountId: finance.accountId,
              accountTitle: finance.account?.title ?? null,
              paymentMethodId: finance.paymentMethodId,
              paymentMethodName: finance.paymentMethod?.name ?? null,
              ...purchaseBalance(purchase.amount, finance),
              exchangeRateToIrr: finance.exchangeRateToIrr?.toString() ?? null,
              rialEquivalent: finance.rialEquivalent?.toString() ?? null,
              transferAt: finance.transferAt?.toISOString() ?? null,
              paymentReference: finance.paymentReference,
              reason: finance.reason,
              updatedAt: finance.createdAt.toISOString(),
              updatedByUserId: finance.actorUserId,
            }
          : {
              version: 0,
              status: 'PENDING' as const,
              bankId: null,
              accountId: null,
              accountTitle: null,
              paymentMethodId: null,
              paymentMethodName: null,
              paidAmount: '0',
              remainingAmount: purchase.amount.toString(),
              exchangeRateToIrr: null,
              rialEquivalent: null,
              transferAt: null,
              paymentReference: null,
              reason: '',
              updatedAt: null,
              updatedByUserId: null,
            },
      };
    }),
    id: row.id,
    requestId: row.requestId,
    contractId: row.contractId,
    contractVersion: row.contractVersion,
    branchId: row.branchId,
    status: row.status as 'QUEUED',
    receivedAt: row.receivedAt.toISOString(),
    snapshot: row.snapshot as unknown as SalesReservationRequestV1,
    arrangement: arrangement
      ? {
          version: arrangement.version,
          roomCount: arrangement.roomCount,
          singleRoomCount: arrangement.singleRoomCount,
          doubleRoomCount: arrangement.doubleRoomCount,
          extraBedCount: arrangement.extraBedCount,
          hotelGuestCustomerIds: Array.isArray(
            arrangement.hotelGuestCustomerIds,
          )
            ? arrangement.hotelGuestCustomerIds.filter(
                (value): value is string => typeof value === 'string',
              )
            : [],
          reason: arrangement.reason,
          updatedAt: arrangement.updatedAt.toISOString(),
          updatedByUserId: arrangement.updatedByUserId,
        }
      : null,
  };
}

/** Public module boundary. Only the trusted Sales outbox invokes intake, never a browser payload. */
@Injectable()
export class ReservationsPublicService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Optional()
    @Inject(TicketPublicService)
    private readonly tickets?: TicketPublicService,
    @Optional()
    @Inject(InsuranceAutomation)
    private readonly insurance?: InsuranceAutomation,
    @Optional()
    @Inject(ContractCompanyScope)
    private readonly companyScope?: ContractCompanyScope,
    @Optional()
    @Inject(InsuranceSettingsService)
    private readonly insuranceSettings?: InsuranceSettingsService,
  ) {}

  async receive(
    snapshot: SalesReservationRequestV1,
    branchId: string,
    salesOwnerUserId?: string,
  ) {
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ branchId, snapshot }))
      .digest('hex');
    let row;
    try {
      // Adopt the early website intake in place so operations, purchases and
      // the reservation detail URL remain attached to the same record.
      if (snapshot.requestId !== snapshot.contractId) {
        await this.database.client.reservationIntake.updateMany({
          where: {
            requestId: snapshot.contractId,
            contractId: snapshot.contractId,
            branchId,
            contractVersion: { lte: snapshot.contractVersion },
          },
          data: {
            requestId: snapshot.requestId,
            contractVersion: snapshot.contractVersion,
            fingerprint,
            snapshot: snapshot as unknown as Prisma.InputJsonValue,
          },
        });
      }
      row = await this.database.client.reservationIntake.upsert({
        where: { requestId: snapshot.requestId },
        update: {},
        create: {
          requestId: snapshot.requestId,
          contractId: snapshot.contractId,
          contractVersion: snapshot.contractVersion,
          branchId,
          ...(salesOwnerUserId ? { salesOwnerUserId } : {}),
          fingerprint,
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      )
        throw error;
      row = await this.database.client.reservationIntake.findUniqueOrThrow({
        where: { requestId: snapshot.requestId },
      });
    }
    if (row.fingerprint !== fingerprint)
      throw new ConflictException(
        'نسخه درخواست رزرو با اطلاعات قبلی متفاوت است.',
      );
    await this.insurance?.enqueue(row.id);
    return { id: row.id, requestId: row.requestId, status: row.status };
  }

  private async withPurchaseHistory(
    row: Prisma.ReservationIntakeGetPayload<{ include: typeof intakeInclude }>,
  ) {
    // Intake snapshots remain immutable. Reuse original purchase IDs/payment
    // evidence, newest contract version first; never manufacture another payable.
    const history = await this.database.client.reservationIntake.findMany({
      where: {
        contractId: row.contractId,
        branchId: row.branchId,
        contractVersion: { lt: row.contractVersion },
        OR: [
          { servicePurchases: { some: {} } },
          { hotelPurchases: { some: {} } },
        ],
      },
      include: intakeInclude,
      orderBy: [
        { contractVersion: 'desc' },
        { receivedAt: 'desc' },
        { id: 'asc' },
      ],
    });
    const hotelPurchases = new Map<
      string,
      (typeof row.hotelPurchases)[number]
    >();
    for (const purchase of [row, ...history].flatMap((i) => i.hotelPurchases)) {
      if (!hotelPurchases.has(purchase.currencyCode))
        hotelPurchases.set(purchase.currencyCode, purchase);
    }
    return {
      ...row,
      hotelPurchases: [...hotelPurchases.values()],
      servicePurchases: [row, ...history].flatMap((i) => i.servicePurchases),
    };
  }
  /** Same revision precedence as the individual profit view, across a page of contracts. */
  async contractPurchaseContexts(
    contractIds: readonly string[],
    branchId: string,
  ) {
    const result = new Map<string, ContractPurchaseAmounts>();
    // Keep an expanded date-filtered list bounded and omit receipts, supplier and review data.
    for (let offset = 0; offset < contractIds.length; offset += 250) {
      const rows = await this.database.client.reservationIntake.findMany({
        where: {
          branchId,
          contractId: { in: contractIds.slice(offset, offset + 250) },
        },
        select: {
          contractId: true,
          contractVersion: true,
          snapshot: true,
          workflowRevisions: {
            orderBy: { version: 'desc' },
            take: 1,
            select: { state: true },
          },
          hotelPurchases: {
            orderBy: { version: 'desc' },
            select: { id: true, amount: true, currencyCode: true },
          },
          servicePurchases: {
            orderBy: { version: 'desc' },
            select: {
              id: true,
              batchId: true,
              serviceClientKey: true,
              coveredServiceClientKeys: true,
              serviceKind: true,
              serviceTitleSnapshot: true,
              amount: true,
              currencyCode: true,
              passengerPrices: true,
            },
          },
        },
        orderBy: [
          { contractVersion: 'desc' },
          { receivedAt: 'desc' },
          { id: 'asc' },
        ],
      });
      const byContract = new Map<string, typeof rows>();
      for (const row of rows) {
        const group = byContract.get(row.contractId) ?? [];
        if (!group.length || row.contractVersion < group[0]!.contractVersion)
          group.push(row);
        byContract.set(row.contractId, group);
      }
      for (const [id, group] of byContract) {
        const latest = group[0]!;
        const hotels = new Map<
          string,
          { id: string; amount: string; currencyCode: string }
        >();
        for (const row of group)
          for (const purchase of row.hotelPurchases)
            if (!hotels.has(purchase.currencyCode))
              hotels.set(purchase.currencyCode, {
                ...purchase,
                amount: purchase.amount.toString(),
              });
        const state = latest.workflowRevisions[0]?.state as unknown as
          HotelFormWorkflowState | undefined;
        result.set(id, {
          snapshot:
            state?.outputSourceSnapshot ??
            (latest.snapshot as unknown as SalesReservationRequestV1),
          hotelPurchases: [...hotels.values()],
          servicePurchases: latestPurchases(
            group.flatMap((row) => row.servicePurchases),
          ).map((purchase) => {
            const extra = purchase.passengerPrices;
            const info =
              extra && typeof extra === 'object' && !Array.isArray(extra)
                ? extra
                : undefined;
            return {
              id: purchase.id,
              serviceClientKey: purchase.serviceClientKey,
              serviceKind: purchase.serviceKind,
              serviceTitle: purchase.serviceTitleSnapshot,
              amount: purchase.amount.toString(),
              currencyCode: purchase.currencyCode,
              coveredServiceClientKeys: Array.isArray(
                purchase.coveredServiceClientKeys,
              )
                ? purchase.coveredServiceClientKeys.filter(
                    (key): key is string => typeof key === 'string',
                  )
                : [purchase.serviceClientKey],
              ...(typeof info?.hotelStayKey === 'string'
                ? { hotelStayKey: info.hotelStayKey }
                : {}),
              ...(Array.isArray(info?.roomPrices)
                ? { roomPrices: info.roomPrices }
                : {}),
            };
          }),
        });
      }
    }
    return result;
  }

  async insuranceCosts(
    contracts: readonly SalesContractDetail[],
    branchId: string,
    quoteAt?: Date,
  ) {
    const insured = contracts.filter(
      (c) =>
        c.branchId === branchId &&
        c.servicesDetail.some(
          (s) =>
            s.kind === 'INSURANCE' &&
            s.metadata?.insuranceAgeSurcharge !== true,
        ),
    );
    if (!insured.length)
      return new Map<string, ReturnType<typeof contractInsuranceCosts>>();
    const [policies, cities, config] = await Promise.all([
      this.database.client.reservationInsurancePolicy.findMany({
        where: {
          contractId: { in: insured.map((c) => c.id) },
          contract: { branchId },
          status: 'ISSUED',
          sandbox: false,
          cancelledAt: null,
          amount: { not: null },
          currencyCode: { not: null },
        },
        select: {
          id: true,
          contractId: true,
          customerId: true,
          amount: true,
          currencyCode: true,
        },
      }),
      this.database.client.masterCity.findMany({
        where: {
          id: { in: [...new Set(insured.map((c) => c.destinationId))] },
        },
        select: { id: true, countryId: true },
      }),
      this.insuranceSettings?.automationConfig(branchId, quoteAt),
    ]);
    const countryIds = new Map(cities.map((city) => [city.id, city.countryId]));
    const byContract = new Map<string, typeof policies>();
    for (const row of policies) {
      if (!row.contractId) continue;
      const group = byContract.get(row.contractId) ?? [];
      group.push(row);
      byContract.set(row.contractId, group);
    }
    return new Map(
      insured.map((c) => [
        c.id,
        contractInsuranceCosts(
          c,
          config?.countries.find(
            (country) =>
              country.active &&
              country.countryId === countryIds.get(c.destinationId),
          ),
          byContract.get(c.id) ?? [],
          !quoteAt,
        ),
      ]),
    );
  }

  /** Public branch-scoped latest execution costs for the owning Sales contract. */
  async contractPurchaseContext(contractId: string, branchId: string) {
    const row = await this.database.client.reservationIntake.findFirst({
      where: { contractId, branchId },
      include: intakeInclude,
      orderBy: [
        { contractVersion: 'desc' },
        { receivedAt: 'desc' },
        { id: 'asc' },
      ],
    });
    return row ? present(await this.withPurchaseHistory(row)) : null;
  }

  private async insurancePurchaseCosts(
    snapshot: SalesReservationRequestV1,
    contractId: string,
    branchId: string,
  ): Promise<ReservationIntakeV1['insurancePurchaseCosts']> {
    const services = snapshot.serviceSelections.filter(
      (service) =>
        service.kind === 'INSURANCE' &&
        service.metadata?.insuranceAgeSurcharge !== true,
    );
    if (!services.length) return undefined;
    const assignments = snapshot.passengerAssignments ?? [];
    const policies =
      await this.database.client.reservationInsurancePolicy.findMany({
        where: {
          contractId,
          contract: { branchId },
          status: 'ISSUED',
          cancelledAt: null,
          sandbox: false,
          amount: { not: null },
          currencyCode: { not: null },
        },
        select: { customerId: true, amount: true, currencyCode: true },
      });
    return services.map((service) => {
      const customers = [
        ...new Set(
          assignments
            .filter(
              (person) =>
                (snapshot.passengerIds ?? []).includes(person.customerId) &&
                person.serviceClientKeys.includes(service.clientKey) &&
                services.filter((item) =>
                  person.serviceClientKeys.includes(item.clientKey),
                ).length === 1,
            )
            .map((person) => person.customerId),
        ),
      ];
      const assigned = assignments.filter(
        (person) =>
          (snapshot.passengerIds ?? []).includes(person.customerId) &&
          person.serviceClientKeys.includes(service.clientKey),
      );
      const totals = new Map<string, bigint>();
      let complete =
        customers.length > 0 &&
        customers.length ===
          new Set(assigned.map((person) => person.customerId)).size;
      for (const customerId of customers) {
        const matches = policies.filter(
          (policy) => policy.customerId === customerId,
        );
        const policy = matches.length === 1 ? matches[0] : undefined;
        if (!policy?.amount || !policy.currencyCode) {
          complete = false;
          continue;
        }
        totals.set(
          policy.currencyCode,
          (totals.get(policy.currencyCode) ?? 0n) +
            moneyUnits(policy.amount.toString()),
        );
      }
      return {
        serviceClientKey: service.clientKey,
        complete,
        prices: [...totals].map(([currencyCode, amount]) => ({
          currencyCode,
          amount: moneyDecimal(amount),
        })),
      };
    });
  }

  async purchaseContext(id: string, branchIds: readonly string[]) {
    const row = await this.database.client.reservationIntake.findFirst({
      where: { id, branchId: { in: [...branchIds] } },
      include: intakeInclude,
    });
    if (!row) throw new NotFoundException('درخواست در دسترس نیست.');
    const result = present(await this.withPurchaseHistory(row));
    const insurancePurchaseCosts = await this.insurancePurchaseCosts(
      result.snapshot,
      row.contractId,
      row.branchId,
    );
    if (this.tickets?.currentSelections)
      result.snapshot = {
        ...result.snapshot,
        ticketSelections: await this.tickets.currentSelections(
          result.snapshot.ticketSelections ?? [],
          row.branchId,
        ),
      };
    const types = await Promise.all(
      (result.snapshot.ticketSelections ?? []).map(
        async (ticket) =>
          [
            ticket.serviceClientKey,
            await this.tickets?.documentSupply(ticket.offerId, branchIds),
          ] as const,
      ),
    );
    for (const offerId of result.snapshot.selectedTicketOfferIds ?? []) {
      if (
        result.snapshot.ticketSelections?.some(
          (ticket) => ticket.offerId === offerId,
        )
      )
        continue;
      const existing = result.snapshot.serviceSelections.find(
        (service) =>
          service.kind === 'FLIGHT' && service.referenceId === offerId,
      );
      types.push([
        existing?.clientKey ?? offerId,
        await this.tickets?.documentSupply(offerId, branchIds),
      ] as const);
    }
    const purchaseServices = [...result.snapshot.serviceSelections];
    result.snapshot = {
      ...result.snapshot,
      serviceSelections: purchaseServices,
    };
    for (const [key, type] of types) {
      const existing = result.snapshot.serviceSelections.find(
        (service) => service.clientKey === key,
      );
      if (existing)
        existing.metadata = {
          ...existing.metadata,
          purchaseSupplyType: type ?? 'UNKNOWN',
        };
      else {
        const ticket = result.snapshot.ticketSelections?.find(
          (item) => item.serviceClientKey === key,
        );
        purchaseServices.push({
          clientKey: key,
          kind: 'FLIGHT',
          referenceId: ticket?.offerId ?? key,
          titleSnapshot: ticket?.carrierNameSnapshot ?? 'Flight',
          metadata: { purchaseSupplyType: type ?? 'UNKNOWN' },
        });
      }
    }
    return {
      ...result,
      ...(insurancePurchaseCosts ? { insurancePurchaseCosts } : {}),
    };
  }

  /** Service-level filters and ordering run before pagination; branch scope is repeated at hydration. */
  async purchaseInbox(
    branchIds: readonly string[],
    options: PurchaseQueryInput,
    flights?: PurchaseFlightFacts,
  ) {
    const q = parsePurchaseQuery(options);
    const meta = {
      page: q.page,
      pageSize: 25,
      hasMore: false,
      services: [] as PurchaseServiceRow[],
      summary: {
        total: 0,
        registered: 0,
        unregistered: 0,
        unknown: 0,
        contracts: 0,
      } as PurchaseInboxSummary,
    };
    if (!branchIds.length) return { data: [], meta };
    const inventory = await this.tickets?.purchaseCapacityInventory(branchIds);
    const floatingOfferIds = inventory
      ?.filter((offer) => offer.supplyType === 'FLOATING')
      .map((offer) => offer.id);
    const [summary] = await this.database.client.$queryRaw<
      PurchaseInboxSummary[]
    >(purchaseSelectionSql(branchIds, q, flights, true, floatingOfferIds));
    if (summary) meta.summary = summary;
    const selected = await this.database.client.$queryRaw<PurchaseServiceRow[]>(
      purchaseSelectionSql(branchIds, q, flights, false, floatingOfferIds),
    );
    const services = selected.slice(0, 25);
    if (!services.length) return { data: [], meta };
    const rows = await this.database.client.reservationIntake.findMany({
      where: {
        id: { in: [...new Set(services.map((r) => r.id))] },
        branchId: { in: [...branchIds] },
      },
      include: intakeInclude,
      orderBy: [{ receivedAt: 'desc' }, { id: 'asc' }],
    });
    const authorized = new Set(rows.map((row) => row.id));
    return {
      data: this.tickets
        ? await Promise.all(
            rows.map((row) => this.purchaseContext(row.id, branchIds)),
          )
        : rows.map(present),
      meta: {
        ...meta,
        services: services.filter((s) => authorized.has(s.id)),
        hasMore: selected.length > 25,
      },
    };
  }
  /** Branch-scoped descriptors, including replaced purchases with payment evidence. */
  async partnerFinanceSources(
    branchId: string,
    organizationId: string | null,
    brokerId: string | null,
  ) {
    // Determine current revision before filtering party, including reassignment.
    const rows = await this.database.client.$queryRaw<
      PartnerPurchaseSourceV1[]
    >(Prisma.sql`
      SELECT p.id, 'RESERVATIONS'::text AS source, p.version AS "sourceVersion",
        p."serviceTitleSnapshot" AS title, COALESCE(i.snapshot->>'contractNumber','') AS reference,
        p.amount::text AS amount, p."currencyCode",
        to_char(p."createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
        NULL::text AS "dueAt",
        NOT EXISTS (SELECT 1 FROM "ReservationServicePurchase" newer
          WHERE newer."intakeId"=p."intakeId" AND newer.version>p.version
            AND (newer."serviceClientKey"=p."serviceClientKey"
              OR newer."coveredServiceClientKeys" ? p."serviceClientKey"
              OR p."coveredServiceClientKeys" ? newer."serviceClientKey")) AS current
      FROM "ReservationServicePurchase" p JOIN "ReservationIntake" i ON i.id=p."intakeId"
      WHERE i."branchId"=${branchId}::uuid
        AND (p."supplierOrganizationId"=${organizationId}::uuid
          OR (${brokerId}::uuid IS NOT NULL AND p."supplierBrokerId"=${brokerId}::uuid))
      ORDER BY p."createdAt" DESC, p.id DESC LIMIT 10001
    `);
    if (rows.length > 10000)
      throw new ConflictException(
        'تعداد خریدها نیازمند گزارش صفحه‌بندی‌شده است؛ مانده ناقص نمایش داده نمی‌شود.',
      );
    return rows;
  }

  /** Branch-scoped descriptors, including replaced purchases with payment evidence. */
  async financeHistoryPurchases(
    branchIds: readonly string[],
    requestId?: string,
    actor?: AuthenticatedActor,
    enforceCompanyScope = false,
  ) {
    if (enforceCompanyScope && (!actor || !this.companyScope))
      throw new ForbiddenException();
    const ids = actor ? await this.companyScope?.ids(actor) : undefined;
    return this.database.client.reservationServicePurchase.findMany({
      where: {
        intake: {
          branchId: { in: [...branchIds] },
          ...(ids ? { contractId: { in: ids } } : {}),
        },
        ...(requestId ? { id: requestId } : {}),
      },
      select: {
        id: true,
        intake: { select: { branchId: true } },
        currencyCode: true,
        serviceTitleSnapshot: true,
        supplierNameSnapshot: true,
      },
    });
  }

  /** Historical fallback from this module's immutable mutation revisions. */
  async salesCorrectionPending(
    id: string,
    branchIds: readonly string[],
    correctedAt?: string | null,
  ) {
    if (!correctedAt) return false;
    const operation = await this.lastRecordedOperation(id, branchIds);
    return (
      !operation || operation.occurredAt.getTime() <= Date.parse(correctedAt)
    );
  }
  async lastRecordedOperation(id: string, branchIds: readonly string[]) {
    const row = await this.database.client.reservationIntake.findFirst({
      where: { id, branchId: { in: [...branchIds] } },
      include: {
        workflowRevisions: { orderBy: { version: 'desc' }, take: 1 },
        arrangements: { orderBy: { version: 'desc' }, take: 1 },
        hotelPurchases: { orderBy: { createdAt: 'desc' }, take: 1 },
        servicePurchases: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!row) throw new NotFoundException();
    const candidates = [
      ...row.workflowRevisions.map((r) => ({
        actorUserId: r.actorUserId,
        occurredAt: r.createdAt,
      })),
      ...row.arrangements.map((r) => ({
        actorUserId: r.updatedByUserId,
        occurredAt: r.updatedAt,
      })),
      ...row.hotelPurchases.map((r) => ({
        actorUserId: r.actorUserId,
        occurredAt: r.createdAt,
      })),
      ...row.servicePurchases.map((r) => ({
        actorUserId: r.actorUserId,
        occurredAt: r.createdAt,
      })),
    ];
    return (
      candidates.sort(
        (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime(),
      )[0] ?? null
    );
  }

  /** Finance owns payment decisions; purchase evidence must not disappear with
   * a newer operational intake or the first page of the Reservations workspace. */
  async listForFinance(
    branchIds: readonly string[],
    actor?: AuthenticatedActor,
  ) {
    const ids = actor ? await this.companyScope?.ids(actor) : undefined;
    const { intakes, revisionByPurchase } =
      await this.database.client.$transaction(
        async (tx) => {
          const rows = await tx.reservationIntake.findMany({
            where: {
              branchId: { in: [...branchIds] },
              servicePurchases: { some: {} },
              ...(ids ? { contractId: { in: ids } } : {}),
            },
            select: financeIntakeSelect,
            orderBy: [{ receivedAt: 'desc' }, { id: 'asc' }],
            take: 10001,
          });
          if (rows.length > 10000)
            throw new ConflictException(
              'تعداد خریدها نیازمند گزارش صفحه‌بندی‌شده است؛ مانده ناقص نمایش داده نمی‌شود.',
            );
          const intakes = rows.map((row) => ({
            ...row,
            servicePurchases: latestPurchases(row.servicePurchases).filter(
              (purchase) => purchase.serviceKind !== 'INSURANCE',
            ),
          }));
          const purchaseIds = intakes.flatMap(({ servicePurchases }) =>
            servicePurchases.map(({ id }) => id),
          );
          const revisions = purchaseIds.length
            ? await tx.$queryRaw<LatestFinanceRevision[]>`
              SELECT revision."purchaseId", revision.version, revision.status,
                     revision."cumulativePaid", revision."remainingAmount"
              FROM unnest(${purchaseIds}::uuid[]) AS selected(id)
              JOIN LATERAL (
                SELECT "purchaseId", version, status, "cumulativePaid", "remainingAmount"
                FROM "FinanceSupplierPaymentRevision"
                WHERE "purchaseId" = selected.id
                ORDER BY version DESC
                LIMIT 1
              ) AS revision ON true
            `
            : [];
          return {
            intakes,
            revisionByPurchase: new Map(
              revisions.map((revision) => [revision.purchaseId, revision]),
            ),
          };
        },
        { isolationLevel: 'RepeatableRead' },
      );
    return intakes.map((row) => ({
      id: row.id,
      contractId: row.contractId,
      branchId: row.branchId,
      snapshot: {
        contractNumber: (row.snapshot as unknown as SalesReservationRequestV1)
          .contractNumber,
      },
      servicePurchases: row.servicePurchases.map((purchase) => {
        const revision = revisionByPurchase.get(purchase.id);
        const hotelSavings = hotelPurchaseSavingsEvidence(
          purchase.passengerPrices,
        );
        return {
          id: purchase.id,
          batchId: purchase.batchId,
          sourceVersion: purchase.version,
          serviceClientKey: purchase.serviceClientKey,
          serviceTitle: purchase.serviceTitleSnapshot,
          supplierName: purchase.supplierNameSnapshot,
          amount: purchase.amount.toString(),
          currencyCode: purchase.currencyCode,
          actorUserId: purchase.actorUserId,
          createdAt: purchase.createdAt.toISOString(),
          ...(hotelSavings ? { hotelSavings } : {}),
          finance: {
            status: revision?.status ?? ('PENDING' as const),
            version: revision?.version ?? 0,
            ...purchaseBalance(purchase.amount, revision),
          },
        };
      }),
    }));
  }

  async list(
    branchIds: readonly string[],
    options: {
      page?: string | undefined;
      contractNumber?: string | undefined;
      actor?: AuthenticatedActor;
    } = {},
  ) {
    if (
      options.contractNumber !== undefined &&
      typeof options.contractNumber !== 'string'
    )
      throw new BadRequestException('جست‌وجوی قرارداد باید متن باشد.');
    const page = options.page === undefined ? 1 : Number(options.page);
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > 1000000 ||
      (options.contractNumber?.length ?? 0) > 100
    )
      throw new BadRequestException(
        'شماره صفحه یا جست‌وجوی قرارداد معتبر نیست.',
      );
    const contractNumber = options.contractNumber?.trim();
    const ids = await this.companyScope?.reservationInboxIds(branchIds);
    const rows = await this.database.client.reservationIntake.findMany({
      where: {
        branchId: { in: [...branchIds] },
        ...(ids ? { contractId: { in: ids } } : {}),
        ...(contractNumber
          ? {
              snapshot: {
                path: ['contractNumber'],
                string_contains: contractNumber,
              },
            }
          : {}),
      },
      include: intakeInclude,
      distinct: ['contractId'],
      orderBy: [
        { contractVersion: 'desc' },
        { receivedAt: 'desc' },
        { id: 'asc' },
      ],
      take: 100,
      skip: (page - 1) * 100,
    });
    const result = rows.map(present);
    if (this.tickets?.currentSelections) {
      for (const branchId of [...new Set(rows.map((row) => row.branchId))]) {
        const linked = result.filter((item) => item.branchId === branchId);
        const current = await this.tickets.currentSelections(
          linked.flatMap((item) => item.snapshot.ticketSelections ?? []),
          branchId,
        );
        let offset = 0;
        for (const item of linked) {
          const count = item.snapshot.ticketSelections?.length ?? 0;
          item.snapshot = {
            ...item.snapshot,
            ticketSelections: current.slice(offset, offset + count),
          };
          offset += count;
        }
      }
    }
    return result;
  }

  async updateArrangement(
    id: string,
    input: ReservationArrangementUpdateV1,
    branchIds: readonly string[],
    userId: string,
  ) {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id,
      )
    )
      throw new NotFoundException('درخواست رزرواسیون یافت نشد.');
    const counts = [
      input.roomCount,
      input.singleRoomCount,
      input.doubleRoomCount,
      input.extraBedCount,
    ];
    if (
      !Number.isInteger(input.expectedVersion) ||
      input.expectedVersion < 0 ||
      !counts.every((value) => Number.isInteger(value) && value >= 0) ||
      input.roomCount < 1 ||
      input.singleRoomCount + input.doubleRoomCount > input.roomCount ||
      !Array.isArray(input.hotelGuestCustomerIds) ||
      !input.hotelGuestCustomerIds.every(
        (value) => typeof value === 'string',
      ) ||
      !isOptionalOperationReason(input.reason) ||
      (input.reason ?? '').trim().length > 500
    )
      throw new BadRequestException('ترکیب اتاق یا دلیل تغییر معتبر نیست.');
    const guestIds = [...new Set(input.hotelGuestCustomerIds)];
    return this.database.client.$transaction(async (transaction) => {
      await transaction.$queryRaw(
        Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${id}, 0))`,
      );
      await transaction.$queryRaw(
        Prisma.sql`SELECT "id" FROM "ReservationIntake" WHERE "id" = ${id}::uuid FOR UPDATE`,
      );
      const row = await transaction.reservationIntake.findUnique({
        where: { id },
        include: intakeInclude,
      });
      if (!row || !branchIds.includes(row.branchId))
        throw new NotFoundException('درخواست رزرواسیون یافت نشد.');
      const workflow = row.workflowRevisions?.[0]?.state as
        { voucherIssued?: boolean; supplierStatus?: string } | undefined;
      if (workflow?.voucherIssued || workflow?.supplierStatus === 'CANCELLED')
        throw new ConflictException(
          'درخواست بسته شده است؛ چیدمان قابل تغییر نیست.',
        );
      const snapshot = row.snapshot as unknown as SalesReservationRequestV1;
      if (!snapshot.hotelSelection)
        throw new BadRequestException('این درخواست خدمت هتل ندارد.');
      const allowed = new Set(snapshot.passengerIds);
      if (!guestIds.length || guestIds.some((guestId) => !allowed.has(guestId)))
        throw new BadRequestException(
          'اعضای هتل باید از مسافران همین قرارداد انتخاب شوند.',
        );
      const currentVersion = row.arrangements[0]?.version ?? 0;
      if (currentVersion !== input.expectedVersion)
        throw new ConflictException('چیدمان هم‌زمان تغییر کرده است.');
      await transaction.reservationArrangementRevision.create({
        data: {
          intakeId: row.id,
          version: currentVersion + 1,
          roomCount: input.roomCount,
          singleRoomCount: input.singleRoomCount,
          doubleRoomCount: input.doubleRoomCount,
          extraBedCount: input.extraBedCount,
          hotelGuestCustomerIds: guestIds,
          reason: (input.reason ?? '').trim(),
          updatedByUserId: userId,
        },
      });
      const updated = await transaction.reservationIntake.findUniqueOrThrow({
        where: { id },
        include: intakeInclude,
      });
      return present(updated);
    });
  }
}
