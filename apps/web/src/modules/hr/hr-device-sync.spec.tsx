import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { hrRequest } from './hr-api';
import { syncAttendance } from './hr-device-sync';
import { HrUnifiedSection } from './hr-unified-section';
import type { HrStore } from './hr-store';

vi.mock('./hr-api', () => ({ hrRequest: vi.fn(), hrApi: {} }));
vi.mock('@/modules/legal-entities/components/legal-entity-context', () => ({
  useLegalEntityContext: () => ({ context: null }),
}));

it('keeps global attendance sync independent of a prior filtered request', async () => {
  const range = {
    from: '2026-12-01',
    to: '2026-12-02',
    employeeId: 'filtered',
  };
  await syncAttendance(range);
  await syncAttendance();
  const calls = vi.mocked(hrRequest).mock.calls;
  expect(JSON.parse(String(calls[0]?.[1]?.body))).toEqual({
    from: range.from,
    to: range.to,
  });
  expect(calls[0]?.[1]?.timeoutMs).toBe(125_000);
  expect(calls[1]).toEqual([
    '/attendance/device/sync',
    { method: 'POST', timeoutMs: 125_000 },
  ]);
});

it.each([true, false])(
  'renders the refresh beside Excel only with write access (%s)',
  (write) => {
    const store = {
      revision: 0,
      data: {
        capabilities: { write },
        branches: [],
        branchIds: [],
        employees: [],
        records: [],
        companies: [],
      },
      records: [],
      employees: [],
    } as unknown as HrStore;
    const html = renderToStaticMarkup(
      <HrUnifiedSection
        section="time"
        store={store}
        onForm={() => {}}
        onSelect={() => {}}
      />,
    );
    const header = html.match(
      /<header[^>]*>(?:(?!<\/header>)[\s\S])*?کارکرد کارکنان[\s\S]*?<\/header>/,
    )?.[0];
    expect(header).toContain('خروجی اکسل');
    expect(header?.includes('به‌روزرسانی کارکرد')).toBe(write);
  },
);
