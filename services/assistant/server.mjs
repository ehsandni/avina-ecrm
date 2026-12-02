import {
  createCompositeGuideSelector,
  validateCompositeGuide,
} from './composite-guide.mjs';
import {
  planQuestionParts,
  validatePlanningRequest,
} from './question-plan.mjs';
import { groqConfigurations } from './groq-runtime.mjs';
import { authorizeSeo, seoInput } from './seo-compose.mjs';
import {
  createWorkbenchGuideSelector,
  validateWorkbenchGuide,
} from './workbench-guide.mjs';
import { createDataAgent, validateDataAgentMessage } from './data-agent.mjs';
import { createOrchestrator, readMessage } from './orchestrator.mjs';
import { parseFilterSearch, resolveReportFilters } from './report-filters.mjs';
import { runPreparedAction } from './prepared-actions.mjs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { actionFromPath } from './actions.mjs';
import { getTool } from './tools.mjs';
import { ServiceError } from './errors.mjs';
import { createErpClient } from './erp-client.mjs';
import {
  accessCookie,
  createAuthorization,
  requireToolAccess,
} from './authorization.mjs';
import { createToolExecutor } from './tool-executor.mjs';
import { recordRequestAudit } from './audit.mjs';
import {
  requestQuotaExemptions,
  validateQuotaExemptions,
} from './request-quota.mjs';
export { accessCookie } from './authorization.mjs';
export { configuredErpOrigin } from './erp-client.mjs';
export { personalFollowUps } from './personal-source.mjs';
export const EXECUTIVE_PERMISSION = 'ui.screen.assistant.executive';
export function createAssistantServer({
  erpBaseUrl,
  erpReportsBaseUrl = erpBaseUrl,
  erpAuthBaseUrl = erpBaseUrl,
  fetcher = fetch,
  audit = (event) => process.stdout.write(JSON.stringify(event) + '\n'),
  timeoutMs = 2500,
  identityTimeoutMs = timeoutMs,
  now = () => new Date(),
  conversation,
  agent,
  seo,
  modelPlannerEnabled = process.env.NORA_MODEL_PLANNER_ENABLED === 'true',
  workbenchGuide,
  rateLimitExemptUserIds = requestQuotaExemptions(),
}) {
  const exemptUsers = new Set(validateQuotaExemptions(rateLimitExemptUserIds));
  const client = createErpClient({
    erpBaseUrl,
    erpReportsBaseUrl,
    erpAuthBaseUrl,
    fetcher,
    timeoutMs,
    identityTimeoutMs,
  });
  const authenticateErp = createAuthorization(client);
  const execute = createToolExecutor({
    client,
    authenticate: authenticateErp,
    now,
  });
  const orchestrate = createOrchestrator({ ...conversation, now });
  const dataAgent = createDataAgent({
    ...agent,
    erpBaseUrl: erpReportsBaseUrl,
    fetcher,
    now,
    audit,
  });
  const windows = new Map();
  const selectCompositeGuide = createCompositeGuideSelector(workbenchGuide);
  const selectWorkbenchGuide = createWorkbenchGuideSelector(workbenchGuide);
  let inFlight = 0;
  let seoInFlight = 0;
  function withinLimit(key, limit) {
    const time = Date.now();
    for (const [id, value] of windows)
      if (value.until <= time) windows.delete(id);
    const window = windows.get(key) ?? { count: 0, until: time + 60000 };
    if (!windows.has(key) && windows.size >= 2048) return false;
    windows.set(key, window);
    return ++window.count <= limit;
  }
  return createServer(
    { maxHeaderSize: 16384, requestTimeout: 12000, headersTimeout: 10000 },
    async (request, response) => {
      const correlationId = randomUUID();
      const started = Date.now();
      const deadline = new AbortController();
      const agentRequest = request.url === '/v3/assistant/conversation';
      const planningRequest = request.url === '/v3/assistant/plan';
      const guideRequest = request.url === '/v1/assistant/workbench-guide';
      const seoRequest = request.url === '/internal/seo/compose';
      const timer = setTimeout(
        () => deadline.abort(),
        seoRequest ? 180000 : agentRequest ? 60000 : 10000,
      );
      response.once('close', () => {
        if (!response.writableEnded) deadline.abort();
      });
      const conversationRequest =
        request.url === '/v2/assistant/conversation' ||
        agentRequest ||
        planningRequest ||
        guideRequest;
      let actorId;
      let action;
      let optionsRequest = false;
      let filteredRequest = false;
      let reportInput = {};
      const authenticate = async (...args) => {
        const actor = await authenticateErp(...args);
        if (
          reportInput.branchId &&
          !actor.branchIds.includes(reportInput.branchId)
        )
          throw new ServiceError(403, 'FORBIDDEN');
        return actor;
      };
      const actualTool = (id) =>
        filteredRequest
          ? ({
              'sales.weekly': 'sales.report.v2',
              'sales.contract-balances': 'sales.contract-balances.v2',
              'customer-affairs.call-conversion':
                'customer-affairs.call-conversion.v2',
            }[id] ?? id)
          : id;
      let counted = false;
      let outcome = 'FAILED';
      const toolOutcomes = [];
      let toolCalls = 0;
      const runTool = (id, cookie, observedAt) => {
        if (++toolCalls > 6)
          throw new ServiceError(429, 'TOOL_BUDGET_EXCEEDED');
        return execute(
          actualTool(id),
          getTool(actualTool(id)).filtered ? reportInput : {},
          {
            cookie,
            signal: deadline.signal,
            actorId,
            observedAt,
            record: (entry) => toolOutcomes.push(entry),
          },
        );
      };
      const send = (status, body) => {
        response.writeHead(status, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'private, no-store',
          'x-content-type-options': 'nosniff',
          'x-request-id': correlationId,
          ...(status === 429 ? { 'retry-after': '60' } : {}),
        });
        response.end(
          JSON.stringify(
            filteredRequest && !conversationRequest && status === 200
              ? {
                  ...body,
                  version: 2,
                  filters: resolveReportFilters(reportInput, now()),
                }
              : body,
          ),
        );
      };
      try {
        if (seoRequest) {
          if (request.method !== 'POST')
            throw new ServiceError(405, 'METHOD_NOT_ALLOWED');
          authorizeSeo(seo?.token, request.headers.authorization);
          const input = await readMessage(
            request,
            deadline.signal,
            seoInput,
            192 * 1024,
          );
          if (seoInFlight >= 3 || !withinLimit('seo:' + input.site, 12))
            throw new ServiceError(429, 'RATE_LIMITED');
          seoInFlight++;
          try {
            const result = await seo.compose(input, deadline.signal);
            outcome = 'SUCCESS';
            send(200, result);
          } finally {
            seoInFlight--;
          }
          return;
        }
        if (
          conversationRequest
            ? request.method !== 'POST'
            : request.method !== 'GET'
        )
          throw new ServiceError(405, 'READ_ONLY');
        if (request.url === '/health') {
          outcome = 'HEALTH';
          send(200, { status: 'ok' });
          return;
        }
        if (request.url.startsWith('/v2/assistant/actions/')) {
          const url = new URL(request.url, 'http://localhost');
          action = actionFromPath('/v1' + url.pathname.slice(3));
          if (!action) throw new ServiceError(404, 'NOT_FOUND');
          reportInput = parseFilterSearch(url.search, now());
          filteredRequest = true;
        } else action = actionFromPath(request.url);
        optionsRequest = request.url === '/v2/assistant/filter-options';
        if (
          request.url !== '/v1/executive/snapshot' &&
          !action &&
          !optionsRequest &&
          !conversationRequest
        )
          throw new ServiceError(404, 'NOT_FOUND');
        const cookie = accessCookie(request.headers.cookie);
        if (!cookie) throw new ServiceError(401, 'UNAUTHENTICATED');
        const actor = await authenticate(cookie, deadline.signal);
        actorId = actor.userId;
        // Identify the account through native IAM before applying its quota.
        // Exempt activity neither consumes shared IP counters nor occupies the
        // ordinary-user concurrency pool. Data permissions are unaffected.
        if (!exemptUsers.has(actorId.toLowerCase())) {
          if (
            inFlight >= 8 ||
            !withinLimit(`ip:${request.socket.remoteAddress}`, 60) ||
            !withinLimit(`user:${actorId}`, 12)
          )
            throw new ServiceError(429, 'RATE_LIMITED');
          inFlight++;
          counted = true;
        }
        if (planningRequest) {
          const input = await readMessage(
            request,
            deadline.signal,
            validatePlanningRequest,
          );
          const result = await planQuestionParts(input, {
            agent,
            enabled: modelPlannerEnabled,
            signal: deadline.signal,
            beforeRetry: () => authenticate(cookie, deadline.signal, actorId),
            consumptionExempt: exemptUsers.has(actorId.toLowerCase()),
            audit,
            requestId: correlationId,
          });
          await authenticate(cookie, deadline.signal, actorId);
          outcome = 'SUCCESS';
          send(200, result);
          return;
        }
        if (guideRequest) {
          const input = await readMessage(request, deadline.signal, (value) =>
            value?.version === 2
              ? validateCompositeGuide(value)
              : validateWorkbenchGuide(value),
          );
          const result =
            input.version === 2
              ? await selectCompositeGuide(input, deadline.signal)
              : await selectWorkbenchGuide(input, deadline.signal, {
                  beforeRetry: () =>
                    authenticate(cookie, deadline.signal, actorId),
                  consumptionExempt: exemptUsers.has(actorId.toLowerCase()),
                });
          await authenticate(cookie, deadline.signal, actorId);
          outcome = 'SUCCESS';
          send(200, result);
          return;
        }
        if (agentRequest) {
          const message = await readMessage(
            request,
            deadline.signal,
            validateDataAgentMessage,
          );
          const result = await dataAgent(message, {
            cookie,
            signal: deadline.signal,
            consumptionExempt: exemptUsers.has(actorId.toLowerCase()),
          });
          await authenticate(cookie, deadline.signal, actorId);
          outcome = 'SUCCESS';
          send(200, result);
          return;
        }
        if (conversationRequest) {
          const message = await readMessage(request, deadline.signal);
          const result = await orchestrate(message, {
            signal: deadline.signal,
            beforeRetry: () => authenticate(cookie, deadline.signal, actorId),
            runAction: async (selected, filters) => {
              action = selected;
              filteredRequest = true;
              reportInput = filters;
              await authenticate(cookie, deadline.signal, actorId);
              const result = await runPreparedAction({
                action,
                runTool,
                authenticate,
                cookie,
                actor,
                actorId,
                deadline,
                now,
                actualTool,
                filteredRequest,
                reportInput,
              });
              outcome = result.outcome;
              return {
                ...result.body,
                version: 2,
                filters: resolveReportFilters(reportInput, now()),
              };
            },
          });
          const releaseActor = await authenticate(
            cookie,
            deadline.signal,
            actorId,
          );
          if (result.status === 'ANSWER') {
            if (
              actor.branchIds.some((id) => !releaseActor.branchIds.includes(id))
            )
              throw new ServiceError(403, 'FORBIDDEN');
            for (const entry of toolOutcomes.filter(
              (entry) => entry.outcome === 'SUCCESS',
            )) {
              requireToolAccess(releaseActor, entry.tool);
              if (getTool(entry.tool).scope === 'SELF')
                await authenticate(
                  cookie,
                  deadline.signal,
                  actorId,
                  entry.tool,
                );
            }
          }
          if (result.status === 'CLARIFY' || result.status === 'REPLY')
            outcome = 'SUCCESS';
          send(200, result);
          return;
        }
        if (optionsRequest) {
          const options = await runTool('sales.filter-options', cookie);
          outcome = 'SUCCESS';
          send(200, options);
          return;
        }
        const result = await runPreparedAction({
          action,
          runTool,
          authenticate,
          cookie,
          actor,
          actorId,
          deadline,
          now,
          actualTool,
          filteredRequest,
          reportInput,
        });
        outcome = result.outcome;
        send(200, result.body);
      } catch (error) {
        const status = error instanceof ServiceError ? error.status : 503;
        outcome = status === 401 || status === 403 ? 'DENIED' : 'FAILED';
        send(status, {
          error: {
            code: error instanceof ServiceError ? error.message : 'UNAVAILABLE',
            correlationId,
          },
        });
      } finally {
        clearTimeout(timer);
        if (counted) inFlight--;
        recordRequestAudit(audit, {
          conversation: conversationRequest || seoRequest,
          action,
          correlationId,
          actorId,
          at: now().toISOString(),
          outcome,
          tools: toolOutcomes,
          durationMs: Date.now() - started,
        });
      }
    },
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const service = createAssistantServer({
    ...groqConfigurations(process.env, {
      audit: (event) => process.stdout.write(JSON.stringify(event) + '\n'),
    }),
    identityTimeoutMs: 5000,
    erpBaseUrl: process.env.ERP_API_BASE_URL,
    erpAuthBaseUrl:
      process.env.ERP_AUTH_API_BASE_URL ??
      process.env.ERP_REPORTS_API_BASE_URL ??
      process.env.ERP_API_BASE_URL,
    erpReportsBaseUrl:
      process.env.ERP_REPORTS_API_BASE_URL ?? process.env.ERP_API_BASE_URL,
  });
  const port = Number(process.env.ASSISTANT_PORT ?? 4300);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Invalid ASSISTANT_PORT');
  service.listen(port, '127.0.0.1', () =>
    process.stdout.write(`Assistant listening on loopback:${port}\n`),
  );
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => service.close());
}
