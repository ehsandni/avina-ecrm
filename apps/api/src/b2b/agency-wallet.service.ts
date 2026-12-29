import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import * as Joi from 'joi';
import { DatabaseService } from '../database/database.service';
import {
  VerifiedGatewayReceiptPublic,
  type VerifiedGatewayProof,
} from '../finance/payments/verified-gateway-receipt.public';
import { nativeGatewayOwnsReceipt } from '../sales/gateway-settlement-source.public';
import {
  siteBinding,
  siteContractIssuer,
  stableFingerprint,
} from '../site-commerce/site-commerce.policy';
import {
  assertGuestHasNoEffect,
  gatewayBankIdentity,
  lockGatewayIdentity,
} from '../site-commerce/guest-receipt-source.public';
import {
  agencyStaffScope,
  auditAgency,
  uuid,
  validateAgency,
} from './agency-operations';
import type { AgencyPrincipal } from './agency-sign.service';
import { postWallet, walletView } from './agency-wallet.public';

export type FundingInput = { amount: string; key: string };
export type GrantInput = FundingInput & { companyId: string; note: string };
const funding = {
  amount: Joi.string()
    .pattern(/^[1-9]\d{0,15}$/)
    .required(),
  key: uuid.required(),
};
@Injectable()
export class AgencyWalletService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(VerifiedGatewayReceiptPublic)
    private readonly gateway: VerifiedGatewayReceiptPublic,
  ) {}
  async summary(
    organizationId: string,
    branch: string,
    actor: AuthenticatedActor,
  ) {
    agencyStaffScope(actor, branch);
    if (
      !actor.permissions.includes('b2b.credit.read') &&
      !actor.permissions.includes('b2b.credit.manage')
    )
      throw new ForbiddenException();
    const rows = await this.db.client.b2bCompanyAccess.findMany({
      where: { organizationId },
      include: { wallet: true },
    });
    return rows.map((a) => ({
      ...walletView(a.companyId, a.wallet),
      enabled: a.enabled,
    }));
  }
  async ledger(organizationId: string, companyId: string) {
    const wallet = await this.db.client.b2bAgencyWallet.findUnique({
      where: { organizationId_companyId: { organizationId, companyId } },
      include: {
        entries: {
          take: 50,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            kind: true,
            manualDelta: true,
            onlineDelta: true,
            createdAt: true,
          },
        },
      },
    });
    return {
      ...walletView(companyId, wallet),
      entries:
        wallet?.entries.map((e) => ({
          ...e,
          manualDelta: e.manualDelta.toFixed(0),
          onlineDelta: e.onlineDelta.toFixed(0),
        })) ?? [],
    };
  }
  async grant(
    organizationId: string,
    input: GrantInput,
    branch: string,
    actor: AuthenticatedActor,
  ) {
    agencyStaffScope(actor, branch);
    if (!actor.permissions.includes('b2b.credit.manage'))
      throw new ForbiddenException();
    validateAgency(
      input,
      {
        ...funding,
        companyId: uuid.required(),
        note: Joi.string().trim().min(3).max(300).required(),
      },
      'شرکت، مبلغ مثبت ریالی و توضیح را وارد کنید.',
    );
    return this.db.client.$transaction(async (tx) => {
      const result = await postWallet(tx, {
        kind: 'GRANT',
        commandKey: input.key,
        companyId: input.companyId,
        organizationId,
        actorUserId: actor.userId,
        note: input.note,
        amount: input.amount,
      });
      if (!result.replay)
        await auditAgency(
          tx,
          actor,
          branch,
          'wallet.granted',
          organizationId,
          input,
        );
      return result.wallet;
    });
  }
  async start(
    p: AgencyPrincipal,
    input: FundingInput,
    actor: AuthenticatedActor,
  ) {
    if (!['FINANCE', 'MANAGER'].includes(p.role))
      throw new ForbiddenException();
    validateAgency(input, funding);
    await this.gateway.destination(p.site, actor);
    const externalId = 'b2b-' + input.key;
    const fingerprint = stableFingerprint([
      p.site,
      p.organizationId,
      p.signId,
      input.amount,
    ]);
    const row = await this.db.client.b2bAgencyOrder.upsert({
      where: { site_externalId: { site: p.site, externalId } },
      create: {
        site: p.site,
        externalId,
        organizationId: p.organizationId,
        companyId: p.companyId,
        signId: p.signId,
        amount: input.amount,
        status: 'PENDING',
        kind: 'TOPUP',
        fingerprint,
      },
      update: {},
    });
    if (row.fingerprint !== fingerprint || row.status !== 'PENDING')
      throw new ConflictException('وضعیت درخواست پرداخت تغییر کرده است.');
    return { externalId, amount: row.amount.toFixed(0) };
  }
  /** This route accepts only a server-authenticated, order-bound bank witness. */
  async settle(
    site: string,
    externalId: string,
    proof: VerifiedGatewayProof,
    actor: AuthenticatedActor,
  ) {
    const binding = siteBinding(site, actor);
    const confirmed = await this.gateway.resolve(
      site,
      externalId,
      proof,
      actor,
    );
    if (confirmed.branchId !== binding.branchId) throw new ForbiddenException();
    const identity = gatewayBankIdentity(
      confirmed.terminalId,
      confirmed.bankReference,
    );
    return this.db.client.$transaction(async (tx) => {
      await lockGatewayIdentity(tx, identity);
      const row = await tx.b2bAgencyOrder.findFirst({
        where: {
          site,
          externalId,
          kind: 'TOPUP',
          access: { company: { code: siteContractIssuer(site) } },
        },
      });
      if (!row) throw new NotFoundException();
      if (
        !row.amount.eq(confirmed.amount) ||
        Date.parse(confirmed.verifiedAt) < row.createdAt.getTime() - 60000
      )
        throw new BadRequestException(
          'مبلغ یا زمان تراکنش با شارژ مطابقت ندارد.',
        );
      if (row.status === 'PAID' && row.gatewayReference === identity)
        return { paid: true };
      if (await nativeGatewayOwnsReceipt(tx, identity))
        throw new ConflictException('رسید بانکی قبلاً استفاده شده است.');
      await assertGuestHasNoEffect(tx, identity);
      const saved = await tx.b2bAgencyOrder.updateMany({
        where: { id: row.id, status: 'PENDING' },
        data: { status: 'PAID', gatewayReference: identity },
      });
      if (!saved.count)
        throw new ConflictException('درخواست قبلاً رسیدگی شده است.');
      await postWallet(tx, {
        kind: 'TOPUP',
        actorUserId: actor.userId,
        orderId: row.id,
        amount: confirmed.amount,
        note: 'شارژ آنلاین تأییدشده',
        organizationId: row.organizationId,
        companyId: row.companyId,
      });
      await auditAgency(
        tx,
        actor,
        binding.branchId,
        'wallet.topup',
        row.organizationId,
        { orderId: row.id, identity, confirmed },
      );
      return { paid: true };
    });
  }
}
