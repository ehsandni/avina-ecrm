import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type {
  TreasuryCheckRegistration,
  FinanceAuthorizationCommand,
  FinanceCheckCommand,
  FinanceWorkflowCheckInput,
} from '@nora/contracts';
import type { AuthenticatedRequest } from '../../iam/iam.types';
import { AuthGuard } from '../../iam/auth.guard';
import { PermissionGuard } from '../../iam/permission.guard';
import { RequirePermissions } from '../../iam/iam.decorators';
import { FinanceContractWorkflow } from './contract-workflow.service';
@Controller('finance/contract-workflow')
@UseGuards(AuthGuard, PermissionGuard)
@RequirePermissions('finance.read')
export class FinanceContractWorkflowController {
  constructor(
    @Inject(FinanceContractWorkflow)
    private readonly workflow: FinanceContractWorkflow,
  ) {}
  @Get('followups')
  @Header('Cache-Control', 'private, no-store')
  async followups(@Req() req: AuthenticatedRequest) {
    return { data: await this.workflow.followups(req.actor) };
  }
  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  async read(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return { data: await this.workflow.read(id, req.actor) };
  }
  @Post(':id/authorizations')
  async authorize(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: FinanceAuthorizationCommand,
    @Req() req: AuthenticatedRequest,
  ) {
    return { data: await this.workflow.authorize(id, input, req.actor) };
  }
  @Post(':id/instruments')
  async instrument(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: TreasuryCheckRegistration,
    @Req() req: AuthenticatedRequest,
  ) {
    return {
      data: await this.workflow.registerInstrument(id, input, req.actor),
    };
  }
  @Post(':id/guarantees')
  async register(
    @Param('id', ParseUUIDPipe) id: string,
    @Body()
    input: {
      operationId: string;
      contractVersion: number;
      checks: FinanceWorkflowCheckInput[];
    },
    @Req() req: AuthenticatedRequest,
  ) {
    return {
      data: await this.workflow.registerGuarantees(id, input, req.actor),
    };
  }
  @Post('checks/:id/decisions')
  async check(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: FinanceCheckCommand,
    @Req() req: AuthenticatedRequest,
  ) {
    return { data: await this.workflow.decideCheck(id, input, req.actor) };
  }
  @Post('checks/:id/replacement')
  async replace(
    @Param('id', ParseUUIDPipe) id: string,
    @Body()
    input: {
      operationId: string;
      expectedVersion: number;
      reason: string;
      check: FinanceWorkflowCheckInput;
    },
    @Req() req: AuthenticatedRequest,
  ) {
    return { data: await this.workflow.replaceCheck(id, input, req.actor) };
  }
}
