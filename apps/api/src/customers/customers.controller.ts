import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  Optional,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { CustomerListQuery } from '@nora/contracts';

import { AuthGuard } from '../iam/auth.guard';
import {
  RequirePermissions,
  RequireAccessControls,
} from '../iam/iam.decorators';
import { CustomerDossierService } from './customer-dossier.service';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { PermissionGuard } from '../iam/permission.guard';
// Runtime imports are required for Nest emitDecoratorMetadata and ValidationPipe.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CustomerAddressDto,
  CustomerCompanionDto,
  CustomerConsentDto,
  CustomerContactDto,
  CustomerDeleteDto,
  CustomerListQueryDto,
  CustomerMutationDto,
  CustomerRegistrationLookupDto,
  CustomerStatusDto,
  DuplicateCandidateDto,
  DuplicateReviewDto,
} from './customer.dto';
import { CustomerService } from './customer.service';

@ApiTags('Customers')
@ApiCookieAuth('nora_access')
@UseGuards(AuthGuard, PermissionGuard)
@Controller('customers')
export class CustomersController {
  constructor(
    @Inject(CustomerService) private readonly service: CustomerService,
    @Optional()
    @Inject(CustomerDossierService)
    private readonly dossier?: CustomerDossierService,
  ) {}

  @Get('ledger-companies/:id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(
    'finance.read',
    'finance.account.manage',
    'customers.read',
    'customers.sensitive.read',
  )
  ledgerCompany(
    @Param('id') id: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
    @Headers('x-request-id') trace?: string,
  ) {
    return this.service.ledgerCompany(id, branch, req.actor, trace);
  }
  @Post('ledger-companies')
  @RequirePermissions(
    'finance.read',
    'finance.account.manage',
    'customers.create',
  )
  createLedgerCompany(
    @Body() body: unknown,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
    @Headers('x-request-id') trace?: string,
  ) {
    return this.service.saveLedgerCompany(
      body,
      branch,
      req.actor,
      undefined,
      trace,
    );
  }
  @Patch('ledger-companies/:id')
  @RequirePermissions(
    'finance.read',
    'finance.account.manage',
    'customers.update',
    'customers.read',
    'customers.sensitive.read',
  )
  updateLedgerCompany(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
    @Headers('x-request-id') trace?: string,
  ) {
    return this.service.saveLedgerCompany(body, branch, req.actor, id, trace);
  }

  @Get('ledger-persons/:id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(
    'finance.read',
    'finance.account.manage',
    'customers.read',
    'customers.sensitive.read',
  )
  ledgerPerson(
    @Param('id') id: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
    @Headers('x-request-id') trace?: string,
  ) {
    return this.service.ledgerPerson(id, branch, req.actor, trace);
  }
  @Post('ledger-persons')
  @RequirePermissions(
    'finance.read',
    'finance.account.manage',
    'customers.create',
  )
  createLedgerPerson(
    @Body() body: unknown,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
    @Headers('x-request-id') trace?: string,
  ) {
    return this.service.saveLedgerPerson(
      body,
      branch,
      req.actor,
      undefined,
      trace,
    );
  }
  @Patch('ledger-persons/:id')
  @RequirePermissions(
    'finance.read',
    'finance.account.manage',
    'customers.update',
    'customers.read',
    'customers.sensitive.read',
  )
  updateLedgerPerson(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
    @Headers('x-request-id') trace?: string,
  ) {
    return this.service.saveLedgerPerson(body, branch, req.actor, id, trace);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @RequirePermissions('customers.read')
  list(
    @Query() query: CustomerListQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.list(query as CustomerListQuery, request.actor);
  }

  @Post()
  @RequirePermissions('customers.create')
  create(
    @Body() dto: CustomerMutationDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.create(dto, request.actor, branchId, traceId);
  }

  @Post('registration-lookup')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @RequirePermissions('customers.read', 'customers.sensitive.read')
  registrationLookup(
    @Body() dto: CustomerRegistrationLookupDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.registrationLookup(dto, request.actor, traceId);
  }

  @Post('duplicate-candidates')
  @RequirePermissions('customers.read')
  duplicates(
    @Body() dto: DuplicateCandidateDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.detectDuplicates(
      dto.sourceCustomerId,
      request.actor,
      branchId,
      traceId,
    );
  }

  @Post('duplicate-candidates/:candidateId/review')
  @RequirePermissions('customers.merge')
  reviewDuplicate(
    @Param('candidateId') candidateId: string,
    @Body() dto: DuplicateReviewDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.reviewDuplicate(
      candidateId,
      dto,
      request.actor,
      branchId,
      traceId,
    );
  }

  @Delete(':id')
  @RequirePermissions('customers.delete')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CustomerDeleteDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.remove(id, dto.version, request.actor, traceId);
  }

  @Get(':id/status-history')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @RequirePermissions('customers.read')
  statusHistory(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.service.statusHistory(id, request.actor);
  }

  @Get(':id/activity')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @RequirePermissions('customers.read')
  activity(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.service.activity(id, request.actor);
  }

  @Get(':id/audit')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @RequirePermissions('customers.read', 'iam.audit.read')
  audit(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.service.audit(id, request.actor);
  }

  @Get(':id/dossier')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @RequirePermissions('customers.read')
  @RequireAccessControls('customers.tab.dossier')
  dossierRead(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!this.dossier) throw new Error('Customer dossier service unavailable');
    return this.dossier.read(id, request.actor);
  }

  @Get(':id/identity-numbers')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('customers.read', 'customers.sensitive.read')
  identityNumbers(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.identityNumbers(id, request.actor, traceId);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @RequirePermissions('customers.read')
  detail(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Headers('x-request-id') traceId?: string,
    @Headers('x-sensitive-read-reason') sensitiveReadReason?: string,
  ) {
    return this.service.detail(id, request.actor, traceId, sensitiveReadReason);
  }

  @Patch(':id')
  @RequirePermissions('customers.update')
  update(
    @Param('id') id: string,
    @Body() dto: CustomerMutationDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.update(id, dto, request.actor, branchId, traceId);
  }

  @Patch(':id/status')
  @RequirePermissions('customers.update')
  status(
    @Param('id') id: string,
    @Body() dto: CustomerStatusDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.status(id, dto, request.actor, branchId, traceId);
  }

  @Get(':id/contacts')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('customers.read')
  async contacts(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Headers('x-request-id') traceId?: string,
  ) {
    const { data } = await this.service.detail(id, request.actor, traceId);
    return { data: data.contacts, version: data.version };
  }

  @Post(':id/contacts')
  @RequirePermissions('customers.update')
  addContact(
    @Param('id') id: string,
    @Body() dto: CustomerContactDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.addContact(id, dto, request.actor, branchId, traceId);
  }

  @Get(':id/addresses')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('customers.read')
  async addresses(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const { data } = await this.service.maskedDetail(id, request.actor);
    return { data: data.addresses, version: data.version };
  }

  @Post(':id/addresses')
  @RequirePermissions('customers.update')
  addAddress(
    @Param('id') id: string,
    @Body() dto: CustomerAddressDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.addAddress(id, dto, request.actor, branchId, traceId);
  }

  @Get(':id/companions')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('customers.read')
  async companions(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const { data } = await this.service.maskedDetail(id, request.actor);
    return { data: data.companions, version: data.version };
  }

  @Post(':id/companions')
  @RequirePermissions('customers.update')
  addCompanion(
    @Param('id') id: string,
    @Body() dto: CustomerCompanionDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.addCompanion(id, dto, request.actor, branchId, traceId);
  }

  @Post(':id/consents')
  @RequirePermissions('customers.consent.manage')
  addConsent(
    @Param('id') id: string,
    @Body() dto: CustomerConsentDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
    @Headers('x-request-id') traceId?: string,
  ) {
    return this.service.addConsent(id, dto, request.actor, branchId, traceId);
  }
}
