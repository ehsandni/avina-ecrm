import { timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  Query,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '../iam/auth.guard';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { authorize, permission, type CommerceSite } from './seo-domain';
import { authoredDraft, authoredRequestId } from './seo-authored';
import { listObservations, trackObservation } from './seo-providers';
import { editorialContext } from './seo-executor';
import { SeoJobs, uuid, type Command } from './seo-jobs';
import { SeoExecutor } from './seo-executor';
function writeHeader(marker?: string) {
  if (marker !== '1') throw new ForbiddenException();
}
const ops = [
  'toolkit',
  'chat',
  'compose',
  'audit',
  'resolveLink',
  'inspect',
  'report',
  'publish',
  'rollback',
  'technical',
  'approveTechnical',
  'verifyTechnical',
] as const;
const tools = ops.map((op) => ({
  name: 'seo_' + op,
  description: {
    toolkit: 'اجرای گردش کار ابزارهای سئوی برند',
    chat: 'گفت‌وگو با دستیار سئوی سایت',
    compose: 'تحقیق درباره موضوع پیام و تهیه پیش‌نویس مستند برای تأیید',
    audit: 'بررسی صفحه‌ها و اصلاح لینک قطعی',
    resolveLink: 'تهیهٔ پیش‌نمایش لینک جایگزین برای یک یافته',
    inspect: 'بازرسی گوگل',
    report: 'گزارش عملکرد',
    publish: 'تأیید نسخهٔ مشخص',
    rollback: 'بازگردانی تغییر مشخص',
    technical: 'تهیهٔ تغییر فنی',
    approveTechnical: 'ثبت تغییر فنی تأییدشده برای بازبینی کد',
    verifyTechnical: 'بررسی استقرار تغییر فنی',
  }[op],
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      message: { type: 'string' },
      url: { type: 'string' },
      fromUrl: { type: 'string' },
      toUrl: { type: 'string' },
      kind: { type: 'string' },
      resourceId: { type: 'string' },
      sourceJobId: { type: 'string', format: 'uuid' },
      expectedVersion: { type: 'string' },
    },
    required: [
      'publish',
      'rollback',
      'approveTechnical',
      'verifyTechnical',
    ].includes(op)
      ? ['requestId', 'sourceJobId', 'expectedVersion']
      : op === 'chat'
        ? ['requestId', 'message']
        : op === 'toolkit'
          ? ['requestId', 'kind']
          : op === 'resolveLink'
            ? ['requestId', 'sourceJobId', 'url', 'fromUrl', 'toUrl']
            : ['requestId'],
  },
}));
const statusTool = {
  name: 'seo_job_status',
  description: 'وضعیت و نتیجهٔ یک کار در سایت انتخاب‌شده',
  inputSchema: {
    type: 'object',
    properties: { id: { type: 'string', format: 'uuid' } },
    required: ['id'],
    additionalProperties: false,
  },
};
@Controller('integrations/v1/seo')
@UseGuards(AuthGuard)
export class SeoController {
  constructor(@Inject(SeoJobs) private readonly jobs: SeoJobs) {}
  @Get('sites') @Header('Cache-Control', 'private, no-store') sites(
    @Req() r: AuthenticatedRequest,
  ) {
    return this.jobs.sites(r.actor);
  }
  @Get(':site/editorial-context')
  @Header('Cache-Control', 'private, no-store')
  async context(
    @Req() r: AuthenticatedRequest,
    @Param('site') site: CommerceSite,
    @Query('offset') raw = '0',
  ) {
    authorize(r.actor, site, 'read');
    const offset = Number(raw);
    if (!Number.isSafeInteger(offset) || offset < 0)
      throw new BadRequestException();
    return editorialContext(site, offset);
  }
  @Post(':site/editorial-drafts')
  async saveDraft(
    @Req() r: AuthenticatedRequest,
    @Param('site') site: CommerceSite,
    @Body()
    input: {
      article?: unknown;
      requestId?: string;
      sourceJobId?: string;
      expectedVersion?: string;
    },
    @Headers('x-rubi-seo') marker?: string,
  ) {
    writeHeader(marker);
    authorize(r.actor, site, 'draft');
    const draft = authoredDraft(input?.article);
    if (Boolean(input.sourceJobId) !== Boolean(input.expectedVersion))
      throw new BadRequestException();
    const target =
      input.sourceJobId && input.expectedVersion
        ? {
            sourceJobId: input.sourceJobId,
            expectedVersion: input.expectedVersion,
          }
        : undefined;
    return this.jobs.enqueue(r.actor, site, {
      action: 'compose',
      requestId: input.requestId ?? authoredRequestId(draft, target),
      ...target,
      message: draft.title,
      article: input.article,
    });
  }
  @Get(':site/jobs') @Header('Cache-Control', 'private, no-store') history(
    @Req() r: AuthenticatedRequest,
    @Param('site') s: CommerceSite,
  ) {
    return this.jobs.history(r.actor, s);
  }
  @Post(':site/jobs') submit(
    @Req() r: AuthenticatedRequest,
    @Param('site') s: CommerceSite,
    @Body() b: Command,
    @Headers('x-rubi-seo') marker?: string,
  ) {
    writeHeader(marker);
    return this.jobs.enqueue(r.actor, s, b);
  }
  @Get(':site/jobs/:id')
  @Header('Cache-Control', 'private, no-store')
  async observationJob(
    @Req() r: AuthenticatedRequest,
    @Param('site') site: CommerceSite,
    @Param('id') id: string,
  ) {
    const cfg = authorize(r.actor, site, 'read');
    const job = await this.jobs.load(uuid(id));
    if (job.site !== site || job.branch_id !== cfg.branchId)
      throw new ForbiddenException();
    return {
      id: job.id,
      state: job.state,
      action: job.action,
      message: job.message,
      result: job.result,
      error: job.error,
      created_at: job.created_at,
    };
  }
  @Get(':site/observations')
  @Header('Cache-Control', 'private, no-store')
  observations(
    @Req() r: AuthenticatedRequest,
    @Param('site') site: CommerceSite,
    @Query('kind') kind?: string,
  ) {
    return listObservations(this.jobs, r.actor, site, kind);
  }
  @Post(':site/observations/:id') track(
    @Req() r: AuthenticatedRequest,
    @Param('site') site: CommerceSite,
    @Param('id') id: string,
    @Body() input: { state?: unknown; dueDate?: unknown },
    @Headers('x-rubi-seo') marker?: string,
  ) {
    writeHeader(marker);
    return trackObservation(
      this.jobs,
      r.actor,
      site,
      uuid(id),
      input?.state,
      input?.dueDate,
    );
  }
  @Post(':site/settings') settings(
    @Req() r: AuthenticatedRequest,
    @Param('site') s: CommerceSite,
    @Body() b: { paused: boolean },
    @Headers('x-rubi-seo') marker?: string,
  ) {
    writeHeader(marker);
    return this.jobs.settings(r.actor, s, b?.paused);
  }
  // Stateless MCP over HTTP, scoped to the logged-in Rubi session and brand.
  @Post(':site/mcp') @HttpCode(200) async rpc(
    @Req() r: AuthenticatedRequest,
    @Param('site') s: CommerceSite,
    @Body()
    b: {
      jsonrpc: string;
      method: string;
      id?: number | string;
      params?: { name?: string; arguments?: Command };
    },
    @Res({ passthrough: true }) res: Response,
    @Headers('x-rubi-seo') marker?: string,
  ) {
    writeHeader(marker);
    const scope = (await this.jobs.sites(r.actor)).sites.find(
      (row) => row.site === s,
    );
    if (!scope) throw new ForbiddenException();
    const fail = (code: number, message: string) => ({
      jsonrpc: '2.0',
      id: b?.id ?? null,
      error: { code, message },
    });
    if (b?.jsonrpc !== '2.0' || typeof b.method !== 'string')
      return fail(-32600, 'Invalid request');
    if (b.id === undefined) {
      res.status(202);
      return;
    }
    let result: unknown;
    if (b.method === 'initialize')
      result = {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'rubi-seo', version: '1.0.0' },
      };
    else if (b.method === 'ping') result = {};
    else if (b.method === 'tools/list')
      result = {
        tools: [
          statusTool,
          ...tools.filter(
            (t) =>
              (t.name !== 'seo_toolkit' || scope.providerWorkflows) &&
              scope.capabilities.includes(
                permission(ops.find((op) => t.name === 'seo_' + op)!),
              ),
          ),
        ],
      };
    else if (b.method === 'tools/call' && b.params?.name === statusTool.name) {
      const cfg = authorize(r.actor, s, 'read');
      const job = await this.jobs.load(
        String((b.params.arguments as unknown as { id?: string })?.id),
      );
      if (job.site !== s || job.branch_id !== cfg.branchId)
        throw new ForbiddenException();
      result = {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              id: job.id,
              state: job.state,
              result: job.result,
              error: job.error,
            }),
          },
        ],
      };
    } else if (b.method === 'tools/call') {
      const action = ops.find((op) => 'seo_' + op === b.params?.name);
      if (!action) return fail(-32602, 'Unknown tool');
      try {
        const data = await this.jobs.enqueue(r.actor, s, {
          ...b.params?.arguments,
          requestId: b.params?.arguments?.requestId ?? '',
          action,
        });
        result = { content: [{ type: 'text', text: JSON.stringify(data) }] };
      } catch (error) {
        if (
          error instanceof ForbiddenException ||
          error instanceof UnauthorizedException
        )
          throw error;
        result = {
          isError: true,
          content: [
            {
              type: 'text',
              text:
                error instanceof BadRequestException
                  ? error.message
                  : 'درخواست قابل اجرا نیست.',
            },
          ],
        };
      }
    } else return fail(-32601, 'Method not found');
    return { jsonrpc: '2.0', id: b.id, result };
  }
}
@Controller('internal/seo-worker')
export class SeoWorkerController {
  constructor(
    @Inject(SeoJobs) private readonly jobs: SeoJobs,
    @Inject(SeoExecutor) private readonly executor: SeoExecutor,
  ) {}
  private check(header?: string) {
    const key = process.env.SEO_WORKER_TOKEN || '';
    const expected = Buffer.from('Bearer ' + key),
      got = Buffer.from(header || '');
    if (
      key.length < 32 ||
      expected.length !== got.length ||
      !timingSafeEqual(expected, got)
    )
      throw new UnauthorizedException();
  }
  @Get('pending') @Header('Cache-Control', 'no-store') pending(
    @Headers('authorization') h?: string,
  ) {
    this.check(h);
    return this.jobs.pending();
  }
  @Post('schedule') async schedule(@Headers('authorization') h?: string) {
    this.check(h);
    await this.executor.schedule();
    return { ok: true };
  }
  @Post(':id/process') async processJob(
    @Param('id') id: string,
    @Headers('authorization') h?: string,
  ) {
    this.check(h);
    await this.executor.process(id);
    return { ok: true };
  }
}
