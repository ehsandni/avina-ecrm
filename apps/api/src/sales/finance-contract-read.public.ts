import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Module,
  NotFoundException,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  FinanceContractReadV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import { DatabaseService } from '../database/database.service';
import { LegalEntitiesModule } from '../legal-entities/legal-entities.module';
import { ContractCompanyScope } from './contract-company-scope.public';
import { SalesBuyerContactCrypto } from './sales-buyer-contact.crypto';
import { salesDetailInclude } from './sales.repository';
import { presentSalesContract } from './sales.service';
import { MasterDataModule } from '../master-data/master-data.module';
import { MasterSalesDirectory } from '../master-data/master-sales-directory';

/** Sales-owned, read-only Finance port. Does not grant Sales commands/customer identity access. */
// Correlated predicate for a report that has already restricted its ledger and branch.
export function commercialIssuerMatches(
  name: string,
  capturedIssuer: Prisma.Sql,
  contractId: Prisma.Sql,
) {
  return Prisma.sql`EXISTS (SELECT 1 FROM legal_entities issuer
    WHERE issuer."persianName"=${name} AND issuer.id::text=COALESCE(${capturedIssuer},
      (SELECT c.legal_entity_id::text FROM sales_contracts c WHERE c.id=${contractId})))`;
}

@Injectable()
export class SalesFinanceContractRead {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(ContractCompanyScope) private readonly scope: ContractCompanyScope,
    @Inject(SalesBuyerContactCrypto)
    private readonly crypto: SalesBuyerContactCrypto,
    @Inject(MasterSalesDirectory)
    private readonly directory: MasterSalesDirectory,
  ) {}

  private async where(actor: AuthenticatedActor) {
    if (!actor.permissions.includes('finance.read'))
      throw new ForbiddenException();
    return {
      ...(await this.scope.where(actor, false, 'financeHiddenAt')),
      branchId: { in: [...actor.branchIds] },
    };
  }

  async byNumber(number: string, actor: AuthenticatedActor) {
    const row = await this.db.client.salesContract.findFirst({
      where: { AND: [await this.where(actor), { contractNumber: number }] },
      select: {
        id: true,
        contractNumber: true,
        branchId: true,
        legalEntity: { select: { id: true, code: true } },
      },
    });
    if (!row) throw new NotFoundException('قرارداد در این محدوده یافت نشد.');
    return row;
  }

  async references(ids: string[], actor: AuthenticatedActor) {
    if (!ids.length) return [];
    const rows = await this.db.client.salesContract.findMany({
      where: {
        AND: [await this.where(actor), { id: { in: [...new Set(ids)] } }],
      },
      select: { id: true, contractNumber: true },
    });
    return rows.map((row) => ({ id: row.id, number: row.contractNumber }));
  }

  async paymentReferences(ids: string[], actor: AuthenticatedActor) {
    if (!ids.length) return [];
    const rows = await this.db.client.salesContractPaymentEntry.findMany({
      where: {
        id: { in: [...new Set(ids)] },
        contract: await this.where(actor),
      },
      select: {
        id: true,
        contract: { select: { id: true, contractNumber: true } },
      },
    });
    return rows.map((row) => ({
      paymentId: row.id,
      id: row.contract.id,
      number: row.contract.contractNumber,
    }));
  }

  async read(
    id: string,
    actor: AuthenticatedActor,
  ): Promise<FinanceContractReadV1> {
    const visibility = await this.where(actor);
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        id,
      )
    )
      throw new BadRequestException('شناسه قرارداد معتبر نیست.');
    const row = await this.db.client.salesContract.findFirst({
      where: { AND: [visibility, { id }] },
      include: {
        ...salesDetailInclude,
        legalEntity: { select: { code: true, persianName: true } },
        websiteOrder: { select: { siteCode: true } },
      },
    });
    if (!row) throw new NotFoundException();
    const cityName = async (id: string) => {
      try {
        return (await this.directory.detail('cities', id)).data.name;
      } catch (error) {
        if (error instanceof NotFoundException) return null;
        throw error;
      }
    };
    const [originName, destinationName] = await Promise.all([
      cityName(row.originId),
      cityName(row.destinationId),
    ]);
    const academySale =
      row.legalEntity?.code === 'JAHAN_ACADEMIA' ||
      (row.legalEntity?.code === 'JAHAN_BASTAN' &&
        row.websiteOrder?.siteCode === 'jahan-academy');
    return {
      ...(academySale
        ? { academySale: true, financialCompanyName: 'جهان باستان' }
        : row.legalEntity
          ? { financialCompanyName: row.legalEntity.persianName }
          : {}),
      contract: {
        ...presentSalesContract(row, undefined, this.crypto),
        originName,
        destinationName,
      },
    };
  }
}

@Module({
  imports: [LegalEntitiesModule, MasterDataModule],
  providers: [SalesBuyerContactCrypto, SalesFinanceContractRead],
  exports: [SalesFinanceContractRead],
})
export class SalesFinanceContractReadModule {}
