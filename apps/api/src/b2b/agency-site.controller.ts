import type { AgencySelection, AgencyPurchase } from './agency-booking-input';
import { AgencyBookingService } from './agency-booking.service';
import { AgencyBookingPrice } from './agency-booking-price';
import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { VerifiedGatewayProof } from '../finance/payments/verified-gateway-receipt.public';
import { AuthGuard } from '../iam/auth.guard';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { SiteCommerceWriteGuard } from '../site-commerce/site-commerce-write.guard';
import { AgencySignService } from './agency-sign.service';
import {
  AgencyRequestsService,
  type AgencyRequestInput,
} from './agency-requests.service';
import {
  AgencyWalletService,
  type FundingInput,
} from './agency-wallet.service';

@Controller('sales/site-commerce/v1/:site/agency-sales')
@UseGuards(AuthGuard, SiteCommerceWriteGuard)
export class AgencySiteController {
  constructor(
    @Inject(AgencyBookingService)
    private readonly booking: AgencyBookingService,
    @Inject(AgencyBookingPrice) private readonly pricing: AgencyBookingPrice,
    @Inject(AgencySignService) private readonly signs: AgencySignService,
    @Inject(AgencyRequestsService)
    private readonly requests: AgencyRequestsService,
    @Inject(AgencyWalletService) private readonly wallet: AgencyWalletService,
  ) {}
  @Post('join') join(
    @Param('site') site: string,
    @Body() input: AgencyRequestInput,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.requests.open(site, input, req.actor);
  }
  @Post('invitation')
  invitation(
    @Param('site') site: string,
    @Body('token') token: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.signs.invitation(site, token, req.actor);
  }
  @Post('activation-code')
  sendCode(
    @Param('site') site: string,
    @Body('token') token: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.signs.sendCode(site, token, req.actor);
  }
  @Post('activate') activate(
    @Param('site') site: string,
    @Body() input: { token: string; password: string; code: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.signs.activate(site, input, req.actor);
  }
  @Post('login')
  @Header('Cache-Control', 'private, no-store')
  login(
    @Param('site') site: string,
    @Body() input: { identity: string; password: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.signs.login(site, input, req.actor);
  }
  @Post('logout') logout(
    @Param('site') site: string,
    @Headers('x-agency-session') token: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.signs.logout(site, token, req.actor);
  }
  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  async me(
    @Param('site') site: string,
    @Headers('x-agency-session') token: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const p = await this.signs.current(site, token, req.actor);
    return {
      fullName: p.fullName,
      agencyName: p.agencyName,
      username: p.username,
      role: p.role,
      wallet: await this.wallet.ledger(p.organizationId, p.companyId),
    };
  }
  @Post('staff') async staff(
    @Param('site') site: string,
    @Headers('x-agency-session') token: string,
    @Body() input: AgencyRequestInput,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.requests.open(
      site,
      input,
      req.actor,
      await this.signs.current(site, token, req.actor),
    );
  }
  @Get('catalog')
  @Header('Cache-Control', 'private, no-store')
  async catalog(
    @Param('site') site: string,
    @Headers('x-agency-session') token: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.pricing.catalog(
      await this.signs.current(site, token, req.actor),
      req.actor,
    );
  }
  @Get('orders')
  @Header('Cache-Control', 'private, no-store')
  async orders(
    @Param('site') site: string,
    @Headers('x-agency-session') token: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.booking.orders(
      await this.signs.current(site, token, req.actor),
    );
  }
  @Post('quote') async quote(
    @Param('site') site: string,
    @Headers('x-agency-session') token: string,
    @Body() input: AgencySelection,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.pricing.preview(
      await this.signs.current(site, token, req.actor),
      input,
      req.actor,
    );
  }
  @Post('purchase') async purchase(
    @Param('site') site: string,
    @Headers('x-agency-session') token: string,
    @Body() input: AgencyPurchase,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.booking.purchase(
      await this.signs.current(site, token, req.actor),
      input,
      req.actor,
    );
  }
  @Post('pin/:externalId') pin(
    @Param('site') site: string,
    @Param('externalId') externalId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.booking.pin(site, externalId, req.actor);
  }
  @Post('fail/:externalId') fail(
    @Param('site') site: string,
    @Param('externalId') externalId: string,
    @Body() proof: Parameters<AgencyBookingService['fail']>[2],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.booking.fail(site, externalId, proof, req.actor);
  }
  @Post('settle-booking/:externalId') settleBooking(
    @Param('site') site: string,
    @Param('externalId') externalId: string,
    @Body() proof: VerifiedGatewayProof,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.booking.settle(site, externalId, proof, req.actor);
  }
  @Post('topup') async topup(
    @Param('site') site: string,
    @Headers('x-agency-session') token: string,
    @Body() input: FundingInput,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.wallet.start(
      await this.signs.current(site, token, req.actor),
      input,
      req.actor,
    );
  }
  @Post('settle/:externalId') settle(
    @Param('site') site: string,
    @Param('externalId') externalId: string,
    @Body() proof: VerifiedGatewayProof,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.wallet.settle(site, externalId, proof, req.actor);
  }
}
