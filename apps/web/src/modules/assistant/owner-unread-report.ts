import { z } from 'zod';
import type { OwnerRead } from './owner-record-report';
import type { AnswerPart } from './planned-answer';
import type { RecordRequest } from './owner-record-intent';

const natural = z.number().int().safe().nonnegative();
const receipt = z.object({
  total: natural,
  firstIds: z.array(z.string().uuid()).max(10),
  branches: z.array(z.object({ id: z.string().uuid(), count: natural })),
  unassigned: natural,
});
const number = (n: number) => n.toLocaleString('fa-IR');

export async function unreadReport(
  question: string,
  request: RecordRequest,
  actor: { permissions: readonly string[]; branchIds: readonly string[] },
  read: OwnerRead,
): Promise<AnswerPart> {
  const messages = request.subject === 'unreadMessages';
  const source = messages
    ? '/messaging/unread-report'
    : '/notifications/unread-report';
  const data = receipt.parse(await read(source));
  if (
    new Set(data.firstIds).size !== Math.min(10, data.total) ||
    data.firstIds.length !== Math.min(10, data.total) ||
    data.firstIds.some((id, i) => i > 0 && id <= data.firstIds[i - 1]!) ||
    new Set(data.branches.map((b) => b.id)).size !== data.branches.length ||
    data.branches.some((b) => !actor.branchIds.includes(b.id)) ||
    data.branches.reduce((sum, b) => sum + b.count, data.unassigned) !==
      data.total
  )
    throw new Error('INVALID_UNREAD_REPORT');
  const lines = [
    'تعداد ' + request.title + ' در محدودهٔ مجاز: ' + number(data.total),
  ];
  if (request.shape === 'list') {
    lines.push(...data.firstIds);
    if (data.total > data.firstIds.length)
      lines.push('۱۰ مورد اول به ترتیب شناسه نمایش داده شد.');
  }
  if (request.shape === 'branch') {
    const counts = new Map(data.branches.map((b) => [b.id, b.count]));
    const names = new Map<string, string>();
    if (messages && actor.permissions.includes('iam.users.read')) {
      const result = z
        .object({
          branches: z.array(z.object({ id: z.string(), name: z.string() })),
        })
        .parse(await read('/iam/users/access-options'));
      for (const b of result.branches)
        if (actor.branchIds.includes(b.id)) names.set(b.id, b.name);
    }
    for (const id of [...new Set([...counts.keys(), ...names.keys()])].sort(
      (a, b) =>
        (counts.get(b) ?? 0) - (counts.get(a) ?? 0) ||
        (names.get(a) ?? a).localeCompare(names.get(b) ?? b, 'fa'),
    ))
      lines.push((names.get(id) ?? id) + ' — ' + number(counts.get(id) ?? 0));
    lines.push('بدون شعبه — ' + number(data.unassigned));
    if (!messages)
      lines.push(
        'اعلان به حساب گیرنده تعلق دارد و شعبهٔ مستقلی برای آن ثبت نمی‌شود.',
      );
  }
  if (request.shape === 'company')
    lines.push('شرکتِ مالک در منبع این گزارش ثبت نمی‌شود.');
  return {
    question,
    status:
      request.shape === 'company' && data.total
        ? 'partial'
        : data.total
          ? 'answer'
          : 'empty',
    text: lines.join('\n'),
    source,
    observedAt: new Date().toISOString(),
    links: [
      {
        href: messages ? '/workbench?tab=messages' : '/workbench',
        label: 'مشاهده در میزکار من',
      },
    ],
  };
}
