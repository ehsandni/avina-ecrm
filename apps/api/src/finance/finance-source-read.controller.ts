import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../iam/auth.guard';
import { PermissionGuard } from '../iam/permission.guard';
import { RequirePermissions } from '../iam/iam.decorators';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { SalesFinanceContractRead } from '../sales/finance-contract-read.public';

import { DatabaseService } from '../database/database.service';
import { readAcademySalesDetail } from './accounting/academy-sales-detail';

@Controller('finance/source-contracts')
@UseGuards(AuthGuard, PermissionGuard)
@RequirePermissions('finance.read')
export class FinanceSourceReadController {
  constructor(
    @Inject(SalesFinanceContractRead)
    private readonly contracts: SalesFinanceContractRead,
    @Inject(DatabaseService) private readonly db: DatabaseService,
  ) {}
  @Get(':id/read')
  @Header('Cache-Control', 'private, no-store')
  async read(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    const result = await this.contracts.read(id, request.actor);
    if (!result.academySale) return result;
    return {
      ...result,
      salesOriginDetail: await readAcademySalesDetail(
        this.db.client,
        request.actor.branchIds,
      ),
    };
  }
}
