import { officeHours } from '@nora/contracts';
import { localClockToUtc } from './hr.validation';
import { minute, salesUnit } from './hr-office-policy';

type Span = [number, number];
export type DayCredit = {
  start: number;
  end: number;
  mission: boolean;
  daily: boolean;
  work?: Span[];
};
type Punch = { kind: string; at: Date };
export type DayInput = {
  date: string;
  unit: string;
  exempt: boolean;
  holiday: boolean;
  punches: Punch[];
  incomplete: boolean;
  credits: DayCredit[];
  now: number;
};

/** Half-open civil-minute spans. Clip before merging so adjacent requests and overlapping
 * work, leave and mission cannot count the same minute twice. */
export function union(spans: Span[], from = 0, to = 1440) {
  const result: Span[] = [];
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    const start = Math.max(from, a),
      end = Math.min(to, b);
    if (!(start < end)) continue;
    const prev = result.at(-1);
    if (prev && prev[1] >= start) prev[1] = Math.max(prev[1], end);
    else result.push([start, end]);
  }
  return result;
}
const duration = (spans: Span[]) =>
  spans.reduce((sum, [a, b]) => sum + b - a, 0);

export function dayCredit(
  row: { tab: string; values: unknown; data: unknown },
  date: string,
): DayCredit[] {
  const v = row.values as string[];
  const d = (row.data ?? {}) as {
    startsAt?: string;
    endsAt?: string;
    daily?: boolean;
    workIntervals?: Array<{ date: string; from: string; to: string }>;
  };
  const mission = ['mission', 'radanMission'].includes(row.tab);
  if (!mission && !['leave', 'radanLeave'].includes(row.tab)) return [];
  if (!v[2] || !v[3] || v[2] > date || v[3] < date) return [];
  const daily = mission
    ? d.daily === true || v[2] !== v[3] || v[4] === 'روزانه'
    : v[4] === 'روزانه';
  const zero = localClockToUtc(date, '00:00').getTime();
  const start = daily
    ? 0
    : d.startsAt
      ? Math.floor((Date.parse(d.startsAt) - zero) / 60000)
      : v[5] && v[4] === 'ساعتی'
        ? minute(v[5])
        : 0;
  const end = daily
    ? 1440
    : d.endsAt
      ? Math.floor((Date.parse(d.endsAt) - zero) / 60000)
      : v[6] && v[4] === 'ساعتی'
        ? minute(v[6])
        : 1440;
  const work: Span[] =
    mission && !daily
      ? (d.workIntervals ?? [])
          .filter((w) => w.date === date)
          .map((w) => [
            Math.max(start, minute(w.from)),
            Math.min(end, minute(w.to)),
          ])
      : [];
  return [{ start, end, mission, daily, work }];
}
export function officeDay(input: DayInput) {
  const { date, credits, holiday, incomplete, exempt } = input;
  const hours = officeHours(date);
  const a = minute(hours.start),
    b = minute(hours.end);
  const zero = localClockToUtc(date, '00:00').getTime();
  const toMin = (at: Date) => Math.floor((at.getTime() - zero) / 60000);
  const running = input.now < zero + b * 60000;
  const sorted = [...input.punches].sort(
    (x, y) => x.at.getTime() - y.at.getTime(),
  );
  const worked: Span[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const current = sorted[i]!,
      last = sorted[i - 1]!;
    if (current.kind === 'خروج' && last.kind === 'ورود')
      worked.push([toMin(last.at), toMin(current.at)]);
  }
  const spans: Span[] = credits.map((c) => [c.start, c.end]);
  const protectedTime = union(spans, a, b);
  const mission = credits.some((c) => c.mission && c.start < b && c.end > a);
  const dailyMission = credits.some((c) => c.mission && c.daily);
  const actualWork = union([
    ...worked,
    ...credits.flatMap((c) => c.work ?? []),
  ]);
  const noOvertime = salesUnit(input.unit) || exempt || dailyMission;
  const overtimeMinutes = noOvertime
    ? 0
    : incomplete
      ? null
      : duration(union(actualWork, holiday ? 0 : minute(hours.overtime)));
  const onDuty = union([...worked, ...spans], a, b);
  const fullCredit = duration(protectedTime) === b - a;
  const unassessed =
    !fullCredit && !holiday && !exempt && (incomplete || running);
  const absence = !unassessed && !holiday && !exempt && !onDuty.length;
  const firstIn = sorted.find((p) => p.kind === 'ورود');
  const first = firstIn ? toMin(firstIn.at) : undefined;
  const last = sorted.at(-1);
  const out = last?.kind === 'خروج' ? toMin(last.at) : undefined;
  // Grace is granted once, at 09:00 only, never on a return from leave or a break.
  const dueFrom = protectedTime[0]?.[0] === a ? protectedTime[0][1] : a;
  const grace =
    first !== undefined && dueFrom === a && first > a
      ? Math.min(first, a + 15)
      : a;
  const missing: Span[] = [];
  let cursor = grace;
  for (const [start, end] of onDuty) {
    if (cursor < start) missing.push([cursor, start]);
    cursor = Math.max(cursor, end);
  }
  if (cursor < b) missing.push([cursor, b]);
  const noFine = holiday || exempt || absence;
  const late =
    first === undefined ? 0 : duration(union(missing, a, Math.min(first, b)));
  const early =
    out === undefined ? 0 : duration(union(missing, Math.max(a, out), b));
  const deficit = noFine ? 0 : duration(missing);
  const status = mission
    ? 'مأموریت'
    : protectedTime.length
      ? credits.some((c) => !c.daily)
        ? 'مرخصی ساعتی'
        : 'مرخصی'
      : holiday && !sorted.length
        ? 'عدم روزکاری'
        : exempt && !sorted.length
          ? 'عدم روزکاری'
          : absence
            ? 'غایب'
            : running && !sorted.length
              ? 'در انتظار تردد'
              : incomplete && !running
                ? 'نیازمند بررسی'
                : !unassessed && deficit > late + early
                  ? 'خروج غیرموجه'
                  : 'حاضر';
  return {
    status,
    workedMinutes: duration(
      union([...actualWork, ...(holiday ? [] : protectedTime)]),
    ),
    lateMinutes: noFine ? 0 : incomplete && !fullCredit ? null : late,
    earlyMinutes: noFine ? 0 : unassessed ? null : early,
    deficitMinutes: noFine ? 0 : unassessed ? null : deficit,
    overtimeMinutes,
    officePolicy: true,
    fullAbsence: absence,
    exempt,
    noOvertime,
    coveredMinutes: holiday ? 0 : duration(protectedTime),
  };
}

/** Device imports retain their own rows. Choose the most recent complete correction as one unit. */
export function effectivePunches<
  T extends { parentId: string | null; createdAt: Date; data: unknown },
>(punches: T[]): T[] {
  const revision = (r: T) =>
    (r.data as { correctionRevision?: number } | null)?.correctionRevision;
  const corrections = punches
    .filter((p) => p.parentId != null)
    .sort((a, b) => {
      const x = revision(a),
        y = revision(b);
      return (
        (x !== undefined && y !== undefined ? y - x : 0) ||
        (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0) ||
        (y ?? 0) - (x ?? 0) ||
        b.parentId!.localeCompare(a.parentId!)
      );
    });
  const latest = corrections[0];
  return latest
    ? corrections.filter((p) => p.parentId === latest.parentId)
    : punches;
}
