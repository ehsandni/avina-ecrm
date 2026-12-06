import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { parseRedisUrl } from '@nora/config';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import {
  MANUAL_ACCESS_ROLE_PREFIX,
  MANUAL_ACCESS_VERSION,
  screenPermission,
} from '@nora/contracts';
import { Test } from '@nestjs/testing';
import { hash } from 'argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from '../src/database/database.service';
import { AuthController } from '../src/iam/auth.controller';
import { AuthGuard } from '../src/iam/auth.guard';
import { IamService } from '../src/iam/iam.service';
import { MfaTotpService } from '../src/iam/mfa-totp';
import type { Item } from '../src/seo/seo-domain';
import { SeoExecutor } from '../src/seo/seo-executor';
import { SeoJobs } from '../src/seo/seo-jobs';
import { monthlyWindows } from '../src/seo/seo-providers';
import { SeoController, SeoWorkerController } from '../src/seo/seo.controller';

// Supply an empty, migrated scratch database. This suite never uses the application's DATABASE_URL.
const databaseUrl = process.env.RUBI_SEO_TEST_DATABASE_URL;
const redisUrl = process.env.RUBI_SEO_TEST_REDIS_URL;
const origin = 'https://ghestiroo.ir';
const source = {
  id: 'public-tour',
  url: origin + '/tours/public-tour',
  title: 'تور نمونه',
  summary: 'شرح عمومی',
  salesStopped: false,
};
const slug = 'travel-fixture';
const articleUrl = origin + '/articles/' + slug;
const generated = {
  action: 'compose',
  title: 'راهنمای سفر',
  slug,
  summary: 'خلاصه مقاله',
  body: 'متن مقاله',
  metaTitle: 'عنوان صفحه',
  metaDescription: 'شرح صفحه',
  researchSources: ['unesco.org', 'japan.travel'].map((publisher, index) => ({
    publisher,
    id: index + 1,
    title: 'Visitor guide',
    url: 'https://' + publisher + '/guide',
    quote: 'Visitor guide excerpt',
    checkedAt: '2026-12-01T10:00:00Z',
  })),
  sources: [source.url],
  reply: 'آماده است.',
};
const fixtureSecret = () => randomBytes(32).toString('hex');
const workerKey = fixtureSecret(),
  adapterKey = fixtureSecret(),
  modelKey = fixtureSecret(),
  jwtKey = fixtureSecret();
it('uses the brand time zone and two complete calendar months, including leap day', () => {
  expect(
    monthlyWindows(new Date('2024-02-29T21:00:00Z'), 'Asia/Tehran'),
  ).toEqual([
    { startDate: '2024-02-01', endDate: '2024-02-29' },
    { startDate: '2024-01-01', endDate: '2024-01-31' },
  ]);
});
const password = fixtureSecret();
const prefix = '/integrations/v1/seo';
const sitePrefix = prefix + '/ghestiroo';

function installTransport(workerOrigin: () => string | undefined) {
  const nativeFetch = globalThis.fetch;
  let page: Item | undefined;
  const receipts = new Map<string, { command: unknown; result: Item }>();
  const writes: string[] = [];
  let lostDraft = true;
  let modelCalls = 0;
  const transport = vi.fn(async (raw: string | URL, init?: RequestInit) => {
    const url = new URL(raw);
    if (
      url.origin === workerOrigin() &&
      url.pathname.startsWith('/internal/seo-worker/')
    )
      return nativeFetch(raw, init);
    const authorization = new Headers(init?.headers).get('authorization');
    if (url.origin === 'https://seo-tools.test') {
      expect(authorization).toBe('Bearer ' + modelKey);
      const input = JSON.parse(String(init?.body));
      expect(input.site).toBe('ghestiroo');
      if (url.pathname === '/configuration')
        return Response.json({ OpenSERP: true, OpenSEO: false });
      if (url.pathname === '/compose')
        return Response.json({ action: 'reply', reply: 'شواهد کافی نیست' });
      expect(url.pathname).toBe('/run');
      const now = new Date().toISOString();
      return Response.json({
        kind: input.kind,
        checkedAt: now,
        providers: [
          { provider: 'OpenSERP', status: 'observed', at: now, count: 1 },
          {
            provider: 'OpenSEO',
            status: 'unavailable',
            at: now,
            reason: 'UPSTREAM_UNAVAILABLE',
          },
        ],
        rows: [
          {
            provider: 'OpenSERP',
            title: 'رتبهٔ مشاهده‌شده',
            url: articleUrl,
            detail: 'شاهد برند',
            data: { rank: 2 },
          },
        ],
      });
    }
    if (
      url.origin === 'https://seo-model.test' &&
      url.pathname === '/internal/seo/compose'
    ) {
      expect(authorization).toBe('Bearer ' + modelKey);
      const input = JSON.parse(String(init?.body));
      expect(input.context).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            url: source.url,
            data: expect.objectContaining({ title: source.title }),
          }),
        ]),
      );
      modelCalls++;
      if (input.message === 'budget check')
        return Response.json({ action: 'reply', reply: 'سلام' });
      return Response.json(generated);
    }
    if (
      url.origin === 'https://seo-adapter.test' &&
      url.pathname.startsWith('/api/v1/seo/')
    ) {
      expect(authorization).toBe('Bearer ' + adapterKey);
      const body = JSON.parse(String(init?.body));
      expect(body.site).toBe('ghestiroo');
      const op = url.pathname.split('/').pop()!;
      if (op === 'context')
        return Response.json({
          resourceId: 'catalog',
          version: '7',
          url: origin + '/tours',
          data: {
            site: 'ghestiroo',
            revision: '7',
            receivedAt: new Date().toISOString(),
            products: [source],
            nextCursor: null,
          },
        });
      if (op === 'inventory')
        return Response.json({ items: page ? [page] : [] });
      if (op === 'read')
        return page ? Response.json(page) : new Response(null, { status: 404 });
      const prior = receipts.get(body.requestId);
      if (op === 'receipt')
        return prior
          ? Response.json(prior.result)
          : new Response(null, { status: 404 });
      if (prior) {
        expect(body).toEqual(prior.command);
        return Response.json(prior.result);
      }
      if (op === 'draft') {
        page = {
          resourceId: randomUUID(),
          version: '1',
          url: articleUrl,
          data: { ...body.data, state: 'draft' },
        };
      } else {
        if (
          !page ||
          page.resourceId !== body.resourceId ||
          page.version !== body.expectedVersion
        )
          return new Response(null, { status: 409 });
        expect(['publish', 'rollback']).toContain(op);
        if (op === 'rollback')
          expect(receipts.get(body.data.changeId)?.result.data.state).toBe(
            'published',
          );
        page = {
          ...page,
          version: String(Number(page.version) + 1),
          data: {
            ...page.data,
            state: op === 'publish' ? 'published' : 'draft',
          },
        };
      }
      writes.push(op);
      receipts.set(body.requestId, { command: body, result: page });
      if (op === 'draft' && lostDraft) {
        lostDraft = false;
        throw new Error('test response lost after commit');
      }
      return Response.json(page);
    }
    if (url.origin === origin) {
      expect(authorization).toBeNull();
      if (url.pathname === '/robots.txt')
        return new Response('User-agent: *\nAllow: /');
      if (url.pathname === '/sitemap.xml')
        return new Response(
          '<urlset>' +
            (page?.data.state === 'published'
              ? '<url><loc>' + articleUrl + '</loc></url>'
              : '') +
            '</urlset>',
          { headers: { 'content-type': 'application/xml' } },
        );
      if (url.href === articleUrl && page?.data.state === 'published')
        return new Response(
          '<html><head><title>' +
            generated.metaTitle +
            '</title><link rel="canonical" href="' +
            articleUrl +
            '"><meta name="description" content="' +
            generated.metaDescription +
            '"></head><body><article><h1>' +
            generated.title +
            '</h1><p>' +
            generated.body +
            '</p></article></body></html>',
          { headers: { 'content-type': 'text/html' } },
        );
      return new Response(null, { status: 404 });
    }
    if (url.href === 'https://oauth2.googleapis.com/token')
      return Response.json({
        access_token: 'fixture-access',
        expires_in: 3600,
      });
    if (
      url.hostname === 'www.googleapis.com' &&
      url.pathname.endsWith('/searchAnalytics/query')
    ) {
      expect(authorization).toBe('Bearer fixture-access');
      const { dimensions } = JSON.parse(String(init?.body));
      return Response.json({
        rows: [
          {
            keys:
              dimensions.length === 1
                ? [articleUrl]
                : [articleUrl, 'راهنمای سفر'],
            clicks: 6,
            impressions: 32,
            position: 4,
            ctr: 0.1875,
          },
        ],
      });
    }
    if (
      url.href ===
      'https://analyticsdata.googleapis.com/v1beta/properties/421:runReport'
    ) {
      expect(authorization).toBe('Bearer fixture-access');
      return Response.json({
        rowCount: 1,
        rows: [
          {
            dimensionValues: [{ value: new URL(articleUrl).pathname }],
            metricValues: [{ value: '12' }],
          },
        ],
      });
    }
    if (
      url.hostname === 'www.googleapis.com' &&
      url.pathname.includes('/sitemaps/')
    )
      return Response.json({ lastSubmitted: '2026-01-01', errors: '0' });
    if (
      url.href ===
      'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect'
    ) {
      expect(authorization).toBe('Bearer fixture-access');
      expect(JSON.parse(String(init?.body)).inspectionUrl).toBe(articleUrl);
      return Response.json({
        inspectionResult: {
          indexStatusResult: {
            verdict: 'NEUTRAL',
            coverageState: 'Discovered - currently not indexed',
          },
        },
      });
    }
    throw new Error('Unexpected transport destination ' + url.href);
  });
  vi.stubGlobal('fetch', transport);
  return { writes, modelCalls: () => modelCalls };
}

describe
  .skipIf(!databaseUrl)
  .sequential(
    'SEO workflow with PostgreSQL, IAM and authenticated HTTP',
    () => {
      let app: INestApplication;
      let db: DatabaseService;
      let userId: string, roleId: string, cookie: string;
      const suffix = randomUUID().slice(0, 8),
        branchId = randomUUID();
      const username = 'seo_' + suffix;
      let transport: ReturnType<typeof installTransport>;
      let workerOrigin: string | undefined;
      async function start() {
        const module = await Test.createTestingModule({
          imports: [JwtModule.register({ secret: jwtKey })],
          controllers: [AuthController, SeoController, SeoWorkerController],
          providers: [
            AuthGuard,
            IamService,
            ConfigService,
            MfaTotpService,
            DatabaseService,
            SeoJobs,
            SeoExecutor,
          ],
        }).compile();
        app = module.createNestApplication();
        await app.init();
        db = app.get(DatabaseService);
      }
      async function login() {
        const response = await request(app.getHttpServer())
          .post('/iam/auth/login')
          .send({ username, password })
          .expect(200);
        return (response.headers['set-cookie'] as unknown as string[])
          .map((c) => c.split(';')[0])
          .join('; ');
      }
      function submit(body: Record<string, unknown>) {
        return request(app.getHttpServer())
          .post(sitePrefix + '/jobs')
          .set('Cookie', cookie)
          .set('x-rubi-seo', '1')
          .send(body);
      }
      function processJob(id: string) {
        return request(app.getHttpServer())
          .post('/internal/seo-worker/' + id + '/process')
          .set('authorization', 'Bearer ' + workerKey)
          .expect(201);
      }
      function rpc(method: string, params?: Record<string, unknown>) {
        return request(app.getHttpServer())
          .post(sitePrefix + '/mcp')
          .set('Cookie', cookie)
          .set('x-rubi-seo', '1')
          .send({ jsonrpc: '2.0', id: 1, method, params })
          .expect(200);
      }
      beforeAll(async () => {
        const target = new URL(databaseUrl!);
        if (
          !['postgresql:', 'postgres:'].includes(target.protocol) ||
          !['127.0.0.1', 'localhost'].includes(target.hostname) ||
          !/^\/seo_workflow_test_[a-z0-9]+$/.test(target.pathname) ||
          !target.port ||
          ['5432', '5434'].includes(target.port) ||
          target.search
        )
          throw new Error(
            'A dedicated local seo_workflow_test_* database on a private test port is required',
          );
        vi.stubEnv('DATABASE_URL', databaseUrl!);
        vi.stubEnv('SEO_WORKER_TOKEN', workerKey);
        vi.stubEnv('SEO_GHESTIROO_TOKEN', adapterKey);
        vi.stubEnv('SEO_NSS_TOKEN', fixtureSecret());
        vi.stubEnv('SEO_MODEL_TOKEN', modelKey);
        vi.stubEnv('SEO_MODEL_BASE_URL', 'https://seo-model.test');
        vi.stubEnv(
          'SITE_COMMERCE_BINDINGS',
          JSON.stringify({
            ghestiroo: { branchId },
            nss: { branchId: randomUUID() },
          }),
        );
        vi.stubEnv(
          'SEO_SITES_JSON',
          JSON.stringify({
            ghestiroo: {
              enabled: true,
              allowWrites: true,
              adapterBase: 'https://seo-adapter.test',
              searchConsoleProperty: 'sc-domain:ghestiroo.ir',
              ga4PropertyId: '421',
            },
            nss: { enabled: true },
          }),
        );
        const key = generateKeyPairSync('rsa', {
          modulusLength: 2048,
        }).privateKey.export({ type: 'pkcs8', format: 'pem' });
        vi.stubEnv(
          'SEO_GHESTIROO_GOOGLE_SERVICE_ACCOUNT_JSON',
          JSON.stringify({
            type: 'service_account',
            client_email: 'test@example.invalid',
            private_key: key,
          }),
        );
        vi.stubEnv('CALL_CENTER_HR_ROUTING_ENABLED', 'false');
        await start();
        const grants = await db.client.permission.findMany({
          where: {
            code: {
              in: [
                'seo.read',
                'seo.draft',
                'seo.publish',
                'seo.rollback',
                'seo.manage',
              ],
            },
          },
        });
        expect(grants).toHaveLength(5);
        for (const code of [
          MANUAL_ACCESS_VERSION,
          screenPermission('integrations.home'),
        ]) {
          grants.push(
            await db.client.permission.upsert({
              where: { code },
              create: { code, name: code, module: 'iam' },
              update: {},
            }),
          );
        }
        await db.client.branch.create({
          data: { id: branchId, code: username, name: username },
        });
        await db.client.websiteCatalogDelivery.create({
          data: {
            siteCode: 'ghestiroo',
            branchId,
            revision: 7n,
            deliveredRevision: 7n,
            deliveredAt: new Date(),
          },
        });
        const role = await db.client.role.create({
          data: {
            code: MANUAL_ACCESS_ROLE_PREFIX + suffix,
            name: username,
            permissions: {
              create: grants.map((g) => ({ permissionId: g.id })),
            },
          },
        });
        roleId = role.id;
        const user = await db.client.user.create({
          data: {
            username,
            displayName: username,
            passwordHash: await hash(password),
            roles: { create: { roleId } },
            branches: { create: { branchId } },
          },
        });
        userId = user.id;
        transport = installTransport(() => workerOrigin);
        cookie = await login();
      }, 60000);
      afterAll(async () => {
        try {
          if (db) {
            await db.client.seoJob.deleteMany({
              where: { branch_id: branchId },
            });
            await db.client.seoControl.deleteMany({
              where: { branch_id: branchId },
            });
            await db.client.websiteCatalogDelivery.deleteMany({
              where: { branchId },
            });
            if (userId)
              await db.client.user.deleteMany({ where: { id: userId } });
            if (roleId)
              await db.client.role.deleteMany({ where: { id: roleId } });
            await db.client.branch.deleteMany({ where: { id: branchId } });
          }
        } finally {
          await app?.close();
          vi.unstubAllGlobals();
          vi.unstubAllEnvs();
        }
      });
      it('scopes the public controller, worker, brand, and MCP to the authenticated session', async () => {
        const http = request(app.getHttpServer());
        await http.get(prefix + '/sites').expect(401);
        await http
          .get(prefix + '/nss/jobs')
          .set('Cookie', cookie)
          .expect(403);
        await http
          .get('/internal/seo-worker/pending')
          .set('Cookie', cookie)
          .expect(401);
        await http
          .post(sitePrefix + '/jobs')
          .set('Cookie', cookie)
          .send({ action: 'compose', requestId: randomUUID() })
          .expect(403);
        const allowed = await http
          .get(prefix + '/sites')
          .set('Cookie', cookie)
          .expect(200);
        expect(allowed.body.sites.map((s: { site: string }) => s.site)).toEqual(
          ['ghestiroo'],
        );
        const discovery = await rpc('tools/list');
        expect(
          discovery.body.result.tools.map((t: { name: string }) => t.name),
        ).toContain('seo_compose');
      });
      it('recovers a lost site response across worker restart, publishes one approved version, inspects it, then rolls it back', async () => {
        const compose = {
          action: 'compose',
          message: 'راهنما بنویس',
          requestId: randomUUID(),
        };
        const call = await rpc('tools/call', {
          name: 'seo_compose',
          arguments: compose,
        });
        const draftId = JSON.parse(call.body.result.content[0].text).id;
        expect((await submit(compose).expect(201)).body.id).toBe(draftId);
        await submit({ ...compose, message: 'different' }).expect(409);
        await processJob(draftId);
        expect(
          (await db.client.seoJob.findUniqueOrThrow({ where: { id: draftId } }))
            .state,
        ).toBe('queued');
        expect(transport.writes).toEqual(['draft']);
        await db.client.seoJob.update({
          where: { id: draftId },
          data: { available_at: new Date(0) },
        });
        await app.close();
        await start();
        await Promise.all([processJob(draftId), processJob(draftId)]);
        const review = await app.get(SeoJobs).load(draftId);
        expect(review).toMatchObject({
          state: 'review',
          attempt: 2,
          result: {
            revision: '7',
            item: { version: '1', data: { state: 'draft' } },
            sources: [source.url],
            researchSources: generated.researchSources,
          },
        });
        expect(transport.modelCalls()).toBe(1);
        const approval = {
          action: 'publish',
          sourceJobId: draftId,
          expectedVersion: '1',
          requestId: randomUUID(),
        };
        await submit({ ...approval, expectedVersion: 'stale' }).expect(409);
        const [one, two] = await Promise.all([
          submit(approval).expect(201),
          submit({ ...approval, requestId: randomUUID() }).expect(201),
        ]);
        expect(one.body.id).toBe(two.body.id);
        const approvalId = one.body.id;
        const settings = process.env.SEO_SITES_JSON!;
        const cfg = JSON.parse(settings);
        const ready = () =>
          db.client.seoJob.update({
            where: { id: approvalId },
            data: { available_at: new Date(0) },
          });
        // A freshness wait must survive the ordinary three-attempt network retry budget.
        await db.client.websiteCatalogDelivery.update({
          where: { siteCode: 'ghestiroo' },
          data: { deliveredRevision: 6n },
        });
        for (let i = 0; i < 4; i++) {
          await ready();
          await processJob(approvalId);
        }
        expect(await app.get(SeoJobs).load(approvalId)).toMatchObject({
          state: 'queued',
          error: 'CATALOG_NOT_CURRENT',
        });
        await db.client.websiteCatalogDelivery.update({
          where: { siteCode: 'ghestiroo' },
          data: { deliveredRevision: 7n },
        });
        await ready();
        cfg.ghestiroo.dailyPublishLimit = 0;
        vi.stubEnv('SEO_SITES_JSON', JSON.stringify(cfg));
        await processJob(approvalId);
        expect(await app.get(SeoJobs).load(approvalId)).toMatchObject({
          state: 'queued',
          error: 'PUBLISH_LIMIT_REACHED',
        });
        vi.stubEnv('SEO_SITES_JSON', settings);
        await ready();
        vi.stubEnv('SEO_GHESTIROO_TOKEN', '');
        await processJob(approvalId);
        expect(await app.get(SeoJobs).load(approvalId)).toMatchObject({
          state: 'attention',
          error: 'SEO_ADAPTER_TOKEN',
        });
        vi.stubEnv('SEO_GHESTIROO_TOKEN', adapterKey);
        expect(
          (await submit({ ...approval, requestId: randomUUID() }).expect(201))
            .body.id,
        ).toBe(approvalId);
        await db.client.seoControl.upsert({
          where: { site: 'ghestiroo' },
          update: { paused: true },
          create: { site: 'ghestiroo', branch_id: branchId, paused: true },
        });
        await processJob(approvalId);
        expect(await app.get(SeoJobs).load(approvalId)).toMatchObject({
          state: 'attention',
          error: 'WRITES_PAUSED',
        });
        await db.client.seoControl.update({
          where: { site: 'ghestiroo' },
          data: { paused: false },
        });
        expect(
          (await submit({ ...approval, requestId: randomUUID() }).expect(201))
            .body.id,
        ).toBe(approvalId);
        await processJob(one.body.id);
        const publication = await app.get(SeoJobs).load(one.body.id);
        expect(publication).toMatchObject({
          state: 'done',
          result: {
            verified: true,
            item: { version: '2', data: { state: 'published' } },
            sitemap: { status: 'registered' },
          },
        });
        const followup = await db.client.seoJob.findFirstOrThrow({
          where: { action: 'inspect', branch_id: branchId },
        });
        await processJob(followup.id);
        expect((await app.get(SeoJobs).load(followup.id)).result).toMatchObject(
          { observations: [{ indexed: false, url: articleUrl }] },
        );
        const rollback = await submit({
          action: 'rollback',
          sourceJobId: one.body.id,
          expectedVersion: '2',
          requestId: randomUUID(),
        }).expect(201);
        await processJob(rollback.body.id);
        expect(await app.get(SeoJobs).load(rollback.body.id)).toMatchObject({
          state: 'done',
          result: {
            verified: true,
            item: { version: '3', data: { state: 'draft' } },
          },
        });
        const status = await rpc('tools/call', {
          name: 'seo_job_status',
          arguments: { id: rollback.body.id },
        });
        expect(JSON.parse(status.body.result.content[0].text)).toMatchObject({
          state: 'done',
          result: { verified: true },
        });
        expect(transport.writes).toEqual(['draft', 'publish', 'rollback']);
      }, 30000);
      it('persists scoped Google search and GA4 metrics for both windows', async () => {
        const job = await submit({
          action: 'report',
          requestId: randomUUID(),
        }).expect(201);
        await processJob(job.body.id);
        const result = await app.get(SeoJobs).load(job.body.id);
        const period = {
          search: {
            status: 'observed',
            pages: [{ keys: [articleUrl], clicks: 6 }],
          },
          analytics: {
            status: 'observed',
            sessions: { rows: [{ url: articleUrl, value: 12 }] },
          },
        };
        expect(result).toMatchObject({
          state: 'done',
          result: { scope: 'changed-pages', periods: [period, period] },
        });
      });
      it('keeps scheduled work and provider evidence scoped, trackable and idempotent', async () => {
        const original = process.env.SEO_SITES_JSON!;
        const cfg = JSON.parse(original);
        cfg.ghestiroo.providerWorkflows = true;
        cfg.ghestiroo.schedule = true;
        cfg.ghestiroo.writer = 'seo-machine';
        vi.stubEnv('SEO_SITES_JSON', JSON.stringify(cfg));
        vi.stubEnv('SEO_TOOLS_URL', 'https://seo-tools.test');
        vi.stubEnv('SEO_TOOLS_TOKEN', modelKey);
        try {
          const http = request(app.getHttpServer());
          const jobs = app.get(SeoJobs),
            executor = app.get(SeoExecutor);
          await submit({
            action: 'toolkit',
            kind: 'bogus',
            requestId: randomUUID(),
          }).expect(400);
          const requestId = randomUUID();
          const args = {
            action: 'toolkit',
            kind: 'competitors',
            requestId,
            message: 'رتبه سفر',
          };
          const first = await submit(args).expect(201),
            again = await submit(args).expect(201);
          expect(first.body.id).toBe(again.body.id);
          await processJob(first.body.id);
          await processJob(first.body.id);
          expect(await jobs.load(first.body.id)).toMatchObject({
            state: 'unverified',
            result: { providerWorkflow: 'competitors', observationCount: 1 },
          });
          const rows = await http
            .get(sitePrefix + '/observations?kind=competitors')
            .set('Cookie', cookie)
            .expect(200);
          expect(rows.body.rows).toHaveLength(1);
          expect(rows.body.configurations).toContainEqual({
            provider: 'OpenSERP',
            configured: true,
          });
          expect(rows.body.health).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                provider: 'OpenSERP',
                status: 'observed',
                last_success: expect.any(String),
              }),
            ]),
          );
          const id = rows.body.rows[0].id;
          await http
            .post(sitePrefix + '/observations/' + id)
            .set('Cookie', cookie)
            .set('x-rubi-seo', '1')
            .send({ state: 'in_progress', dueDate: '2027-01-19' })
            .expect(201);
          await http
            .get(prefix + '/nss/observations')
            .set('Cookie', cookie)
            .expect(403);
          const result = await http
            .get(sitePrefix + '/observations?kind=competitors')
            .set('Cookie', cookie);
          expect(result.body.rows[0]).toMatchObject({
            state: 'in_progress',
            owner_id: userId,
            job_id: first.body.id,
          });
          const next = await submit({
            ...args,
            requestId: randomUUID(),
          }).expect(201);
          await processJob(next.body.id);
          const latest = await http
            .get(sitePrefix + '/observations?kind=competitors')
            .set('Cookie', cookie)
            .expect(200);
          expect(latest.body.rows).toHaveLength(1);
          expect(latest.body.rows[0]).toMatchObject({
            id,
            job_id: next.body.id,
            state: 'in_progress',
            owner_id: userId,
          });
          const monthly = await submit({
            action: 'toolkit',
            kind: 'monthly',
            requestId: randomUUID(),
          }).expect(201);
          await processJob(monthly.body.id);
          expect((await jobs.load(monthly.body.id)).result).toMatchObject({
            providerWorkflow: 'monthly',
            periods: [
              { search: { status: 'observed' } },
              { search: { status: 'observed' } },
            ],
          });
          const expired = await jobs.insert(
            'ghestiroo',
            branchId,
            'test:expired',
            'toolkit',
            'fixture',
            { kind: 'technical' },
          );
          await db.client.seoJob.update({
            where: { id: expired },
            data: {
              state: 'done',
              created_at: new Date('2020-01-01'),
              plan: { providers: { output: 'old' } },
            },
          });
          await db.client.seoObservation.create({
            data: {
              job_id: expired,
              record_key: 'old',
              scope_key: randomUUID(),
              kind: 'technical',
              provider: 'CrawlSEO',
              title: 'summary',
              detail: 'summary',
              data: { response: 'raw evidence', rule: 'seo' },
              observed_at: new Date('2020-01-01'),
            },
          });
          const monitor = await submit({
            action: 'toolkit',
            kind: 'monitor',
            requestId: randomUUID(),
          }).expect(201);
          await processJob(monitor.body.id);
          expect((await jobs.load(expired)).plan).toEqual({});
          expect(
            (
              await db.client.seoObservation.findFirstOrThrow({
                where: { job_id: expired },
              })
            ).data,
          ).toEqual({ rule: 'seo' });
          const now = new Date('2025-03-01T04:00:00Z');
          await executor.schedule(now);
          await executor.schedule(now);
          const scheduled = await db.client.seoJob.findMany({
            where: {
              branch_id: branchId,
              request_key: { startsWith: 'tools:' },
            },
          });
          expect(scheduled).toHaveLength(9);
          const writer = await submit({
            action: 'compose',
            requestId: randomUUID(),
            message: 'writer check',
          }).expect(201);
          await processJob(writer.body.id);
          expect(await jobs.load(writer.body.id)).toMatchObject({
            state: 'done',
            result: { reply: 'شواهد کافی نیست' },
          });
        } finally {
          vi.stubEnv('SEO_SITES_JSON', original);
        }
      }, 45000);
      it.skipIf(!redisUrl)(
        'drains a real BullMQ job through the authenticated worker API into PostgreSQL',
        async () => {
          const cache = new URL(redisUrl!);
          if (
            !['redis:', 'rediss:'].includes(cache.protocol) ||
            !['127.0.0.1', 'localhost'].includes(cache.hostname) ||
            !cache.port ||
            !['', '/', '/0'].includes(cache.pathname)
          )
            throw new Error(
              'Provide a loopback Redis test service in database 0 with an explicit port.',
            );
          // The worker is an independent deployable package. Load its built entry and its own BullMQ dependency.
          const workerRequire = createRequire(
            resolve(__dirname, '../../worker/package.json'),
          );
          const { SeoWorker } = workerRequire('./dist/seo-worker.js');
          const { Queue, QueueEvents } = workerRequire('bullmq');
          const instance = new SeoWorker();
          const name = 'seo-ci-' + randomUUID();
          const queueName = name + '-seo-v1';
          const options = { connection: parseRedisUrl(redisUrl!) };
          const queue = new Queue(queueName, options);
          const events = new QueueEvents(queueName, {
            ...options,
            lastEventId: '0-0',
          });
          const completed: string[] = [];
          events.on('completed', ({ jobId }: { jobId: string }) =>
            completed.push(jobId),
          );
          try {
            await events.waitUntilReady();
            await app.listen(0, '127.0.0.1');
            workerOrigin = await app.getUrl();
            vi.stubEnv('SEO_WORKER_API_URL', workerOrigin);
            vi.stubEnv('REDIS_URL', redisUrl!);
            vi.stubEnv('WORKER_QUEUE_NAME', name);
            const response = await submit({
              action: 'report',
              requestId: randomUUID(),
            }).expect(201);
            const id = response.body.id as string;
            instance.onModuleInit();
            await vi.waitFor(() => expect(completed).toContain(id), {
              timeout: 20000,
              interval: 75,
            });
            expect(await app.get(SeoJobs).load(id)).toMatchObject({
              state: 'done',
              attempt: 1,
              result: {
                periods: [
                  { search: { status: 'observed' } },
                  { analytics: { status: 'observed' } },
                ],
              },
            });
          } finally {
            await instance.onModuleDestroy();
            workerOrigin = undefined;
            await events.close();
            try {
              await queue.obliterate();
            } finally {
              await queue.close();
            }
          }
        },
        30000,
      );
      it('atomically enforces a site model budget across parallel workers', async () => {
        const before = transport.modelCalls();
        const settings = process.env.SEO_SITES_JSON!;
        const cfg = JSON.parse(settings);
        const day = new Date().toISOString().slice(0, 10);
        const [usage] = await db.client.$queryRaw<
          { count: number }[]
        >`SELECT COUNT(*)::int AS count FROM seo_usage WHERE site='ghestiroo' AND kind='model' AND day=${day}::date`;
        cfg.ghestiroo.dailyModelLimit = usage!.count + 1;
        vi.stubEnv('SEO_SITES_JSON', JSON.stringify(cfg));
        try {
          const submitted = await Promise.all(
            Array.from({ length: 3 }, () =>
              submit({
                action: 'chat',
                requestId: randomUUID(),
                message: 'budget check',
              }).expect(201),
            ),
          );
          await Promise.all(submitted.map((r) => processJob(r.body.id)));
          const list = await Promise.all(
            submitted.map((r) => app.get(SeoJobs).load(r.body.id)),
          );
          expect(list.filter((j) => j.state === 'done')).toHaveLength(1);
          expect(
            list.filter((j) => j.error === 'MODEL_BUDGET_EXHAUSTED'),
          ).toHaveLength(2);
          expect(transport.modelCalls() - before).toBe(1);
        } finally {
          vi.stubEnv('SEO_SITES_JSON', settings);
        }
      });
      it('rechecks content grants at execution even for an active session', async () => {
        const id = (
          await submit({ action: 'compose', requestId: randomUUID() }).expect(
            201,
          )
        ).body.id;
        const grant = await db.client.permission.findUniqueOrThrow({
          where: { code: 'seo.draft' },
        });
        await db.client.rolePermission.delete({
          where: { roleId_permissionId: { roleId, permissionId: grant.id } },
        });
        try {
          const before = [...transport.writes];
          await submit({ action: 'compose', requestId: randomUUID() }).expect(
            403,
          );
          await processJob(id);
          expect(await app.get(SeoJobs).load(id)).toMatchObject({
            state: 'attention',
          });
          expect(transport.writes).toEqual(before);
        } finally {
          await db.client.rolePermission.create({
            data: { roleId, permissionId: grant.id },
          });
        }
      });
      it('saves the Codex article verbatim and returns a reviewable site ID without calling a model', async () => {
        const http = request(app.getHttpServer());
        const refs = [
          {
            title: 'Public guide',
            url: 'https://example.org/guide',
            checkedAt: '2026-12-03T00:00:00Z',
            quote: 'Original excerpt',
          },
        ];
        const article = {
          slug: 'codex-draft',
          title: 'Codex article',
          summary: 'Original summary',
          body: 'Original  text.\n\n## Second section [1]',
          metaTitle: 'SEO title',
          metaDescription: 'SEO description',
          sources: refs,
        };
        const editor = (input: unknown) =>
          http
            .post(sitePrefix + '/editorial-drafts')
            .set('Cookie', cookie)
            .set('x-rubi-seo', '1')
            .send({ article: input });
        const context = await http
          .get(sitePrefix + '/editorial-context')
          .set('Cookie', cookie)
          .expect(200);
        expect(context.body.items).toContainEqual(
          expect.objectContaining({ url: source.url }),
        );
        await http
          .get(prefix + '/nss/editorial-context')
          .set('Cookie', cookie)
          .expect(403);
        await editor({
          ...article,
          sources: [{ ...refs[0], url: 'javascript:alert(1)' }],
        }).expect(400);
        const before = transport.modelCalls();
        const { id } = (await editor(article).expect(201)).body;
        expect((await editor(article).expect(201)).body.id).toBe(id);
        await processJob(id);
        expect(await app.get(SeoJobs).load(id)).toMatchObject({
          state: 'review',
          result: {
            item: {
              resourceId: expect.any(String),
              data: { body: article.body, slug: article.slug, state: 'draft' },
            },
            researchSources: [{ ...refs[0], id: 1, publisher: 'example.org' }],
          },
        });
        expect(transport.modelCalls()).toBe(before);
      });
      it('enforces live session revocation after queuing a job', async () => {
        const id = (
          await submit({
            action: 'compose',
            requestId: randomUUID(),
            message: 'پیش‌نویس بعدی',
          }).expect(201)
        ).body.id;
        const before = [...transport.writes];
        await request(app.getHttpServer())
          .post('/iam/auth/logout')
          .set('Cookie', cookie)
          .expect(204);
        await request(app.getHttpServer())
          .get(prefix + '/sites')
          .set('Cookie', cookie)
          .expect(401);
        await processJob(id);
        expect(await app.get(SeoJobs).load(id)).toMatchObject({
          state: 'attention',
        });
        expect(transport.writes).toEqual(before);
      });
    },
  );
