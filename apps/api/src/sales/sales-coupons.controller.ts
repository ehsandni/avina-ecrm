import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Prisma } from '@nora/database';
import { DatabaseService } from '../database/database.service';
import { AuthGuard } from '../iam/auth.guard';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { siteBinding } from '../site-commerce/site-commerce.policy';
import { isDeliverySite } from '../site-commerce/commerce-sites';
import { SiteCommerceWriteGuard } from '../site-commerce/site-commerce-write.guard';
import {
  couponCode,
  dailyCouponBaseIrr,
  lockSeller,
  manager,
  numberField,
  quote,
  seller,
  siteAccounts,
} from './sales-coupons';

@Controller('sales')
@UseGuards(AuthGuard)
export class SalesCouponsController {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}
  @Post('site-commerce/v1/:site/coupons/preview')
  @UseGuards(SiteCommerceWriteGuard)
  @Header('Cache-Control', 'private, no-store')
  async preview(
    @Req() req: AuthenticatedRequest,
    @Param('site') site: string,
    @Body() b: { code: string; phone: string; gross: string; service: string },
  ) {
    siteBinding(site, req.actor);
    if (!isDeliverySite(site)) throw new ForbiddenException();
    return {
      data: await quote(this.db.client, b, numberField(b?.gross), b.service),
    };
  }
  @Get('coupons')
  @Header('Cache-Control', 'private, no-store')
  async list(@Req() req: AuthenticatedRequest) {
    const a = req.actor;
    const team = await manager(this.db.client, a);
    const data = await this.db.client.$queryRaw`
 SELECT s.code,s.seller,u."displayName" AS name,s.kind,s.value::text,s.ceiling::text,s.minimum::text,s.service,s.created_at AS created,s.expires_at AS expires,s.uses,s.per_customer AS "perCustomer",
 CASE WHEN s.disabled_by IS NOT NULL THEN 'disabled' WHEN s.approved_by IS NULL THEN 'pending'
 WHEN s.expires_at<=now() THEN 'expired' WHEN count(o.paid_at)>=s.uses THEN 'used'
 WHEN count(o.code)>=s.uses THEN 'held' ELSE 'active' END AS state,
 count(o.paid_at)::int AS used,count(o.code)::int-count(o.paid_at)::int AS held,
 COALESCE(sum(o.discount) FILTER (WHERE o.paid_at IS NOT NULL),0)::text AS spent,
 COALESCE(sum(o.gross-o.discount) FILTER (WHERE o.paid_at IS NOT NULL),0)::text AS sales
 FROM sales_coupons s JOIN iam_users u ON u.id=s.seller
 LEFT JOIN sales_coupon_activity o ON s.code=o.code
 WHERE ${team} OR s.seller=${a.userId}::uuid GROUP BY s.code,u."displayName" ORDER BY s.created_at DESC`;
    const limits = team
      ? await this.db.client.$queryRaw`
 SELECT u.id,u."displayName" AS name,l.monthly::text,l.automatic::text,
 (now() AT TIME ZONE 'Asia/Tehran')::date::text AS day,
 COALESCE(d.daily_limit,${dailyCouponBaseIrr}::bigint)::text AS daily,
 COALESCE(usage.spent,0)::text AS today
 FROM iam_users u LEFT JOIN sales_coupon_limits l ON u.id=l.seller
 LEFT JOIN sales_coupon_daily_limits d ON d.seller=u.id AND d.business_day=(now() AT TIME ZONE 'Asia/Tehran')::date
 LEFT JOIN (SELECT s.seller,sum(o.discount) AS spent FROM sales_coupon_activity o JOIN sales_coupons s ON s.code=o.code
 WHERE o.reserved_at >= (date_trunc('day',now() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran') GROUP BY s.seller) usage ON usage.seller=u.id
 WHERE u.status='ACTIVE' AND u.id::text <> ALL(${siteAccounts()}::text[]) AND EXISTS (SELECT 1 FROM iam_user_branches b WHERE b."userId"=u.id) ORDER BY u."displayName"`
      : [];
    return { data, manager: team, limits };
  }
  @Get('coupons/:code')
  @Header('Cache-Control', 'private, no-store')
  async details(@Req() req: AuthenticatedRequest, @Param('code') code: string) {
    const a = req.actor;
    const team = await manager(this.db.client, a);
    return {
      data: await this.db.client.$queryRaw`
 SELECT o.site,o.paid_at AS paid,o.reserved_at AS reserved,o.gross::text,o.discount::text,(o.gross-o.discount)::text AS net,o.contract_number AS number,o.customer_name_snapshot AS name
 FROM sales_coupon_activity o JOIN sales_coupons s ON s.code=o.code
 WHERE s.code=${couponCode(code)} AND (${team} OR s.seller=${a.userId}::uuid) ORDER BY o.reserved_at DESC`,
    };
  }
  @Post('coupons')
  async create(
    @Req() req: AuthenticatedRequest,
    @Body()
    b: {
      code: string;
      kind: string;
      value: string;
      ceiling: string;
      service: string;
      minimum: string;
      uses: number;
      perCustomer: number;
      expires: string;
    },
  ) {
    const a = req.actor;
    seller(a);
    const code = couponCode(b?.code),
      expires = new Date(b.expires),
      percent = b.kind === 'PERCENT';
    const uses = Number(numberField(b.uses, false, 100000)),
      perCustomer = Number(numberField(b.perCustomer, false, uses));
    const value = numberField(b.value, false, percent ? 99 : 9000000000000000),
      ceiling = percent ? numberField(b.ceiling) : value,
      minimum = numberField(b.minimum, true);
    if (
      !['AMOUNT', 'PERCENT'].includes(b.kind) ||
      !['ALL', 'FLIGHT', 'TOUR', 'HOTEL'].includes(b.service) ||
      !Number.isFinite(expires.getTime()) ||
      expires <= new Date()
    )
      throw new BadRequestException(
        'نوع کد، خدمت یا تاریخ انقضا را اصلاح کنید.',
      );
    return this.db.client.$transaction(async (tx) => {
      await lockSeller(tx, a.userId);
      const [policy] = await tx.$queryRaw<
        { automatic: bigint }[]
      >`SELECT automatic FROM sales_coupon_limits WHERE seller=${a.userId}::uuid`;
      const approved =
        (await manager(tx, a)) || (!!policy && ceiling <= policy.automatic);
      const count =
        await tx.$executeRaw`INSERT INTO sales_coupons(code,seller,expires_at,kind,value,ceiling,minimum,service,uses,per_customer,approved_by)
 VALUES(${code},${a.userId}::uuid,${expires},${b.kind},${value},${ceiling},${minimum},${b.service},${uses},${perCustomer},${approved ? a.userId : null}::uuid) ON CONFLICT DO NOTHING`;
      if (!count) throw new ConflictException('این کد قبلاً ساخته شده است.');
      return { code, approved };
    });
  }
  @Post('coupons/daily-limit')
  async extendDaily(
    @Req() req: AuthenticatedRequest,
    @Body() b: { seller: string; daily: string; day: string },
  ) {
    if (!(await manager(this.db.client, req.actor)))
      throw new ForbiddenException();
    if (
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(b?.seller) ||
      b.seller.toLowerCase() === req.actor.userId.toLowerCase() ||
      siteAccounts().includes(b.seller.toLowerCase()) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(b.day)
    )
      throw new BadRequestException('فروشنده را انتخاب کنید.');
    const daily = numberField(b.daily);
    if (daily <= dailyCouponBaseIrr)
      throw new BadRequestException('سقف جدید باید بیشتر از سقف امروز باشد.');
    await this.db.client.$transaction(async (tx) => {
      await lockSeller(tx, b.seller);
      const changed =
        await tx.$executeRaw`INSERT INTO sales_coupon_daily_limits(seller,business_day,daily_limit,editor)
        SELECT u.id,(now() AT TIME ZONE 'Asia/Tehran')::date,${daily},${req.actor.userId}::uuid
        FROM iam_users u WHERE u.id=${b.seller}::uuid AND (now() AT TIME ZONE 'Asia/Tehran')::date::text=${b.day}
        AND EXISTS (SELECT 1 FROM sales_coupons s WHERE s.seller=u.id)
        ON CONFLICT(seller,business_day) DO UPDATE SET daily_limit=excluded.daily_limit,editor=excluded.editor,updated_at=now()
        WHERE sales_coupon_daily_limits.daily_limit < excluded.daily_limit`;
      if (!changed)
        throw new ConflictException('سقف امروز را دوباره بررسی کنید.');
    });
    return { ok: true };
  }
  @Post('coupons/limits')
  async limits(
    @Req() req: AuthenticatedRequest,
    @Body() b: { seller: string; monthly: string; automatic: string },
  ) {
    if (!(await manager(this.db.client, req.actor)))
      throw new ForbiddenException();
    if (
      siteAccounts().includes(b?.seller) ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(b?.seller)
    )
      throw new BadRequestException('فروشنده را انتخاب کنید.');
    const monthly = numberField(b.monthly, true),
      automatic = numberField(b.automatic, true, Number(monthly));
    await this.db.client.$transaction(async (tx) => {
      await lockSeller(tx, b.seller);
      await tx.$executeRaw`INSERT INTO sales_coupon_limits(seller,monthly,automatic,editor) VALUES(${b.seller}::uuid,${monthly},${automatic},${req.actor.userId}::uuid)
 ON CONFLICT(seller) DO UPDATE SET monthly=excluded.monthly,automatic=excluded.automatic,editor=excluded.editor,updated_at=now()`;
    });
    return { ok: true };
  }
  @Post('coupons/:code/:action')
  async change(
    @Req() req: AuthenticatedRequest,
    @Param('code') code: string,
    @Param('action') action: string,
  ) {
    const a = req.actor;
    const team = await manager(this.db.client, a);
    code = couponCode(code);
    if (action !== 'disable' && !(action === 'approve' && team))
      throw new ForbiddenException();
    const result = await this.db.client
      .$executeRaw(Prisma.sql`UPDATE sales_coupons SET ${action === 'disable' ? Prisma.sql`disabled_by=${a.userId}::uuid, disabled_at=now()` : Prisma.sql`approved_by=${a.userId}::uuid`}
 WHERE code=${code} AND disabled_by IS NULL AND (${team} OR seller=${a.userId}::uuid) AND (${action === 'disable'} OR approved_by IS NULL)`);
    if (!result) throw new ConflictException('این کد قابل تغییر نیست.');
    return { ok: true };
  }
}
