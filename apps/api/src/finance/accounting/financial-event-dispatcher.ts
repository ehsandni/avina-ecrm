import { companyKinds, eventBook } from './event-book';
import type { Prisma } from '@nora/database';
import { randomUUID } from 'node:crypto';
import { voidedSalesReceiptEvent } from '../../sales/sales-receipt-void.public';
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
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private runningDaily = false;
  private readonly logger = new Logger(FinancialEventDispatcher.name);
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AccountingService) private readonly accounting: AccountingService,
    @Inject(IamFinanceDirectory) private readonly iam: IamFinanceDirectory,
  ) {}
  onModuleInit() {
    if (this.timer) return;
    const runDue = () => {
      void this.tickDaily().catch(() =>
        this.logger.warn('Daily ledger queue could not be read.'),
      );
    };
    // Resume due work immediately after a restart. Historical events stay
    // with the legacy dispatcher unless explicitly claimed by their owner.
    runDue();
    this.timer = setInterval(() => {
      runDue();
      void this.tick().catch(() =>
        this.logger.warn(
          'Financial event dispatch failed; durable sources retained.',
        ),
      );
    }, 30_000);
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    delete this.timer;
  }
  async tickDaily(bookId?: string) {
    if (this.runningDaily) return;
    this.runningDaily = true;
    try {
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
        WHERE p.enabled AND e.state='READY' AND coalesce(e."nextDueAt",e."dueAt")<=now()
        AND (${bookId ?? null}::uuid IS NULL OR e."bookId"=${bookId ?? null}::uuid)
        GROUP BY e."bookId",b."branchId",p."actorId",p.version,date,e.category ORDER BY date,e."bookId",e.category`;
      for (const row of slots) {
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
          await this.accounting.command(
            row.bookId,
            'daily-run',
            {
              key: 'daily:' + randomUUID(),
              payload: { date: row.date, category: row.category },
            },
            actor,
            true,
          );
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
                  { nextDate: row.date, nextDueAt: { lte: new Date() } },
                  {
                    nextDate: null,
                    targetDate: row.date,
                    dueAt: { lte: new Date() },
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
          }
        }
      }
    } finally {
      this.runningDaily = false;
    }
  }
  async tick(scope?: { branchId?: string; requestId?: string }) {
    if (this.running) return;
    this.running = true;
    try {
      const events = await this.database.client.$queryRaw<
        Prisma.FinanceAccountingEventGetPayload<object>[]
      >`SELECT e.* FROM finance_accounting_events e
        WHERE e."journalId" IS NULL
          AND NOT EXISTS (SELECT 1 FROM accounting_posting_effects d WHERE d."eventId"=e.id)
          AND NOT EXISTS (SELECT 1 FROM accounting_posting_reservations r WHERE r."eventId"=e.id)
          AND NOT (${voidedSalesReceiptEvent})
          AND (${scope?.branchId ?? null}::uuid IS NULL OR e."branchId" = ${scope?.branchId ?? null}::uuid)
          AND (${scope?.requestId ?? null}::uuid IS NULL OR e."requestId" = ${scope?.requestId ?? null}::uuid)
        ORDER BY e."attemptedAt" ASC NULLS FIRST, e.id ASC LIMIT 25`;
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
            if (!bookId)
              throw new Error('سند دریافت اصلی تخصیص در دسترس نیست.');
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
    } finally {
      this.running = false;
    }
  }
}
