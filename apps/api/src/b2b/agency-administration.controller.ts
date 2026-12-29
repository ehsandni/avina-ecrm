import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AgencyCooperation, AgencyRule } from '@nora/contracts';
import { AuthGuard } from '../iam/auth.guard';
import { PermissionGuard } from '../iam/permission.guard';
import { RequirePermissions } from '../iam/iam.decorators';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { AgencyCooperationService } from './agency-cooperation.service';
import {
  AgencySignService,
  type SignInput,
  type SignChange,
} from './agency-sign.service';
import {
  AgencyRequestsService,
  type ResolveAgencyRequest,
} from './agency-requests.service';
import { AgencyWalletService, type GrantInput } from './agency-wallet.service';

@UseGuards(AuthGuard, PermissionGuard)
@Controller('b2b/cooperation')
export class AgencyAdministrationController {
  constructor(
    @Inject(AgencyCooperationService)
    private readonly cooperation: AgencyCooperationService,
    @Inject(AgencySignService) private readonly signs: AgencySignService,
    @Inject(AgencyRequestsService)
    private readonly requests: AgencyRequestsService,
    @Inject(AgencyWalletService) private readonly wallet: AgencyWalletService,
  ) {}
  @Get('directory')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('b2b.agency.read')
  directory(
    @Query('ids') ids: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.cooperation.directory(
      ids ? ids.split(',') : [],
      branch,
      req.actor,
    );
  }
  @Put(':organizationId/profile')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('b2b.agency.manage')
  save(
    @Param('organizationId', new ParseUUIDPipe()) organizationId: string,
    @Body() input: Omit<AgencyCooperation, 'organizationId' | 'accountCount'>,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.cooperation.save(organizationId, input, branch, req.actor);
  }
  @Get('rules')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('b2b.rate.read')
  rules(
    @Query('organizationId') organizationId: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.cooperation.rules(organizationId, branch, req.actor);
  }
  @Post('rules')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('b2b.rate.manage')
  createRule(
    @Body() input: Omit<AgencyRule, 'id'>,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.cooperation.saveRule(undefined, input, branch, req.actor);
  }
  @Put('rules/:id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('b2b.rate.manage')
  updateRule(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: Omit<AgencyRule, 'id'>,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.cooperation.saveRule(id, input, branch, req.actor);
  }
  @Get(':organizationId/signs')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('b2b.agency.manage')
  signList(
    @Param('organizationId', new ParseUUIDPipe()) organizationId: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.signs.list(organizationId, branch, req.actor);
  }
  @Post(':organizationId/signs')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('b2b.agency.manage')
  issue(
    @Param('organizationId', new ParseUUIDPipe()) organizationId: string,
    @Body() input: SignInput,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.signs.create(organizationId, input, branch, req.actor);
  }
  @Put(':organizationId/signs/:id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('b2b.agency.manage')
  change(
    @Param('organizationId', new ParseUUIDPipe()) organizationId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: SignChange,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.signs.change(organizationId, id, input, branch, req.actor);
  }
  @Get('requests')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('b2b.agency.manage')
  list(
    @Query('status') status: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.requests.list(branch, req.actor, status);
  }
  @Post('requests/:id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('b2b.agency.manage')
  resolve(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: ResolveAgencyRequest,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.requests.resolve(id, input, branch, req.actor);
  }
  @Get(':organizationId/wallets')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('b2b.agency.read')
  walletList(
    @Param('organizationId', new ParseUUIDPipe()) organizationId: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.wallet.summary(organizationId, branch, req.actor);
  }
  @Post(':organizationId/grants')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('b2b.credit.manage')
  grant(
    @Param('organizationId', new ParseUUIDPipe()) organizationId: string,
    @Body() input: GrantInput,
    @Headers('x-branch-id') branch: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.wallet.grant(organizationId, input, branch, req.actor);
  }
}
