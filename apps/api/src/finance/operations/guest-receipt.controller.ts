import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../iam/auth.guard';
import { PermissionGuard } from '../../iam/permission.guard';
import { RequirePermissions } from '../../iam/iam.decorators';
import type { AuthenticatedRequest } from '../../iam/iam.types';
import { GuestReceiptService } from './guest-receipt.service';

@Controller('finance/guest-receipts')
@UseGuards(AuthGuard, PermissionGuard)
@RequirePermissions('finance.read')
export class GuestReceiptController {
  constructor(
    @Inject(GuestReceiptService) private readonly service: GuestReceiptService,
  ) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @Req() req: AuthenticatedRequest,
    @Query('search') search?: string,
    @Query('page') page = '1',
    @Query('prior') prior = 'false',
  ) {
    if (!/^[1-9]\d{0,5}$/.test(page) || !['true', 'false'].includes(prior))
      throw new BadRequestException();
    return this.service.list(req.actor, search, Number(page), prior === 'true');
  }
  @Get(':id/contracts')
  @Header('Cache-Control', 'private, no-store')
  async targets(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('number') number: string,
  ) {
    return { data: await this.service.targets(req.actor, id, number) };
  }
  @Post(':id/allocate')
  allocate(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: unknown,
  ) {
    return this.service.allocate(req.actor, id, input);
  }
  @Post(':id/accounting')
  sync(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.sync(req.actor, id);
  }
}
