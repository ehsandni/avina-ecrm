import { FinanceContractCases } from '../finance/operations/contract-cases.service';
import { FinanceContractWorkflow } from '../finance/operations/contract-workflow.service';
import { FinanceContractWorkflowModule } from '../finance/operations/contract-workflow.module';
import { reservationHasTransfer } from '@nora/contracts';
import { ReservationMailService } from './reservation-mail.service';
import { FileInterceptor } from '@nestjs/platform-express';
import { UploadedFile } from '@nestjs/common';
import {
  reservationPurchaseRegistered,
  reservationPurchasesComplete,
} from './reservation-purchase-completion';
import { isFloatingSalesContract } from '@nora/contracts';
import { TravisSandboxService } from '../integrations/insurance/travis-sandbox.service';
import { PurchaseFxModule } from '../finance/purchase-fx/purchase-fx.service';
import { validateSupplierFormPrices } from './voucher-settings';
import { SystemManagementModule } from '../system-management/system-management.module';
import { InsuranceSettingsService } from '../integrations/insurance/insurance-settings';
import { ReservationInsuranceController } from './insurance/insurance.controller';
import { ReservationInsuranceService } from './insurance/insurance.service';
import { InsuranceAutomation } from './insurance/insurance-automation';
import { InsuranceApplicantCrypto } from './insurance/insurance-applicant.crypto';
import { StandaloneInsuranceService } from './insurance/standalone-insurance.service';
import { StandaloneInsuranceController } from './insurance/standalone-insurance.controller';
import { InsuranceDocumentsController } from './insurance/insurance-documents.controller';
import { NotificationsModule } from '../notifications/notifications.module';
import { reservationOutputPassengers } from './reservation-passenger-output';
import {
  BrokerPurchaseHistory,
  BrokerPurchaseHistoryController,
} from './broker-purchase-history';
import {
  ReservationHotelSavingsService,
  ReservationHotelSavingsController,
} from './reservation-hotel-savings.service';
import { FinanceTicketCostModule } from '../finance/finance-ticket-cost.module';
import { FinanceTicketCostService } from '../finance/ticket-cost/finance-ticket-cost.service';
import {
  parsePurchaseQuery,
  purchaseFlightFacts,
  type PurchaseQueryInput,
} from './reservation-purchase-query';
import { issuedColumns, issuedValues } from './issued-ticket-report';
import { buildIssuedTicketWorkbook } from './issued-ticket-workbook';
import { buildServiceReportWorkbook } from './service-report-workbook';
import { ReservationTicketDocumentsService } from './reservation-ticket-documents';
import { IssuedDocumentReportController } from './issued-document-report.controller';
import {
  SalesReservationTableModule,
  SalesReservationTableService,
} from '../sales/sales-reservation-table.module';
import { Optional } from '@nestjs/common';
import { ReservationOperationInterceptor } from './reservation-operation.interceptor';
import { ParseUUIDPipe } from '@nestjs/common';
import { SalesOperationalAmendmentModule } from '../sales/sales-operational-amendment.module';
import { PassengerCorrectionModule } from '../sales/corrections/passenger-correction.module';
import { CustomersModule } from '../customers/customers.module';
import { CustomerService } from '../customers/customer.service';
import { IamService } from '../iam/iam.service';
import { DocumentsModule } from '../documents/documents.module';
import { PermissionGuard } from '../iam/permission.guard';
import {
  ReservationPassengerFilesController,
  ReservationPassengerFilesService,
} from './reservation-passenger-files';
import { HotelRatesModule } from './hotel-rates.module';
import { LegalEntitiesModule } from '../legal-entities/legal-entities.module';
import { TicketRuntimeModule } from '../ticket-catalog/ticket-runtime.module';
import { MasterDataModule } from '../master-data/master-data.module';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';
import { TravelWorkflowService } from './travel-workflow.service';
import {
  FinanceDeliveryModule,
  FinanceDeliveryService,
} from '../finance/document-delivery/finance-delivery.module';
import type {
  FinanceSupplierPaymentCommandV1,
  ReservationServicePurchaseInputV1,
  ReservationPurchaseBatchInputV1,
  TravelWorkflowCommandV1,
  TravelWorkflowStateV1,
} from '@nora/contracts';
import {
  Body,
  Controller,
  Headers,
  Param,
  Post,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
  Get,
  Header,
  StreamableFile,
  Inject,
  Module,
  Patch,
  Req,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { ReservationArrangementUpdateV1 } from '@nora/contracts';
import { IamModule } from '../iam/iam.module';
import { AuthGuard } from '../iam/auth.guard';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { ReservationsPublicService } from './reservations-public.service';
import { ReservationHotelPurchaseService } from './reservation-hotel-purchase.service';
import type { ReservationHotelPurchaseInputV1 } from '@nora/contracts';
import { ReservationServicePurchaseService } from './reservation-service-purchase.service';
import {
  ReservationManifestBatchController,
  ReservationManifestController,
  ReservationManifestService,
} from './reservation-manifest';

@Controller('reservations/requests')
@UseGuards(AuthGuard)
@UseInterceptors(ReservationOperationInterceptor)
export class ReservationRequestsController {
  constructor(
    @Inject(ReservationsPublicService)
    private readonly service: ReservationsPublicService,
    @Inject(ReservationHotelPurchaseService)
    private readonly hotelPurchase: ReservationHotelPurchaseService,
    @Inject(ReservationServicePurchaseService)
    private readonly servicePurchase: ReservationServicePurchaseService,
    @Inject(TravelWorkflowService)
    private readonly workflow: TravelWorkflowService,
    @Inject(FinanceDeliveryService)
    private readonly delivery: FinanceDeliveryService,
    @Inject(CustomerService) private readonly customers: CustomerService,
    @Inject(IamService) private readonly iam: IamService,
    @Optional()
    @Inject(SalesReservationTableService)
    private readonly table?: SalesReservationTableService,
    @Optional()
    @Inject(ReservationTicketDocumentsService)
    private readonly ticketDocuments?: ReservationTicketDocumentsService,
    @Optional()
    @Inject(MasterTravelDirectory)
    private readonly directory?: MasterTravelDirectory,
    @Optional()
    @Inject(FinanceTicketCostService)
    private readonly flightCosts?: FinanceTicketCostService,
    @Optional()
    @Inject(FinanceContractCases)
    private readonly cases?: FinanceContractCases,
    @Optional()
    @Inject(FinanceContractWorkflow)
    private readonly financialWorkflow?: FinanceContractWorkflow,
  ) {}
  @Get('issued-tickets')
  @Header('Cache-Control', 'private, no-store')
  issuedTickets(
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!this.ticketDocuments) throw new NotFoundException();
    return this.ticketDocuments.report(query, req.actor!);
  }
  @Get('service-report')
  @Header('Cache-Control', 'private, no-store')
  serviceReport(
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!this.ticketDocuments) throw new NotFoundException();
    return this.ticketDocuments.serviceReport(query, req.actor!);
  }
  @Get('service-report/export')
  @Header('Cache-Control', 'private, no-store')
  async serviceReportExport(
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!this.ticketDocuments) throw new NotFoundException();
    const { data } = await this.ticketDocuments.serviceReport(
      query,
      req.actor!,
    );
    return new StreamableFile(
      buildServiceReportWorkbook(data, {
        hotelOnly: query.serviceKind === 'HOTEL',
      }),
      {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        disposition: 'attachment; filename="service-report.xlsx"',
      },
    );
  }
  @Get('purchases')
  @Header('Cache-Control', 'private, no-store')
  async purchaseInbox(
    @Req() req: AuthenticatedRequest,
    @Query() query: PurchaseQueryInput,
  ) {
    if (!req.actor.permissions.includes('reservations.read'))
      throw new ForbiddenException();
    parsePurchaseQuery(query);
    const canReadFlights = req.actor.permissions.some((p) =>
      [
        'procurement.read.own',
        'procurement.read.unit',
        'procurement.read.all',
        'procurement.quote.manage',
      ].includes(p),
    );
    const flights =
      canReadFlights && this.flightCosts
        ? purchaseFlightFacts(
            (await this.flightCosts.purchaseInbox(req.actor)).data,
          )
        : undefined;
    const result = await this.service.purchaseInbox(
      req.actor.branchIds,
      query,
      flights,
    );
    return {
      version: 1,
      ...result,
      meta: {
        ...result.meta,
        canRecord: req.actor.permissions.includes(
          'reservations.hotel_purchase.write',
        ),
      },
    };
  }
  @Get('issued-tickets/export')
  @Header('Cache-Control', 'private, no-store')
  async issuedTicketsExport(
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!this.ticketDocuments) throw new NotFoundException();
    const { data } = await this.ticketDocuments.report(query, req.actor!);
    return new StreamableFile(
      buildIssuedTicketWorkbook(
        issuedValues(data),
        issuedColumns.map(([, label]) => label),
      ),
      {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        disposition: 'attachment; filename="issued-tickets.xlsx"',
      },
    );
  }
  @Get(':id/voucher-brokers')
  @Header('Cache-Control', 'private, no-store')
  async voucherBrokers(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Query('search') search = '',
    @Query('page') page = '1',
  ) {
    if (!req.actor.permissions.includes('reservations.read'))
      throw new ForbiddenException();
    await this.workflow.detail(id, req.actor.branchIds);
    const pageNumber = Number(page);
    if (
      !Number.isSafeInteger(pageNumber) ||
      pageNumber < 1 ||
      pageNumber > 1000
    )
      throw new BadRequestException('صفحه معتبر نیست.');
    return this.directory!.voucherBrokers(search.slice(0, 100), pageNumber);
  }

  @Get(':id/voucher-currencies')
  @Header('Cache-Control', 'private, no-store')
  async voucherCurrencies(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Query('page') page = '1',
  ) {
    if (!req.actor.permissions.includes('reservations.read'))
      throw new ForbiddenException();
    await this.workflow.detail(id, req.actor.branchIds);
    const pageNumber = Number(page);
    if (
      !Number.isSafeInteger(pageNumber) ||
      pageNumber < 1 ||
      pageNumber > 1000
    )
      throw new BadRequestException('صفحه معتبر نیست.');
    if (!this.directory) throw new NotFoundException();
    return this.directory.voucherCurrencies(pageNumber);
  }

  @Get(':id/voucher-brokers/:brokerId/leaders')
  @Header('Cache-Control', 'private, no-store')
  async voucherLeaders(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('brokerId', ParseUUIDPipe) brokerId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('reservations.read'))
      throw new ForbiddenException();
    await this.workflow.detail(id, req.actor.branchIds);
    return this.directory!.voucherLeaders(brokerId);
  }

  @Get(':id/voucher-brokers/:brokerId/leaders/:leaderId/contact')
  @Header('Cache-Control', 'private, no-store')
  async voucherLeaderContact(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('brokerId', ParseUUIDPipe) brokerId: string,
    @Param('leaderId', ParseUUIDPipe) leaderId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('reservations.documents.manage'))
      throw new ForbiddenException();
    await this.workflow.detail(id, req.actor.branchIds);
    return this.directory!.voucherLeaderContact(brokerId, leaderId, req.actor);
  }

  @Post(':id/voucher-brokers/:brokerId/leaders')
  @Header('Cache-Control', 'private, no-store')
  async addVoucherLeader(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('brokerId', ParseUUIDPipe) brokerId: string,
    @Body() input: { name?: unknown; phone?: unknown },
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('reservations.documents.manage'))
      throw new ForbiddenException();
    const intake = await this.workflow.detail(id, req.actor.branchIds);
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    const phone = typeof input?.phone === 'string' ? input.phone.trim() : '';
    if (!name || name.length > 160 || !/^\+?[0-9\s().-]{7,30}$/.test(phone))
      throw new BadRequestException('نام و شمارهٔ معتبر تورلیدر لازم است.');
    return this.directory!.addVoucherLeader(
      brokerId,
      intake.snapshot.hotelSelection?.cityId,
      name,
      phone,
      req.actor,
    );
  }

  @Get(':id/ticket-documents')
  @Header('Cache-Control', 'private, no-store')
  async ticketDocumentChoices(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return { data: await this.ticketDocuments!.choices(id, req.actor) };
  }
  @Patch(':id/ticket-documents')
  @Header('Cache-Control', 'private, no-store')
  async issueTicketDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @Body()
    input: { customerId?: unknown; number?: unknown; expectedNumber?: unknown },
    @Req() req: AuthenticatedRequest,
  ) {
    return { data: await this.ticketDocuments!.issue(id, input, req.actor) };
  }
  @Get('delivery-queue')
  @Header('Cache-Control', 'private, no-store')
  async deliveryQueue(
    @Req() req: AuthenticatedRequest,
    @Query('contractNumber') contractNumber?: string,
  ) {
    if (!req.actor.permissions.includes('finance.financial_release.read'))
      throw new ForbiddenException();
    const rows = await this.service.list(req.actor.branchIds, {
      actor: req.actor,
      contractNumber,
    });
    return {
      data: await Promise.all(
        rows.map(async (row) => ({
          id: row.id,
          contractNumber: row.snapshot.contractNumber,
          delivery: await this.delivery.read(row.id, req.actor),
          supplierPurchases: await this.delivery.supplierPurchaseGate(row.id),
        })),
      ),
    };
  }

  @Get(':id/operation-summary')
  @Header('Cache-Control', 'private, no-store')
  async operationSummary(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('reservations.read'))
      throw new ForbiddenException();
    const intake = await this.workflow.detail(id, req.actor.branchIds);
    const [delivery, recorded, historical, correction] = await Promise.all([
      this.delivery.read(id, req.actor),
      this.iam.latestReservationOperation(id, intake.branchId, req.actor),
      this.service.lastRecordedOperation(id, req.actor.branchIds),
      this.table?.latestContractCorrection(
        intake.contractId,
        intake.branchId,
        req.actor,
      ) ?? null,
    ]);
    const latest = [recorded, historical, correction]
      .filter((row) => row !== null)
      .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0];
    const ids = [delivery.updatedByUserId, latest?.actorUserId].filter(
      (value): value is string => typeof value === 'string',
    );
    const names = await this.iam.reservationResponsibilityNames(
      ids,
      intake.branchId,
      req.actor,
    );
    return {
      data: {
        delivery: {
          approved: delivery.approved,
          updatedAt: delivery.updatedAt,
          actorName: delivery.updatedByUserId
            ? (names.get(delivery.updatedByUserId) ?? null)
            : null,
        },
        lastOperation: latest
          ? {
              occurredAt: latest.occurredAt.toISOString(),
              actorName: latest.actorUserId
                ? (names.get(latest.actorUserId) ?? null)
                : null,
            }
          : null,
      },
    };
  }
  @Get(':id/finance-general-details')
  @Header('Cache-Control', 'private, no-store')
  async financeGeneralDetails(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('finance.read'))
      throw new ForbiddenException();
    const intake = await this.workflow.detail(id, req.actor.branchIds);
    if (!this.table) throw new NotFoundException();
    return {
      data: {
        ...intake,
        contractDetails: await this.table.generalDetails(
          intake.contractId,
          req.actor,
        ),
      },
    };
  }
  @Get(':id/general-details')
  @Header('Cache-Control', 'private, no-store')
  async generalDetails(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('reservations.read'))
      throw new ForbiddenException();
    const intake = await this.workflow.detail(id, req.actor.branchIds);
    if (!this.table) throw new NotFoundException();
    return {
      data: await this.table.generalDetails(intake.contractId, req.actor),
    };
  }
  @Post(':id/finance-review')
  async submitFinance(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Body() input: Parameters<FinanceContractCases['submit']>[1],
  ) {
    if (
      !this.cases ||
      !req.actor.permissions.includes('reservations.documents.manage')
    )
      throw new ForbiddenException();
    const intake = await this.workflow.detail(id, req.actor.branchIds);
    return {
      data: await this.cases.submit(intake.contractId, input, req.actor),
    };
  }
  @Get(':id/workflow')
  @Header('Cache-Control', 'private, no-store')
  async workflowDetail(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Query('historical') historical?: string,
  ) {
    if (!req.actor.permissions.includes('reservations.read'))
      throw new ForbiddenException();
    const savedIntake = await this.workflow.detail(
      id,
      req.actor.branchIds,
      historical === '1' ? false : 'preview',
    );
    const floatingOutput =
      historical !== '1' &&
      savedIntake.requestId !== savedIntake.contractId &&
      isFloatingSalesContract(savedIntake.snapshot.serviceSelections);
    let intake = floatingOutput
      ? await this.workflow.floatingDocumentOutput(savedIntake, req.actor)
      : savedIntake;
    const delivery = await this.delivery.read(id, req.actor);
    if (
      floatingOutput &&
      delivery.approved &&
      this.ticketDocuments &&
      intake.workflow.supplierStatus !== 'CANCELLED'
    )
      intake = {
        ...intake,
        ticketDocuments: await this.ticketDocuments.issueFloatingForDelivery(
          intake,
          req.actor,
        ),
      };
    const summaries = this.table
      ? await this.table.read([intake.contractId], req.actor)
      : new Map();
    return {
      data: {
        ...intake,
        financeCase: await this.financialWorkflow?.reservationCaseContext(
          intake.contractId,
          req.actor,
        ),
        contractPartyName:
          summaries.get(intake.contractId)?.contractPartyName ?? null,
        outputPassengers: await reservationOutputPassengers(
          intake.snapshot,
          this.customers,
          req.actor,
        ),
      },
      delivery,
    };
  }
  @Get(':id/contract-versions')
  async contractVersions(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('reservations.read'))
      throw new ForbiddenException();
    return {
      data: await this.workflow.contractVersions(id, req.actor.branchIds),
    };
  }
  @Get(':id/workflow/history')
  @Header('Cache-Control', 'private, no-store')
  async workflowHistory(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('reservations.read'))
      throw new ForbiddenException();
    return { data: await this.workflow.history(id, req.actor.branchIds) };
  }
  @Post(':id/supplier-email')
  @Header('Cache-Control', 'private, no-store')
  @UseInterceptors(
    FileInterceptor('pdf', {
      limits: { fileSize: 10_000_000, files: 1, fields: 2, fieldSize: 1024 },
    }),
  )
  async sendSupplierPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { expectedVersion?: string; hotelStayKey?: string },
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Headers('x-reservation-pdf-signature') signature: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    const expectedVersion = Number(body.expectedVersion);
    if (
      !file ||
      !signature ||
      !/^\d+$/.test(body.expectedVersion ?? '') ||
      !Number.isSafeInteger(expectedVersion)
    )
      throw new BadRequestException(
        'PDF معتبر فرم رزرواسیون برای ارسال دریافت نشد.',
      );
    return {
      data: await this.workflow.update(
        id,
        {
          action: 'REQUEST_SUPPLIER',
          expectedVersion,
          ...(body.hotelStayKey ? { hotelStayKey: body.hotelStayKey } : {}),
          note: 'ثبت ارسال فرم رزرواسیون به کارگزار',
        },
        req.actor,
        { bytes: file.buffer, signature },
      ),
    };
  }
  @Patch(':id/workflow')
  @Header('Cache-Control', 'private, no-store')
  async workflowUpdate(
    @Param('id') id: string,
    @Body() input: TravelWorkflowCommandV1,
    @Req() req: AuthenticatedRequest,
  ) {
    if (
      input.action === 'SUPPLIER_FORM_SETTINGS' &&
      input.voucherSettings?.hotelTransferReturn
    ) {
      await this.workflow.detail(id, req.actor.branchIds);
      const quote = input.voucherSettings.hotelTransferReturn;
      try {
        validateSupplierFormPrices({ transferPp: quote });
        if (
          quote.brokerId !== undefined &&
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            quote.brokerId,
          )
        )
          throw Error();
      } catch {
        throw new BadRequestException('جدول قیمت فرم رزرواسیون معتبر نیست.');
      }
      await this.directory!.currencyReference(quote.currencyCode);
      if (quote.brokerId)
        quote.brokerName = await this.directory!.voucherBrokerName(
          quote.brokerId,
        );
    }
    if (
      input.action === 'SUPPLIER_FORM_SETTINGS' &&
      input.voucherSettings?.hotelRoomPrices
    ) {
      await this.workflow.detail(id, req.actor.branchIds);
      await this.directory!.currencyReference(
        input.voucherSettings.hotelRoomPrices.currencyCode,
      );
    }
    if (
      input.action === 'SUPPLIER_FORM_SETTINGS' &&
      input.voucherSettings?.supplierFormPrices !== undefined
    ) {
      await this.workflow.detail(id, req.actor.branchIds);
      let prices: ReturnType<typeof validateSupplierFormPrices>;
      try {
        prices = validateSupplierFormPrices(
          input.voucherSettings.supplierFormPrices,
        );
      } catch {
        throw new BadRequestException('جدول قیمت فرم رزرواسیون معتبر نیست.');
      }
      for (const currency of new Set(
        Object.entries(prices ?? {}).flatMap(([key, price]) =>
          key !== 'ratio' && price.currencyCode ? [price.currencyCode] : [],
        ),
      ))
        await this.directory!.currencyReference(currency);
    }
    if (
      ['VOUCHER_SETTINGS', 'SUPPLIER_FORM_SETTINGS'].includes(input.action) &&
      input.voucherSettings?.brokerId
    ) {
      const context = await this.workflow.detail(id, req.actor.branchIds);
      const settings = input.voucherSettings;
      const previous = context.workflow.voucherSettings;
      if (
        input.action === 'VOUCHER_SETTINGS' &&
        !Object.hasOwn(settings, 'transferDetailsOverride') &&
        previous?.brokerId === settings.brokerId &&
        previous?.leaderId === settings.leaderId
      ) {
        if (
          !Object.hasOwn(settings, 'transferBrokerId') &&
          previous?.transferBrokerId
        ) {
          settings.transferBrokerId = previous.transferBrokerId;
        }
        if (previous?.transferDetailsOverride !== undefined)
          settings.transferDetailsOverride = previous.transferDetailsOverride;
      }
      const brokerId = settings.brokerId!;
      const brokerName = await this.directory!.voucherBrokerName(brokerId);
      settings.text.broker = brokerName;
      const transferBrokerId = settings.transferBrokerId ?? brokerId;
      if (settings.transferBrokerId) {
        settings.transferBrokerName =
          await this.directory!.voucherBrokerName(transferBrokerId);
      } else {
        delete settings.transferBrokerName;
      }
      const manual =
        input.action === 'VOUCHER_SETTINGS' &&
        settings.transferDetailsOverride === true;
      if (
        (manual || settings.transferBrokerId) &&
        !req.actor.permissions.includes('reservations.documents.manage')
      )
        throw new ForbiddenException();
      if (settings.leaderId) {
        if (!req.actor.permissions.includes('reservations.documents.manage'))
          throw new ForbiddenException();
        const { data: leader } = await this.directory!.voucherLeaderContact(
          transferBrokerId,
          settings.leaderId,
          req.actor,
        );
        if (!manual) {
          settings.text.leaderName = leader.name;
          settings.text.leaderPhone = leader.phone || '';
          if (input.action === 'VOUCHER_SETTINGS')
            settings.text.transferBoard = leader.board ?? '';
        }
        settings.flags.tourLeader =
          typeof settings.text.leaderName === 'string' &&
          Boolean(settings.text.leaderName.trim());
      } else if (manual) {
        settings.flags.tourLeader =
          typeof settings.text.leaderName === 'string' &&
          Boolean(settings.text.leaderName.trim());
      } else if (input.action === 'VOUCHER_SETTINGS') {
        settings.text.leaderName = '';
        settings.text.leaderPhone = '';
        settings.text.transferBoard = '';
        settings.flags.tourLeader = false;
      }
    }
    if (['CONFIRM_SUPPLIER', 'ISSUE_VOUCHER'].includes(input.action)) {
      const current = await this.workflow.detail(id, req.actor.branchIds);
      const requiresParty = reservationHasTransfer(current.snapshot);
      if (
        requiresParty
          ? !current.workflow.sentSupplierFormSettings?.brokerId
          : !(
              current.workflow.sentSupplierFormVersion &&
              current.workflow.sentSupplierFormSettings
            )
      )
        throw new BadRequestException(
          'ابتدا فرم رزرواسیون را آماده و ارسال درخواست به کارگزار را ثبت کنید.',
        );
      const settings = current.workflow.voucherSettings;
      if (
        requiresParty &&
        !settings?.brokerId &&
        (input.action === 'ISSUE_VOUCHER' ||
          !(await this.financialWorkflow?.reservationCaseContext(
            current.contractId,
            req.actor,
          )))
      )
        throw new BadRequestException('کارگزار را انتخاب کنید.');
      if (settings?.brokerId)
        await this.directory!.voucherBrokerName(settings.brokerId);
      if (settings?.transferBrokerId)
        await this.directory!.voucherBrokerName(settings.transferBrokerId);
      if (settings?.leaderId && settings.brokerId)
        await this.directory!.voucherLeaderContact(
          settings.transferBrokerId ?? settings.brokerId,
          settings.leaderId,
          req.actor,
        );
    }
    return { data: await this.workflow.update(id, input, req.actor) };
  }
  @Get(':id/delivery')
  @Header('Cache-Control', 'private, no-store')
  async deliveryDetail(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('finance.financial_release.read'))
      throw new ForbiddenException();
    await this.workflow.detail(id, req.actor.branchIds);
    return { data: await this.delivery.read(id, req.actor) };
  }
  @Patch(':id/delivery')
  @Header('Cache-Control', 'private, no-store')
  async deliveryUpdate(
    @Param('id') id: string,
    @Body()
    input: { expectedVersion: number; approved: boolean; reason: string },
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('finance.financial_release.approve'))
      throw new ForbiddenException();
    const intake = await this.workflow.detail(id, req.actor.branchIds);
    return {
      data: await this.delivery.update(
        id,
        input,
        req.actor.userId,
        intake.salesOwnerUserId,
        intake.contractId,
      ),
    };
  }
  @Post(':id/hotel-purchase')
  @Header('Cache-Control', 'private, no-store')
  record(
    @Param('id') id: string,
    @Body() input: ReservationHotelPurchaseInputV1,
    @Req() req: AuthenticatedRequest,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.hotelPurchase.record(id, input, req.actor, key);
  }
  @Post(':id/service-purchases')
  @Header('Cache-Control', 'private, no-store')
  recordServicePurchase(
    @Param('id') id: string,
    @Body() input: ReservationServicePurchaseInputV1,
    @Req() req: AuthenticatedRequest,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.servicePurchase.record(id, input, req.actor, key);
  }
  @Post(':id/purchase-batches')
  @Header('Cache-Control', 'private, no-store')
  recordPurchaseBatch(
    @Param('id') id: string,
    @Body() input: ReservationPurchaseBatchInputV1,
    @Req() req: AuthenticatedRequest,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.servicePurchase.recordBatch(id, input, req.actor, key);
  }
  @Patch(':id/service-purchases/:purchaseId/payment')
  @Header('Cache-Control', 'private, no-store')
  async updateSupplierPayment(
    @Param('id') id: string,
    @Param('purchaseId', ParseUUIDPipe) purchaseId: string,
    @Body() input: FinanceSupplierPaymentCommandV1,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('finance.financial_release.approve'))
      throw new ForbiddenException();
    await this.workflow.detail(id, req.actor.branchIds);
    return {
      data: await this.delivery.updateSupplierPayment(
        id,
        purchaseId,
        input,
        req.actor.userId,
        req.actor.branchIds,
      ),
    };
  }
  @Get(':id/purchase-completion')
  @Header('Cache-Control', 'private, no-store')
  async purchaseCompletion(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('reservations.read'))
      throw new ForbiddenException();
    const context = await this.service.purchaseContext(id, req.actor.branchIds);
    return {
      data: {
        complete: reservationPurchasesComplete(context),
        registered: reservationPurchaseRegistered(context),
      },
    };
  }

  @Get(':id/purchase-context')
  @Header('Cache-Control', 'private, no-store')
  async purchaseContext(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('reservations.read'))
      throw new ForbiddenException();
    return {
      data: await this.service.purchaseContext(id, req.actor.branchIds),
    };
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('page') page?: string,
    @Query('contractNumber') contractNumber?: string,
  ) {
    if (
      !req.actor.permissions.includes('reservations.read') &&
      !req.actor.permissions.includes('finance.read')
    )
      throw new ForbiddenException('مجوز مشاهده رزرواسیون وجود ندارد.');
    const rows = await this.service.list(req.actor.branchIds, {
      actor: req.actor,
      page,
      contractNumber,
    });
    const summaries = this.table
      ? await this.table.read(
          rows.map((row) => row.contractId),
          req.actor,
        )
      : new Map();
    const actorNames = new Map<string, string>();
    const branchActors = new Map<string, Set<string>>();
    for (const row of rows) {
      const ids = branchActors.get(row.branchId) ?? new Set<string>();
      for (const flag of Object.values(
        (row.workflow as TravelWorkflowStateV1 | null)?.tableFlags ?? {},
      ))
        if (flag) ids.add(flag.updatedByUserId);
      branchActors.set(row.branchId, ids);
    }
    for (const [branchId, ids] of branchActors) {
      const values = [...ids];
      for (let i = 0; i < values.length; i += 3)
        for (const [id, name] of await this.iam.reservationResponsibilityNames(
          values.slice(i, i + 3),
          branchId,
          req.actor,
        ))
          actorNames.set(id, name);
    }
    const names = new Map<string, string>();
    if (rows.length && req.actor.permissions.includes('iam.users.read')) {
      const wanted = new Set(rows.map((row) => row.salesOwnerUserId));
      for (const user of await this.iam.listUsers()) {
        if (wanted.has(user.id)) names.set(user.id, user.displayName);
      }
    }
    const parties = new Map<string, string>();
    if (req.actor.permissions.includes('customers.read')) {
      for (const customerId of new Set(
        rows.map((row) => row.snapshot.customerId),
      )) {
        try {
          const { data } = await this.customers.detail(customerId, req.actor);
          parties.set(customerId, data.displayName);
        } catch (error) {
          if (!(
            error instanceof ForbiddenException ||
            error instanceof NotFoundException
          ))
            throw error;
        }
      }
    }
    return {
      version: 1,
      data: await Promise.all(
        rows.map(async ({ salesOwnerUserId, ...row }) => ({
          salesCorrectionPending: summaries.get(row.contractId)?.correctedAt
            ? await this.service.salesCorrectionPending(
                row.id,
                req.actor.branchIds,
                summaries.get(row.contractId)?.correctedAt,
              )
            : false,
          ...row,
          tableSummary: summaries.get(row.contractId) ?? null,
          workflow: row.workflow
            ? {
                ...(row.workflow as TravelWorkflowStateV1),
                tableFlags: Object.fromEntries(
                  Object.entries(
                    (row.workflow as TravelWorkflowStateV1).tableFlags ?? {},
                  ).map(([key, flag]) => [
                    key,
                    {
                      ...flag,
                      actorName: actorNames.get(flag!.updatedByUserId) ?? null,
                    },
                  ]),
                ),
              }
            : null,
          sellerName: salesOwnerUserId
            ? (names.get(salesOwnerUserId) ?? null)
            : null,
          contractPartyName:
            summaries.get(row.contractId)?.contractPartyName ??
            parties.get(row.snapshot.customerId) ??
            null,
        })),
      ),
    };
  }

  @Patch(':id/arrangement')
  @Header('Cache-Control', 'private, no-store')
  async updateArrangement(
    @Param('id') id: string,
    @Body() input: ReservationArrangementUpdateV1,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!req.actor.permissions.includes('reservations.arrangements.update'))
      throw new ForbiddenException('مجوز ویرایش چیدمان رزرواسیون وجود ندارد.');
    return {
      version: 1,
      data: await this.service.updateArrangement(
        id,
        input,
        req.actor.branchIds,
        req.actor.userId,
      ),
    };
  }
}
@Module({
  imports: [
    FinanceContractWorkflowModule,
    SystemManagementModule,
    PurchaseFxModule,
    FinanceTicketCostModule,
    SalesOperationalAmendmentModule,
    SalesReservationTableModule,
    IamModule,
    CustomersModule,
    DocumentsModule,
    HotelRatesModule,
    NotificationsModule,
    PassengerCorrectionModule,
    FinanceDeliveryModule,
    LegalEntitiesModule,
    MasterDataModule,
    TicketRuntimeModule,
  ],
  controllers: [
    IssuedDocumentReportController,
    ReservationInsuranceController,
    StandaloneInsuranceController,
    InsuranceDocumentsController,
    BrokerPurchaseHistoryController,
    ReservationHotelSavingsController,
    ReservationRequestsController,
    ReservationPassengerFilesController,
    ReservationManifestController,
    ReservationManifestBatchController,
  ],
  providers: [
    ReservationMailService,
    TravisSandboxService,
    InsuranceSettingsService,
    ReservationInsuranceService,
    InsuranceAutomation,
    InsuranceApplicantCrypto,
    StandaloneInsuranceService,
    BrokerPurchaseHistory,
    ReservationHotelSavingsService,
    ReservationTicketDocumentsService,
    AuthGuard,
    ReservationOperationInterceptor,
    PermissionGuard,
    ReservationPassengerFilesService,
    TravelWorkflowService,
    ReservationsPublicService,
    ReservationHotelPurchaseService,
    ReservationServicePurchaseService,
    ReservationManifestService,
  ],
  exports: [
    InsuranceAutomation,
    ReservationTicketDocumentsService,
    ReservationServicePurchaseService,
    ReservationsPublicService,
    TravelWorkflowService,
    FinanceDeliveryModule,
    HotelRatesModule,
  ],
})
export class ReservationsRuntimeModule {}
