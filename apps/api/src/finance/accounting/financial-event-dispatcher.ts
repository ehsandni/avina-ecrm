import { companyKinds, defaultBookPeriod, eventBook } from './event-book';
import type { Prisma } from '@nora/database';
import { randomUUID } from 'node:crypto';
import {
  cancelledContractReceiptEvent,
  voidedSalesReceiptEvent,
} from '../../sales/sales-receipt-void.public';
import { isReceiptAllocation } from './receipt-funds.public';
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { IamFinanceDirectory } from '../../iam/iam-finance-directory';
import { AccountingService } from './accounting.service';
import {
  FINANCIAL_RULE_KIND,
  ruleMatches,
} from './accounting.financial-events';
import * as v from './accounting.validation';

/** Dispatch legacy drafts and process the explicitly enabled daily posting books. */
@Injectable()
export class FinancialEventDispatcher implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setTimeout>;
  private active = false;
  private running = false;
  private runningDaily = false;
  private readonly logger = new Logger(FinancialEventDispatcher.name);
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AccountingService) private readonly accounting: AccountingService,
    @Inject(IamFinanceDirectory) private readonly iam: IamFinanceDirectory,
  ) {}
  onModuleInit() {
    if (this.active) return;
    this.active = true;
    void this.dispatchNight();
  }

  onModuleDestroy() {
    this.active = false;
    clearTimeout(this.timer);
    delete this.timer;
  }

  // Use the same database clock as approval capture. Both boundaries are local
  // calendar instants so neither the host timezone nor run duration shifts them.
  async postingWindow(asOf?: Date) {
    const [window] = await this.database.client.$queryRaw<
      { throughMs: bigint; remainingMs: number }[]
    >`WITH instant AS (SELECT coalesce(${asOf?.toISOString() ?? null}::timestamptz, clock_timestamp()) AS at),
      boundary AS (
        SELECT at, date_trunc('day', (at AT TIME ZONE 'Asia/Tehran') - interval '23:30')
          + interval '23:30' AS last_night FROM instant
      )
      SELECT (extract(epoch FROM (last_night AT TIME ZONE 'Asia/Tehran')) * 1000)::bigint AS "throughMs",
        ceil(extract(epoch FROM (((last_night + interval '1 day') AT TIME ZONE 'Asia/Tehran') - at))*1000)::int AS "remainingMs"
      FROM boundary`;
    if (!window) throw new Error('Missing posting clock');
    return {
      through: new Date(Number(window.throughMs)),
      remainingMs: window.remainingMs,
    };
  }

  private async dispatchNight(retryMs = 60_000) {
    let delay = retryMs;
    let failed = false;
    try {
      const { through, remainingMs } = await this.postingWindow();
      const next = Date.now() + remainingMs;
      if (!this.active) return;
      try {
        await this.tickDaily(undefined, through);
      } catch {
        failed = true;
        this.logger.warn('Daily ledger queue could not be completed.');
      }
      if (!this.active) return;
      try {
        await this.tick({ through });
      } catch {
        failed = true;
        this.logger.warn(
          'Financial event dispatch failed; durable sources retained.',
        );
      }
      delay = next - Date.now();
      if (failed) delay = Math.min(delay, retryMs);
    } catch {
      failed = true;
      this.logger.warn('Posting clock unavailable; will retry recovery.');
    }
    if (!this.active) return;
    // One timeout only, after both queues settle. If recovery crossed 23:30,
    // start the next window immediately. Back off only on infrastructure errors.
    this.timer = setTimeout(
      () => {
        void this.dispatchNight(
          failed ? Math.min(retryMs * 2, 900_000) : 60_000,
        );
      },
      Math.max(1, delay),
    );
    this.timer.unref();
  }

  async tickDaily(bookId?: string, through?: Date) {
    if (this.runningDaily) return;
    this.runningDaily = true;
    try {
      let failed = false;
      const visited = new Set<string>();
      let deferred: boolean;
      do {
        deferred = false;
        const slots = await this.database.client.$queryRaw<
          {
            bookId: string;
            branchId: string;
            actorId: string;
            policyVersion: number;
            date: string;
            category: string;
          }[]
        >`
        SELECT e."bookId",b."branchId",p."actorId",p.version AS "policyVersion",coalesce(e."nextDate",e."targetDate") AS date,e.category
        FROM accounting_posting_effects e JOIN accounting_books b ON b.id=e."bookId"
        JOIN accounting_posting_policies p ON p."bookId"=b.id
        WHERE p.enabled AND e.state='READY' AND coalesce(e."nextDueAt",e."dueAt")<=least(now(),${through ?? null}::timestamptz)
        AND (${bookId ?? null}::uuid IS NULL OR e."bookId"=${bookId ?? null}::uuid)
        GROUP BY e."bookId",b."branchId",p."actorId",p.version,date,e.category ORDER BY date,e."bookId",e.category`;
        for (const row of slots) {
          const key = [row.bookId, row.date, row.category].join(':');
          if (visited.has(key)) continue;
          visited.add(key);
          try {
            const actor = await this.iam.reminderPrincipal(
              row.actorId,
              row.branchId,
            );
            if (
              !actor ||
              !actor.permissions.includes('finance.read') ||
              !actor.permissions.includes('finance.account.manage')
            )
              throw new Error('مجوز مسئول اجرای دفتر معتبر نیست.');
            const result = await this.accounting.command(
              row.bookId,
              'daily-run',
              {
                key: 'daily:' + randomUUID(),
                payload: { date: row.date, category: row.category },
              },
              actor,
              through ?? true,
            );
            // A late effect for an already posted day advances one date at a
            // time. Re-read before processing later dates to keep them grouped.
            if (
              result &&
              typeof result === 'object' &&
              'state' in result &&
              result.state === 'DEFERRED'
            ) {
              deferred = true;
              break;
            }
          } catch (error) {
            this.logger.warn(
              'Daily posting did not complete for book ' + row.bookId,
            );
            if (
              error instanceof Error &&
              (error.message === 'مجوز مسئول اجرای دفتر معتبر نیست.' ||
                error.name === 'ForbiddenException')
            ) {
              await this.database.client.accountingPostingEffect.updateMany({
                where: {
                  bookId: row.bookId,
                  state: 'READY',
                  category: row.category,
                  OR: [
                    {
                      nextDate: row.date,
                      nextDueAt: { lte: through ?? new Date() },
                    },
                    {
                      nextDate: null,
                      targetDate: row.date,
                      dueAt: { lte: through ?? new Date() },
                    },
                  ],
                  book: {
                    postingPolicy: {
                      actorId: row.actorId,
                      enabled: true,
                      version: row.policyVersion,
                    },
                  },
                },
                data: {
                  state: 'BLOCKED',
                  error: 'دسترسی مسئول اجرای دفتر معتبر نیست.',
                  lastAttemptAt: new Date(),
                  version: { increment: 1 },
                  attempts: { increment: 1 },
                },
              });
            } else {
              failed = true;
            }
          }
        }
      } while (deferred);
      if (failed) throw new Error('One or more daily runs failed');
    } finally {
      this.runningDaily = false;
    }
  }
  async tick(scope?: {
    branchId?: string;
    requestId?: string;
    through?: Date;
  }) {
    if (this.running) return;
    this.running = true;
    try {
      // Bind the cutoff as a Date, just like Prisma writes these timestamps.
      const through = scope?.through ?? null;
      let cursor: string | null = null;
      do {
        const events: Prisma.FinanceAccountingEventGetPayload<object>[] =
          await this.database.client.$queryRaw`
        SELECT e.* FROM finance_accounting_events e
        WHERE e."journalId" IS NULL
          AND (${through}::timestamptz IS NULL OR (
            e."createdAt" <= ${through}::timestamptz
            AND (e."attemptedAt" IS NULL OR e."attemptedAt" < ${through}::timestamptz)))
          AND (${cursor}::uuid IS NULL OR (e."createdAt",e.id) >
            (SELECT prev."createdAt",prev.id FROM finance_accounting_events prev WHERE prev.id=${cursor}::uuid))
          AND NOT EXISTS (SELECT 1 FROM accounting_posting_effects d WHERE d."eventId"=e.id)
          AND NOT EXISTS (SELECT 1 FROM accounting_posting_reservations r WHERE r."eventId"=e.id)
          AND NOT (${voidedSalesReceiptEvent})
          AND NOT (${cancelledContractReceiptEvent})
          AND (${scope?.branchId ?? null}::uuid IS NULL OR e."branchId" = ${scope?.branchId ?? null}::uuid)
          AND (${scope?.requestId ?? null}::uuid IS NULL OR e."requestId" = ${scope?.requestId ?? null}::uuid)
        ORDER BY e."createdAt", e.id LIMIT 25`;
        cursor = through && events.length === 25 ? events[24]!.id : null;
        await this.dispatchEvents(events);
      } while (cursor);
    } finally {
      this.running = false;
    }
  }

  private async dispatchEvents(
    events: Prisma.FinanceAccountingEventGetPayload<object>[],
  ) {
    for (const event of events) {
      try {
        const period = event.fiscalPeriodId
          ? await this.database.client.accountingPeriod.findUnique({
              where: { id: event.fiscalPeriodId },
            })
          : null;
        if (event.fiscalPeriodId && !period)
          throw new Error('سال مالی رویداد در دسترس نیست.');
        if (isReceiptAllocation(event.kind)) {
          const basis = event.basisEventId
            ? await this.database.client.financeAccountingEvent.findUnique({
                where: { id: event.basisEventId },
                include: {
                  journal: { select: { bookId: true } },
                  postingEffect: { select: { state: true, bookId: true } },
                },
              })
            : null;
          const bookId =
            basis?.journal?.bookId ??
            (basis?.postingEffect?.state === 'POSTED'
              ? basis.postingEffect.bookId
              : null);
          if (!bookId) throw new Error('سند دریافت اصلی تخصیص در دسترس نیست.');
          const actor = await this.iam.reminderPrincipal(
            event.actorId,
            event.branchId,
          );
          if (
            !actor ||
            !actor.permissions.includes('finance.journal.create') ||
            !actor.permissions.includes('finance.receipt.approve')
          )
            throw new Error('دسترسی ثبت‌کننده تخصیص معتبر نیست.');
          await this.accounting.command(
            bookId,
            'financial-event-journal',
            {
              key: `financial-allocation:${event.id}`,
              payload: { eventId: event.id },
            },
            { ...actor, sessionId: 'system:financial-allocation-draft' },
          );
          continue;
        }
        const routed = companyKinds.includes(event.kind);
        const owner = routed
          ? await eventBook(this.database.client, event.id)
          : null;
        if (routed && !owner)
          throw new Error('دفتر یکتای فعال شرکت صاحب رویداد پیدا نشد.');
        if (owner && !period) {
          const route = await defaultBookPeriod(
            this.database.client,
            owner,
            event.occurredAt,
          );
          if (route.lastError) throw new Error(route.lastError);
        }
        const candidates =
          await this.database.client.accountingConfiguration.findMany({
            where: {
              kind: FINANCIAL_RULE_KIND,
              active: true,
              book: {
                ...(period ? { id: period.bookId } : {}),
                ...(owner ? { id: owner } : { branchId: event.branchId }),
                active: true,
                allowsPosting: true,
              },
            },
          });
        const rules = candidates.filter((rule) =>
          ruleMatches(rule.attributes, event),
        );
        if (rules.length !== 1)
          throw new Error(
            rules.length
              ? 'چند قاعده منطبق وجود دارد؛ حسابدار باید یک قاعده را انتخاب کند.'
              : 'قاعده مصوب برای این رویداد تنظیم نشده است.',
          );
        const rule = rules[0]!;
        const actor = await this.iam.reminderPrincipal(
          String(v.attributes(rule.attributes).creatorId),
          event.branchId,
        );
        if (
          !actor ||
          !actor.permissions.includes('finance.journal.create') ||
          !actor.permissions.includes('finance.account.manage')
        )
          throw new Error('دسترسی تنظیم‌کننده قاعده معتبر نیست.');
        await this.accounting.command(
          rule.bookId,
          'financial-event-journal',
          {
            key: `financial-event:${event.id}:${rule.id}`,
            payload: { eventId: event.id, ruleId: rule.id },
          },
          { ...actor, sessionId: 'system:financial-event-draft' },
        );
      } catch (error) {
        await this.database.client.financeAccountingEvent.updateMany({
          where: { id: event.id, journalId: null },
          data: {
            attemptedAt: new Date(),
            lastError:
              error instanceof Error && !('code' in error)
                ? error.message.slice(0, 1000)
                : 'ثبت سند انجام نشد؛ تنظیمات و وضعیت رویداد بررسی شود.',
          },
        });
      }
    }
  }
}
