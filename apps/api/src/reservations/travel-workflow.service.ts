import { FinanceContractWorkflow } from '../finance/operations/contract-workflow.service';
import { ContractCompanyScope } from '../sales/contract-company-scope.public';
import { reservationHasTransfer } from '@nora/contracts';
import { refreshWorkflowExecution } from './workflow-current-execution';
import { TicketPublicService } from '../ticket-catalog/ticket-public.service';
import { SalesOperationalAmendmentService } from '../sales/sales-operational-amendment.module';
import {
  reservationHotelStays,
  assertReservationTransferCounts,
  reservationTransferPassengerLimit,
  salesContractFlights,
  readLegacyServiceParties,
  reservationFlightOutputKey,
  isFloatingSalesContract,
} from '@nora/contracts';
import { NotificationsService } from '../notifications/notifications.service';
import { LegalEntitiesService } from '../legal-entities/legal-entities.service';
import { MasterOrganizationDirectory } from '../master-data/master-organization-directory';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  SalesReservationRequestV1,
  TravelWorkflowCommandV1,
  TravelWorkflowStateV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import { DatabaseService } from '../database/database.service';
import { ReservationMailService } from './reservation-mail.service';
import type { SignedReservationPdf } from './reservation-mail-pdf';
import {
  initialTravelWorkflow,
  transitionTravelWorkflow,
} from './travel-workflow';

@Injectable()
export class TravelWorkflowService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(LegalEntitiesService)
    private readonly entities: LegalEntitiesService,
    @Inject(MasterOrganizationDirectory)
    private readonly agencies: MasterOrganizationDirectory,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
    @Inject(SalesOperationalAmendmentService)
    private readonly amendments: SalesOperationalAmendmentService,
    @Optional()
    @Inject(TicketPublicService)
    private readonly tickets?: TicketPublicService,
    @Optional()
    @Inject(ReservationMailService)
    private readonly mail?: ReservationMailService,
    @Optional()
    @Inject(ContractCompanyScope)
    private readonly companyScope?: ContractCompanyScope,
    @Optional()
    @Inject(FinanceContractWorkflow)
    private readonly contractWorkflow?: FinanceContractWorkflow,
  ) {}
  /** Read-only document defaults; never manufacture a supplier confirmation. */
  async floatingDocumentOutput<
    T extends {
      snapshot: SalesReservationRequestV1;
      workflow: TravelWorkflowStateV1;
    },
  >(intake: T, actor: AuthenticatedActor): Promise<T> {
    if (
      !isFloatingSalesContract(intake.snapshot.serviceSelections) ||
      intake.workflow.supplierStatus === 'CANCELLED'
    )
      return intake;
    let branding = intake.workflow.branding;
    if (!branding) {
      const { data } = this.companyScope
        ? {
            data: {
              legalEntity: await this.companyScope.owner(
                intake.snapshot.contractId,
              ),
            },
          }
        : await this.entities.current(actor);
      if (!data.legalEntity)
        throw new BadRequestException('ابتدا شرکت صادرکننده را انتخاب کنید.');
      branding = {
        kind: 'OWN',
        referenceId: data.legalEntity.id,
        name: data.legalEntity.persianName,
        logoFileId: data.legalEntity.logoFileId,
        companyCode: data.legalEntity.code,
      };
    }
    return {
      ...intake,
      workflow: {
        ...intake.workflow,
        branding,
        voucherIssued:
          intake.workflow.voucherIssued ||
          Boolean(intake.snapshot.hotelSelection),
      },
    };
  }
  async detail(
    id: string,
    branchIds: readonly string[],
    currentOutput: boolean | 'preview' = false,
  ) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundException();
    const row = await this.database.client.reservationIntake.findFirst({
      where: { id, branchId: { in: [...branchIds] } },
      include: {
        ticketDocuments: true,
        workflowRevisions: { orderBy: { version: 'desc' }, take: 1 },
        arrangements: { orderBy: { version: 'desc' }, take: 1 },
      },
    });
    if (!row) throw new NotFoundException('درخواست یافت نشد.');
    let workflow = row.workflowRevisions[0]?.state as unknown as
      TravelWorkflowStateV1 | undefined;
    if (
      this.companyScope &&
      (!workflow?.branding || workflow.branding.kind === 'OWN')
    ) {
      const owner = await this.companyScope.owner(row.contractId);
      workflow = {
        ...(workflow ?? initialTravelWorkflow()),
        branding: {
          ...workflow?.branding,
          kind: 'OWN',
          referenceId: owner.id,
          name: owner.persianName,
          logoFileId: owner.logoFileId,
          companyCode: owner.code,
        },
      };
    }
    const arrangement = row.arrangements[0];
    const original = row.snapshot as unknown as SalesReservationRequestV1;
    const saved = currentOutput
      ? await this.amendments.currentExecution(
          this.database.client,
          original,
          branchIds,
          currentOutput === 'preview',
        )
      : original;
    const snapshot = this.tickets?.currentSelections
      ? {
          ...saved,
          ticketSelections: await this.tickets.currentSelections(
            saved.ticketSelections ?? [],
            row.branchId,
          ),
        }
      : saved;
    return {
      ticketDocuments: (row.ticketDocuments ?? []).map((doc) => ({
        customerId: doc.customerId,
        number: doc.number,
        source: doc.source as 'AUTO' | 'MANUAL',
        issuedAt: doc.issuedAt.toISOString(),
      })),
      contractEditVersion: currentOutput
        ? snapshot.contractVersion
        : await this.amendments.versionFor(
            this.database.client,
            row.contractId,
            branchIds,
          ),
      salesOwnerUserId: row.salesOwnerUserId,
      id: row.id,
      requestId: row.requestId,
      contractId: row.contractId,
      contractVersion: snapshot.contractVersion,
      branchId: row.branchId,
      status: 'QUEUED' as const,
      receivedAt: row.receivedAt.toISOString(),
      snapshot,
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
                  (id): id is string => typeof id === 'string',
                )
              : [],
            reason: arrangement.reason,
            updatedAt: arrangement.updatedAt.toISOString(),
            updatedByUserId: arrangement.updatedByUserId,
          }
        : null,
      workflow: currentOutput
        ? refreshWorkflowExecution(
            workflow ?? initialTravelWorkflow(),
            original,
            snapshot,
          )
        : (workflow ?? initialTravelWorkflow()),
    };
  }
  async contractVersions(id: string, branchIds: readonly string[]) {
    const intake = await this.detail(id, branchIds);
    return this.database.client.reservationIntake.findMany({
      where: {
        contractId: intake.contractId,
        branchId: { in: [...branchIds] },
      },
      orderBy: { contractVersion: 'desc' },
      select: { id: true, contractVersion: true, receivedAt: true },
      take: 100,
    });
  }
  async history(id: string, branchIds: readonly string[]) {
    await this.detail(id, branchIds);
    return this.database.client.reservationWorkflowRevision.findMany({
      where: { intakeId: id },
      orderBy: { version: 'desc' },
      take: 100,
      select: { version: true, state: true, createdAt: true },
    });
  }
  async forContract(
    contractId: string,
    branchIds: readonly string[],
    currentOutput: true | 'preview' = true,
  ) {
    const row = await this.database.client.reservationIntake.findFirst({
      where: { contractId, branchId: { in: [...branchIds] } },
      orderBy: { contractVersion: 'desc' },
    });
    if (!row)
      throw new NotFoundException('درخواست هنوز به رزرواسیون نرسیده است.');
    return this.detail(row.id, branchIds, currentOutput);
  }
  async update(
    id: string,
    command: TravelWorkflowCommandV1,
    actor: AuthenticatedActor,
    pdf?: SignedReservationPdf,
  ) {
    if (!actor.permissions.includes('reservations.documents.manage'))
      throw new ForbiddenException('مجوز عملیات مدارک وجود ندارد.');
    const currentOutput = [
      'SUPPLIER_FORM_SETTINGS',
      'VOUCHER_SETTINGS',
      'REQUEST_SUPPLIER',
      'CONFIRM_SUPPLIER',
      'ISSUE_VOUCHER',
      'TICKET_FLIGHT_NUMBERS',
    ].includes(command?.action);
    const intake = await this.detail(id, actor.branchIds, currentOutput);
    const email =
      command?.action === 'REQUEST_SUPPLIER'
        ? await (async () => {
            if (!this.mail)
              throw new BadRequestException(
                'اتصال ایمیل رزرواسیون شرکت هنوز آماده نشده است.',
              );
            const { data } = this.companyScope
              ? {
                  data: {
                    legalEntity: await this.companyScope.owner(
                      intake.snapshot.contractId,
                    ),
                  },
                }
              : await this.entities.current(actor);
            return this.mail.prepare(
              intake.workflow,
              command,
              actor,
              intake.branchId,
              intake.snapshot.contractNumber,
              data.legalEntity?.id,
              pdf,
              id,
            );
          })()
        : undefined;
    let branding: TravelWorkflowStateV1['branding'] = null;
    if (command?.action === 'BRANDING') {
      const ticketWithoutLogo = command.branding?.ticketWithoutLogo;
      const voucherWithoutLogo = command.branding?.voucherWithoutLogo;
      if (
        [ticketWithoutLogo, voucherWithoutLogo].some(
          (value) => value !== undefined && typeof value !== 'boolean',
        )
      )
        throw new BadRequestException('سربرگ معتبر انتخاب کنید.');
      if (command.branding?.kind === 'OWN') {
        const { data } = this.companyScope
          ? {
              data: {
                legalEntity: await this.companyScope.owner(
                  intake.snapshot.contractId,
                ),
              },
            }
          : await this.entities.current(actor);
        if (!data.legalEntity)
          throw new BadRequestException('ابتدا شرکت صادرکننده را انتخاب کنید.');
        branding = {
          kind: 'OWN',
          referenceId: data.legalEntity.id,
          name: data.legalEntity.persianName,
          logoFileId: data.legalEntity.logoFileId,
          companyCode: data.legalEntity.code,
        };
      } else if (
        command.branding?.kind === 'AGENCY' &&
        /^[0-9a-f-]{36}$/i.test(command.branding.referenceId ?? '')
      ) {
        const agency = await this.agencies.agencyReference(
          command.branding.referenceId!,
        );
        if (!agency?.isActive || !agency.logoFileReference)
          throw new BadRequestException(
            'آژانس فعال دارای لوگو را انتخاب کنید.',
          );
        branding = {
          kind: 'AGENCY',
          referenceId: agency.id,
          name: agency.displayName,
          logoFileId: agency.logoFileReference,
        };
      } else throw new BadRequestException('سربرگ معتبر انتخاب کنید.');
    }
    const result = await this.database.client.$transaction(
      async (tx) => {
        await tx.$queryRaw(
          Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${id}, 0))`,
        );
        let issueOnSupplierConfirmation = true;
        if (
          ['REQUEST_SUPPLIER', 'CONFIRM_SUPPLIER', 'ISSUE_VOUCHER'].includes(
            command.action,
          )
        ) {
          const finance = await this.contractWorkflow?.assertOperation(
            tx,
            intake.contractId,
            command.action === 'ISSUE_VOUCHER' ? 'ISSUE' : 'RESERVATION',
            actor,
          );
          issueOnSupplierConfirmation = !finance;
        }
        if (command.action === 'CANCEL' || command.action === 'REOPEN') {
          await this.contractWorkflow?.assertStaffScope(
            tx,
            intake.contractId,
            actor,
          );
          await this.contractWorkflow?.assertReservationCancellation(
            tx,
            intake.contractId,
            command.action,
          );
        }
        const revision = await tx.reservationWorkflowRevision.findFirst({
          where: { intakeId: id },
          orderBy: { version: 'desc' },
        });
        const state = revision
          ? (revision.state as unknown as TravelWorkflowStateV1)
          : initialTravelWorkflow();
        if (state.version !== command?.expectedVersion)
          throw new ConflictException(
            'اطلاعات هم‌زمان تغییر کرده است؛ دوباره بارگذاری کنید.',
          );
        if (command.action === 'TABLE_STATUS')
          await this.amendments.assertActive(
            tx,
            intake.contractId,
            actor.branchIds,
          );
        let next: TravelWorkflowStateV1;
        try {
          if (command.action === 'SUPPLIER_FORM_SETTINGS')
            assertReservationTransferCounts(
              command.voucherSettings?.hotelTransferCounts,
              reservationTransferPassengerLimit(
                intake.snapshot,
                command.hotelStayKey,
              ),
            );
          next = transitionTravelWorkflow(
            currentOutput ? intake.workflow : state,
            command,
            intake.snapshot.passengerIds,
            command.action === 'TICKET_FLIGHT_NUMBERS'
              ? salesContractFlights(
                  intake.snapshot.serviceSelections,
                  intake.snapshot.ticketSelections ?? [],
                ).map((f) =>
                  reservationFlightOutputKey(f.serviceClientKey, f.offerId),
                )
              : [],
            command.action === 'SUPPLIER_FORM_SETTINGS' &&
              intake.snapshot.passengerIds.length === 0 &&
              (intake.snapshot.serviceSelections.some(
                (service) => service.metadata?.legacyContractV1 === true,
              ) ||
                readLegacyServiceParties(intake.snapshot.serviceSelections) !==
                  null),
            reservationHotelStays(intake.snapshot).map((stay) => stay.key),
            true,
            reservationHasTransfer(intake.snapshot),
            issueOnSupplierConfirmation,
          );
        } catch (error) {
          throw new BadRequestException(
            error instanceof Error ? error.message : 'عملیات نامعتبر',
          );
        }
        if (command.action === 'CANCEL' || command.action === 'REOPEN') {
          if (!this.tickets)
            throw new ConflictException(
              'بلیط انتخاب‌شده تغییر کرده یا قابل رزرو نیست.',
            );
          const latest = await tx.reservationIntake.findFirst({
            where: { contractId: intake.contractId, branchId: intake.branchId },
            orderBy: { contractVersion: 'desc' },
            select: { id: true },
          });
          if (latest?.id !== id)
            throw new ConflictException(
              'اطلاعات هم‌زمان تغییر کرده است؛ دوباره بارگذاری کنید.',
            );
          await this.amendments.assertActive(
            tx,
            intake.contractId,
            actor.branchIds,
          );
          if (command.action === 'CANCEL')
            await this.tickets.releaseContract(intake.contractId, tx);
          else {
            const snapshot = await this.amendments.currentExecution(
              tx,
              intake.snapshot,
              actor.branchIds,
            );
            if (
              snapshot.selectedTicketOfferIds?.length &&
              !snapshot.ticketSelections?.length
            )
              throw new ConflictException(
                'بلیط انتخاب‌شده تغییر کرده یا قابل رزرو نیست.',
              );
            await this.tickets.restoreContract(
              tx,
              intake.contractId,
              intake.branchId,
              snapshot.ticketSelections ?? [],
            );
          }
        }
        if (branding)
          next.branding = {
            ...branding,
            ...(command.branding?.ticketWithoutLogo === true ||
            (command.branding?.ticketWithoutLogo === undefined &&
              state.branding?.ticketWithoutLogo === true)
              ? { ticketWithoutLogo: true }
              : {}),
            ...(command.branding?.voucherWithoutLogo === true ||
            (command.branding?.voucherWithoutLogo === undefined &&
              state.branding?.voucherWithoutLogo === true)
              ? { voucherWithoutLogo: true }
              : {}),
          };
        if (
          ['REQUEST_SUPPLIER', 'CONFIRM_SUPPLIER', 'ISSUE_VOUCHER'].includes(
            command.action,
          ) &&
          !next.branding
        )
          throw new BadRequestException('ابتدا سربرگ خروجی را ثبت کنید.');
        if (
          next.voucherIssued &&
          (command.action === 'ISSUE_VOUCHER' ||
            command.action === 'CONFIRM_SUPPLIER')
        ) {
          // Both commands atomically issue the voucher. The rendered hotel pages
          // cover the current execution snapshot unless hotel output was disabled.
          next.issuedHotelStays =
            next.voucherSettings?.flags?.hotel === false
              ? []
              : reservationHotelStays(intake.snapshot).map(
                  ({ key, hotel }) => ({
                    key,
                    hotelId: hotel.hotelId,
                    checkInDate: hotel.checkInDate,
                    checkOutDate: hotel.checkOutDate,
                  }),
                );
        }
        if (command.action === 'REOPEN') delete next.issuedHotelStays;
        next.updatedAt = new Date().toISOString();
        next.updatedByUserId = actor.userId;
        if (
          command.action === 'TABLE_STATUS' &&
          command.tableFlag &&
          next.tableFlags?.[command.tableFlag]
        ) {
          next.tableFlags[command.tableFlag]!.updatedAt = next.updatedAt;
          next.tableFlags[command.tableFlag]!.updatedByUserId = actor.userId;
        }
        const savedRevision = await tx.reservationWorkflowRevision.create({
          data: {
            intakeId: id,
            version: next.version,
            state: next as unknown as Prisma.InputJsonValue,
            actorUserId: actor.userId,
          },
        });
        if (email) await this.mail!.enqueue(tx, email, savedRevision.id);
        if (
          intake.salesOwnerUserId &&
          ((next.voucherIssued && !state.voucherIssued) ||
            ['CANCEL', 'REOPEN'].includes(command.action))
        )
          await this.notifications.createWithinTransaction(tx, {
            recipientUserIds: [intake.salesOwnerUserId],
            actorUserId: actor.userId,
            sourceModule: 'reservations',
            eventType:
              command.action === 'CANCEL'
                ? 'CANCEL'
                : command.action === 'REOPEN'
                  ? 'REOPEN'
                  : 'ISSUE_VOUCHER',
            title:
              command.action === 'CANCEL'
                ? 'ابطال درخواست رزرواسیون'
                : command.action === 'REOPEN'
                  ? 'لغو ابطال درخواست رزرواسیون'
                  : 'واچر صادر شد',
            message: `قرارداد ${intake.snapshot.contractNumber}؛ ${next.note}`,
            entityType: 'sales_contract',
            entityId: intake.contractId,
            href: '/sales',
          });
        return next;
      },
      command.action === 'CANCEL' || command.action === 'REOPEN'
        ? { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
        : undefined,
    );
    // A rejected/rolled-back transaction must never wake the SMTP dispatcher.
    if (email) this.mail!.wake();
    return result;
  }
}
