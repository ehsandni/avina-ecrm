import { setTimeout as delay } from 'node:timers/promises';
import type { Prisma } from '@nora/database';
import {
  contractIssuerCode,
  ledgerCompanyCode,
} from '../legal-entities/contract-issuer.public';
import { reserveSalesSerial } from '../system-management/sales-numbering.public';

const companyDigits = {
  NIYAYESH_SEIR_SAHAR: '1',
  JAHAN_BASTAN: '2',
  GHESATI_RO: '3',
} as const;
const contractYear = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
});

export async function issueCompanyContractNumber(
  tx: Prisma.TransactionClient,
  issuerId: string,
  actorUserId: string,
  createdAt: Date,
) {
  const code = await contractIssuerCode(tx, issuerId);
  const digit = companyDigits[ledgerCompanyCode(code)];
  const year = contractYear
    .formatToParts(createdAt)
    .find((part) => part.type === 'year')!.value;
  const prefix = year.slice(-2) + digit;
  // Include all historical issuers and archived contracts. Ignore other formats.
  const [highest] = await tx.$queryRaw<Array<{ number: string }>>`
    SELECT contract_number AS number FROM sales_contracts
    WHERE contract_number BETWEEN ${prefix + '00001'} AND ${prefix + '99999'}
      AND contract_number ~ ${'^' + prefix + '[0-9]{5}$'}
    ORDER BY contract_number DESC LIMIT 1
  `;
  const serial = await reserveSalesSerial(
    tx,
    prefix,
    highest ? Number(highest.number.slice(3)) : 0,
    actorUserId,
  );
  return prefix + serial;
}

export async function retrySalesContractCreate<T>(
  create: () => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await create();
    } catch (error) {
      // PostgreSQL aborts the whole Serializable transaction on contention.
      // Retry only that known rollback, never an uncertain commit or domain error.
      if (attempt >= 7 || !isSerializationAbort(error)) throw error;
      const windowMs = Math.min(200, 8 * 2 ** attempt);
      await delay(windowMs + Math.floor(Math.random() * windowMs));
    }
  }
}

function isSerializationAbort(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  // A serialization failure at COMMIT comes directly from the PostgreSQL adapter.
  type DriverCause = { originalCode?: unknown; kind?: unknown };
  const known = error as {
    name?: unknown;
    cause?: DriverCause;
    code?: unknown;
    meta?: {
      code?: unknown;
      driverAdapterError?: {
        cause?: DriverCause;
      };
    };
  };
  if (known.code === 'P2034') return true;
  if (known.name === 'DriverAdapterError')
    return (
      known.cause?.originalCode === '40001' ||
      known.cause?.kind === 'TransactionWriteConflict'
    );
  // Raw UPDATE errors can retain SQLSTATE/adapter details under P2010.
  return (
    known.code === 'P2010' &&
    (known.meta?.code === '40001' ||
      known.meta?.driverAdapterError?.cause?.originalCode === '40001' ||
      known.meta?.driverAdapterError?.cause?.kind ===
        'TransactionWriteConflict')
  );
}
