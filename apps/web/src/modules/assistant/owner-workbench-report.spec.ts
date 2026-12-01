import { describe, expect, it, vi } from 'vitest';
import { openWorkReport, visaUnitReport } from './owner-workbench-report';

const uuid = (n: number) =>
  '11111111-1111-4111-8111-' + String(n).padStart(12, '0');
const branch = uuid(99);
const permissions = [
  'ui.profile',
  'ui.screen.workbench.home',
  ...['notes', 'calendar', 'requests', 'today'].map(
    (tab) => 'ui.screen.workbench.tab.' + tab,
  ),
];
const actor = { permissions, branchIds: [branch] };
function reader(overrides: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = {
    '/workbench/notes': {
      data: [
        {
          id: uuid(1),
          title: 'PRIVATE-NOTE',
          items: [{ done: false }, { done: true }, { done: false }],
        },
        { id: uuid(7), items: [] },
      ],
    },
    '/workbench/calendar': {
      data: [
        { id: uuid(3), branchId: branch, status: 'ACTIVE' },
        { id: uuid(4), branchId: branch, status: 'CANCELLED' },
      ],
      sources: { customerAffairs: [{ id: uuid(6) }] },
    },
    '/workbench/open-assignment-facts': {
      data: [{ id: uuid(2), branchId: branch }],
    },
    '/customer-affairs/workbench/requests': {
      data: [
        {
          id: uuid(6),
          branchId: branch,
          status: 'NEEDS_REVISION',
          description: 'PRIVATE-LEAVE',
        },
        { id: uuid(8), status: 'تأییدشده', source: 'hr' },
        { id: uuid(9), status: 'در انتظار تأیید', source: 'hr' },
        { id: uuid(10), status: 'APPROVED' },
      ],
    },
    ...overrides,
  };
  return vi.fn(async (path: string) => {
    if (!(path in data)) throw new Error('unexpected path');
    return data[path];
  });
}

describe('personal open work', () => {
  it('counts actionable checklist items, calendar entries, open inbox and assigned tasks in all current branches', async () => {
    const report = await openWorkReport('کارهای باز', 'list', actor, reader());
    expect(report.status).toBe('answer');
    expect(report.text).toContain('حساب شما — ۶');
    expect(report.text).toContain(uuid(1) + '، ردیف ۳');
    expect(report.text.indexOf(uuid(2))).toBeLessThan(
      report.text.indexOf(uuid(3)),
    );
    expect(report.text).not.toMatch(/PRIVATE|APPROVED/);
    expect(report.text).not.toContain(uuid(8));
  });
  it('returns unknown company ownership for personal work and never derives it from a branch', async () => {
    const report = await openWorkReport(
      'تفکیک شرکت',
      'company',
      actor,
      reader(),
    );
    expect(report.status).toBe('partial');
    expect(report.text).toContain('مالکیت شرکتی نامشخص — ۶');
  });
  it('withholds personal data when a required panel is denied or incoming rows contain a different branch', async () => {
    const read = reader();
    const noCalendar = {
      ...actor,
      permissions: permissions.filter((p) => !p.endsWith('.calendar')),
    };
    expect((await openWorkReport('کار', 'list', noCalendar, read)).status).toBe(
      'denied',
    );
    expect(read).not.toHaveBeenCalled();
    const result = await openWorkReport(
      'کار',
      'list',
      actor,
      reader({
        '/workbench/open-assignment-facts': {
          data: [{ id: uuid(45), branchId: uuid(77) }],
        },
      }),
    );
    expect(result.status).toBe('denied');
    expect(result.text).not.toContain(uuid(45));
  });
  it('marks unknown states and saturation explicitly; a missing source never becomes zero', async () => {
    const data = Array.from({ length: 100 }, (_, i) => ({
      id: uuid(i + 200),
      status: i === 0 ? 'نامشخص' : 'CLOSED',
    }));
    const result = await openWorkReport(
      'کار',
      'count',
      actor,
      reader({ '/customer-affairs/workbench/requests': { data } }),
    );
    expect(result.status).toBe('partial');
    expect(result.text).toContain('حداقل');
    expect(result.text).toContain('محدودیت نمایش');
    await expect(
      openWorkReport(
        'کار',
        'count',
        actor,
        reader({ '/workbench/calendar': {} }),
      ),
    ).rejects.toThrow();
  });
});
it('explains the scope of visa reference information without inventing operational metrics or granting a link', () => {
  const result = visaUnitReport('ارجاع‌های ویزا', ['ui.profile']);
  expect(result.status).toBe('unavailable');
  expect(result.text).toContain('اطلاعات پایه ← تور و خدمات سفر ← ویزا');
  expect(result.links).toEqual([]);
  expect(result.text).not.toMatch(/[0-9۰-۹]/);
});
