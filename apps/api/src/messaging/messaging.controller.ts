import {
  Body,
  Delete,
  Patch,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiTags } from '@nestjs/swagger';

import type {
  DocumentRequestMetadata,
  UploadedDocumentFile,
} from '../documents/documents.service';
import { AuthGuard } from '../iam/auth.guard';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { MessagingService } from './messaging.service';

function requestMetadata(
  request: AuthenticatedRequest,
): DocumentRequestMetadata {
  const userAgent = request.headers['user-agent'];
  return {
    ...(request.ip ? { ipAddress: request.ip } : {}),
    ...(userAgent
      ? { userAgent: Array.isArray(userAgent) ? userAgent[0] : userAgent }
      : {}),
  };
}

@ApiTags('Messaging')
@ApiCookieAuth('nora_access')
@UseGuards(AuthGuard)
@Controller('messaging')
export class MessagingController {
  constructor(
    @Inject(MessagingService) private readonly service: MessagingService,
  ) {}

  @Get('contacts')
  @Header('Cache-Control', 'private, no-store')
  contacts(
    @Req() request: AuthenticatedRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.service.contacts(request.actor, query);
  }

  @Get('unread-report')
  @Header('Cache-Control', 'private, no-store')
  unreadReport(@Req() request: AuthenticatedRequest) {
    return this.service.unreadReport(request.actor);
  }

  @Get('conversations')
  @Header('Cache-Control', 'private, no-store')
  conversations(@Req() request: AuthenticatedRequest) {
    return this.service.conversations(request.actor);
  }

  @Post('conversations/direct')
  createDirect(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return this.service.createDirect(body, request.actor);
  }

  @Post('conversations/groups')
  createGroup(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return this.service.createGroup(body, request.actor);
  }

  @Delete('conversations/:id')
  remove(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.service.remove(id, request.actor);
  }

  @Delete('conversations/:id/members/:memberId')
  removeGroupMember(
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.manageGroupMember(
      id,
      memberId,
      'REMOVE',
      request.actor,
    );
  }

  @Put('conversations/:id/members/:memberId/owner')
  promoteGroupMember(
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.manageGroupMember(
      id,
      memberId,
      'PROMOTE',
      request.actor,
    );
  }

  @Patch('conversations/:id')
  updateGroup(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.updateGroup(id, body, request.actor);
  }

  @Get('conversations/:id/messages')
  @Header('Cache-Control', 'private, no-store')
  messages(
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.messages(id, query, request.actor);
  }

  @Put('conversations/:id/read')
  read(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.read(id, body, request.actor);
  }

  @Post('conversations/:id/messages/delete')
  deleteMessages(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.deleteMessages(id, body, request.actor);
  }

  @Post('conversations/:id/messages')
  send(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.send(id, body, request.actor);
  }

  @Put('conversations/:id/messages/:messageId/reaction')
  reaction(
    @Param('id') id: string,
    @Param('messageId') messageId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.setReaction(id, messageId, body, request.actor);
  }

  @Post('conversations/:id/attachments')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'clientRequestId'],
      properties: {
        file: { type: 'string', format: 'binary' },
        clientRequestId: { type: 'string', minLength: 16, maxLength: 80 },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { files: 1, fileSize: 10 * 1024 * 1024 },
    }),
  )
  uploadAttachment(
    @Param('id') id: string,
    @Body() body: unknown,
    @UploadedFile() file: UploadedDocumentFile | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.uploadAttachment(
      id,
      body,
      file,
      request.actor,
      requestMetadata(request),
    );
  }

  @Get('conversations/:id/attachments/:documentId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async downloadAttachment(
    @Param('id') id: string,
    @Param('documentId') documentId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const result = await this.service.downloadAttachment(
      id,
      documentId,
      request.actor,
      requestMetadata(request),
    );
    return new StreamableFile(result.stream, {
      type: result.mimeType,
      length: result.sizeBytes,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(result.fileName)}`,
    });
  }

  @Get('conversations/:id/avatars/:userId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async avatar(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const file = await this.service.avatar(
      id,
      userId,
      request.actor,
      requestMetadata(request),
    );
    return new StreamableFile(file.stream, {
      type: file.mimeType,
      length: file.sizeBytes,
      disposition: 'inline',
    });
  }

  @Post('conversations/:id/forwards')
  forward(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.forward(id, body, request.actor);
  }
}
