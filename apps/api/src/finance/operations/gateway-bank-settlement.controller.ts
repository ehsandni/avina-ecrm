import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Query,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../../iam/iam.types';
import { AuthGuard } from '../../iam/auth.guard';
import { PermissionGuard } from '../../iam/permission.guard';
import { RequirePermissions } from '../../iam/iam.decorators';
import {
  GatewayBankSettlementService,
  type GatewayBankSettlementCommand,
} from './gateway-bank-settlement.service';
@Controller('finance/gateway-bank-settlements')
@UseGuards(AuthGuard, PermissionGuard)
@RequirePermissions('finance.read')
export class GatewayBankSettlementController {
  constructor(
    @Inject(GatewayBankSettlementService)
    private readonly service: GatewayBankSettlementService,
  ) {}
  @Get('receipts')
  async choices(
    @Query('accountId') id: string,
    @Query('search') q: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return { data: await this.service.choices(id, q, req.actor) };
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@Req() req: AuthenticatedRequest) {
    return { data: await this.service.list(req.actor) };
  }
  @Post()
  async create(
    @Body() input: GatewayBankSettlementCommand,
    @Req() req: AuthenticatedRequest,
  ) {
    return { data: await this.service.register(input, req.actor) };
  }
  @Post(':id/decision')
  async decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body()
    input: {
      operationId: string;
      expectedVersion: number;
      action: 'APPROVE' | 'REJECT';
      reason: string;
    },
    @Req() req: AuthenticatedRequest,
  ) {
    return { data: await this.service.decide(id, input, req.actor) };
  }
}
