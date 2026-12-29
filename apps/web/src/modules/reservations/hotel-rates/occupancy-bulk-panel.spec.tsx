import type * as ReactModule from 'react';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { subscribeToToasts, type ToastMessage } from '@/components/ui/toast';
import { canonicalTestTree } from '@/i18n/test-tree';
import { OccupancyBulkPanel } from './occupancy-bulk-panel';
import { registerOccupancyBatch } from './occupancy-bulk-register';
import type * as OccupancyImport from './occupancy-import';
import { readOccupancyXlsx } from './occupancy-import';
import { packageHotelHeaders } from './package-hotel-excel';

const hooks = vi.hoisted(() => ({ values: [] as unknown[], next: 0 }));
vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useState(initial: unknown) {
    const index = hooks.next++;
    if (!(index in hooks.values)) hooks.values[index] = initial;
    return [
      hooks.values[index],
      (value: unknown) => {
        hooks.values[index] = value;
      },
    ];
  },
}));
vi.mock('./occupancy-import', async (original) => ({
  ...(await original<typeof OccupancyImport>()),
  readOccupancyXlsx: vi.fn(),
}));
vi.mock('./occupancy-bulk-register', () => ({
  registerOccupancyBatch: vi.fn(),
}));

function nodes(tree: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object' || !('props' in tree)) return [];
  const node = tree as ReactElement<Record<string, unknown>>;
  return [node, ...nodes(node.props.children as ReactNode)];
}
function render() {
  hooks.next = 0;
  return nodes(
    canonicalTestTree(
      OccupancyBulkPanel({
        branchId: 'branch',
        countryId: 'country',
        cityId: 'city',
        actorId: 'actor',
        permissions: [],
        disabled: false,
        onBusy: vi.fn(),
        onSaved: vi.fn(),
      }),
    ),
  );
}
function button(label: string) {
  return render().find(
    (node) => node.type === 'button' && node.props.children === label,
  )!.props;
}
const submit = 'ثبت همه هتل‌ها و نرخ‌ها';
const messages: ToastMessage[] = [];
let unsubscribe: () => void;
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  vi.useFakeTimers({ toFake: ['Date'] });
  // 00:01 Tehran. The previous calendar day has ended, even for an ongoing stay.
  vi.setSystemTime(new Date('2026-12-25T20:31:00Z'));
  hooks.values = [];
  messages.length = 0;
  unsubscribe = subscribeToToasts((message) => messages.push(message));
  vi.mocked(registerOccupancyBatch).mockResolvedValue({
    packs: 1,
    prices: 1,
    hotels: 1,
    created: 1,
    updated: 0,
    unchanged: 0,
    archived: 0,
  });
});
afterEach(() => {
  unsubscribe();
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
async function preview(sheet: string[][]) {
  vi.mocked(readOccupancyXlsx).mockResolvedValueOnce(sheet);
  const input = render().find((node) => node.props.type === 'file')!;
  (input.props.onChange as (event: unknown) => void)({
    target: {
      files: [new File([new Uint8Array([80, 75, 1, 2])], 'rates.xlsx')],
    },
  });
  (button('دیدن پیش‌نمایش اکسل').onClick as () => void)();
  await Promise.resolve();
}
function matrix(dates: string[], prices: string[]) {
  return [
    [...packageHotelHeaders, ...dates],
    ['Example', 'Lara', '5*/UALL', 'Standard', '1.5', 'USD', ...prices],
  ];
}
async function confirm() {
  expect(messages).toEqual([]);
  const save = button(submit);
  expect(save.disabled).toBe(false);
  (save.onClick as () => void)();
  await Promise.resolve();
  expect(registerOccupancyBatch).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(messages).toHaveLength(1));
  return vi.mocked(registerOccupancyBatch).mock.calls[0]![0];
}
it.each(['15', 'CLOSE'])(
  'blocks a past-only spreadsheet (%s) with one date warning',
  async (price) => {
    await preview(matrix(['25 dec 3 night'], [price]));
    expect(button(submit).disabled).toBe(true);
    expect(registerOccupancyBatch).not.toHaveBeenCalled();
    expect(messages).toEqual([
      expect.objectContaining({
        tone: 'warning',
        description: expect.stringContaining('گذشته'),
      }),
    ]);
  },
);
it.each(['18', 'CLOSE'])(
  'reports when an old rate or closure (%s) is omitted from a mixed import',
  async (price) => {
    await preview(matrix(['25 dec 3 night', '26 dec 3 night'], [price, '20']));
    const sent = await confirm();
    expect(sent.rows.length).toBeGreaterThan(0);
    expect(sent.rows.every((row) => row.startsOn === '2026-12-26')).toBe(true);
    expect(sent.closedPeriods).toEqual([]);
    expect(messages[0]).toMatchObject({
      tone: 'warning',
      description: expect.stringContaining('گذشته'),
    });
    expect(button('پردازش فایل تمام شد').disabled).toBe(true);
  },
);
it('keeps check-in today and later closures eligible without an exclusion warning', async () => {
  await preview(matrix(['26 dec 3 night', '27 dec 3 night'], ['20', 'CLOSE']));
  const sent = await confirm();
  expect(sent.closedPeriods).toEqual([
    { checkIn: '2026-12-27', checkOut: '2026-12-30' },
  ]);
  expect(messages[0]?.tone).toBe('success');
});
it('also reports a skipped past row in the Nora export layout', async () => {
  const values = [
    'Example',
    '',
    'BB',
    'Standard',
    '2',
    '2',
    '0',
    '',
    '2 AD',
    '',
  ];
  await preview([
    ['هتل', '', '', 'اتاق', '', '', '', '', 'ترکیب اقامت'],
    [...values, '2026-12-25', '2026-12-27', 'USD', '19'],
    [...values, '2026-12-28', '2026-12-30', 'USD', '21'],
  ]);
  const sent = await confirm();
  expect(sent.rows.map((row) => row.startsOn)).toEqual(['2026-12-28']);
  expect(messages[0]).toMatchObject({
    tone: 'warning',
    description: expect.stringContaining('گذشته'),
  });
});
it('explains why a partially valid matrix cannot be submitted', async () => {
  await preview(matrix(['26 dec 3 night', '27 dec 3 night'], ['20', 'bad']));
  expect(button(submit).disabled).toBe(true);
  expect(registerOccupancyBatch).not.toHaveBeenCalled();
  expect(render().some((node) => node.props.role === 'status')).toBe(false);
  expect(messages).toEqual([
    expect.objectContaining({
      title: 'بررسی فایل نرخ هتل',
      description: 'فایل آماده ثبت نیست. جزئیات خطا را بررسی کنید.',
      tone: 'warning',
    }),
  ]);
});

it('archives the original workbook after rates succeed using the same read-scoped source endpoint', async () => {
  await preview(matrix(['26 dec 3 night'], ['18']));
  await confirm();
  const [url, options] = vi.mocked(fetch).mock.calls[0]!;
  expect(String(url)).toContain(
    '/reservations/hotel-rates/import-source-files',
  );
  expect(options?.method).toBe('POST');
  const body = options!.body as FormData;
  expect((body.get('file') as File).name).toBe('rates.xlsx');
  expect(
    new Uint8Array(await (body.get('file') as File).arrayBuffer()),
  ).toEqual(new Uint8Array([80, 75, 1, 2]));
});
