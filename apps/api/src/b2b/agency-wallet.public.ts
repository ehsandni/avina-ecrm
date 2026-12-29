import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { AgencyWalletView } from '@nora/contracts';
import { Prisma } from '@nora/database';
import type { AgencyTx } from './agency-operations';

type Wallet = Prisma.B2bAgencyWalletGetPayload<Record<string, never>>;
type Movement = {
  organizationId: string;
  companyId: string;
  actorUserId: string;
  note: string;
} & (
  | { kind: 'GRANT'; commandKey: string; amount: string; orderId?: never }
  | {
      kind: 'TOPUP' | 'SPEND' | 'REFUND';
      orderId: string;
      amount: string;
      commandKey?: never;
    }
);
export function walletView(
  companyId: string,
  row?: Wallet | null,
): AgencyWalletView {
  const onlineIn = row?.onlineIn.toFixed(0) ?? '0',
    manualIn = row?.manualIn.toFixed(0) ?? '0',
    onlineBalance = row?.onlineBalance.toFixed(0) ?? '0',
    manualBalance = row?.manualBalance.toFixed(0) ?? '0';
  const total = BigInt(onlineBalance) + BigInt(manualBalance);
  return {
    companyId,
    onlineIn,
    manualIn,
    onlineBalance,
    manualBalance,
    balance: String(total),
    version: row?.version ?? 0,
    spent: String(BigInt(onlineIn) + BigInt(manualIn) - total),
  };
}

export function spendSources(online: bigint, manual: bigint, amount: bigint) {
  if (amount <= 0n || manual < 0n || online < 0n)
    throw new BadRequestException('مبلغ معتبر نیست.');
  if (online + manual < amount)
    throw new ConflictException(
      'موجودی کافی نیست. کیف پول را شارژ کنید یا کل مبلغ را از درگاه بپردازید.',
    );
  const used = online < amount ? online : amount;
  return { onlineDelta: -used, manualDelta: used - amount };
}

/** Caller owns the transaction containing the order/contract state transition. */
export async function postWallet(tx: AgencyTx, m: Movement) {
  const key = { organizationId: m.organizationId, companyId: m.companyId };
  if (!/^[1-9]\d{0,19}$/.test(m.amount))
    throw new BadRequestException('مبلغ باید بیشتر از صفر باشد.');
  const amount = BigInt(m.amount),
    commandKey =
      m.kind === 'GRANT' ? 'manual:' + m.commandKey : m.kind + ':' + m.orderId;
  const access = await tx.b2bCompanyAccess.findUnique({
    where: { organizationId_companyId: key },
    select: {
      enabled: true,
      company: { select: { isActive: true } },
      cooperation: { select: { organization: { select: { isActive: true } } } },
    },
  });
  if (
    !access ||
    ((m.kind === 'SPEND' || m.kind === 'GRANT') &&
      (!access.enabled ||
        !access.company.isActive ||
        !access.cooperation.organization.isActive))
  )
    throw new ForbiddenException();
  if (m.kind !== 'GRANT') {
    const order = await tx.b2bAgencyOrder.findFirst({
      where: {
        ...key,
        id: m.orderId,
        amount: m.amount,
        kind: m.kind === 'TOPUP' ? 'TOPUP' : 'WALLET',
      },
    });
    if (!order)
      throw new NotFoundException('سفارش مطابق با این حساب وجود ندارد.');
  }
  await tx.b2bAgencyWallet.upsert({
    where: { organizationId_companyId: key },
    create: key,
    update: { version: { increment: 0 } },
  });
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM b2b_agency_wallets WHERE "organizationId"=${key.organizationId}::uuid AND "companyId"=${key.companyId}::uuid FOR UPDATE`,
  );
  const wallet = await tx.b2bAgencyWallet.findUniqueOrThrow({
    where: { organizationId_companyId: key },
  });
  const previous = await tx.b2bWalletEntry.findUnique({
    where: { commandKey },
  });
  if (previous) {
    if (
      previous.walletId !== wallet.id ||
      previous.kind !== m.kind ||
      !previous.manualDelta.add(previous.onlineDelta).abs().eq(m.amount) ||
      (m.kind === 'GRANT' &&
        (previous.actorUserId !== m.actorUserId || previous.note !== m.note))
    )
      throw new ConflictException(
        'شناسه عملیات قبلاً با مشخصات دیگری ثبت شده است.',
      );
    return { wallet: walletView(key.companyId, wallet), replay: true };
  }
  let onlineDelta = 0n,
    manualDelta = 0n;
  if (m.kind === 'SPEND') {
    ({ onlineDelta, manualDelta } = spendSources(
      BigInt(wallet.onlineBalance.toFixed(0)),
      BigInt(wallet.manualBalance.toFixed(0)),
      amount,
    ));
  } else if (m.kind === 'TOPUP') onlineDelta = amount;
  else if (m.kind === 'GRANT') manualDelta = amount;
  else {
    const spend = await tx.b2bWalletEntry.findUnique({
      where: { orderId_kind: { orderId: m.orderId, kind: 'SPEND' } },
    });
    if (
      !spend ||
      spend.walletId !== wallet.id ||
      !spend.onlineDelta.add(spend.manualDelta).neg().eq(m.amount)
    )
      throw new ConflictException('برداشت اولیه منطبق پیدا نشد.');
    onlineDelta = -BigInt(spend.onlineDelta.toFixed(0));
    manualDelta = -BigInt(spend.manualDelta.toFixed(0));
  }
  const row = await tx.b2bAgencyWallet.update({
    where: { id: wallet.id },
    data: {
      onlineBalance: { increment: String(onlineDelta) },
      manualBalance: { increment: String(manualDelta) },
      ...(m.kind === 'TOPUP' ? { onlineIn: { increment: m.amount } } : {}),
      ...(m.kind === 'GRANT' ? { manualIn: { increment: m.amount } } : {}),
      version: { increment: 1 },
    },
  });
  await tx.b2bWalletEntry.create({
    data: {
      commandKey,
      kind: m.kind,
      actorUserId: m.actorUserId,
      note: m.note,
      walletId: wallet.id,
      onlineDelta: String(onlineDelta),
      manualDelta: String(manualDelta),
      orderId: m.orderId ?? null,
    },
  });
  return { wallet: walletView(row.companyId, row), replay: false };
}

export async function cancelAgencyOrder(
  tx: AgencyTx,
  contractId: string,
  actorUserId: string,
) {
  const order = await tx.b2bAgencyOrder.findUnique({ where: { contractId } });
  if (!order || order.status === 'CANCELLED') return;
  const changed = await tx.b2bAgencyOrder.updateMany({
    where: { id: order.id, status: order.status },
    data: { status: 'CANCELLED' },
  });
  if (changed.count !== 1)
    throw new ConflictException('وضعیت خرید آژانس تغییر کرده است.');
  if (order.kind === 'WALLET' && order.status === 'PAID') {
    await postWallet(tx, {
      kind: 'REFUND',
      orderId: order.id,
      organizationId: order.organizationId,
      companyId: order.companyId,
      amount: order.amount.toFixed(0),
      actorUserId,
      note: 'بازگشت اعتبار بابت ابطال قرارداد',
    });
    return order.id;
  }
  return;
}

export async function agencyTopupOwnsReceipt(tx: AgencyTx, identity: string) {
  return !!(await tx.b2bAgencyOrder.findFirst({
    where: { kind: 'TOPUP', status: 'PAID', gatewayReference: identity },
    select: { id: true },
  }));
}
export async function assertAgencyReactivation(
  tx: AgencyTx,
  contractId: string,
) {
  const row = await tx.b2bAgencyOrder.findUnique({
    where: { contractId },
    select: { kind: true, status: true },
  });
  if (row?.kind === 'WALLET' && row.status === 'CANCELLED')
    throw new ConflictException(
      'اعتبار خرید قبلی به کیف پول برگشته است. برای خرید مجدد، پرداخت تازه لازم است.',
    );
  if (row?.kind === 'DIRECT' && row.status === 'CANCELLED')
    await tx.b2bAgencyOrder.update({
      where: { contractId },
      data: { status: 'PAID' },
    });
}
