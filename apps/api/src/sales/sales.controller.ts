import { SalesPartyCorrectionService } from './sales-party-correction.service';
import type {
  SalesContractPartyCorrectionV1,
  SalesContractAmendmentV1,
} from '@nora/contracts';
import { requestDisplayLanguage } from '../common/i18n/language';
import { SalesProfitService } from './sales-profit.service';
import { ForbiddenException } from '@nestjs/common';
import { TravelWorkflowService } from '../reservations/travel-workflow.service';
import { requiredDocumentEvidence } from '../reservations/required-document-evidence.public';
import { ReservationTicketDocumentsService } from '../reservations/reservation-ticket-documents';
import { isFloatingSalesContract } from '@nora/contracts';
import { FinanceDeliveryService } from '../finance/document-delivery/finance-delivery.module';
import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type {
  SalesContractCommandRequest,
  SalesContractCreateRequest,
  SalesContractListQuery,
  SalesReceivablesQuery,
  SalesContractUpdateRequest,
  SalesPaymentCreateRequest,
} from '@nora/contracts';

import { AuthGuard } from '../iam/auth.guard';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { SalesService } from './sales.service';
import { SalesOutputService } from './sales-output.service';
import { SALES_XLSX_MIME } from './sales.xlsx';

@ApiTags('Sales')
@ApiCookieAuth('nora_access')
@UseGuards(AuthGuard)
@Controller('sales')
export class SalesController {
  constructor(
    @Inject(SalesPartyCorrectionService)
    private readonly partyCorrection: SalesPartyCorrectionService,
    @Inject(SalesProfitService) private readonly profit: SalesProfitService,
    @Inject(SalesService) private readonly service: SalesService,
    @Inject(SalesOutputService) private readonly output: SalesOutputService,
    @Inject(TravelWorkflowService)
    private readonly travel: TravelWorkflowService,
    @Inject(FinanceDeliveryService)
    private readonly delivery: FinanceDeliveryService,
    @Inject(ReservationTicketDocumentsService)
    private readonly ticketDocuments?: ReservationTicketDocumentsService,
  ) {}

  @Get('cancellation-policy')
  @Header('Cache-Control', 'private, no-store')
  cancellationPolicy(
    @Req() req: AuthenticatedRequest,
    @Query('branchId') branchId?: string,
  ) {
    return this.service.cancellationPolicy(req.actor, branchId);
  }

  @Patch('contracts/:id/amend')
  amend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: SalesContractAmendmentV1,
    @Req() request: AuthenticatedRequest,
  ) {
    if (
      !input?.passengerCategories ||
      typeof input.passengerCategories !== 'object' ||
      Array.isArray(input.passengerCategories)
    )
      throw new ForbiddenException('رده سنی مسافران را مشخص کنید.');
    return this.service.update(
      id,
      input,
      request.actor,
      undefined,
      input.passengerCategories,
    );
  }

  @Patch('contracts/:id/party')
  correctParty(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: SalesContractPartyCorrectionV1,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.partyCorrection.correct(id, input, request.actor);
  }

  @Get('submissions/:key')
  @Header('Cache-Control', 'private, no-store')
  submission(@Param('key') key: string, @Req() req: AuthenticatedRequest) {
    return this.service.submissionStatus(key, req.actor);
  }

  @Get('contracts/:id/document-readiness')
  @Header('Cache-Control', 'private, no-store')
  async documentReadiness(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { data: contract } = await this.service.detail(id, req.actor);
    const authorization = await this.delivery.readCustomerContract(
      id,
      req.actor,
    );
    const intake = await this.travel.forContract(
      id,
      [contract.branchId],
      'preview',
    );
    return {
      data: {
        contractStatus: contract.status,
        deliverable:
          authorization.approved &&
          contract.status !== 'CANCELLED' &&
          intake.workflow.supplierStatus !== 'CANCELLED',
        requiredDocuments: requiredDocumentEvidence(
          intake.snapshot,
          intake.workflow,
          intake.ticketDocuments,
        ),
        financeApproved: authorization.approved,
        tickets: intake.ticketDocuments.length,
        insured: intake.workflow.insuranceIssued,
        voucher: intake.workflow.voucherIssued,
        supplier: intake.workflow.supplierStatus,
        contractVersion: intake.contractVersion,
        receivedAt: intake.receivedAt,
        appliedVersion: intake.workflow.appliedContractVersion ?? null,
      },
    };
  }

  @Get('contracts/:id/travel-documents')
  @Header('Cache-Control', 'private, no-store')
  async travelDocuments(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { data: contract } = await this.service.detail(id, req.actor);
    const intake = await this.travel.forContract(
      id,
      [contract.branchId],
      'preview',
    );
    const authorization = await this.delivery.readCustomerContract(
      id,
      req.actor,
    );
    if (
      !authorization.approved ||
      contract.status === 'CANCELLED' ||
      intake.workflow.supplierStatus === 'CANCELLED'
    )
      throw new ForbiddenException(
        'مدارک مسافر تا تأیید تحویل مدارک توسط مالی در دسترس فروش نیست.',
      );
    if (isFloatingSalesContract(intake.snapshot.serviceSelections)) {
      const actor = { ...req.actor, branchIds: [intake.branchId] };
      const output = await this.travel.floatingDocumentOutput(intake, actor);
      const ticketDocuments =
        await this.ticketDocuments!.issueFloatingForDelivery(output, actor);
      return { data: { ...output, ticketDocuments }, delivery: authorization };
    }
    return { data: intake, delivery: authorization };
  }
  @Get('contracts/:id/output')
  @Header('Cache-Control', 'private, no-store')
  printOutput(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Headers('x-request-id') traceId?: string,
    @Query('mode') mode?: string,
  ) {
    return this.output.prepare(
      id,
      request.actor,
      traceId,
      mode === 'reservation-preview' || mode === 'sales-preview'
        ? mode
        : undefined,
    );
  }

  @Get('contracts/export.xlsx')
  @Header('Cache-Control', 'private, no-store')
  async exportXlsx(
    @Query() query: SalesContractListQuery,
    @Req() request: AuthenticatedRequest,
  ) {
    const bytes = await this.service.exportXlsx(
      query,
      request.actor,
      requestDisplayLanguage(request),
    );
    return new StreamableFile(bytes, {
      type: SALES_XLSX_MIME,
      disposition: `attachment; filename="sales-contracts-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    });
  }

  @Get('dashboard')
  @Header('Cache-Control', 'private, no-store')
  dashboard(@Req() request: AuthenticatedRequest) {
    return this.service.dashboard(request.actor);
  }

  @Get('receivables')
  @Header('Cache-Control', 'private, no-store')
  receivables(
    @Query() query: SalesReceivablesQuery,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.receivables(query, request.actor);
  }

  @Get('hotel-room-rates')
  @Header('Cache-Control', 'private, no-store')
  hotelRoomRates(
    @Query('hotelId') hotelId: string,
    @Query('checkIn') checkIn: string,
    @Query('checkOut') checkOut: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.availableHotelRoomRates(
      { hotelId, checkIn, checkOut },
      request.actor,
    );
  }
  @Get('contracts')
  @Header('Cache-Control', 'private, no-store')
  async list(
    @Query() query: SalesContractListQuery,
    @Req() request: AuthenticatedRequest,
  ) {
    const result = await this.service.list(query, request.actor);
    const approved = new Set(
      await this.delivery.approvedCustomerContractIds(
        result.data.map((contract) => contract.id),
      ),
    );
    return {
      ...result,
      data: result.data.map((contract) => ({
        ...contract,
        customerDocumentDeliveryApproved:
          contract.status !== 'CANCELLED' && approved.has(contract.id),
      })),
    };
  }

  @Post('contracts/agency-pricing')
  @Header('Cache-Control', 'private, no-store')
  agencyPricing(
    @Req() req: AuthenticatedRequest,
    @Body() body: SalesContractCreateRequest,
    @Headers('x-branch-id') branchId?: string,
  ) {
    return this.service.previewAgencyPricing(body, req.actor, branchId);
  }
  @Post('contracts')
  create(
    @Body() input: SalesContractCreateRequest,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.create(
      input,
      request.actor,
      branchId,
      idempotencyKey,
      traceId,
    );
  }

  @Post('contracts/submit')
  submit(
    @Body() input: SalesContractCreateRequest,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.create(
      input,
      request.actor,
      branchId,
      idempotencyKey,
      traceId,
      undefined,
      undefined,
      true,
    );
  }

  @Get('contracts/:id/finance-summary')
  @Header('Cache-Control', 'private, no-store')
  async financeSummary(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const { data } = await this.service.detailForProfit(id, request.actor);
    return { data: { balances: data.balances } };
  }

  @Get('contracts/:id/profit')
  @Header('Cache-Control', 'private, no-store')
  contractProfit(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.profit.detail(id, request.actor);
  }

  @Get('contracts/:id/status-history')
  @Header('Cache-Control', 'private, no-store')
  history(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.history(id, request.actor);
  }

  @Get('contracts/:id/audit')
  @Header('Cache-Control', 'private, no-store')
  audit(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.audit(id, request.actor);
  }

  @Get('contracts/:id')
  @Header('Cache-Control', 'private, no-store')
  detail(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.detail(id, request.actor);
  }

  @Patch('contracts/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: SalesContractUpdateRequest,
    @Req() request: AuthenticatedRequest,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.update(id, input, request.actor, traceId);
  }

  @Post('contracts/:id/payments')
  addPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: SalesPaymentCreateRequest,
    @Req() request: AuthenticatedRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.addPayment(
      id,
      input,
      request.actor,
      idempotencyKey,
      traceId,
    );
  }

  @Get('contracts/:id/payment-accounts')
  @Header('Cache-Control', 'private, no-store')
  paymentAccounts(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.paymentAccounts(id, request.actor);
  }

  @Post('contracts/:id/confirm')
  confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: SalesContractCommandRequest,
    @Req() request: AuthenticatedRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.confirm(
      id,
      input.version,
      input.reason,
      request.actor,
      idempotencyKey,
      traceId,
    );
  }

  @Post('contracts/:id/reservation-request')
  reservationRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: SalesContractCommandRequest,
    @Req() request: AuthenticatedRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.confirm(
      id,
      input.version,
      input.reason,
      request.actor,
      idempotencyKey,
      traceId,
    );
  }

  @Post('contracts/:id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: SalesContractCommandRequest,
    @Req() request: AuthenticatedRequest,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.cancel(
      id,
      input.version,
      input.reason,
      request.actor,
      traceId,
    );
  }
}
