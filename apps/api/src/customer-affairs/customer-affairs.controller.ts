import { requestDisplayLanguage } from '../common/i18n/language';
import {
  BadRequestException,
  Body,
  Delete,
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
  CustomerAffairsLeadInput,
  CustomerAffairsTicketInput,
  CustomerAffairsTimelineInput,
} from '@nora/contracts';

import { AuthGuard } from '../iam/auth.guard';
import {
  Public,
  RequireAccessControls,
  RequirePermissions,
} from '../iam/iam.decorators';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { PermissionGuard } from '../iam/permission.guard';
// Runtime imports are required for Nest validation metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CorrectiveActionDto,
  HandoffDto,
  HandoffResponseDto,
  LeadMutationDto,
  LeadCustomerConversionDto,
  LeadTransitionDto,
  ListQueryDto,
  QualificationDto,
  ReferralDto,
  ReferralResponseDto,
  SatisfactionDto,
  TicketActionDto,
  TicketMutationDto,
  TicketTransitionDto,
  TimelineDto,
  WorkbenchRequestDto,
  WorkbenchPolicyDraftDto,
  WorkbenchCancelDto,
  WorkbenchReviewDto,
} from './customer-affairs.dto';
import { CustomerAffairsService } from './customer-affairs.service';
import { customerAffairsXlsx } from './customer-affairs-xlsx';

@ApiTags('Customer Affairs')
@ApiCookieAuth('nora_access')
@UseGuards(AuthGuard, PermissionGuard)
@Controller('customer-affairs')
export class CustomerAffairsController {
  constructor(
    @Inject(CustomerAffairsService)
    private readonly service: CustomerAffairsService,
  ) {}

  @Get('dashboard')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions()
  dashboard(@Req() req: AuthenticatedRequest) {
    return this.service.dashboard(req.actor);
  }

  @Get('reports/summary')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(
    'customer_affairs.lead.read',
    'customer_affairs.ticket.read',
  )
  report(@Query() query: ListQueryDto, @Req() req: AuthenticatedRequest) {
    return this.service.report(req.actor, query);
  }

  @Get('leads/:id/audit')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('customer_affairs.audit.read')
  leadAudit(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.audit('LEAD', id, req.actor);
  }

  @Get('tickets/:id/audit')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('customer_affairs.audit.read')
  ticketAudit(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.audit('TICKET', id, req.actor);
  }

  @Get('leads')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('customer_affairs.lead.read')
  leads(@Query() query: ListQueryDto, @Req() req: AuthenticatedRequest) {
    return this.service.listLeads(query, req.actor);
  }

  @Get('leads/export/xlsx')
  @Header('Cache-Control', 'private, no-store')
  @Header(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  @Header(
    'Content-Disposition',
    'attachment; filename="customer-requests.xlsx"',
  )
  @RequirePermissions('customer_affairs.lead.read')
  async exportLeads(
    @Query() query: ListQueryDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const rows = await this.service.exportRows('leads', query, req.actor);
    return new StreamableFile(
      Buffer.from(
        customerAffairsXlsx('Requests', [
          [
            'شماره پیگیری',
            'عنوان',
            'مرحله',
            'اولویت',
            'نیاز سفر',
            'اقدام بعدی',
            'زمان پیگیری',
          ],
          ...rows.map(
            (row) => [
              row.trackingNumber,
              row.title,
              row.stage,
              row.priority,
              row.travelNeed,
              row.nextAction,
              row.nextActionAt,
            ],
            requestDisplayLanguage(req),
          ),
        ]),
      ),
    );
  }

  @Get('leads/:id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('customer_affairs.lead.read')
  lead(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.getLead(id, req.actor);
  }

  @Post('leads')
  @RequirePermissions('customer_affairs.lead.create')
  createLead(
    @Body() dto: LeadMutationDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('idempotency-key') key?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.createLead(
      dto as CustomerAffairsLeadInput,
      req.actor,
      branchId,
      key,
      traceId,
    );
  }

  @Patch('leads/:id')
  @RequirePermissions('customer_affairs.lead.update')
  updateLead(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LeadMutationDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.updateLead(
      id,
      dto as CustomerAffairsLeadInput,
      req.actor,
      traceId,
    );
  }

  @Post('leads/:id/timeline')
  @RequirePermissions('customer_affairs.lead.update')
  leadTimeline(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TimelineDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.addLeadTimeline(
      id,
      dto as CustomerAffairsTimelineInput,
      req.actor,
    );
  }

  @Post('leads/:id/qualification')
  @RequirePermissions('customer_affairs.lead.qualify')
  qualify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: QualificationDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.qualify(id, dto, req.actor);
  }

  @Post('leads/:id/transition')
  @RequirePermissions('customer_affairs.lead.update')
  transitionLead(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LeadTransitionDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.transitionLead(id, dto, req.actor);
  }

  @Post('leads/:id/handoffs')
  @RequirePermissions('customer_affairs.lead.handoff.propose')
  handoff(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HandoffDto,
    @Req() req: AuthenticatedRequest,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.service.proposeHandoff(id, dto.expectedVersion, req.actor, key);
  }

  @Post('leads/:id/customer')
  @RequirePermissions('customer_affairs.lead.update', 'customers.create')
  convertCustomer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LeadCustomerConversionDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.convertLeadCustomer(id, dto, req.actor);
  }

  @Post('handoffs/:id/respond')
  @RequirePermissions('customer_affairs.lead.handoff.respond')
  respondHandoff(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HandoffResponseDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.respondHandoff(id, dto, req.actor);
  }

  @Get('tickets')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('customer_affairs.ticket.read')
  tickets(@Query() query: ListQueryDto, @Req() req: AuthenticatedRequest) {
    return this.service.listTickets(query, req.actor);
  }

  @Get('tickets/export/xlsx')
  @Header('Cache-Control', 'private, no-store')
  @Header(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  @Header('Content-Disposition', 'attachment; filename="customer-tickets.xlsx"')
  @RequirePermissions('customer_affairs.ticket.read')
  async exportTickets(
    @Query() query: ListQueryDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const rows = await this.service.exportRows('tickets', query, req.actor);
    return new StreamableFile(
      Buffer.from(
        customerAffairsXlsx('Tickets', [
          [
            'شماره پیگیری',
            'موضوع',
            'وضعیت',
            'اولویت',
            'دسته',
            'اقدام بعدی',
            'مهلت پاسخ',
            'مهلت حل',
          ],
          ...rows.map(
            (row) => [
              row.trackingNumber,
              row.subject,
              row.status,
              row.priority,
              row.category,
              row.nextAction,
              row.firstResponseDueAt,
              row.resolutionDueAt,
            ],
            requestDisplayLanguage(req),
          ),
        ]),
      ),
    );
  }

  @Get('tickets/:id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('customer_affairs.ticket.read')
  ticket(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.getTicket(id, req.actor);
  }

  @Post('tickets')
  @RequirePermissions('customer_affairs.ticket.create')
  createTicket(
    @Body() dto: TicketMutationDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('idempotency-key') key?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.createTicket(
      dto as CustomerAffairsTicketInput,
      req.actor,
      branchId,
      key,
      traceId,
    );
  }

  @Patch('tickets/:id')
  @RequirePermissions('customer_affairs.ticket.update')
  updateTicket(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketMutationDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.updateTicket(
      id,
      dto as CustomerAffairsTicketInput,
      req.actor,
      traceId,
    );
  }

  @Post('tickets/:id/timeline')
  @RequirePermissions('customer_affairs.ticket.update')
  ticketTimeline(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TimelineDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.addTicketTimeline(
      id,
      dto as CustomerAffairsTimelineInput,
      req.actor,
    );
  }

  @Post('tickets/:id/transition')
  @RequirePermissions('customer_affairs.ticket.update')
  transitionTicket(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketTransitionDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.transitionTicket(id, dto, req.actor);
  }

  @Post('tickets/:id/referrals')
  @RequirePermissions('customer_affairs.ticket.assign')
  referral(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReferralDto,
    @Req() req: AuthenticatedRequest,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.service.createReferral(id, dto, req.actor, key);
  }

  @Patch('referrals/:id')
  @RequirePermissions('customer_affairs.ticket.update')
  respondReferral(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReferralResponseDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.respondReferral(id, dto, req.actor);
  }

  @Get('workbench/referrals')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('customer_affairs.ticket.read')
  workbench(@Req() req: AuthenticatedRequest) {
    return this.service.workbench(req.actor);
  }

  @Post('tickets/:id/escalate')
  @RequirePermissions('customer_affairs.ticket.escalate')
  escalate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketActionDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.ticketAction(id, 'ESCALATE', dto, req.actor);
  }

  @Post('tickets/:id/resolve')
  @RequirePermissions('customer_affairs.ticket.close')
  resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketActionDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.ticketAction(id, 'RESOLVE', dto, req.actor);
  }

  @Post('tickets/:id/close')
  @RequirePermissions('customer_affairs.ticket.close')
  close(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketActionDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.ticketAction(id, 'CLOSE', dto, req.actor);
  }

  @Post('tickets/:id/reopen')
  @RequirePermissions('customer_affairs.ticket.reopen')
  reopen(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketActionDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.ticketAction(id, 'REOPEN', dto, req.actor);
  }

  @Post('tickets/:id/satisfaction-invitations')
  @RequireAccessControls('customer-affairs.view.satisfaction')
  @RequirePermissions('customer_affairs.satisfaction.record')
  satisfactionInvitation(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.createSatisfactionInvitation(id, req.actor);
  }

  @Patch('corrective-actions/:id')
  @RequireAccessControls('customer-affairs.view.satisfaction')
  @RequirePermissions('customer_affairs.corrective_action.manage')
  correctiveAction(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CorrectiveActionDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.updateCorrectiveAction(id, dto, req.actor);
  }

  @Patch('workbench/requests/:id/mission-finance')
  updateMissionFinance(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.updateMissionFinance(id, body, req.actor);
  }
  @Get('workbench/requests/:id/mission-evidence/:documentId')
  async missionEvidence(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('documentId', new ParseUUIDPipe()) documentId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const result = await this.service.missionEvidence(
      id,
      documentId,
      req.actor,
    );
    return new StreamableFile(result.stream, {
      type: result.mimeType,
      disposition: 'inline',
      length: result.sizeBytes,
    });
  }
  @Post('workbench/request-preview')
  @Header('Cache-Control', 'private, no-store')
  previewWorkPolicy(
    @Body() dto: WorkbenchPolicyDraftDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
  ) {
    return this.service.previewWorkPolicy(dto, req.actor, branchId);
  }
  @Patch('workbench/requests/:id/cancel')
  cancelWorkPolicy(
    @Param('id') id: string,
    @Body() dto: WorkbenchCancelDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.cancelWorkPolicy(
      id,
      dto.version,
      dto.reason,
      req.actor,
    );
  }
  @Post('workbench/requests')
  createWorkbenchRequest(
    @Body() dto: WorkbenchRequestDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('idempotency-key') key?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.createWorkbenchRequest(
      dto,
      req.actor,
      branchId,
      key,
      traceId,
    );
  }
  @Get('workbench/request-options')
  @Header('Cache-Control', 'private, no-store')
  workbenchRequestOptions(
    @Req() req: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
  ) {
    return this.service.workbenchRequestOptions(req.actor, branchId);
  }
  @Delete('workbench/requests/:id')
  removeWorkbenchRequest(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.removeWorkbenchRequest(id, req.actor);
  }

  @Get('workbench/requests')
  @Header('Cache-Control', 'private, no-store')
  workbenchRequests(
    @Req() req: AuthenticatedRequest,
    @Query('removed') removed?: string,
    @Query('createdFrom') createdFrom?: string,
    @Query('createdBefore') createdBefore?: string,
  ) {
    const own = removed === 'mine' ? { removed: true } : undefined;
    if (createdFrom || createdBefore)
      return this.service.workbenchRequests(req.actor, own, {
        ...(createdFrom ? { createdFrom } : {}),
        ...(createdBefore ? { createdBefore } : {}),
      });
    return own
      ? this.service.workbenchRequests(req.actor, own)
      : this.service.workbenchRequests(req.actor);
  }
  @Get('workbench/requests/mine')
  @Header('Cache-Control', 'private, no-store')
  ownWorkbenchRequests(
    @Req() req: AuthenticatedRequest,
    @Query('trackingNumber') trackingNumber?: string,
  ) {
    if (
      trackingNumber !== undefined &&
      (typeof trackingNumber !== 'string' ||
        trackingNumber.length > 32 ||
        !/^[a-z]+(?:-[a-z0-9]+)+$/i.test(trackingNumber))
    )
      throw new BadRequestException('INVALID_TRACKING_NUMBER');
    return this.service.workbenchRequests(
      req.actor,
      trackingNumber ? { trackingNumber: trackingNumber.toUpperCase() } : {},
    );
  }
  @Get('workbench/requests/own-count')
  @Header('Cache-Control', 'private, no-store')
  countOwnWorkbenchRequests(
    @Req() req: AuthenticatedRequest,
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    return this.service.countOwnWorkbenchRequests(req.actor, from, to);
  }
  @Patch('workbench/requests/:id/substitute')
  reviewLeaveSubstitute(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: WorkbenchReviewDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.reviewLeaveSubstitute(id, dto, req.actor);
  }
  @Get('workbench/hr-requests/:id/evidence/:documentId')
  @Header('Cache-Control', 'private, no-store')
  async hrLeaveEvidence(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const result = await this.service.hrLeaveEvidence(
      id,
      documentId,
      req.actor,
    );
    return new StreamableFile(result.stream, {
      type: result.mimeType,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(result.fileName)}`,
      length: result.sizeBytes,
    });
  }
  @Patch('workbench/hr-requests/:id')
  reviewHrWorkbenchRequest(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: WorkbenchReviewDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.reviewHrWorkbenchRequest(id, dto, req.actor);
  }
  @Delete('workbench/hr-requests/:id')
  removeHrWorkbenchRequest(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.removeHrWorkbenchRequest(id, req.actor);
  }
  @Get('workbench/hr-requests/seen')
  @Header('Cache-Control', 'private, no-store')
  hrInboxSeen(@Req() req: AuthenticatedRequest) {
    return this.service.hrInboxSeen(req.actor);
  }

  @Post('workbench/hr-requests/:id/seen')
  markHrInboxSeen(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('source') source: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.markHrInboxSeen(id, source, req.actor);
  }

  @Get('workbench/hr-requests/:id/forward-recipients')
  @Header('Cache-Control', 'private, no-store')
  hrInboxForwardRecipients(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('source') source: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.hrInboxForwardRecipients(id, source, req.actor);
  }

  @Post('workbench/hr-requests/:id/forward')
  forwardHrInboxRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.forwardHrInboxRequest(id, body, key, req.actor);
  }

  @Get('workbench/hr-requests')
  @Header('Cache-Control', 'private, no-store')
  hrWorkbenchRequests(@Req() req: AuthenticatedRequest) {
    return this.service.hrWorkbenchRequests(req.actor);
  }
}

@ApiTags('Customer Affairs / Public')
@Controller('customer-affairs/public')
export class CustomerAffairsPublicController {
  constructor(
    @Inject(CustomerAffairsService)
    private readonly service: CustomerAffairsService,
  ) {}

  @Public()
  @Post('satisfaction/:token')
  satisfaction(@Param('token') token: string, @Body() dto: SatisfactionDto) {
    return this.service.submitSatisfaction(token, dto);
  }
}
