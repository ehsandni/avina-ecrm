import {
  inboxBasis,
  historyBasis,
  accountingBasis,
} from '../operations/operational-basis';
import { currentFinanceFiscalRequest } from '../fiscal-context/finance-fiscal-storage';
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type {
  AuthenticatedActor,
  FinanceHistoryItemV1,
  FinanceInboxItemV1,
  FinanceOperationBasisV1,
  FinanceSourceReferencesV1,
} from '@nora/contracts';
import type { Prisma } from '@nora/database';
import { DatabaseService } from '../../database/database.service';
import { SalesFinanceContractRead } from '../../sales/finance-contract-read.public';
import { ContractCompanyScope } from '../../sales/contract-company-scope.public';
import { financeReservationContractReferences } from '../../reservations/finance-contract-references.public';
import { AccountingCompanyScope } from '../accounting/accounting-company-scope';
import { journalAuxiliaryNumber } from '../accounting/accounting-journal-read';
import { SALES_CONTRACT_EVENT } from '../accounting/sales-contract-accounting.public';

interface Source {
  basis?: FinanceOperationBasisV1;
  approvalDecisionId?: string;
  invoiceApprovalId?: string | null;
  source: string;
  recordId?: string;
  requestIds?: string[];
  contractIds?: string[];
  paymentIds?: string[];
  intakeIds?: string[];
  purchaseIds?: string[];
}
const unique = (ids: (string | undefined | null)[]) => [
  ...new Set(ids.filter((id): id is string => !!id)),
];
const match = (source: Source): Prisma.FinanceAccountingEventWhereInput => ({
  source: source.source,
  ...(source.source === 'SALES' && source.contractIds?.length
    ? {
        OR: [
          ...(source.recordId ? [{ recordId: source.recordId }] : []),
          { kind: SALES_CONTRACT_EVENT, requestId: { in: source.contractIds } },
        ],
      }
    : source.recordId
      ? { recordId: source.recordId }
      : { requestId: { in: source.requestIds ?? [] } }),
});

/** Batch read projection only: real FKs/source keys, no number/title/amount matching. */
@Injectable()
export class FinanceSourceReferences {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(SalesFinanceContractRead)
    private readonly sales: SalesFinanceContractRead,
    @Inject(ContractCompanyScope)
    private readonly contracts: ContractCompanyScope,
    @Inject(AccountingCompanyScope)
    private readonly companies: AccountingCompanyScope,
  ) {}

  private async resolve(
    sources: Source[],
    actor: AuthenticatedActor,
  ): Promise<FinanceSourceReferencesV1[]> {
    if (!actor.permissions.includes('finance.read'))
      throw new ForbiddenException();
    const result: FinanceSourceReferencesV1[] = [];
    for (let offset = 0; offset < sources.length; offset += 100)
      result.push(
        ...(await this.resolveBatch(
          sources.slice(offset, offset + 100),
          actor,
        )),
      );
    return result;
  }

  private async resolveBatch(
    sources: Source[],
    actor: AuthenticatedActor,
  ): Promise<FinanceSourceReferencesV1[]> {
    if (!actor.permissions.includes('finance.read'))
      throw new ForbiddenException();
    if (!sources.length) return [];
    const rawEvents = await this.db.client.financeAccountingEvent.findMany({
      where: {
        branchId: { in: [...actor.branchIds] },
        AND: [
          await this.contracts.eventWhere(actor),
          { OR: sources.map(match) },
        ],
      },
      select: {
        source: true,
        kind: true,
        id: true,
        lastError: true,
        reference: true,
        fiscalPeriod: { select: { bookId: true } },
        recordId: true,
        requestId: true,
        journalId: true,
        postingEffect: {
          select: {
            bookId: true,
            state: true,
            error: true,
            slot: { select: { journalId: true } },
          },
        },
        basisEvent: { select: { source: true, requestId: true } },
      },
    });
    const events = rawEvents.map((event) => {
      const daily = event.postingEffect;
      if (
        !daily ||
        (currentFinanceFiscalRequest()?.bookId &&
          daily.bookId !== currentFinanceFiscalRequest()?.bookId)
      )
        return event;
      return {
        ...event,
        journalId:
          event.journalId ??
          (['PREPARED', 'POSTED'].includes(daily.state)
            ? daily.slot?.journalId
            : null) ??
          null,
        lastError: daily.error ?? event.lastError,
      };
    });
    const matching = sources.map((source) =>
      events.filter(
        (event) =>
          event.source === source.source &&
          (source.recordId
            ? event.recordId === source.recordId ||
              (source.source === 'SALES' &&
                event.kind === SALES_CONTRACT_EVENT &&
                source.contractIds?.includes(event.requestId))
            : source.requestIds?.includes(event.requestId)),
      ),
    );
    const operationIds = unique(
      sources.flatMap((s, i) =>
        s.source === 'OPERATIONAL'
          ? [...(s.requestIds ?? []), ...matching[i]!.map((e) => e.requestId)]
          : [],
      ),
    );
    const operations = operationIds.length
      ? await this.db.client.financeOperationalRequest.findMany({
          where: {
            id: { in: operationIds },
            branchId: { in: [...actor.branchIds] },
            AND: [await this.contracts.operationalWhere(actor)],
          },
          select: { id: true, refundReceiptId: true },
        })
      : [];
    const purchaseIds = unique(
      sources.flatMap((s, i) => [
        ...(s.purchaseIds ?? []),
        ...matching[i]!.filter((e) => e.source === 'RESERVATIONS').map(
          (e) => e.requestId,
        ),
      ]),
    );
    const intakes = await financeReservationContractReferences(
      this.db.client,
      actor.branchIds,
      unique(sources.flatMap((s) => s.intakeIds ?? [])),
      purchaseIds,
    );
    const payments = await this.sales.paymentReferences(
      unique([
        ...sources.flatMap((s) => s.paymentIds ?? []),
        ...operations.map((o) => o.refundReceiptId),
      ]),
      actor,
    );
    const ids = sources.map((s, i) =>
      unique([
        ...(s.contractIds ?? []),
        ...payments
          .filter(
            (p) =>
              s.paymentIds?.includes(p.paymentId) ||
              operations.some(
                (o) =>
                  s.source === 'OPERATIONAL' &&
                  (s.requestIds?.includes(o.id) ||
                    matching[i]!.some((e) => e.requestId === o.id)) &&
                  o.refundReceiptId === p.paymentId,
              ),
          )
          .map((p) => p.id),
        ...intakes
          .filter(
            (intake) =>
              s.intakeIds?.includes(intake.id) ||
              intake.servicePurchases.some(
                (p) =>
                  s.purchaseIds?.includes(p.id) ||
                  matching[i]!.some(
                    (e) => e.source === 'RESERVATIONS' && e.requestId === p.id,
                  ),
              ),
          )
          .map((intake) => intake.contractId),
        ...matching[i]!.flatMap((e) => [
          e.source === 'SALES' ? e.requestId : null,
          e.basisEvent?.source === 'SALES' ? e.basisEvent.requestId : null,
        ]),
      ]),
    );
    const contracts = await this.sales.references(unique(ids.flat()), actor);
    let journals: (FinanceSourceReferencesV1['journals'][number] & {
      sourceKey: string | null;
      attributes: Prisma.JsonValue;
    })[] = [];
    const decisionIds = unique(
      sources.map((source) => source.approvalDecisionId),
    );
    const byDecision = new Map<
      string,
      {
        id: string;
        journalId: string | null;
        bookId: string;
        state: FinanceOperationBasisV1['state'];
      }[]
    >();
    if (actor.permissions.includes('finance.journal.read')) {
      const company = await this.companies.current(actor);
      if (decisionIds.length) {
        const scope = currentFinanceFiscalRequest();
        const effects = await this.db.client.accountingPostingEffect.findMany({
          where: {
            book: {
              branchId: { in: [...actor.branchIds] },
              ...(company.isAggregate
                ? {}
                : { legalEntityId: company.company!.id }),
            },
            ...(scope?.bookId ? { bookId: scope.bookId } : {}),
            ...(scope?.period ? { periodId: scope.period.id } : {}),
            OR: [
              { saleDecisionId: { in: decisionIds } },
              { decisionId: { in: decisionIds } },
            ],
          },
          select: {
            id: true,
            bookId: true,
            saleDecisionId: true,
            decisionId: true,
            state: true,
            slot: { select: { journalId: true } },
          },
        });
        for (const e of effects) {
          const id = (e.saleDecisionId ?? e.decisionId)!;
          const listed = byDecision.get(id) ?? [];
          listed.push({
            id: e.id,
            bookId: e.bookId,
            journalId: ['PREPARED', 'POSTED'].includes(e.state)
              ? (e.slot?.journalId ?? null)
              : null,
            state:
              e.state === 'POSTED'
                ? 'POSTED'
                : e.state === 'PREPARED'
                  ? 'DRAFT'
                  : e.state === 'NO_ENTRY'
                    ? 'NO_ENTRY'
                    : ['ERROR', 'BLOCKED'].includes(e.state)
                      ? 'ERROR'
                      : 'PENDING',
          });
          byDecision.set(id, listed);
        }
      }
      journals = await this.db.client.accountingJournal.findMany({
        where: {
          ...(currentFinanceFiscalRequest()?.bookId
            ? { bookId: currentFinanceFiscalRequest()!.bookId! }
            : {}),
          book: {
            branchId: { in: [...actor.branchIds] },
            ...(company.isAggregate
              ? {}
              : { legalEntityId: company.company!.id }),
          },
          OR: [
            {
              id: {
                in: unique([
                  ...events.map((e) => e.journalId),
                  ...[...byDecision.values()].flat().map((e) => e.journalId),
                ]),
              },
            },
            {
              sourceKey: {
                in: sources
                  .filter((s) => s.recordId)
                  .map((s) => `${s.source}:${s.recordId}`),
              },
            },
          ],
        },
        select: {
          id: true,
          bookId: true,
          periodId: true,
          number: true,
          documentDate: true,
          status: true,
          sourceKey: true,
          attributes: true,
        },
      });
    }
    return sources.map((s, i) => {
      const daily = s.approvalDecisionId
        ? (byDecision.get(s.approvalDecisionId) ?? [])
        : [];
      const states = new Set(daily.map((e) => e.state));
      return {
        ...(s.basis
          ? {
              operation: daily.length
                ? {
                    ...s.basis,
                    bookId: daily[0]!.bookId,
                    state: states.has('ERROR')
                      ? ('ERROR' as const)
                      : states.size === 1
                        ? daily[0]!.state
                        : ('MULTIPLE' as const),
                    effects: daily.map((e) => ({
                      id: e.id,
                      journalId: e.journalId,
                    })),
                  }
                : accountingBasis(
                    s.basis,
                    matching[i]!,
                    journals,
                    actor.permissions.includes('finance.journal.read'),
                    s.invoiceApprovalId,
                  ),
            }
          : {}),
        ...(actor.permissions.includes('finance.journal.read') &&
        matching[i]!.some(
          (e) =>
            !e.journalId &&
            e.id &&
            (!currentFinanceFiscalRequest() ||
              e.fiscalPeriod?.bookId === currentFinanceFiscalRequest()?.bookId),
        )
          ? {
              pendingAccountingEvents: matching[i]!.filter(
                (e) =>
                  !e.journalId &&
                  e.id &&
                  (!currentFinanceFiscalRequest() ||
                    e.fiscalPeriod?.bookId ===
                      currentFinanceFiscalRequest()?.bookId),
              ).map((e) => ({
                id: e.id,
                state: e.lastError ? ('ERROR' as const) : ('PENDING' as const),
              })),
            }
          : {}),
        contracts: contracts.filter((c) => ids[i]!.includes(c.id)),
        journals: journals
          .filter(
            (j) =>
              daily.some((e) => e.journalId === j.id) ||
              matching[i]!.some((e) => e.journalId === j.id) ||
              (s.recordId &&
                !matching[i]!.some(
                  (e) => e.recordId === s.recordId && e.journalId,
                ) &&
                j.sourceKey === `${s.source}:${s.recordId}`),
          )
          .map((j) => ({
            id: j.id,
            bookId: j.bookId,
            periodId: j.periodId,
            number: j.number,
            auxiliaryNumber: journalAuxiliaryNumber(j.attributes),
            documentDate: j.documentDate,
            status: j.status,
          })),
      };
    });
  }

  brokerTransfers(
    items: {
      purchaseId: string | null;
      invoiceId: string | null;
      costId: string | null;
      requestId: string | null;
    }[],
    actor: AuthenticatedActor,
  ) {
    return this.resolve(
      items.map((r) =>
        r.purchaseId
          ? {
              source: 'RESERVATIONS',
              requestIds: [r.purchaseId],
              purchaseIds: [r.purchaseId],
            }
          : r.invoiceId
            ? { source: 'INVOICE', requestIds: [r.invoiceId] }
            : {
                source: 'TICKET',
                requestIds: r.requestId ? [r.requestId] : [],
              },
      ),
      actor,
    );
  }
  async inbox(items: readonly FinanceInboxItemV1[], actor: AuthenticatedActor) {
    const linkedItems = items.filter((item) => item.kind !== 'HR_REFERRAL');
    const sources = linkedItems.map((item): Source => {
      if (item.purchaseReview?.sourceType === 'TICKET')
        return {
          source: 'TICKET',
          recordId: item.sourceReference,
          requestIds: [item.sourceContextReference],
        };
      if (item.purchaseReview?.sourceType === 'SERVICE')
        return {
          source: 'RESERVATIONS',
          recordId: item.sourceReference,
          purchaseIds: [item.sourceReference],
          intakeIds: [item.sourceContextReference],
        };
      if (item.source === 'SALES')
        return {
          source: 'SALES',
          recordId: item.sourceReference,
          ...(item.kind === 'RECEIPT_VERIFICATION'
            ? { paymentIds: [item.sourceReference] }
            : {}),
          contractIds: [item.sourceContextReference],
        };
      if (item.source === 'RESERVATIONS') {
        const purchaseIds = item.reservationPurchase?.lines.map(
          (line) => line.purchaseId,
        ) ?? [item.sourceReference];
        return {
          source: 'RESERVATIONS',
          requestIds: purchaseIds,
          purchaseIds,
          intakeIds: [item.sourceContextReference],
        };
      }
      return {
        source:
          item.source === 'FINANCE' || item.source === 'HR'
            ? 'OPERATIONAL'
            : item.ticketPurchase
              ? 'TICKET'
              : 'INVOICE',
        requestIds: [item.sourceReference],
      };
    });
    const refs = await this.resolve(
      sources.map((source, i) => {
        const item = linkedItems[i]!;
        const basis = inboxBasis(item);
        const decision = (
          item.saleReview?.decisions ?? item.purchaseReview?.decisions
        )?.at(-1);
        return {
          ...source,
          ...(basis ? { basis } : {}),
          ...(decision?.action === 'APPROVE' &&
          decision.sourceVersion === item.sourceVersion
            ? { approvalDecisionId: decision.id }
            : {}),
          ...(item.purchaseApprovalId
            ? { invoiceApprovalId: item.purchaseApprovalId }
            : {}),
        };
      }),
      actor,
    );
    const byItem = new Map(linkedItems.map((item, i) => [item, refs[i]!]));
    return items.map((item) => ({
      ...item,
      references: byItem.get(item) ?? { contracts: [], journals: [] },
    }));
  }

  async history(
    items: readonly FinanceHistoryItemV1[],
    actor: AuthenticatedActor,
  ) {
    const refs = await this.resolve(
      items.map((item) => ({
        basis: historyBasis(item),
        source: item.source,
        recordId: item.id,
        requestIds: [item.requestId],
        ...(item.source === 'SALES' ? { paymentIds: [item.id] } : {}),
        ...(item.source === 'RESERVATIONS'
          ? { purchaseIds: [item.requestId] }
          : {}),
      })),
      actor,
    );
    return items.map((item, i) => ({
      ...item,
      ...(item.source === 'SALES' && refs[i]!.contracts.length === 1
        ? { requestId: refs[i]!.contracts[0]!.id }
        : {}),
      references: refs[i]!,
    }));
  }

  async events(
    items: { source: string; recordId: string; requestId: string }[],
    actor: AuthenticatedActor,
  ) {
    return this.resolve(
      items.map((item) => ({
        source: item.source,
        recordId: item.recordId,
        requestIds: [item.requestId],
      })),
      actor,
    );
  }
}
