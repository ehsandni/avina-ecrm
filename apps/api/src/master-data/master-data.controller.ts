import { requestDisplayLanguage } from '../common/i18n/language';
import {
  Body,
  Controller,
  Delete,
  Get,
  ForbiddenException,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { MasterDataListQuery } from '@nora/contracts';
import type { Response } from 'express';

import { AuthGuard } from '../iam/auth.guard';
import { RequirePermissions } from '../iam/iam.decorators';
import { PermissionGuard } from '../iam/permission.guard';
import type { AuthenticatedRequest } from '../iam/iam.types';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  MasterDataExportDto,
  MasterDataDeleteDto,
  MasterDataListQueryDto,
  MasterDataMutationDto,
  MasterDataStatusDto,
} from './master-data.dto';
import { assertGenericCurrencyRateMutationAllowed } from './currency-rate.policy';
import { MasterDataService } from './master-data.service';

@ApiTags('Master Data')
@ApiCookieAuth('nora_access')
@UseGuards(AuthGuard, PermissionGuard)
@Controller('master-data')
export class MasterDataController {
  constructor(
    @Inject(MasterDataService) private readonly service: MasterDataService,
  ) {}

  @Post('exports/xlsx/download')
  @HttpCode(200)
  @RequirePermissions('master_data.export')
  async downloadXlsx(
    @Body() dto: MasterDataExportDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
    @Headers('x-branch-id') branchId?: string,
  ) {
    const file = await this.service.downloadXlsx(
      dto,
      request.actor,
      branchId,
      requestDisplayLanguage(request),
    );
    response.setHeader('content-type', file.mimeType);
    response.setHeader(
      'content-disposition',
      `attachment; filename="${file.fileName}"`,
    );
    response.setHeader('x-export-request-id', file.requestId);
    return new StreamableFile(file.buffer);
  }

  @Post('exports')
  @RequirePermissions('master_data.export')
  requestExport(
    @Body() dto: MasterDataExportDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
  ) {
    return this.service.requestExport(dto, request.actor, branchId);
  }

  @Get('exports/:id')
  @RequirePermissions('master_data.export')
  exportStatus(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.service.exportStatus(id, request.actor);
  }

  @Get(':resource')
  @RequirePermissions('master_data.read')
  list(
    @Param('resource') resource: string,
    @Query() query: MasterDataListQueryDto,
    @Req() req?: AuthenticatedRequest,
  ) {
    if (
      query.agencyGrade &&
      (resource !== 'organizations' ||
        query.organizationRole !== 'AGENCY' ||
        !req?.actor.permissions.includes('b2b.agency.read'))
    )
      throw new ForbiddenException();
    return this.service.list(resource, query as MasterDataListQuery);
  }

  @Get('organization-contacts/:id/unmask')
  @RequirePermissions('master_data.sensitive_contact.unmask')
  unmaskOrganizationContact(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
  ) {
    return this.service.unmaskOrganizationContact(id, request.actor, branchId);
  }

  @Get('organizations-suppliers/summary')
  @RequirePermissions('master_data.read')
  organizationSupplierSummary() {
    return this.service.organizationSupplierSummary();
  }

  @Get('accommodation/summary')
  @RequirePermissions('master_data.read')
  accommodationSummary() {
    return this.service.accommodationSummary();
  }

  @Get('insurance/summary')
  @RequirePermissions('master_data.read')
  insuranceSummary() {
    return this.service.insuranceSummary();
  }

  @Get('travel-services-catalog/summary')
  @RequirePermissions('master_data.read')
  travelServicesSummary() {
    return this.service.travelServicesSummary();
  }

  @Get(':resource/:id')
  @RequirePermissions('master_data.read')
  detail(@Param('resource') resource: string, @Param('id') id: string) {
    return this.service.detail(resource, id);
  }

  @Post(':resource')
  @RequirePermissions('master_data.create')
  create(
    @Param('resource') resource: string,
    @Body() dto: MasterDataMutationDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
  ) {
    return this.service.create(resource, dto.values, request.actor, branchId);
  }

  @Patch(':resource/:id')
  @RequirePermissions('master_data.update')
  update(
    @Param('resource') resource: string,
    @Param('id') id: string,
    @Body() dto: MasterDataMutationDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
  ) {
    assertGenericCurrencyRateMutationAllowed(resource);
    return this.service.update(
      resource,
      id,
      dto.values,
      dto.version,
      request.actor,
      branchId,
    );
  }

  @Get(':resource/:id/deletion-sites')
  @RequirePermissions('master_data.delete')
  deletionSites(
    @Param('resource') resource: string,
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
  ) {
    return this.service.deletionSites(resource, id, request.actor, branchId);
  }

  @Delete(':resource/:id')
  @HttpCode(200)
  @RequirePermissions('master_data.delete')
  remove(
    @Param('resource') resource: string,
    @Param('id') id: string,
    @Body() dto: MasterDataDeleteDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
  ) {
    return this.service.remove(
      resource,
      id,
      dto.version,
      request.actor,
      branchId,
      dto.siteCodes,
    );
  }

  @Patch(':resource/:id/status')
  @RequirePermissions('master_data.status.manage')
  status(
    @Param('resource') resource: string,
    @Param('id') id: string,
    @Body() dto: MasterDataStatusDto,
    @Req() request: AuthenticatedRequest,
    @Headers('x-branch-id') branchId?: string,
  ) {
    assertGenericCurrencyRateMutationAllowed(resource);
    return this.service.status(
      resource,
      id,
      dto.status,
      dto.version,
      request.actor,
      branchId,
    );
  }
}
