import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { AuthenticatedActor } from '@nora/contracts';
import { Prisma } from '@nora/database';

type Tx = Prisma.TransactionClient;
export const dailyCouponBaseIrr = 300_000_000n;
export type Selection = { code: string; phone: string; discount: string };
type Key = { siteCode: string; branchId: string; externalId: string };
type Coupon = {
  code: string;
  seller: string;
  kind: string;
  value: bigint;
  ceiling: bigint;
  minimum: bigint;
  service: string;
  uses: number;
  per_customer: number;
  approved_by: string | null;
  disabled_by: string | null;
  expires_at: Date;
};
type Price = { currencyCode: string; amount: string };
const invalid = (msg: string) => new BadRequestException(msg);
// Site principals can submit orders but cannot issue or approve their own codes.
export function siteAccounts() {
  const bindings = JSON.parse(
    process.env.SITE_COMMERCE_BINDINGS || '{}',
  ) as Record<string, { userId: string }>;
  return Object.values(bindings).map((b) => b.userId);
}
export function seller(actor: AuthenticatedActor) {
  if (
    siteAccounts().includes(actor.userId) ||
    !actor.permissions.includes('sales.contracts.create')
  )
    throw new ForbiddenException('دسترسی صدور کد تخفیف ندارید.');
}
export async function manager(tx: Tx, actor: AuthenticatedActor) {
  seller(actor);
  if (!actor.permissions.includes('sales.contracts.read.all')) return false;
  const [role] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM iam_user_roles ur JOIN iam_roles r ON r.id=ur."roleId"
      WHERE ur."userId"=${actor.userId}::uuid AND r."isActive" AND
        (r.code IN ('administrator','sales_manager','sales-manager','demo-all-access-local')
         OR r.name IN ('مدیر فروش','مدیر','مدیر سامانه'))
    ) AS allowed`;
  return !!role?.allowed;
}
export function numberField(v: unknown, zero = false, max = 9000000000000000) {
  if (
    !['number', 'string'].includes(typeof v) ||
    !/^\d{1,16}$/.test(String(v)) ||
    Number(v) < (zero ? 0 : 1) ||
    Number(v) > max
  )
    throw invalid('مبلغ یا تعداد مجاز معتبر نیست.');
  return BigInt(String(v));
}
export function couponCode(code: unknown) {
  if (
    typeof code !== 'string' ||
    !/^[A-Z0-9_-]{4,32}$/.test(code.trim().toUpperCase())
  )
    throw invalid('کد تخفیف را با ۴ تا ۳۲ حرف یا عدد انگلیسی وارد کنید.');
  return code.trim().toUpperCase();
}
export function identity(phone: unknown) {
  if (typeof phone !== 'string')
    throw invalid('شماره تأییدشده خریدار لازم است.');
  const key = phone
    .replace(/[ ()-]/g, '')
    .replace(/^(?:\+98|0098|98|0)(?=9\d{9}$)/, '');
  if (!/^9\d{9}$/.test(key)) throw invalid('شماره موبایل خریدار معتبر نیست.');
  return createHash('sha256')
    .update('sales-coupon:' + key)
    .digest('hex');
}
export function grossAmount(parts: readonly Price[]) {
  if (!parts.length || parts.some((p) => p.currencyCode !== 'IRR'))
    throw invalid('کد تخفیف برای خرید تمام‌ریالی قابل استفاده است.');
  const sum = parts.reduce((s, p) => s.add(p.amount), new Prisma.Decimal(0));
  return numberField(sum.toString());
}
export function discountFor(
  c: Pick<Coupon, 'kind' | 'value' | 'ceiling' | 'minimum' | 'service'>,
  gross: bigint,
  service: string,
) {
  if (
    !['FLIGHT', 'TOUR', 'HOTEL'].includes(service) ||
    (c.service !== 'ALL' && c.service !== service)
  )
    throw invalid('کد برای این نوع خرید معتبر نیست.');
  if (gross < c.minimum)
    throw invalid(
      'حداقل خرید این کد ' +
        (c.minimum / 10n).toLocaleString('fa-IR') +
        ' تومان است.',
    );
  const amount = c.kind === 'PERCENT' ? (gross * c.value) / 100n : c.value;
  const discount = amount < c.ceiling ? amount : c.ceiling;
  if (discount <= 0n || discount >= gross)
    throw invalid('تخفیف باید کمتر از مبلغ خرید باشد.');
  return discount;
}
export async function lockSeller(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM iam_users WHERE id=${id}::uuid AND status='ACTIVE' FOR UPDATE`;
  if (!rows.length) throw invalid('فروشنده فعال پیدا نشد.');
}
export async function quote(
  tx: Tx,
  request: { code: string; phone: string; discount?: string },
  gross: bigint,
  service: string,
  hold?: Key,
  contractId?: string,
) {
  const code = couponCode(request?.code),
    customer = identity(request?.phone);
  const [owner] = await tx.$queryRaw<
    { seller: string }[]
  >`SELECT seller FROM sales_coupons WHERE code=${code}`;
  if (!owner) throw invalid('کد تخفیف پیدا نشد.');
  if (hold) await lockSeller(tx, owner.seller);
  const [c] = await tx.$queryRaw<Coupon[]>(
    Prisma.sql`SELECT * FROM sales_coupons WHERE code=${code} ${hold ? Prisma.sql`FOR UPDATE` : Prisma.empty}`,
  );
  if (!c || !c.approved_by || c.disabled_by) throw invalid('این کد فعال نیست.');
  if (c.expires_at <= new Date())
    throw invalid('مهلت استفاده از کد به پایان رسیده است.');
  const discount = discountFor(c, gross, service);
  const [usage] = await tx.$queryRaw<
    {
      all_count: bigint;
      mine: bigint;
      spent: bigint;
      budget: bigint | null;
      today: bigint;
      daily: bigint;
    }[]
  >`
 SELECT count(*) FILTER(WHERE o.code=${code}) all_count,
 count(*) FILTER(WHERE o.code=${code} AND o.customer=${customer}) mine,
 COALESCE(sum(o.discount) FILTER(WHERE o.reserved_at >= (date_trunc('month',now() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran')),0)::bigint spent,
 COALESCE(sum(o.discount) FILTER(WHERE o.reserved_at >= (date_trunc('day',now() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran')),0)::bigint today,
 COALESCE((SELECT daily_limit FROM sales_coupon_daily_limits WHERE seller=${owner.seller}::uuid AND business_day=(now() AT TIME ZONE 'Asia/Tehran')::date),${dailyCouponBaseIrr}::bigint) daily,
 (SELECT monthly FROM sales_coupon_limits WHERE seller=${owner.seller}::uuid) budget
 FROM sales_coupon_activity o JOIN sales_coupons s ON s.code=o.code WHERE s.seller=${owner.seller}::uuid`;
  if (!usage || usage.all_count >= BigInt(c.uses))
    throw new ConflictException('ظرفیت این کد تکمیل شده است.');
  if (usage.mine >= BigInt(c.per_customer))
    throw new ConflictException('سقف استفاده شما از این کد تکمیل شده است.');
  if (usage.today + discount > usage.daily)
    throw new ConflictException('سهمیه تخفیف امروز فروشنده کافی نیست.');
  if (usage.budget !== null && usage.spent + discount > usage.budget)
    throw new ConflictException('سهمیه تخفیف فروشنده در این ماه کافی نیست.');
  const result = {
    code,
    gross: String(gross),
    discount: String(discount),
    net: String(gross - discount),
  };
  if (hold) {
    if ((request as Selection).discount !== result.discount)
      throw new ConflictException(
        'تخفیف تغییر کرده است. دوباره کد را اعمال کنید.',
      );
    await tx.$executeRaw`INSERT INTO sales_coupon_orders(site,branch,external_id,code,customer,gross,discount,contract_id)
 VALUES(${hold.siteCode},${hold.branchId}::uuid,${hold.externalId},${code},${customer},${gross},${discount},${contractId ?? null}::uuid)`;
  }
  return result;
}
export async function reserved(tx: Tx, key: Key) {
  const [row] = await tx.$queryRaw<
    { code: string; gross: bigint; discount: bigint; paid_at: Date | null }[]
  >`SELECT code,gross,discount,paid_at FROM sales_coupon_orders WHERE site=${key.siteCode} AND branch=${key.branchId}::uuid AND external_id=${key.externalId} AND released_at IS NULL`;
  return row;
}
export async function resolveCoupon(tx: Tx, key: Key, paid: boolean) {
  await tx.$executeRaw`UPDATE sales_coupon_orders SET paid_at=CASE WHEN ${paid} THEN now() END, released_at=CASE WHEN NOT ${paid} THEN now() END WHERE site=${key.siteCode} AND branch=${key.branchId}::uuid AND external_id=${key.externalId} AND paid_at IS NULL AND released_at IS NULL`;
}
// Called only within native contract creation, after gross catalog prices have passed validation.
export function attachCoupon(key: Key, selection?: Selection) {
  return async (
    tx: Tx,
    row: {
      id: string;
      priceComponents: { currencyCode: string; amount: Prisma.Decimal }[];
      services: { kind: string; metadata: Prisma.JsonValue }[];
    },
  ) => {
    const parts = row.priceComponents.map((p) => ({
      amount: p.amount.toString(),
      currencyCode: p.currencyCode,
    }));
    let code: string, discount: string;
    if (key.siteCode === 'nss') {
      const order = await reserved(tx, key);
      if (!order) throw new ConflictException('تخفیف پرداخت‌شده پیدا نشد.');
      if (!order.paid_at || order.gross !== grossAmount(parts))
        throw new ConflictException('تخفیف با پرداخت تأییدشده تطابق ندارد.');
      code = order.code;
      discount = String(order.discount);
      await tx.$executeRaw`UPDATE sales_coupon_orders SET contract_id=${row.id}::uuid WHERE site=${key.siteCode} AND branch=${key.branchId}::uuid AND external_id=${key.externalId} AND paid_at IS NOT NULL`;
    } else {
      if (!selection) return;
      const tour = row.services.some(
        (s) =>
          s.kind === 'TOUR' ||
          (s.metadata as { tourDepartureId?: string } | null)?.tourDepartureId,
      );
      const service = tour
        ? 'TOUR'
        : row.services.some((s) => s.kind === 'FLIGHT')
          ? 'FLIGHT'
          : 'HOTEL';
      ({ code, discount } = await quote(
        tx,
        selection,
        grossAmount(parts),
        service,
        key,
        row.id,
      ));
    }
    await tx.salesContractPriceComponent.create({
      data: {
        contractId: row.id,
        type: 'DISCOUNT',
        title: 'کد تخفیف ' + code,
        amount: discount,
        currencyCode: 'IRR',
      },
    });
  };
}
