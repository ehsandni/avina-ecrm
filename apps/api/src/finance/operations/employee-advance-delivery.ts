import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { EmployeeAdvancePaymentResultV1 } from '@nora/contracts';
import { DatabaseService } from '../../database/database.service';
import { projectEmployeeAdvanceResult } from './employee-advance.public';

type Consumer = 'workbench' | 'hr';
type Receive = (event: EmployeeAdvancePaymentResultV1) => Promise<void>;
const cursors = {
  workbench: 'workbenchDeliveredVersion',
  hr: 'hrDeliveredVersion',
} as const;

/** The immutable operational revisions are the transactional outbox.
 * A consumer must persist eventId + its effect in one transaction before resolving.
 * No recipient registration means no timer and no changes to legacy operations.
 */
@Injectable()
export class EmployeeAdvanceDelivery implements OnModuleDestroy {
  private readonly recipients = new Map<Consumer, Receive>();
  private readonly busy = new Set<Consumer>();
  private readonly log = new Logger(EmployeeAdvanceDelivery.name);
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  register(name: Consumer, receive: Receive) {
    if (!(name === 'hr' || name === 'workbench') || this.recipients.has(name))
      throw new Error('Invalid or duplicate employee advance consumer');
    this.recipients.set(name, receive);
    if (!this.timer) {
      this.timer = setInterval(() => {
        for (const consumer of this.recipients.keys())
          void this.deliver(consumer);
      }, 15000);
      this.timer.unref();
    }
    void this.deliver(name);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    this.recipients.clear();
  }

  async deliver(name: Consumer) {
    const receive = this.recipients.get(name);
    if (!receive || this.busy.has(name)) return;
    this.busy.add(name);
    const db = this.database.client;
    const cursor = cursors[name];
    try {
      // Rotate the starting point to avoid starving later requests on a bad recipient.
      const last =
        this.last.get(name) ?? '00000000-0000-0000-0000-000000000000';
      const rows = await db.$queryRaw<{ id: string; delivered: number }[]>`
        SELECT a."requestId" AS id, x.delivered
        FROM finance_employee_advances a JOIN finance_operational_requests r ON r.id=a."requestId"
        CROSS JOIN LATERAL (SELECT CASE WHEN ${name} = 'hr' THEN a."hrDeliveredVersion"
          ELSE a."workbenchDeliveredVersion" END AS delivered) x
        WHERE r.version > x.delivered
        ORDER BY (a."requestId" <= ${last}::uuid), a."requestId" LIMIT 40`;
      for (const { id, delivered } of rows) {
        this.last.set(name, id);
        try {
          const row = await db.financeOperationalRequest.findUniqueOrThrow({
            where: { id },
            include: {
              employeeAdvance: true,
              revisions: {
                where: { version: { gt: delivered } },
                orderBy: { version: 'asc' },
                take: 25,
                include: { reversesPayment: true },
              },
            },
          });
          let version = delivered;
          for (const revision of row.revisions) {
            if (revision.version !== version + 1 || !this.recipients.has(name))
              break;
            const event = projectEmployeeAdvanceResult(
              row,
              revision,
              revision.reversesPayment ?? undefined,
            );
            // A stalled callback must not block other requests for this consumer forever.
            // Late completion is possible, so recipients deduplicate by eventId.
            let deadline: ReturnType<typeof setTimeout> | undefined;
            try {
              await Promise.race([
                receive(event),
                new Promise<never>((_, reject) => {
                  deadline = setTimeout(
                    () => reject(new Error('Delivery timed out')),
                    15000,
                  );
                }),
              ]);
            } finally {
              clearTimeout(deadline);
            }
            const acknowledged = await db.$transaction(async (tx) => {
              const changed = await tx.financeEmployeeAdvance.updateMany({
                where: { requestId: id, [cursor]: version },
                data: { [cursor]: revision.version },
              });
              if (!changed.count) return false;
              await tx.auditEvent.create({
                data: {
                  action: 'finance.employee-advance.delivered',
                  entityType: 'FinanceOperationalRequest',
                  entityId: id,
                  outcome: 'SUCCESS',
                  metadata: {
                    consumer: name,
                    eventId: revision.id,
                    version: revision.version,
                  },
                },
              });
              return true;
            });
            if (!acknowledged) break;
            version = revision.version;
          }
        } catch {
          this.log.warn('Employee advance delivery deferred for ' + name + '.');
        }
      }
    } catch {
      this.log.warn('Employee advance queue unavailable. Delivery will retry.');
    } finally {
      this.busy.delete(name);
    }
  }

  private readonly last = new Map<Consumer, string>();
}
