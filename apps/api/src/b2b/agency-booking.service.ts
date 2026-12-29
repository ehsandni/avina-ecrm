import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AgencyCommissionSnapshot,
  AuthenticatedActor,
} from '@nora/contracts';
import type { Prisma } from '@nora/database';
import { agencyCustomer } from '../customers/agency-customer.public';
import { CustomerService } from '../customers/customer.service';
import { DatabaseService } from '../database/database.service';
import {
  VerifiedGatewayReceiptPublic,
  type VerifiedGatewayProof,
  type GatewaySettlement,
} from '../finance/payments/verified-gateway-receipt.public';
import { registerAgencyPayment } from '../sales/agency-receipt.public';
import { nativeGatewayOwnsReceipt } from '../sales/gateway-settlement-source.public';
import { SalesService } from '../sales/sales.service';
import { AgencyCheckoutPublic } from '../site-commerce/agency-checkout.public';
import {
  assertGuestHasNoEffect,
  gatewayBankIdentity,
  lockGatewayIdentity,
} from '../site-commerce/guest-receipt-source.public';
import {
  siteBinding,
  siteContractIssuer,
  stableFingerprint,
} from '../site-commerce/site-commerce.policy';
import { WebsiteCheckoutHoldsService } from '../site-commerce/website-checkout-holds.service';
import {
  agencyPassenger,
  validateAgencyPurchase,
  type AgencyPurchase,
} from './agency-booking-input';
import { AgencyBookingPrice } from './agency-booking-price';
import { asAgencyJson, auditAgency } from './agency-operations';
import type { AgencyPrincipal } from './agency-sign.service';
import { postWallet, spendSources } from './agency-wallet.public';

type Order = Prisma.B2bAgencyOrderGetPayload<Record<string, never>>;
const conflict = () =>
  new ConflictException(
    'وضعیت یا اطلاعات سفارش تغییر کرده است. سوابق خرید را بررسی کنید.',
  );
const holdKey = (p: AgencyPrincipal, externalId: string) => ({
  siteCode: p.site,
  branchId: p.branchId,
  externalId,
});

@Injectable()
export class AgencyBookingService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AgencyBookingPrice) private readonly pricing: AgencyBookingPrice,
    @Inject(WebsiteCheckoutHoldsService)
    private readonly holds: WebsiteCheckoutHoldsService,
    @Inject(CustomerService) private readonly customers: CustomerService,
    @Inject(SalesService) private readonly sales: SalesService,
    @Inject(AgencyCheckoutPublic)
    private readonly checkout: AgencyCheckoutPublic,
    @Inject(VerifiedGatewayReceiptPublic)
    private readonly gateway: VerifiedGatewayReceiptPublic,
  ) {}
  async orders(p: AgencyPrincipal) {
    const rows = await this.db.client.b2bAgencyOrder.findMany({
      where: {
        organizationId: p.organizationId,
        companyId: p.companyId,
        site: p.site,
        ...(p.role === 'SALES' ? { signId: p.signId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        contract: {
          select: { contractNumber: true, status: true, departureDate: true },
        },
        sign: { select: { username: true } },
      },
    });
    return rows.map(
      ({
        externalId,
        kind,
        status,
        amount,
        commission,
        contract,
        sign,
        createdAt,
      }) => ({
        externalId,
        kind,
        status,
        amount: amount.toFixed(0),
        username: sign.username,
        createdAt,
        contract,
        commission:
          status === 'CANCELLED'
            ? '0'
            : ((commission as unknown as AgencyCommissionSnapshot | null)
                ?.total ?? '0'),
      }),
    );
  }
  async purchase(
    p: AgencyPrincipal,
    body: AgencyPurchase,
    actor: AuthenticatedActor,
  ) {
    if (p.role === 'FINANCE') throw new ForbiddenException();
    validateAgencyPurchase(body);
    const externalId = 'ags-' + body.key;
    const key = holdKey(p, externalId);
    const scoped = { ...actor, branchIds: [p.branchId] };
    const fingerprint = stableFingerprint([
      p.site,
      p.organizationId,
      p.signId,
      p.companyId,
      body,
    ]);
    const existing = await this.db.client.b2bAgencyOrder.findUnique({
      where: { site_externalId: { site: p.site, externalId } },
    });
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw conflict();
      return this.resume(existing, scoped);
    }
    const sale = await this.pricing.calculate(p, body.selection, scoped);
    if (body.quoteId !== sale.quoteId)
      throw new ConflictException(
        'قیمت سفر تغییر کرده است. مبلغ جدید را دوباره بررسی کنید.',
      );
    if (body.payment === 'DIRECT')
      await this.gateway.destination(p.site, scoped);
    else {
      const wallet = await this.db.client.b2bAgencyWallet.findUnique({
        where: {
          organizationId_companyId: {
            organizationId: p.organizationId,
            companyId: p.companyId,
          },
        },
      });
      spendSources(
        BigInt(wallet?.onlineBalance.toFixed(0) ?? '0'),
        BigInt(wallet?.manualBalance.toFixed(0) ?? '0'),
        BigInt(sale.net),
      );
    }
    const parties = body.people.map(agencyPassenger);
    for (const [i, person] of parties.entries()) {
      if (
        sale.international &&
        (!person.passportNumber ||
          !person.passportExpiryDate ||
          person.passportExpiryDate <=
            (sale.input.returnNotBefore || sale.input.departureDate))
      )
        throw new BadRequestException(
          'گذرنامه معتبر مسافر ' + (i + 1) + ' را ثبت کنید.',
        );
      const result = await this.customers.checkWebsitePassenger(
        person,
        scoped,
        p.branchId,
      );
      if (!result.valid)
        throw new BadRequestException(
          'مشخصات مسافر ' + (i + 1) + ' با مدرک هویتی مطابقت ندارد.',
        );
    }
    const persons: { id: string; displayName: string }[] = [];
    for (const person of parties) {
      const synced = await this.customers.syncWebsitePassenger(
        person,
        scoped,
        p.branchId,
        'site:' + p.site + ':passenger-sync',
        true,
      );
      persons.push(synced.data);
    }
    if (new Set(persons.map((person) => person.id)).size !== persons.length)
      throw new BadRequestException('مسافر تکراری ثبت شده است.');
    sale.input.passengers = sale.input.passengers.map((person, i) => ({
      ...person,
      customerId: persons[i]!.id,
      displayNameSnapshot: persons[i]!.displayName,
    }));
    sale.input.buyerContact = {
      name: p.agencyName,
      phone: p.mobile,
      address: body.address,
      postalCode: body.postalCode,
    };
    sale.input.services = sale.input.services.map((service) => ({
      ...service,
      metadata: {
        ...service.metadata,
        sourceSite: p.site,
        externalOrderId: externalId,
        catalogSalePriceTargetId: sale.targetId,
        websiteOrderDraftFingerprint: fingerprint,
      },
    }));
    await this.holds.prepare(
      p.site,
      externalId,
      {
        ...body.selection,
        customerExternalId: 'agency-' + p.signId,
        requesterName: p.fullName,
        requesterPhone: p.mobile,
      },
      scoped,
      sale.exchange,
    );
    let order: Order;
    try {
      order = await this.db.client.$transaction(async (tx) => {
        const created = await tx.b2bAgencyOrder.create({
          data: {
            site: p.site,
            externalId,
            organizationId: p.organizationId,
            companyId: p.companyId,
            signId: p.signId,
            amount: sale.net,
            kind: body.payment,
            status: 'PENDING',
            fingerprint,
            commission: asAgencyJson(sale.commission),
          },
        });
        sale.input.customerId = await agencyCustomer(
          tx,
          { id: p.organizationId, legalName: p.agencyName },
          p.branchId,
          actor.userId,
        );
        await this.checkout.freeze(tx, key, created.id, p.signId, sale);
        return created;
      });
    } catch (error) {
      const previous = await this.db.client.b2bAgencyOrder.findUnique({
        where: { site_externalId: { site: p.site, externalId } },
      });
      if (previous?.fingerprint === fingerprint)
        return this.resume(previous, scoped);
      if (!previous)
        await this.db.client.$transaction((tx) =>
          this.checkout.releaseUnpaid(tx, key),
        );
      throw error;
    }
    return this.resume(order, scoped);
  }
  private async paid(row: Order) {
    if (row.status !== 'PAID' || !row.contractId) throw conflict();
    const contract = await this.db.client.salesContract.findUniqueOrThrow({
      where: { id: row.contractId },
      select: { contractNumber: true, status: true },
    });
    return {
      externalId: row.externalId,
      amount: row.amount.toFixed(0),
      paid: true,
      contract,
    };
  }
  private async resume(row: Order, actor: AuthenticatedActor) {
    if (row.status === 'PAID') return this.paid(row);
    if (row.status !== 'PENDING') throw conflict();
    if (row.kind === 'DIRECT') {
      const hold = await this.holds.status(row.site, row.externalId, actor);
      if (hold.data.status !== 'PREPARED' || hold.data.remainingSeconds <= 0)
        throw conflict();
      return {
        externalId: row.externalId,
        amount: row.amount.toFixed(0),
        paid: false,
        expiresAt: hold.data.expiresAt,
      };
    }
    if (row.kind !== 'WALLET') throw conflict();
    try {
      return await this.complete(row, actor);
    } catch (error) {
      const current = await this.db.client.b2bAgencyOrder.findUniqueOrThrow({
        where: { id: row.id },
      });
      if (current.status === 'PAID') return this.paid(current);
      await this.db.client.$transaction(async (tx) => {
        const failed = await tx.b2bAgencyOrder.updateMany({
          where: { id: row.id, status: 'PENDING' },
          data: { status: 'FAILED' },
        });
        if (failed.count)
          await this.checkout.releaseUnpaid(tx, {
            siteCode: row.site,
            branchId: siteBinding(row.site, actor).branchId,
            externalId: row.externalId,
          });
      });
      throw error;
    }
  }
  private async lookup(
    site: string,
    externalId: string,
    actor: AuthenticatedActor,
  ) {
    const branchId = siteBinding(site, actor).branchId;
    const row = await this.db.client.b2bAgencyOrder.findFirst({
      where: {
        site,
        externalId,
        kind: 'DIRECT',
        access: { company: { code: siteContractIssuer(site) } },
      },
    });
    if (!row) throw new NotFoundException();
    return { row, scoped: { ...actor, branchIds: [branchId] } };
  }
  /** Called by the website server only after the bank has issued the redirect token. */
  async pin(site: string, externalId: string, actor: AuthenticatedActor) {
    const { row, scoped } = await this.lookup(site, externalId, actor);
    if (row.status !== 'PENDING') throw conflict();
    await this.holds.pin(site, externalId, row.id, scoped);
    return { attemptKey: row.id };
  }
  async fail(
    site: string,
    externalId: string,
    failureProof: NonNullable<
      Parameters<WebsiteCheckoutHoldsService['resolve']>[2]['failureProof']
    >,
    actor: AuthenticatedActor,
  ) {
    const { row, scoped } = await this.lookup(site, externalId, actor);
    await this.holds.resolve(
      site,
      externalId,
      { attemptKey: row.id, outcome: 'FAILED', failureProof },
      scoped,
    );
    await this.db.client.b2bAgencyOrder.updateMany({
      where: { id: row.id, status: 'PENDING' },
      data: { status: 'FAILED' },
    });
    return { released: true };
  }
  async settle(
    site: string,
    externalId: string,
    proof: VerifiedGatewayProof,
    actor: AuthenticatedActor,
  ) {
    const { row, scoped } = await this.lookup(site, externalId, actor);
    const verified = await this.gateway.resolve(
      site,
      externalId,
      proof,
      scoped,
    );
    if (
      !row.amount.eq(verified.amount) ||
      Date.parse(verified.verifiedAt) < row.createdAt.getTime() - 60000
    )
      throw conflict();
    if (
      row.status === 'PAID' &&
      row.gatewayReference ===
        gatewayBankIdentity(verified.terminalId, verified.bankReference)
    )
      return this.paid(row);
    if (row.status !== 'PENDING') throw conflict();
    await this.holds.resolve(
      site,
      externalId,
      { attemptKey: row.id, outcome: 'VERIFIED', gatewayReceipt: proof },
      scoped,
    );
    return this.complete(row, scoped, verified);
  }
  private async complete(
    row: Order,
    actor: AuthenticatedActor,
    bank?: GatewaySettlement,
  ) {
    const { site, externalId, organizationId, companyId } = row;
    const key = {
      siteCode: site,
      externalId,
      branchId: siteBinding(site, actor).branchId,
    };
    if ((row.kind === 'WALLET') === !!bank) throw conflict();
    const sale = await this.checkout.restore(key, row.id, row.kind);
    if (!row.amount.eq(sale.net)) throw conflict();
    const identity = bank
      ? gatewayBankIdentity(bank.terminalId, bank.bankReference)
      : null;
    await this.sales.create(
      sale.input,
      actor,
      key.branchId,
      'site:' + site + ':' + externalId,
      undefined,
      sale.prices,
      siteContractIssuer(site),
      true,
      async (tx, created) => {
        if (identity) {
          await lockGatewayIdentity(tx, identity);
          if (await nativeGatewayOwnsReceipt(tx, identity))
            throw new ConflictException('رسید بانک قبلاً استفاده شده است.');
          await assertGuestHasNoEffect(tx, identity);
        }
        const updated = await tx.b2bAgencyOrder.updateMany({
          where: {
            id: row.id,
            status: 'PENDING',
            contractId: null,
            ...(bank
              ? {}
              : { sign: { active: true, role: { in: ['MANAGER', 'SALES'] } } }),
          },
          data: {
            status: 'PAID',
            contractId: created.id,
            gatewayReference: identity,
          },
        });
        if (!updated.count) throw conflict();
        await this.checkout.bind(
          tx,
          key,
          row.id,
          row.kind,
          created.id,
          row.fingerprint,
        );
        if (!bank)
          await postWallet(tx, {
            kind: 'SPEND',
            actorUserId: actor.userId,
            amount: sale.net,
            companyId,
            organizationId,
            orderId: row.id,
            note: 'پرداخت قرارداد ' + created.contractNumber,
          });
        await registerAgencyPayment(tx, created, {
          actorId: actor.userId,
          orderId: row.id,
          companyId,
          amount: sale.net,
          commission: row.commission as unknown as AgencyCommissionSnapshot,
          fingerprint: row.fingerprint,
          gateway: bank,
        });
        await auditAgency(
          tx,
          actor,
          key.branchId,
          'order.paid',
          organizationId,
          {
            orderId: row.id,
            contractId: created.id,
            signId: row.signId,
            method: row.kind,
            companyId,
            amount: sale.net,
          },
        );
      },
    );
    return this.paid(
      await this.db.client.b2bAgencyOrder.findUniqueOrThrow({
        where: { id: row.id },
      }),
    );
  }
}
