import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  SalesContractCreateRequest,
  PackagePublishedSaleV1,
  AgencyCommissionSnapshot,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import { DatabaseService } from '../database/database.service';
import {
  SalesBuyerContactCrypto,
  type SalesBuyerContactEnvelope,
} from '../sales/sales-buyer-contact.crypto';
import { CheckoutTicketCapacity } from '../ticket-catalog/checkout-ticket-capacity';
import {
  agencyRialRooms,
  agencyHoldTotals,
  type AgencyExchange,
} from './agency-exchange.public';
import { stableFingerprint } from './site-commerce.policy';

type SessionKey = { siteCode: string; externalId: string; branchId: string };
type Sale = {
  input: SalesContractCreateRequest;
  commission: AgencyCommissionSnapshot;
  exchange?: AgencyExchange;
  gross: string;
  net: string;
  prices: readonly PackagePublishedSaleV1[];
  fareContext: readonly PackagePublishedSaleV1[];
  targetId: string | null;
  quoteId: string;
};
type Frozen = {
  offerIds: string[];
  targetId: string | null;
  birthDates: string[];
  offers: {
    id: string;
    departureAt: string;
    arrivalAt: string;
    cabinClassCode: string;
  }[];
  frozenPackageSales: PackagePublishedSaleV1[];
  agencyExchange?: AgencyExchange;
  priceComponents: { amount: string; currencyCode: string }[];
  agency?: {
    orderId: string;
    fareContext?: PackagePublishedSaleV1[];
    contract: SalesContractCreateRequest;
    contact: SalesBuyerContactEnvelope;
    quoteId: string;
    net: string;
    gross: string;
  };
};
const conflict = () =>
  new ConflictException(
    'مشخصات رزرو و سفارش آژانس مطابقت ندارند. قیمت را دوباره بررسی کنید.',
  );
const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

@Injectable()
export class AgencyCheckoutPublic {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(SalesBuyerContactCrypto)
    private readonly crypto: SalesBuyerContactCrypto,
    @Inject(CheckoutTicketCapacity)
    private readonly capacity: CheckoutTicketCapacity,
  ) {}
  /** Only a server-generated, validated draft can be frozen. No passport or national IDs go into the hold. */
  async freeze(
    tx: Prisma.TransactionClient,
    key: SessionKey,
    orderId: string,
    signId: string,
    sale: Sale,
  ) {
    const row = await tx.websiteCheckoutSession.findUnique({
      where: { siteCode_branchId_externalId: key },
    });
    if (
      !row ||
      row.status !== 'PREPARED' ||
      row.customerExternalId !== 'agency-' + signId ||
      row.expiresAt <= new Date()
    )
      throw conflict();
    const s = row.quoteSnapshot as unknown as Frozen;
    if (sale.exchange) agencyHoldTotals(s.frozenPackageSales, sale.exchange);
    const { buyerContact, ...contract } = sale.input;
    const legs = sale.input.ticketSelections ?? [];
    const alreadyDeducted = sale.targetId
      ? sale.commission.lines.reduce((n, l) => n + BigInt(l.base), 0n)
      : 0n;
    const published = (BigInt(sale.gross) - alreadyDeducted).toString();
    if (
      !buyerContact ||
      s.agency ||
      s.targetId !== sale.targetId ||
      stableFingerprint(s.agencyExchange ?? null) !==
        stableFingerprint(sale.exchange ?? null) ||
      s.priceComponents.length !== 1 ||
      s.priceComponents[0]?.currencyCode !== 'IRR' ||
      !new Prisma.Decimal(s.priceComponents[0].amount).eq(published) ||
      stableFingerprint(s.birthDates) !==
        stableFingerprint(contract.passengers.map((p) => p.birthDate)) ||
      s.offers.length !== legs.length ||
      s.offers.some(
        (o, i) =>
          o.id !== legs[i]?.offerId ||
          o.departureAt !== legs[i]?.departureAt ||
          o.arrivalAt !== legs[i]?.arrivalAt ||
          o.cabinClassCode !== legs[i]?.cabinClassCode,
      ) ||
      stableFingerprint(s.frozenPackageSales) !== stableFingerprint(sale.prices)
    )
      throw conflict();
    const update = await tx.websiteCheckoutSession.updateMany({
      where: { id: row.id, status: 'PREPARED', expiresAt: { gt: new Date() } },
      data: {
        quoteSnapshot: json({
          ...s,
          agency: {
            contract,
            orderId,
            fareContext: sale.fareContext,
            contact: this.crypto.protect(buyerContact),
            quoteId: sale.quoteId,
            gross: sale.gross,
            net: sale.net,
          },
        }),
      },
    });
    if (!update.count) throw conflict();
    return row.expiresAt;
  }
  async restore(key: SessionKey, orderId: string, kind: string) {
    const row = await this.db.client.websiteCheckoutSession.findUnique({
      where: { siteCode_branchId_externalId: key },
    });
    if (!row) throw new NotFoundException();
    const s = row.quoteSnapshot as unknown as Frozen;
    if (
      s.agency?.orderId !== orderId ||
      row.status !== (kind === 'WALLET' ? 'PREPARED' : 'VERIFIED')
    )
      throw conflict();
    const buyerContact = this.crypto.decrypt(s.agency.contact);
    if (!buyerContact) throw conflict();
    const original = [...s.frozenPackageSales, ...(s.agency.fareContext ?? [])];
    return {
      input: { ...s.agency.contract, buyerContact },
      prices: s.agencyExchange
        ? agencyRialRooms(original, s.agencyExchange)
        : original,
      net: s.agency.net,
    };
  }
  async bind(
    tx: Prisma.TransactionClient,
    key: SessionKey,
    orderId: string,
    kind: string,
    contractId: string,
    fingerprint: string,
  ) {
    const wallet = kind === 'WALLET';
    const row = await tx.websiteCheckoutSession.findUnique({
      where: { siteCode_branchId_externalId: key },
    });
    if (
      !row ||
      (row.quoteSnapshot as unknown as Frozen).agency?.orderId !== orderId
    )
      throw conflict();
    const update = await tx.websiteCheckoutSession.updateMany({
      where: {
        id: row.id,
        contractId: null,
        status: wallet ? 'PREPARED' : 'VERIFIED',
        ...(wallet ? { expiresAt: { gt: new Date() } } : {}),
      },
      data: {
        contractId,
        status: 'BOUND',
        ...(wallet ? { paymentAttemptKey: orderId } : {}),
      },
    });
    if (!update.count) throw conflict();
    if (wallet) await this.capacity.pin(tx, row.id, row.branchId, orderId);
    await this.capacity.bind(tx, row.id, row.branchId, contractId);
    await tx.websiteOrder.create({ data: { ...key, contractId, fingerprint } });
  }
  async releaseUnpaid(tx: Prisma.TransactionClient, key: SessionKey) {
    const row = await tx.websiteCheckoutSession.findUnique({
      where: { siteCode_branchId_externalId: key },
    });
    if (!row) return;
    const changed = await tx.websiteCheckoutSession.updateMany({
      where: { id: row.id, status: 'PREPARED', paymentAttemptKey: null },
      data: { status: 'RELEASED' },
    });
    if (changed.count)
      await tx.ticketOfferCapacityHold.updateMany({
        where: {
          checkoutSessionId: row.id,
          status: 'ACTIVE',
          paymentPendingAt: null,
        },
        data: { status: 'RELEASED', releasedAt: new Date() },
      });
  }
}
