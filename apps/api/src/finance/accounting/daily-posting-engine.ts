import {
  ForbiddenException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import type { AccountingLineV1, AuthenticatedActor } from '@nora/contracts';
import { Prisma } from '@nora/database';
import { createHash } from 'node:crypto';
import {
  proposedLines,
  postingKinds,
  publishRule,
  type Book,
  type Effect,
} from './daily-posting-rules';
import * as v from './accounting.validation';
import { capturePostingEffect } from './daily-posting-source';
import { assertFinancialProofVersion } from '../../documents/financial-proof.public';

type Tx = Prisma.TransactionClient;
export type Journal = Prisma.AccountingJournalGetPayload<{
  include: { lines: true };
}>;
export type EngineContext = {
  save: (
    payload: Record<string, unknown>,
    version?: number,
  ) => Promise<Journal>;
  transition: (action: string, id: string, version: number) => Promise<Journal>;
  validate: (journal: Journal) => Promise<unknown>;
  checkpoint: () => number;
  rewind: (checkpoint: number) => void;
  authorizeProof: (documentId: string) => Promise<void>;
};
const message = (error: unknown) =>
  error instanceof HttpException
    ? error.message.slice(0, 1500)
    : 'ثبت سند به علت خطای پایگاه داده متوقف شد. عملیات قابل بررسی مجدد است.';
const bump = { increment: 1 };
const titles: Record<string, string> = {
  TRADE: 'ثبت سند خرید و فروش',
  FUNDS: 'ثبت سند پرداخت و دریافت',
};

async function configure(
  tx: Tx,
  book: Book,
  actor: AuthenticatedActor,
  p: Record<string, unknown>,
  version?: number,
) {
  const current = await tx.accountingPostingPolicy.findUnique({
    where: { bookId: book.id },
  });
  if ((current?.version ?? 0) !== (version ?? 0))
    v.rule('نسخه تنظیمات تغییر کرده است.');
  if (
    typeof p.enabled !== 'boolean' ||
    typeof p.automatic !== 'boolean' ||
    !Array.isArray(p.kinds) ||
    !p.kinds.every(
      (k): k is string => typeof k === 'string' && postingKinds.includes(k),
    ) ||
    (p.enabled && !p.kinds.length)
  )
    v.invalid('روش ثبت و انواع عملیات را مشخص کنید.');
  const timeZone = v.text(p.timeZone, 80, true),
    cutoff = v.text(p.cutoff ?? '23:30', 5, true);
  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(cutoff) ||
    !(
      await tx.$queryRaw<
        { ok: boolean }[]
      >`SELECT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=${timeZone}) AS ok`
    )[0]?.ok
  )
    v.invalid('منطقه زمانی و ساعت معتبر انتخاب کنید.');
  const data = {
    enabled: p.enabled,
    automatic: p.automatic,
    kinds: [...new Set(p.kinds)],
    timeZone,
    cutoff,
    actorId: actor.userId,
    version: (current?.version ?? 0) + 1,
  };
  await tx.accountingPostingPolicy.upsert({
    where: { bookId: book.id },
    create: { bookId: book.id, ...data },
    update: data,
  });
  return {
    before: current
      ? { ...current, updatedAt: current.updatedAt.toISOString() }
      : null,
    after: data,
  };
}
export async function dailyCommand(
  tx: Tx,
  book: Book,
  action: string,
  p: Record<string, unknown>,
  expected: number | undefined,
  actor: AuthenticatedActor,
  periodId: string | undefined,
  ctx: EngineContext,
  scheduledThrough?: Date,
) {
  if (!book.legalEntityId || !book.active)
    v.rule('دفتر فعال و شرکت مالی مشخص لازم است.');
  const requireGrant = (grant: AuthenticatedActor['permissions'][number]) => {
    if (!actor.permissions.includes(grant)) throw new ForbiddenException();
  };
  if (action === 'daily-policy' || action === 'daily-rule') {
    requireGrant('finance.account.manage');
    requireGrant('finance.journal.approve');
    if (action === 'daily-policy' && p.enabled === true) {
      if (!book.allowsPosting) v.rule('ثبت سند در این دفتر مجاز نیست.');
      requireGrant('finance.read');
      requireGrant('finance.journal.create');
      if (p.automatic === true) requireGrant('finance.journal.post');
    }
    return action === 'daily-policy'
      ? configure(tx, book, actor, p, expected)
      : publishRule(tx, book, p, actor.userId, expected);
  }
  requireGrant('finance.journal.create');
  if (action === 'daily-correct') {
    requireGrant('finance.journal.reverse');
    requireGrant('finance.journal.approve');
    const original = await tx.accountingPostingEffect.findFirst({
      where: {
        id: v.uuid(p.id)!,
        bookId: book.id,
        state: 'POSTED',
        originalId: null,
      },
    });
    if (!original) throw new NotFoundException();
    await tx.$queryRaw`SELECT id FROM accounting_posting_effects WHERE id=${original.id}::uuid FOR UPDATE`;
    const amount = new Prisma.Decimal(v.decimalAtScale(p.amount, 4)),
      reason = v.text(p.reason, 600, true);
    const direction = v.text(p.direction, 10, true),
      documentId = v.uuid(p.documentId)!,
      proof = v.uuid(p.documentVersionId)!;
    const targetPeriodId = periodId ?? v.uuid(p.periodId)!;
    const occurredAt = new Date(v.text(p.occurredAt, 40, true));
    if (
      !Number.isFinite(occurredAt.getTime()) ||
      occurredAt > new Date() ||
      amount.lte(0) ||
      !['INCREASE', 'DECREASE'].includes(direction)
    )
      v.invalid('مبلغ، تاریخ واقعی و جهت اصلاح را بررسی کنید.');
    await ctx.authorizeProof(documentId);
    const doc = await assertFinancialProofVersion(tx, {
      documentId,
      versionId: proof,
      branchId: book.branchId,
    });
    if (
      doc.sourceModule !== 'FINANCE' ||
      doc.sourceEntityType !== 'daily-posting-correction' ||
      doc.sourceEntityId !== original.id
    )
      v.rule('مدرک اصلاحیه باید به همین عملیات مالی پیوست شده باشد.');
    const identity = 'CORRECTION:' + original.id + ':' + proof;
    const existing = await tx.accountingPostingEffect.findUnique({
      where: { identity },
    });
    if (existing) {
      const facts = v.object(existing.facts);
      if (
        !existing.amount.eq(amount) ||
        facts.subtype !== direction ||
        facts.reason !== reason ||
        existing.occurredAt.getTime() !== occurredAt.getTime()
      )
        v.rule('همین مدرک قبلاً برای اصلاح دیگری استفاده شده است.');
      return { id: existing.id, originalId: original.id };
    }
    if (original.version !== expected)
      v.rule('نسخه عملیات اصلی تغییر کرده است.');
    const availablePeriod = await tx.accountingPeriod.findFirst({
      where: {
        id: targetPeriodId,
        bookId: book.id,
        status: 'OPEN',
        fiscalYear: { active: true },
      },
    });
    if (!availablePeriod) v.rule('دوره باز دفتر برای اصلاح لازم است.');
    const previous = await tx.accountingPostingEffect.findMany({
      where: { originalId: original.id },
    });
    const available = previous.reduce(
      (total, row) =>
        v.object(row.facts).subtype === 'DECREASE'
          ? total.minus(row.amount)
          : row.state === 'POSTED'
            ? total.plus(row.amount)
            : total,
      original.amount,
    );
    if (direction === 'DECREASE' && amount.gt(available))
      v.rule('کاهش از مانده قابل اصلاح بیشتر است.');
    const kind = original.category + '_CORRECTION';
    const id = await capturePostingEffect(tx, {
      identity,
      bookId: book.id,
      branchId: book.branchId,
      periodId: availablePeriod.id,
      originalId: original.id,
      contractId: original.contractId,
      sourceVersion: proof,
      category: original.category as 'TRADE' | 'FUNDS',
      kind,
      occurredAt,
      amount,
      currency: original.currency,
      correctionProofId: proof,
      facts: {
        reference: original.identity,
        subtype: direction,
        reason,
        documentId,
        approvedBy: actor.userId,
        originalRuleId: original.ruleId,
      },
    });
    if (!id) v.rule('پذیرش اصلاحیه روزانه در دفتر فعال نیست.');
    return {
      id,
      originalId: original.id,
      amount: amount.toString(),
      direction,
      reason,
    };
  }
  if (action === 'daily-retry' || action === 'daily-override') {
    const e = await tx.accountingPostingEffect.findFirst({
      where: {
        id: v.uuid(p.id)!,
        bookId: book.id,
        ...(periodId ? { periodId } : {}),
      },
    });
    if (!e) throw new NotFoundException();
    if (
      e.version !== expected ||
      !['ERROR', 'BLOCKED', 'PREPARED', 'READY'].includes(e.state)
    )
      v.rule('وضعیت یا نسخه عملیات تغییر کرده است.');
    const reason = v.text(p.reason, 600, true);
    const before = e.override;
    let override: Prisma.InputJsonValue | typeof Prisma.DbNull = Prisma.DbNull;
    if (action === 'daily-override') {
      requireGrant('finance.journal.approve');
      const index = Number(p.index);
      if (!Number.isInteger(index) || index < 0 || index >= 60)
        v.invalid('ردیف قاعده معتبر نیست.');
      const details: Record<string, string> = {};
      for (const [key, value] of Object.entries(v.object(p.details ?? {}))) {
        if (!/^detail([4-9]|1[012])Id$/.test(key))
          v.invalid('سطح تفصیلی معتبر نیست.');
        if (value) details[key] = v.uuid(value)!;
      }
      const updated = {
        ...(e.override ? v.object(e.override) : {}),
        [index]: {
          accountId: v.uuid(p.accountId)!,
          details,
          description: v.text(p.description, 350),
        },
      };
      override = JSON.parse(JSON.stringify(updated)) as Prisma.InputJsonValue;
      const proposal = await proposedLines(tx, book, {
        ...e,
        override: override as Prisma.JsonValue,
      });
      if (
        !proposal.lines.some(
          (line) => line.attributes?.dailyRulePosition === String(index),
        )
      )
        v.rule('آرتیکل انتخاب‌شده در پیشنهاد وجود ندارد.');
      if (!e.ruleId)
        await tx.accountingPostingEffect.update({
          where: { id: e.id },
          data: { ruleId: proposal.ruleId },
        });
    } else if (e.override && p.acceptRuleChange === true) {
      requireGrant('finance.journal.approve');
      if (p.releaseOverride !== true)
        v.rule(
          'برای اعمال قاعده جدید، کنارگذاشتن اصلاح دستی قبلی را تأیید کنید.',
        );
    }
    await tx.accountingPostingEffect.update({
      where: { id: e.id },
      data: {
        state: 'READY',
        error: null,
        version: bump,
        ...(action === 'daily-override'
          ? { override }
          : p.acceptRuleChange === true
            ? { ruleId: null, override: Prisma.DbNull }
            : {}),
      },
    });
    return {
      id: e.id,
      version: e.version + 1,
      reason,
      before,
      after:
        action === 'daily-override'
          ? override
          : p.acceptRuleChange === true
            ? null
            : before,
    };
  }
  if (!['daily-run', 'daily-finalize'].includes(action))
    v.invalid('فرمان ثبت روزانه معتبر نیست.');
  const date = v.date(p.date)!,
    category = v.text(p.category, 12, true);
  if (!Object.hasOwn(titles, category)) v.invalid('دسته سند معتبر نیست.');
  const final = action === 'daily-finalize';
  const startedAt = new Date();
  // Freeze the same DB-clock boundary used by the scheduler's slot lookup.
  // A later policy snapshot can have the same date but a different due time.
  const dueThrough = scheduledThrough ?? startedAt;
  const where = {
    bookId: book.id,
    category,
    ...(periodId ? { periodId } : {}),
    state: { in: ['READY', 'PREPARED'] },
    OR: [
      { nextDate: date, nextDueAt: { lte: dueThrough } },
      { nextDate: null, targetDate: date, dueAt: { lte: dueThrough } },
    ],
  };
  const effects = await tx.accountingPostingEffect.findMany({
    where,
    orderBy: [{ approvedAt: 'asc' }, { id: 'asc' }],
  });
  const unique = {
    bookId_documentDate_category: {
      bookId: book.id,
      documentDate: date,
      category,
    },
  };
  let slot = await tx.accountingPostingSlot.findUnique({
    where: unique,
    include: { journal: true },
  });
  if (!effects.length) {
    if (
      slot?.journal?.status !== 'POSTED' ||
      (periodId && slot.journal.periodId !== periodId)
    )
      return {
        state: 'EMPTY',
        selected: 0,
        posted: 0,
        failed: 0,
        alreadyPosted: 0,
        journalId: null,
      };
    const result = {
      state: 'POSTED',
      selected: 0,
      posted: 0,
      failed: 0,
      alreadyPosted: await tx.accountingPostingEffect.count({
        where: { slotId: slot.id, state: 'POSTED' },
      }),
      number: slot.journal.number,
      journalId: slot.journal.id,
      journalVersion: slot.journal.version,
      actorId: actor.userId,
      policyVersion: String(v.object(slot.settings).version),
      retry: true,
    };
    const replay = await tx.accountingPostingRun.create({
      data: { slotId: slot.id, startedAt, finishedAt: new Date(), result },
    });
    return { runId: replay.id, ...result };
  }
  if (
    final ||
    (!slot
      ? effects.every((e) => v.object(e.settings).automatic === true)
      : slot.automatic)
  ) {
    requireGrant('finance.journal.approve');
    requireGrant('finance.journal.post');
  }
  if (final && (!slot?.journal || slot.journal.version !== expected))
    v.rule('نسخه پیشنهاد تغییر کرده است. سند را بازبینی کنید.');
  const settings = v.object(effects[0]!.settings);
  if (!slot)
    slot = await tx.accountingPostingSlot.create({
      data: {
        bookId: book.id,
        documentDate: date,
        category,
        automatic: effects.every(
          (e) => v.object(e.settings).automatic === true,
        ),
        settings: effects[0]!.settings as Prisma.InputJsonValue,
      },
      include: { journal: true },
    });
  if (slot.journal?.status === 'POSTED') {
    // Advance only within the original fiscal period, preserving the original target and approval instant.
    let blocked = 0;
    for (const e of effects) {
      const s = v.object(e.settings);
      const [next] = await tx.$queryRaw<
        { day: string; dueMs: bigint }[]
      >`SELECT to_char(${date}::date+1,'YYYY-MM-DD') AS day,
        (extract(epoch from (((${date}::date+1)+${String(s.cutoff)}::time) AT TIME ZONE ${String(s.timeZone)}))*1000)::bigint AS "dueMs"`;
      const period = await tx.accountingPeriod.findUniqueOrThrow({
        where: { id: e.periodId },
      });
      const ok = period.status === 'OPEN' && next!.day <= period.endDate;
      if (!ok) blocked++;
      await tx.accountingPostingEffect.update({
        where: { id: e.id },
        data: {
          slotId: null,
          state: ok ? 'READY' : 'BLOCKED',
          attempts: bump,
          version: bump,
          lastAttemptAt: new Date(),
          error: ok
            ? 'سند نوبت اولیه قطعی شده است.'
            : 'نوبت بعد خارج از دوره باز است.',
          ...(ok
            ? { nextDate: next!.day, nextDueAt: new Date(Number(next!.dueMs)) }
            : {}),
        },
      });
    }
    const result = {
      state: blocked === effects.length ? 'BLOCKED' : 'DEFERRED',
      selected: effects.length,
      posted: 0,
      failed: blocked,
      deferred: effects.length - blocked,
      policyVersion: String(v.object(slot.settings).version),
      retry: effects.some((e) => e.attempts > 0),
      alreadyPosted: await tx.accountingPostingEffect.count({
        where: { slotId: slot.id, state: 'POSTED' },
      }),
      journalId: slot.journal.id,
      number: slot.journal.number,
      actorId: actor.userId,
    };
    const run = await tx.accountingPostingRun.create({
      data: { slotId: slot.id, startedAt, finishedAt: new Date(), result },
    });
    return { runId: run.id, ...result };
  }
  if (
    slot.automatic &&
    effects.some((e) => v.object(e.settings).automatic !== true)
  ) {
    slot = await tx.accountingPostingSlot.update({
      where: { id: slot.id },
      data: { automatic: false },
      include: { journal: true },
    });
  }
  const run = await tx.accountingPostingRun.create({
    data: {
      slotId: slot.id,
      result: { state: 'RUNNING', actorId: actor.userId },
    },
  });
  const checkpoint = ctx.checkpoint();
  await tx.$executeRaw`SAVEPOINT daily_document`;
  let result: Record<string, Prisma.InputJsonValue | null>;
  let documentStage = 'بررسی دفتر و دوره مالی';
  try {
    await tx.$queryRaw`SELECT set_config('nora.daily_posting','on',true)`;
    const period = await tx.accountingPeriod.findFirst({
      where: {
        bookId: book.id,
        id: effects[0]!.periodId,
        status: 'OPEN',
        fiscalYear: { active: true },
        startDate: { lte: date },
        endDate: { gte: date },
      },
    });
    if (
      !book.active ||
      !book.allowsPosting ||
      !period ||
      effects.some(
        (e) =>
          e.periodId !== period.id ||
          v.object(e.settings).companyId !== book.legalEntityId,
      )
    )
      v.rule('دفتر، شرکت یا دوره باز معتبر نیست.');
    const groups: {
      effect: Effect;
      lines: AccountingLineV1[];
      typeId: string;
      ruleId: string;
    }[] = [];
    let failed = 0,
      skipped = 0;
    const header = {
      periodId: period.id,
      documentDate: date,
      description: titles[category],
    };
    for (const effect of effects) {
      const cursor = ctx.checkpoint();
      let groupStage = 'بررسی منبع و تولید آرتیکل';
      documentStage = groupStage;
      await tx.$executeRaw`SAVEPOINT daily_group`;
      try {
        const proposal = await proposedLines(tx, book, effect);
        if (proposal.typeId) {
          groupStage = 'اعتبارسنجی آرتیکل در دفتر کل';
          documentStage = groupStage;
          // Reuse every validation of the real ledger, including nature controls and all enabled detail levels.
          const probe = await ctx.save({
            ...header,
            typeId: proposal.typeId,
            sourceKey: 'DAILY:CHECK:' + effect.id,
            lines: proposal.lines,
          });
          await ctx.validate(probe);
          groups.push({
            effect,
            lines: proposal.lines,
            typeId: proposal.typeId,
            ruleId: proposal.ruleId,
          });
        }
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT daily_group`;
        ctx.rewind(cursor);
        await tx.accountingPostingEffect.update({
          where: { id: effect.id },
          data: {
            slotId: slot.id,
            ruleId: proposal.ruleId,
            version: bump,
            attempts: bump,
            lastAttemptAt: new Date(),
            error: null,
            state: proposal.typeId ? 'PREPARED' : 'NO_ENTRY',
          },
        });
        if (!proposal.typeId) skipped++;
      } catch (error) {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT daily_group`;
        ctx.rewind(cursor);
        if (!(error instanceof HttpException)) throw error;
        failed++;
        await tx.accountingPostingEffect.update({
          where: { id: effect.id },
          data: {
            state: 'ERROR',
            slotId: slot.id,
            error: groupStage + ' — ' + message(error),
            version: bump,
            attempts: bump,
            lastAttemptAt: new Date(),
          },
        });
      }
      await tx.$executeRaw`RELEASE SAVEPOINT daily_group`;
    }
    documentStage = 'کنترل تراز و نسخه پیشنهاد';
    const shouldPost = final || slot.automatic;
    if (new Set(groups.map((g) => g.typeId)).size > 1)
      v.rule('نوع سند قواعد یک دسته و دفتر باید یکسان باشد.');
    const lines = groups.flatMap((g) => g.lines);
    const checksum = createHash('sha256')
      .update(JSON.stringify(lines))
      .digest('hex');
    let journal = slot.journal;
    if (
      final &&
      (failed ||
        !journal ||
        v.attributes(journal.attributes).dailyChecksum !== checksum)
    )
      v.rule(
        'مبنای پیشنهاد تغییر کرده است. آماده‌سازی و بازبینی دوباره لازم است.',
      );
    if (groups.length) {
      if (!v.totals(lines).balanced) v.rule('سند تجمیعی تراز نیست.');
      if (
        !journal ||
        v.attributes(journal.attributes).dailyChecksum !== checksum
      ) {
        documentStage = 'ذخیره سند تجمیعی';
        journal = await ctx.save(
          {
            ...header,
            typeId: groups[0]!.typeId,
            sourceKey: 'DAILY:' + slot.id,
            lines,
            attributes: { dailyChecksum: checksum, dailySlotId: slot.id },
            ...(journal ? { id: journal.id } : {}),
          },
          journal?.version,
        );
        await tx.accountingPostingSlot.update({
          where: { id: slot.id },
          data: { journalId: journal.id },
        });
      }
      if (shouldPost) {
        documentStage = 'اتصال ردیف‌ها به عملیات';
        const stored = await tx.accountingJournalLine.findMany({
          where: { journalId: journal.id },
          orderBy: { position: 'asc' },
        });
        let i = 0;
        const links = groups.flatMap((g) =>
          g.lines.map((_, position) => ({
            effectId: g.effect.id,
            lineId: stored[i++]!.id,
            position: position + 1,
          })),
        );
        await tx.accountingPostingLine.createMany({ data: links });
        for (const [command, stage] of [
          ['submit', 'ارسال سند'],
          ['approve', 'تأیید سند'],
          ['post', 'ثبت قطعی سند'],
        ] as const) {
          documentStage = stage;
          journal = await ctx.transition(command, journal.id, journal.version);
        }
        await tx.accountingPostingEffect.updateMany({
          where: { id: { in: groups.map((g) => g.effect.id) } },
          data: { state: 'POSTED', version: bump },
        });
      }
    }
    result = {
      state: groups.length
        ? shouldPost
          ? 'POSTED'
          : 'PREPARED'
        : failed
          ? 'ERROR'
          : 'NO_ENTRY',
      selected: effects.length,
      failed,
      skipped,
      posted: shouldPost ? groups.length : 0,
      prepared: shouldPost ? 0 : groups.length,
      journalId: groups.length ? (journal?.id ?? null) : null,
      number: groups.length ? (journal?.number ?? null) : null,
      journalVersion: groups.length ? (journal?.version ?? null) : null,
      actorId: actor.userId,
      policyVersion: String(settings.version),
    };
  } catch (error) {
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT daily_document`;
    ctx.rewind(checkpoint);
    const reason = documentStage + ' — ' + message(error);
    await tx.accountingPostingEffect.updateMany({
      where: { id: { in: effects.map((e) => e.id) } },
      data: {
        state: 'BLOCKED',
        slotId: slot.id,
        version: bump,
        attempts: bump,
        lastAttemptAt: new Date(),
        error: reason,
      },
    });
    result = {
      state: 'BLOCKED',
      reason,
      selected: effects.length,
      failed: effects.length,
      posted: 0,
      actorId: actor.userId,
      policyVersion: String(settings.version),
    };
  }
  await tx.$executeRaw`RELEASE SAVEPOINT daily_document`;
  result.alreadyPosted = 0;
  result.retry = effects.some((e) => e.attempts > 0);
  await tx.accountingPostingRun.update({
    where: { id: run.id },
    data: { finishedAt: new Date(), result },
  });
  return { runId: run.id, ...result };
}
