import {
  Body,
  Delete,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Post,
  Patch,
  Param,
  ParseUUIDPipe,
  Query,
  DefaultValuePipe,
  ParseBoolPipe,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../iam/auth.guard';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { TourPublicService } from './tour-public.service';

@Controller('ticket-catalog/tours')
@UseGuards(AuthGuard)
export class TourController {
  constructor(
    @Inject(TourPublicService) private readonly service: TourPublicService,
  ) {}
  @Get('packages') packages(@Req() req: AuthenticatedRequest) {
    return this.service.packages(req.actor);
  }
  @Get('image/:documentId')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cross-Origin-Resource-Policy', 'same-origin')
  @Header(
    'Content-Security-Policy',
    "default-src 'none'; img-src 'self' blob:; sandbox",
  )
  async previewPackageImage(
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Query('branchId', ParseUUIDPipe) branchId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const file = await this.service.previewPackageImage(
      documentId,
      branchId,
      req.actor,
    );
    return new StreamableFile(file.stream, {
      type: file.mimeType,
      length: file.sizeBytes,
      disposition: 'inline',
    });
  }

  @Get('departures') departures(
    @Req() req: AuthenticatedRequest,
    @Query('management', new DefaultValuePipe(false), new ParseBoolPipe())
    management = false,
    @Query('includePast', new DefaultValuePipe(false), new ParseBoolPipe())
    includePast = false,
  ) {
    return management
      ? this.service.departures(req.actor, true, includePast)
      : this.service.departures(req.actor);
  }
  @Delete('packages/:id') deletePackage(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Headers('x-branch-id') branch?: string,
  ) {
    return this.service.deletePackage(id, body, req.actor, branch);
  }
  @Get('deletion-sites/:kind/:id') deletionSites(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('kind') kind: string,
    @Req() req: AuthenticatedRequest,
    @Headers('x-branch-id') branch?: string,
  ) {
    return this.service.deletionSites(id, kind, req.actor, branch);
  }
  @Post('packages') createPackage(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Headers('x-branch-id') branch?: string,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.service.createPackage(body, req.actor, branch, key);
  }
  @Patch('packages/:id') updatePackage(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Headers('x-branch-id') branch?: string,
  ) {
    return this.service.updatePackage(id, body, req.actor, branch);
  }
  @Patch('departures/:id/status') status(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Headers('x-branch-id') branch?: string,
  ) {
    return this.service.setDepartureStatus(id, body, req.actor, branch);
  }
  @Post('departures') createDeparture(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Headers('x-branch-id') branch?: string,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.service.createDeparture(body, req.actor, branch, key);
  }
}
