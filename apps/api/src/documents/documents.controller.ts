import {
  Body,
  BadRequestException,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import type {
  DocumentCaseOptionsQueryV1,
  DocumentListQueryV1,
} from '@nora/contracts';

import { AuthGuard } from '../iam/auth.guard';
import {
  RequireAccessControls,
  RequirePermissions,
} from '../iam/iam.decorators';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { PermissionGuard } from '../iam/permission.guard';
// Runtime imports are required for Nest validation metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  DocumentArchiveActionDto,
  DocumentAccessGrantDto,
  DocumentBulkActionDto,
  DocumentCaseOptionsQueryDto,
  DocumentDeleteDto,
  DocumentListQueryDto,
  DocumentUpdateDto,
  DocumentUploadDto,
} from './documents.dto';
import {
  type DocumentRequestMetadata,
  type UploadedDocumentFile,
  TOUR_IMAGE_MAX_BYTES,
  DocumentsService,
} from './documents.service';
import {
  DocumentMultipartInterceptor,
  type StagedDocumentFile,
} from './document-multipart.interceptor';

function requestMetadata(
  request: AuthenticatedRequest,
  sensitiveReason?: string,
  accessGrantToken?: string,
  confidentialAccessGrantToken?: string,
): DocumentRequestMetadata {
  const userAgent = request.headers['user-agent'];
  const confidentialGrantHeader =
    request.headers['x-document-confidential-grant'];
  const confidentialGrant =
    confidentialAccessGrantToken ??
    (Array.isArray(confidentialGrantHeader)
      ? confidentialGrantHeader[0]
      : confidentialGrantHeader);
  let decodedSensitiveReason = sensitiveReason;
  if (sensitiveReason) {
    try {
      decodedSensitiveReason = decodeURIComponent(sensitiveReason);
    } catch {
      decodedSensitiveReason = sensitiveReason;
    }
  }
  return {
    ...(request.ip ? { ipAddress: request.ip } : {}),
    ...(userAgent
      ? { userAgent: Array.isArray(userAgent) ? userAgent[0] : userAgent }
      : {}),
    ...(decodedSensitiveReason
      ? { sensitiveReason: decodedSensitiveReason }
      : {}),
    ...(accessGrantToken ? { accessGrantToken } : {}),
    ...(confidentialGrant
      ? { confidentialAccessGrantToken: confidentialGrant }
      : {}),
  };
}

@ApiTags('Documents')
@ApiCookieAuth('nora_access')
@UseGuards(AuthGuard, PermissionGuard)
@Controller('documents')
export class DocumentsController {
  constructor(
    @Inject(DocumentsService) private readonly service: DocumentsService,
  ) {}

  @Get('incoming/options')
  @Header('Cache-Control', 'private, no-store')
  incomingOptions(@Req() request: AuthenticatedRequest) {
    return this.service.incomingOptions(request.actor);
  }
  @Get('incoming')
  @Header('Cache-Control', 'private, no-store')
  incomingList(
    @Query() query: DocumentListQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.incomingList(
      query as DocumentListQueryV1,
      request.actor,
    );
  }
  @Post('incoming/upload')
  @UseInterceptors(DocumentMultipartInterceptor)
  incomingUpload(
    @Body() dto: DocumentUploadDto,
    @UploadedFile() file: StagedDocumentFile | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.incomingUpload(
      dto,
      file,
      request.actor,
      requestMetadata(request),
    );
  }
  @Get('incoming/:id/:purpose')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @Header('Cross-Origin-Resource-Policy', 'same-origin')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header(
    'Content-Security-Policy',
    "default-src 'none'; img-src 'self' blob:; sandbox",
  )
  async incomingFile(
    @Param('id') id: string,
    @Param('purpose') purpose: string,
    @Req() request: AuthenticatedRequest,
    @Headers('x-sensitive-read-reason') reason?: string,
    @Headers('x-document-access-grant') grant?: string,
    @Headers('x-document-confidential-grant') confidential?: string,
  ) {
    if (!['preview', 'download'].includes(purpose))
      throw new BadRequestException('عملیات معتبر نیست.');
    const result = await this.service.incomingFile(
      id,
      request.actor,
      requestMetadata(request, reason, grant, confidential),
      purpose === 'preview',
    );
    return new StreamableFile(result.stream, {
      type: result.mimeType,
      length: result.sizeBytes,
      disposition: `${purpose === 'preview' ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(result.fileName)}`,
    });
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cross-Origin-Resource-Policy', 'same-origin')
  @RequirePermissions('documents.list')
  list(
    @Query() query: DocumentListQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.list(query as DocumentListQueryV1, request.actor);
  }

  @Get('options')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @RequirePermissions('documents.list')
  options(@Req() request: AuthenticatedRequest) {
    return this.service.options(request.actor);
  }

  @Get('case-options')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @RequirePermissions('documents.list')
  caseOptions(
    @Query() query: DocumentCaseOptionsQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.caseOptions(
      query as DocumentCaseOptionsQueryV1,
      request.actor,
    );
  }

  @Get('favorites')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('documents.list')
  favorites(@Req() request: AuthenticatedRequest) {
    return this.service.favorites(request.actor);
  }

  @Post(':id/favorite')
  @RequirePermissions('documents.list')
  favorite(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.service.setFavorite(id, true, request.actor);
  }

  @Delete(':id/favorite')
  @RequirePermissions('documents.list')
  unfavorite(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.service.setFavorite(id, false, request.actor);
  }

  @Post('upload')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: [
        'file',
        'title',
        'documentTypeId',
        'categoryId',
        'branchId',
        'ownerUserId',
      ],
      properties: {
        file: { type: 'string', format: 'binary' },
        title: { type: 'string' },
        documentTypeId: { type: 'string', format: 'uuid' },
        categoryId: { type: 'string', format: 'uuid' },
        branchId: { type: 'string', format: 'uuid' },
        ownerUserId: { type: 'string', format: 'uuid' },
        sourceRelationId: {
          type: 'string',
          format: 'uuid',
          description: 'شناسه داخلی پرونده انتخاب‌شده از case-options',
        },
        sourceModule: { type: 'string', description: 'Legacy fallback' },
        sourceEntityType: { type: 'string', description: 'Legacy fallback' },
        sourceEntityId: { type: 'string', description: 'Legacy fallback' },
        sourceDisplayLabel: {
          type: 'string',
          description: 'Legacy fallback',
        },
        requiresStepUpVerification: { type: 'boolean', default: false },
      },
    },
  })
  @UseInterceptors(DocumentMultipartInterceptor)
  @RequirePermissions('documents.upload')
  upload(
    @Body() dto: DocumentUploadDto,
    @UploadedFile() file: StagedDocumentFile | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.upload(
      dto,
      file,
      request.actor,
      requestMetadata(request),
      'background',
    );
  }

  @Get('tour-image/options')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  tourImageOptions(
    @Query('branchId', ParseUUIDPipe) branchId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.tourImageOptions(branchId, request.actor);
  }

  @Post('tour-image')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { files: 1, fileSize: TOUR_IMAGE_MAX_BYTES },
    }),
  )
  uploadTourImage(
    @Body() dto: DocumentUploadDto,
    @UploadedFile() file: UploadedDocumentFile | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.uploadTourImage(
      dto,
      file,
      request.actor,
      requestMetadata(request),
    );
  }

  @Post('bulk')
  @RequirePermissions('documents.list')
  bulk(
    @Body() dto: DocumentBulkActionDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.bulk(dto, request.actor, requestMetadata(request));
  }

  @Patch(':id')
  @RequirePermissions('documents.metadata.update')
  update(
    @Param('id') id: string,
    @Body() dto: DocumentUpdateDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.update(
      id,
      dto,
      request.actor,
      requestMetadata(request),
    );
  }

  @Post(':id/archive')
  @RequirePermissions('documents.delete')
  archive(
    @Param('id') id: string,
    @Body() dto: DocumentArchiveActionDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.archive(
      id,
      dto,
      request.actor,
      requestMetadata(request),
    );
  }

  @Post(':id/restore')
  @RequirePermissions('documents.restore')
  restore(
    @Param('id') id: string,
    @Body() dto: DocumentArchiveActionDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.restore(
      id,
      dto,
      request.actor,
      requestMetadata(request),
    );
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('documents.delete')
  async permanentlyDelete(
    @Param('id') id: string,
    @Body() dto: DocumentDeleteDto,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.service.permanentlyDelete(
      id,
      dto,
      request.actor,
      requestMetadata(request),
    );
  }

  @Get(':id/audit')
  @RequireAccessControls('documents.detail.tab.activity')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @RequirePermissions('documents.audit.read')
  audit(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Headers('x-document-confidential-grant')
    confidentialAccessGrantToken?: string,
  ) {
    return this.service.audit(
      id,
      request.actor,
      requestMetadata(
        request,
        undefined,
        undefined,
        confidentialAccessGrantToken,
      ),
    );
  }

  @Post(':id/access-grants')
  @RequireAccessControls('documents.detail.tab.access')
  @HttpCode(201)
  @RequirePermissions('documents.metadata.read', 'documents.file.read')
  createAccessGrant(
    @Param('id') id: string,
    @Body() dto: DocumentAccessGrantDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.createAccessGrant(
      id,
      dto,
      request.actor,
      requestMetadata(request),
    );
  }

  @Get(':id/download')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cross-Origin-Resource-Policy', 'same-origin')
  @RequirePermissions(
    'documents.metadata.read',
    'documents.file.read',
    'documents.download',
  )
  async download(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Headers('x-sensitive-read-reason') sensitiveReason?: string,
    @Headers('x-document-access-grant') accessGrantToken?: string,
    @Headers('x-document-confidential-grant')
    confidentialAccessGrantToken?: string,
  ) {
    const result = await this.service.download(
      id,
      request.actor,
      requestMetadata(
        request,
        sensitiveReason,
        accessGrantToken,
        confidentialAccessGrantToken,
      ),
    );
    return new StreamableFile(result.stream, {
      type: result.mimeType,
      length: result.sizeBytes,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(result.fileName)}`,
    });
  }

  @Get(':id/preview')
  @RequireAccessControls('documents.detail.tab.preview')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cross-Origin-Resource-Policy', 'same-origin')
  @Header(
    'Content-Security-Policy',
    "default-src 'none'; img-src 'self' blob:; sandbox",
  )
  @RequirePermissions('documents.metadata.read', 'documents.file.read')
  async preview(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Headers('x-sensitive-read-reason') sensitiveReason?: string,
    @Headers('x-document-access-grant') accessGrantToken?: string,
    @Headers('x-document-confidential-grant')
    confidentialAccessGrantToken?: string,
  ) {
    const result = await this.service.preview(
      id,
      request.actor,
      requestMetadata(
        request,
        sensitiveReason,
        accessGrantToken,
        confidentialAccessGrantToken,
      ),
    );
    return new StreamableFile(result.stream, {
      type: result.mimeType,
      length: result.sizeBytes,
      disposition: `inline; filename*=UTF-8''${encodeURIComponent(result.fileName)}`,
    });
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie')
  @RequirePermissions('documents.metadata.read')
  detail(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Headers('x-sensitive-read-reason') sensitiveReason?: string,
    @Headers('x-document-confidential-grant')
    confidentialAccessGrantToken?: string,
  ) {
    return this.service.detail(
      id,
      request.actor,
      requestMetadata(
        request,
        sensitiveReason,
        undefined,
        confidentialAccessGrantToken,
      ),
    );
  }
}
