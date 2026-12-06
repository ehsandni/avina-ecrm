import { VerifiedGatewayReceiptPublic } from './verified-gateway-receipt.public';
import {
  BadRequestException,
  Inject,
  Injectable,
  Module,
} from '@nestjs/common';
import type { Prisma } from '@nora/database';
import { DatabaseService } from '../../database/database.service';
import { BankAccountCrypto } from '../bank-accounts/bank-account.crypto';
import { MasterDataModule } from '../../master-data/master-data.module';
import { MasterProcurementDirectory } from '../../master-data/master-procurement-directory';

/** Called only after Sales authorizes access to the specific contract. */
export async function salesCollectionCheck(
  tx: Prisma.TransactionClient,
  contractId: string,
  paymentId: string,
  followReplacements: boolean,
) {
  const select = { id: true, status: true, type: true } as const;
  let instrument = await tx.financeCheck.findFirst({
    where: { paymentId, contractId },
    select,
  });
  const seen = new Set<string>();
  while (followReplacements && instrument?.status === 'REPLACED') {
    if (seen.has(instrument.id))
      throw new BadRequestException('زنجیره جایگزینی چک معتبر نیست.');
    seen.add(instrument.id);
    instrument = await tx.financeCheck.findFirst({
      where: { replacementOfId: instrument.id, contractId },
      select,
    });
  }
  return instrument;
}

export async function salesReceiptAccounts(
  db: Pick<
    Prisma.TransactionClient,
    'financeSettlementAccount' | 'financeBankAccountAudit'
  >,
  branchId: string,
  crypto: BankAccountCrypto,
  actorUserId: string,
) {
  const rows = await db.financeSettlementAccount.findMany({
    where: { branchId, currencyCode: { not: null }, isActive: true },
    select: {
      id: true,
      title: true,
      currencyCode: true,
      kind: true,
      maskedIdentifier: true,
      branchId: true,
      bankId: true,
      bankIdentifiers: true,
    },
    orderBy: [{ title: 'asc' }, { id: 'asc' }],
  });
  return Promise.all(
    rows
      .filter(
        (row): row is typeof row & { currencyCode: string; branchId: string } =>
          row.currencyCode !== null && row.branchId !== null,
      )
      .map(async ({ bankIdentifiers, branchId: accountBranch, ...row }) => {
        const identifiers = crypto.open(
          bankIdentifiers,
          `finance:company-bank:v1:${accountBranch}:${row.bankId}:${row.id}`,
        );
        if (bankIdentifiers !== null) {
          await db.financeBankAccountAudit.create({
            data: {
              accountId: row.id,
              actorUserId,
              action: 'REVEAL',
              metadata: {
                source: 'sales-payment-destination',
                branchId: accountBranch,
              },
            },
          });
        }
        return { ...row, ...identifiers };
      }),
  );
}

/** Sales must authorize the contract and payment capability before calling. */
@Injectable()
export class SalesReceiptAccountsPublic {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(BankAccountCrypto) private readonly crypto: BankAccountCrypto,
    @Inject(MasterProcurementDirectory)
    private readonly directory: MasterProcurementDirectory,
  ) {}
  list(branchId: string, actorUserId: string) {
    return this.database.client.$transaction(async (tx) => {
      const rows = await salesReceiptAccounts(
        tx,
        branchId,
        this.crypto,
        actorUserId,
      );
      const banks = await this.directory.bankNames(
        [...new Set(rows.flatMap((row) => (row.bankId ? [row.bankId] : [])))],
        tx,
      );
      const names = new Map(banks.map((bank) => [bank.id, bank.name]));
      return rows.map(({ bankId, ...row }) => ({
        ...row,
        bankName: bankId ? (names.get(bankId) ?? null) : null,
      }));
    });
  }
}

@Module({
  imports: [MasterDataModule],
  providers: [
    BankAccountCrypto,
    SalesReceiptAccountsPublic,
    VerifiedGatewayReceiptPublic,
  ],
  exports: [SalesReceiptAccountsPublic, VerifiedGatewayReceiptPublic],
})
export class SalesReceiptAccountsModule {}

/** Validate in the Sales payment transaction; never confirms a receipt. */
export async function salesReceiptDestination(
  db: Pick<Prisma.TransactionClient, 'financeSettlementAccount'>,
  input: { destinationAccountId?: string | null; currencyCode: string },
  branchId: string,
) {
  if (!input.destinationAccountId) return {};
  const account = await db.financeSettlementAccount.findFirst({
    where: {
      id: input.destinationAccountId,
      branchId,
      currencyCode: input.currencyCode.toUpperCase(),
      isActive: true,
    },
    select: { id: true, title: true },
  });
  if (!account)
    throw new BadRequestException(
      'حساب مقصد برای شعبه و ارز پرداخت معتبر نیست.',
    );
  return {
    destinationAccountId: account.id,
    destinationAccountTitle: account.title,
  };
}
