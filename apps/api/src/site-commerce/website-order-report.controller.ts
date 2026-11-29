import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Inject,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { AuthGuard } from '../iam/auth.guard';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { SalesService } from '../sales/sales.service';

// Sales applies its registered-contract visibility rules for the selected company,
// branch and owner before any corresponding website order can enter the report.
@Controller('sales/website-order-report')
@UseGuards(AuthGuard)
export class WebsiteOrderReportController {
  constructor(
    @Inject(SalesService) private readonly sales: SalesService,
    @Inject(DatabaseService) private readonly db: DatabaseService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async page(@Req() req: AuthenticatedRequest, @Query('page') raw = '1') {
    if (!/^[1-9]\d{0,3}$/.test(raw)) throw new BadRequestException();
    const contracts = await this.sales.list(
      {
        recordSet: 'REGISTERED',
        sortBy: 'contractNumber',
        sortDirection: 'asc',
        page: Number(raw),
        pageSize: 50,
      },
      req.actor,
    );
    const authorized = new Map(contracts.data.map((c) => [c.id, c]));
    const orders = authorized.size
      ? await this.db.client.websiteOrder.findMany({
          where: {
            contractId: { in: [...authorized.keys()] },
            branchId: { in: req.actor.branchIds },
          },
          select: { id: true, branchId: true, contractId: true },
          orderBy: { id: 'asc' },
        })
      : [];
    return {
      data: orders.map((order) => {
        const contract = authorized.get(order.contractId)!;
        if (
          contract.branchId !== order.branchId ||
          contract.issuerCompany === undefined
        )
          throw new Error('INCONSISTENT_WEBSITE_ORDER_SCOPE');
        return {
          id: order.id,
          branchId: order.branchId,
          number: contract.contractNumber,
          company: contract.issuerCompany
            ? {
                id: contract.issuerCompany.id,
                persianName: contract.issuerCompany.persianName,
              }
            : null,
        };
      }),
      scannedContractIds: [...authorized.keys()],
      contracts: contracts.meta,
    };
  }
}
