import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../iam/auth.guard';
import type { AuthenticatedRequest } from '../../iam/iam.types';
import { FinanceContractCases } from './contract-cases.service';
import { FinancePayrollService } from './finance-payroll.service';

@Controller('finance/requests')
@UseGuards(AuthGuard)
export class FinanceRequestsController {
  constructor(
    @Inject(FinancePayrollService)
    private readonly service: FinancePayrollService,
    @Inject(FinanceContractCases) private readonly cases: FinanceContractCases,
  ) {}
  @Post() @Header('Cache-Control', 'private, no-store') create(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.createManual(body, req.actor);
  }
  @Get(':id') @Header('Cache-Control', 'private, no-store') detail(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.detail(id, req.actor);
  }
  @Post(':id/case-review')
  async caseReview(
    @Param('id') id: string,
    @Body() input: Parameters<FinanceContractCases['decide']>[1],
    @Req() req: AuthenticatedRequest,
  ) {
    await this.cases.decide(id, input, req.actor);
    return this.service.detail(id, req.actor);
  }
  @Post(':id/action') @Header('Cache-Control', 'private, no-store') action(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.action(id, body, req.actor);
  }
}
