import type { MarketingAssetViewV1, DocumentListItemV1 } from '@nora/contracts';
import {
  useEffect,
  isValidElement,
  type ReactNode,
  type ReactElement,
} from 'react';
import type * as ReactModule from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DurableContentPanel,
  DurableIntakesPanel,
  DurableSegmentsPanel,
  MarketingDirectoryPanel,
} from './marketing-durable-panels';
import { AudienceToolbar } from './audience-toolbar';
import {
  audienceMatches,
  audienceRuleLabels,
  audienceSourceLabel,
  audienceStatusLabels,
} from '../model/audience-presentation';
import { MarketingContentLibrary } from './marketing-content-library';
import { canonicalTestTree } from '@/i18n/test-tree';
import { DatePicker } from '@/components/ui/date-picker';
import { PreviewTable } from './marketing-reference-pages';

const state = vi.hoisted(() => ({
  values: [] as unknown[],
  index: 0,
  save: vi.fn(),
  assets: vi.fn(),
  segmentPage: vi.fn(),
  directoryPage: vi.fn(),
  campaigns: vi.fn(),
  access: vi.fn(),
  remove: vi.fn(),
  detail: vi.fn(),
  update: vi.fn(),
  archive: vi.fn(),
  listDocuments: vi.fn(),
  push: vi.fn(),
  intakes: vi.fn(),
  intakePhone: vi.fn(),
  createIntake: vi.fn(),
  scoreIntake: vi.fn(),
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useState: (initial: unknown) => {
    const index = state.index++;
    if (!(index in state.values))
      state.values[index] = typeof initial === 'function' ? initial() : initial;
    return [
      state.values[index],
      (next: unknown) => {
        state.values[index] =
          typeof next === 'function' ? next(state.values[index]) : next;
      },
    ];
  },
  useEffect: vi.fn(),
  useMemo: (callback: () => unknown) => callback(),
  useCallback: (callback: unknown) => callback,
  useRef: (initial: unknown) => ({ current: initial }),
}));
vi.mock('../api/records-client', () => ({
  marketingApi: {
    saveAsset: state.save,
    assets: state.assets,
    segmentPage: state.segmentPage,
    directoryPage: state.directoryPage,
    campaigns: state.campaigns,
    access: state.access,
    deleteAsset: state.remove,
    intakes: state.intakes,
    intakePhone: state.intakePhone,
    createIntake: state.createIntake,
    scoreIntake: state.scoreIntake,
  },
}));
vi.mock('@/modules/documents/api/client', () => ({
  documentsApi: {
    list: state.listDocuments,
    detail: state.detail,
    update: state.update,
    archive: state.archive,
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: state.push }) }));
function nodes(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  node = canonicalTestTree(node);
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...nodes(node.props.children as ReactNode)];
}
const asset: MarketingAssetViewV1 = {
  contractVersion: 'marketing.records.v1',
  branchId: 'branch-1',
  createdAt: '2026-10-06T00:00:00.000Z',
  updatedAt: '2026-10-06T00:00:00.000Z',
  externalExecutionStatus: 'UNAVAILABLE',
  id: 'form-1',
  name: 'فرم سفر',
  kind: 'FORM',
  status: 'ACTIVE',
  version: 7,
  campaignId: 'campaign-1',
  relatedAssetId: 'landing-1',
  payload: {
    type: 'SURVEY',
    landingPage: 'تهران',
    completionRate: 50,
    responseCount: 20,
  },
};
const notice = vi.fn();
function content() {
  state.index = 0;
  return nodes(DurableContentPanel({ tab: 'forms', onNotice: notice }));
}
function library() {
  state.index = 0;
  return nodes(
    MarketingContentLibrary({
      revision: 0,
      adding: false,
      onAdd: vi.fn(),
      onNotice: notice,
    }),
  );
}
const find = (items: ReturnType<typeof nodes>, key: string, value: unknown) =>
  items.findLast((item) => item.props[key] === value)!;
beforeEach(() => {
  vi.clearAllMocks();
  state.values = [
    { branchIds: ['branch-1'] },
    [{ id: 'campaign-1', name: 'کمپین تهران' }],
    [asset],
    false,
    '',
    null,
    false,
  ];
  state.access.mockResolvedValue({ branchIds: ['branch-1'] });
  state.assets.mockResolvedValue({ data: [asset] });
  state.segmentPage.mockResolvedValue({ data: [], page: 1, total: 0 });
  state.directoryPage.mockResolvedValue({ data: [], page: 1, total: 0 });
  state.campaigns.mockResolvedValue({ data: [] });
  state.save.mockResolvedValue({ data: asset });
  state.remove.mockResolvedValue({});
});

it('loads audience pages without fetching all assets and discards an older response', async () => {
  type Page = { data: MarketingAssetViewV1[]; page: number; total: number };
  let resolveOlder!: (value: Page) => void;
  const older = new Promise<Page>((resolve) => {
    resolveOlder = resolve;
  });
  const fresh = { ...asset, id: 'new-segment', kind: 'SEGMENT' as const };
  const freshPage = { data: [fresh], page: 2, total: 26 };
  state.segmentPage.mockReturnValueOnce(older).mockResolvedValueOnce(freshPage);
  state.values = [];
  const tree = nodes(DurableSegmentsPanel({ onNotice: notice }));
  const retry = tree.find((node) => typeof node.props.onRetry === 'function')!
    .props.onRetry as () => void;
  retry();
  retry();
  await vi.waitFor(() => expect(state.values).toContain(freshPage));
  expect(state.segmentPage.mock.calls).toEqual([
    [{ page: 1, search: '' }],
    [{ page: 1, search: '' }],
  ]);
  expect(state.assets).not.toHaveBeenCalled();
  expect(state.campaigns).not.toHaveBeenCalled();
  resolveOlder({ ...freshPage, data: [{ ...fresh, id: 'old-segment' }] });
  await older;
  await Promise.resolve();
  expect(state.values).toContain(freshPage);
});

it('resets segment pagination when either server filter changes', async () => {
  state.values = [];
  const render = () => {
    state.index = 0;
    return nodes(DurableSegmentsPanel({ onNotice: notice }));
  };
  const retry = (tree: ReturnType<typeof nodes>) =>
    (
      tree.find((node) => typeof node.props.onRetry === 'function')!.props
        .onRetry as () => void
    )();
  state.segmentPage.mockResolvedValue({
    data: [{ ...asset, kind: 'SEGMENT' }],
    page: 1,
    total: 26,
  });
  retry(render());
  await vi.waitFor(() =>
    expect(state.values).toContainEqual(
      expect.objectContaining({ page: 1, total: 26 }),
    ),
  );
  const table = render().find((node) => node.props.pagination)!;
  (table.props.pagination as { onPageChange(page: number): void }).onPageChange(
    2,
  );
  retry(render());
  await vi.waitFor(() =>
    expect(state.segmentPage).toHaveBeenLastCalledWith({
      page: 2,
      search: '',
    }),
  );
  const toolbar = render().find((node) => node.props.id === 'segments')!;
  (toolbar.props.onSearch as (value: string) => void)('گروه');
  (toolbar.props.onStatus as (value: string) => void)('PAUSED');
  retry(render());
  await vi.waitFor(() =>
    expect(state.segmentPage).toHaveBeenLastCalledWith({
      page: 1,
      search: 'گروه',
      status: 'PAUSED',
    }),
  );
});

function intake(mode: 'leads' | 'scoring' = 'leads') {
  state.index = 0;
  return nodes(DurableIntakesPanel({ mode, onNotice: notice }));
}
function seedIntakes() {
  state.values = [
    { branchIds: ['branch-1'], userId: 'actor-secret-id' },
    [{ id: 'campaign-1', name: 'کمپین تهران' }],
    [],
    false,
    '',
    [
      {
        id: 'intake-1',
        maskedPhone: '0912***1234',
        sourceCategory: 'WEBSITE',
        campaignId: 'campaign-1',
        status: 'QUALIFIED',
        score: 40,
        version: 9,
        scoreRuleIds: ['PHONE_VALID'],
        assigneeUserId: 'actor-secret-id',
      },
    ],
    '',
    '',
    'عنوان آزمایشی',
    '2026-11-03',
    'WEBSITE',
    'none',
    '',
    ['PHONE_VALID'],
    null,
    false,
    '',
    'all',
    'all',
    false,
    '',
    false,
  ];
  state.intakes.mockResolvedValue({ data: [] });
  state.createIntake.mockResolvedValue({});
  state.scoreIntake.mockResolvedValue({});
}
describe('audience presentation and canonical mutations', () => {
  it('loads the full contact on opening an authorized lead and omits the version row', async () => {
    seedIntakes();
    state.values[0] = {
      permissions: ['customers.sensitive.read'],
      branchIds: ['branch-1'],
    };
    const item = (state.values[5] as { id: string }[])[0]!;
    state.values[14] = item;
    const detail = intake();
    expect(detail.some((node) => node.props.children === 'نسخه')).toBe(false);
    const contact = detail.find(
      (node) => typeof node.type === 'function' && node.props.id === item.id,
    )!;
    const renderPhone = contact.type as (props: {
      id: string;
    }) => ReactElement<{ children: string }>;
    const index = state.index;
    renderPhone({ id: item.id });
    state.intakePhone.mockResolvedValue({ data: { phone: '09120000000' } });
    const effect = vi.mocked(useEffect).mock.calls.at(-1)![0];
    const cleanup = effect();
    await vi.waitFor(() => expect(state.values[index]).toBe('09120000000'));
    expect(state.intakePhone).toHaveBeenCalledWith(
      item.id,
      expect.any(AbortSignal),
    );
    if (typeof cleanup === 'function') cleanup();
  });

  it('uses Persian labels and normalized Persian search without exposing raw source codes', () => {
    expect(audienceSourceLabel('WEBSITE')).toBe('وب‌سایت');
    expect(audienceSourceLabel('EXTERNAL_UNKNOWN')).toBe('منبع دیگر');
    expect(audienceSourceLabel('نمایشگاه')).toBe('نمایشگاه');
    expect(audienceStatusLabels.QUALIFIED).toBe('واجد شرایط');
    expect(audienceRuleLabels.PHONE_VALID).toBe('شماره تماس معتبر');
    expect(audienceMatches('كمپين', ['کمپین تهران'])).toBe(true);
    expect(audienceMatches('ناشناخته', ['کمپین تهران'])).toBe(false);
  });
  it('renders RTL masked-intake tables and readable scoring rules', () => {
    seedIntakes();
    const tree = intake('scoring');
    expect(tree[0]!.props.dir).toBe('rtl');
    expect(tree.some((node) => node.type === 'table')).toBe(true);
    expect(tree.some((node) => node.props.children === 'وب‌سایت')).toBe(true);
    expect(tree.some((node) => node.props.children === 'واجد شرایط')).toBe(
      true,
    );
    expect(tree.some((node) => node.props.children === '0912***1234')).toBe(
      true,
    );
    expect(tree.some((node) => node.props.children === 'actor-secret-id')).toBe(
      false,
    );
    expect(
      tree.some(
        (node) =>
          node.type === 'label' &&
          (node.props.children as unknown[]).includes('شماره تماس معتبر'),
      ),
    ).toBe(true);
  });
  it('filters intakes by status and source through the shared toolbar', () => {
    seedIntakes();
    const tree = intake();
    expect(
      tree
        .filter((node) => node.type === 'th')
        .map((node) => node.props.children),
    ).toEqual(['نام مخاطب', 'شماره تماس', 'منبع آشنایی', 'وضعیت']);
    const toolbar = tree.find((node) => node.type === AudienceToolbar)!;
    (toolbar.props.onStatus as (value: string) => void)('SALE');
    expect(intake().filter((node) => node.type === 'td')).toHaveLength(0);
    (toolbar.props.onStatus as (value: string) => void)('all');
    (toolbar.props.onSource as (value: string) => void)('WEBSITE');
    expect(intake().filter((node) => node.type === 'td')).toHaveLength(4);
    (toolbar.props.onSource as (value: string) => void)('PHONE');
    expect(intake().filter((node) => node.type === 'td')).toHaveLength(0);
  });
  it('creates from Persian controls while retaining canonical owner, status and source', async () => {
    seedIntakes();
    let tree = intake();
    const toolbar = tree.find((node) => node.type === AudienceToolbar)!;
    (toolbar.props.onAdd as () => void)();
    tree = intake();
    (
      find(tree, 'id', 'intake-phone').props.onChange as (
        event: unknown,
      ) => void
    )({ target: { value: '09123456789' } });
    tree = intake();
    for (const [id, value] of [['intake-first-name', 'عنوان آزمایشی']]) {
      (find(tree, 'id', id!).props.onChange as (event: unknown) => void)({
        target: { value },
      });
    }
    (find(tree, 'id', 'intake-date').props.onChange as (value: string) => void)(
      '2026-11-03',
    );
    state.values[10] = 'WEBSITE';
    tree = intake();
    await (
      find(tree, 'aria-label', 'ذخیره سرنخ جدید').props
        .onClick as () => Promise<void>
    )();
    expect(state.createIntake).toHaveBeenCalledWith(
      {
        firstName: 'عنوان آزمایشی',
        entryDate: '2026-11-02T20:30:00.000Z',
        phone: '09123456789',
        sourceCategory: 'WEBSITE',
        campaignId: null,
        status: 'NEW',
        assigneeUserId: 'actor-secret-id',
        lastFollowUpAt: null,
      },
      'branch-1',
    );
    expect(state.values[15]).toBe(false);
  });
  it('scores with original rule IDs and displayed CAS version', async () => {
    seedIntakes();
    await (
      find(intake('scoring'), 'aria-label', 'محاسبه امتیاز 0912***1234').props
        .onClick as () => Promise<void>
    )();
    expect(state.scoreIntake).toHaveBeenCalledWith(
      'intake-1',
      ['PHONE_VALID'],
      9,
    );
  });
  it('renders at most 25 intake rows and navigates the remaining records', () => {
    seedIntakes();
    const item = (state.values[5] as Record<string, unknown>[])[0]!;
    state.values[5] = Array.from({ length: 26 }, (_, index) => ({
      ...item,
      id: `intake-${index}`,
      maskedPhone: `شماره ${index}`,
    }));
    let tree = intake();
    expect(tree.filter((node) => node.type === 'td')).toHaveLength(100);
    (
      find(tree, 'aria-label', 'صفحه بعد سرنخ‌ها').props.onClick as () => void
    )();
    tree = intake();
    expect(tree.filter((node) => node.type === 'td')).toHaveLength(4);
    expect(tree.some((node) => node.props.children === 'شماره 25')).toBe(true);
  });
  it('keeps the intake dialog open with server errors and allows correction', async () => {
    seedIntakes();
    state.values[7] = '09123456789';
    state.values[15] = true;
    state.createIntake.mockRejectedValueOnce(new Error('ثبت مجاز نیست'));
    await (
      find(intake(), 'aria-label', 'ذخیره سرنخ جدید').props
        .onClick as () => Promise<void>
    )();
    expect(state.values[15]).toBe(true);
    expect(state.values[20]).toBe('ثبت مجاز نیست');
    expect(state.values[19]).toBe(false);
  });
  it('retains segment status, additional rules and CAS on editor save', async () => {
    const segment = {
      ...asset,
      kind: 'SEGMENT',
      status: 'PAUSED',
      payload: {
        rules: [{ expression: 'شرط نخست' }, { expression: 'شرط دوم' }],
      },
    };
    state.values = [
      'گروه سفر',
      'شرط ویرایش‌شده',
      segment,
      false,
      false,
      true,
      '',
      'all',
      1,
      { branchIds: ['branch-1'] },
      [],
      { data: [segment], page: 1, total: 1 },
      false,
      '',
      '',
    ];
    state.index = 0;
    const tree = nodes(DurableSegmentsPanel({ onNotice: notice }));
    await (
      tree.find((node) => node.type === 'form')!.props.onSubmit as (
        event: unknown,
      ) => void
    )({ preventDefault() {} });
    await vi.waitFor(() => expect(state.save).toHaveBeenCalled());
    expect(state.save.mock.calls[0]![0]).toMatchObject({
      kind: 'SEGMENT',
      status: 'PAUSED',
      expectedVersion: 7,
      payload: {
        rules: [{ expression: 'شرط ویرایش‌شده' }, { expression: 'شرط دوم' }],
      },
    });
  });
});
describe('content list actions', () => {
  it.each(['discounts', 'specials'])(
    'confirms deletion of only the selected %s preview row',
    (tab) => {
      state.values = [];
      const rows = [
        { id: 'preview-one', cells: ['اول'] },
        { id: 'preview-two', cells: ['دوم'] },
      ] as const;
      const render = () => {
        state.index = 0;
        return nodes(
          PreviewTable({
            title: 'فهرست',
            columns: ['عنوان'],
            rows,
            totalLabel: '',
            section: 'offers',
            tab,
            onOpen: vi.fn(),
            onNotice: notice,
          }),
        );
      };
      let tree = render();
      const remove = find(tree, 'aria-label', 'حذف اول');
      expect(remove.props.size).toBe('icon');
      expect(remove.props.variant).toBe('outline');
      expect(remove.props.className).toContain('bg-white');
      expect(remove.props.className).toContain('text-destructive');
      expect(remove.props.className).toContain('hover:bg-white');
      (remove.props.onClick as () => void)();
      const confirm = find(render(), 'aria-label', 'تأیید حذف');
      expect(confirm.props.variant).toBe('outline');
      expect(confirm.props.className).toContain('bg-white');
      expect(confirm.props.className).toContain('text-destructive');
      expect(confirm.props.className).not.toContain('bg-destructive');
      (find(render(), 'aria-label', 'انصراف').props.onClick as () => void)();
      expect(find(render(), 'aria-label', 'حذف اول')).toBeDefined();
      (find(render(), 'aria-label', 'حذف اول').props.onClick as () => void)();
      (find(render(), 'aria-label', 'تأیید حذف').props.onClick as () => void)();
      tree = render();
      expect(tree.some((node) => node.props['aria-label'] === 'حذف اول')).toBe(
        false,
      );
      expect(find(tree, 'aria-label', 'حذف دوم')).toBeDefined();
    },
  );
  it('selects publication date with the shared dialog calendar and saves the timestamp', async () => {
    const landing = {
      ...asset,
      kind: 'LANDING_PAGE' as const,
      payload: {
        domainUrl: 'https://example.test',
        visits: 12,
        conversions: 2,
        lastPublishedAt: '2026-10-01T12:30',
      },
    };
    state.values[2] = [landing];
    const render = () => {
      state.index = 0;
      return nodes(DurableContentPanel({ tab: 'landing', onNotice: notice }));
    };
    let tree = render();
    (find(tree, 'aria-label', 'افزودن محتوا').props.onClick as () => void)();
    expect(
      find(render(), 'id', 'content-record-metric-three').props.value,
    ).toBe('');
    (
      tree.find((node) => node.props.item === landing)!.props
        .onEdit as () => void
    )();
    tree = render();
    const calendar = find(tree, 'id', 'content-record-metric-three');
    expect(calendar.type).toBe(DatePicker);
    expect(calendar.props).toMatchObject({
      includeTime: true,
      withinDialog: true,
      required: true,
      value: '2026-10-01T12:30',
    });
    (calendar.props.onChange as (value: string) => void)('2026-10-07T09:15');
    (
      render().find((node) => node.type === 'form')!.props.onSubmit as (
        event: unknown,
      ) => void
    )({ preventDefault() {} });
    await vi.waitFor(() => expect(state.save).toHaveBeenCalled());
    expect(state.save.mock.calls[0]![0]).toMatchObject({
      expectedVersion: 7,
      payload: { lastPublishedAt: '2026-10-07T09:15' },
    });
    (
      render().find((node) => node.props.item === landing)!.props
        .onView as () => void
    )();
    expect(
      find(render(), 'id', 'content-record-metric-three').props.readOnly,
    ).toBe(true);
  });
  it('starts list-first with Persian labels, RTL and an icon add entry', () => {
    const tree = content();
    expect(tree[0]!.props.dir).toBe('rtl');
    expect(tree.some((node) => node.type === 'table')).toBe(true);
    expect(find(tree, 'aria-label', 'افزودن محتوا').props.size).toBe('icon');
    expect(tree.some((node) => node.props.children === 'نظرسنجی')).toBe(true);
    expect(tree.some((node) => node.props.children === 'فعال')).toBe(true);
    expect(find(tree, 'id', 'content-list-search').props.type).toBe('search');
  });
  it('filters by campaign and normalizes Persian characters', () => {
    let tree = content();
    (
      find(tree, 'id', 'content-list-search').props.onChange as (
        ...args: unknown[]
      ) => unknown
    )({
      target: { value: 'كمپين تهران' },
    });
    tree = content();
    expect(tree.filter((node) => node.type === 'td')).not.toHaveLength(0);
    (
      find(tree, 'id', 'content-list-search').props.onChange as (
        ...args: unknown[]
      ) => unknown
    )({
      target: { value: 'ناشناخته' },
    });
    expect(content().filter((node) => node.type === 'td')).toHaveLength(0);
  });
  it('opens add and preserves canonical values/version while editing and saving', async () => {
    let tree = content();
    (
      find(tree, 'aria-label', 'افزودن محتوا').props.onClick as (
        ...args: unknown[]
      ) => unknown
    )();
    expect(state.values[8]).toBe(true);
    const actions = tree.find((node) => node.props.item === asset)!;
    (actions.props.onEdit as (...args: unknown[]) => unknown)();
    tree = content();
    expect(find(tree, 'id', 'content-record-name').props.value).toBe('فرم سفر');
    await (
      tree.find((node) => node.type === 'form')!.props.onSubmit as (
        ...args: unknown[]
      ) => unknown
    )({ preventDefault() {} });
    await vi.waitFor(() => expect(state.save).toHaveBeenCalled());
    expect(state.save.mock.calls[0]![0]).toMatchObject({
      kind: 'FORM',
      expectedVersion: 7,
      campaignId: 'campaign-1',
      relatedAssetId: 'landing-1',
      payload: { ...asset.payload, completionRate: '50', responseCount: '20' },
    });
    expect(state.save.mock.calls[0]![1]).toEqual({
      id: 'form-1',
      branchId: 'branch-1',
    });
  });
  it('does not delete without confirmation and uses the displayed version on approval', async () => {
    vi.stubGlobal('window', {
      confirm: vi.fn(() => {
        throw new Error('Native popup blocked');
      }),
    });
    const actions = content().find((node) => node.props.item === asset)!;
    await (actions.props.onDelete as (...args: unknown[]) => unknown)();
    expect(state.remove).not.toHaveBeenCalled();
    await (
      find(content(), 'aria-label', 'تأیید حذف محتوا').props
        .onClick as () => Promise<void>
    )();
    expect(state.remove).toHaveBeenCalledWith('form-1', 7);
    expect(window.confirm).not.toHaveBeenCalled();
    expect(state.values[12]).toBeNull();
    vi.unstubAllGlobals();
  });
  it('cancels the content delete dialog without a mutation', () => {
    (
      content().find((node) => node.props.item === asset)!.props
        .onDelete as () => void
    )();
    (
      find(content(), 'aria-label', 'انصراف از حذف محتوا').props
        .onClick as () => void
    )();
    expect(state.values[12]).toBeNull();
    expect(state.remove).not.toHaveBeenCalled();
  });
  it('retains the deletion confirmation and shows CAS/API errors', async () => {
    state.remove.mockRejectedValueOnce(new Error('نسخه تغییر کرده است'));
    (
      content().find((node) => node.props.item === asset)!.props
        .onDelete as () => void
    )();
    await (
      find(content(), 'aria-label', 'تأیید حذف محتوا').props
        .onClick as () => Promise<void>
    )();
    expect(state.values[12]).toEqual(asset);
    expect(state.values[13]).toBe('نسخه تغییر کرده است');
    expect(state.values[14]).toBe(false);
  });
});

const document = {
  id: 'doc-1',
  title: 'بروشور',
  version: 3,
  type: { name: 'محتوا' },
  category: { id: 'category-1', name: 'برند' },
  owner: { id: 'owner-1', displayName: 'مالک' },
  description: 'توضیحات',
  confidentiality: 'INTERNAL',
  validUntil: null,
  isIncomplete: false,
  capabilities: { editMetadata: true, archive: true },
} as DocumentListItemV1;
function seedLibrary(item = document) {
  state.values = ['', 1, 1, [item], false, '', 0, null, '', false, ''];
}
describe('real Documents library', () => {
  it('edits metadata with CAS and retains all other fields', async () => {
    seedLibrary();
    state.detail.mockResolvedValue({ data: document });
    state.update.mockResolvedValue({});
    let tree = library();
    (
      find(tree, 'aria-label', 'ویرایش بروشور').props.onClick as (
        ...args: unknown[]
      ) => unknown
    )();
    tree = library();
    (
      find(tree, 'id', 'library-record-value').props.onChange as (
        ...args: unknown[]
      ) => unknown
    )({
      target: { value: 'بروشور جدید' },
    });
    tree = library();
    await (
      tree.find((node) => node.type === 'form')!.props.onSubmit as (
        ...args: unknown[]
      ) => unknown
    )({ preventDefault() {} });
    await vi.waitFor(() => expect(state.update).toHaveBeenCalled());
    expect(state.update).toHaveBeenCalledWith('doc-1', {
      title: 'بروشور جدید',
      description: 'توضیحات',
      categoryId: 'category-1',
      ownerUserId: 'owner-1',
      confidentiality: 'INTERNAL',
      isIncomplete: false,
      version: 3,
    });
  });
  it('archives with a reason/version instead of permanently deleting', async () => {
    seedLibrary();
    state.archive.mockResolvedValue({});
    let tree = library();
    (
      find(tree, 'aria-label', 'حذف بروشور').props.onClick as (
        ...args: unknown[]
      ) => unknown
    )();
    tree = library();
    (
      find(tree, 'id', 'library-record-value').props.onChange as (
        ...args: unknown[]
      ) => unknown
    )({
      target: { value: 'قدیمی شده' },
    });
    tree = library();
    await (
      tree.find((node) => node.type === 'form')!.props.onSubmit as (
        ...args: unknown[]
      ) => unknown
    )({ preventDefault() {} });
    await vi.waitFor(() =>
      expect(state.archive).toHaveBeenCalledWith('doc-1', {
        reason: 'قدیمی شده',
        version: 3,
      }),
    );
    expect(state.values[3]).toEqual([]);
    expect(state.values[1]).toBe(1);
  });
  it('accepts empty reasons when archiving', async () => {
    seedLibrary();
    (find(library(), 'aria-label', 'حذف بروشور').props.onClick as () => void)();
    state.values[8] = '';
    const tree = library();
    expect(find(tree, 'id', 'library-record-value').props.minLength).toBe(0);
    await (
      tree.find((node) => node.type === 'form')!.props.onSubmit as (
        event: unknown,
      ) => void
    )({ preventDefault() {} });
    expect(state.archive).toHaveBeenCalled();
    expect(state.values[10]).toBe('');
    expect(state.values[7]).toBeNull();
  });
  it('retains library records and confirmation when the server rejects deletion', async () => {
    seedLibrary();
    state.archive.mockRejectedValueOnce(new Error('حذف مجاز نیست'));
    (find(library(), 'aria-label', 'حذف بروشور').props.onClick as () => void)();
    state.values[8] = 'محتوای قدیمی';
    await (
      library().find((node) => node.type === 'form')!.props.onSubmit as (
        event: unknown,
      ) => void
    )({ preventDefault() {} });
    await vi.waitFor(() => expect(state.values[10]).toBe('حذف مجاز نیست'));
    expect(state.values[3]).toEqual([document]);
    expect(state.values[7]).not.toBeNull();
  });
  it('routes protected files to owner access verification without mutating', () => {
    seedLibrary({ ...document, requiresConfidentialAccessCode: true });
    (
      find(library(), 'aria-label', 'ویرایش بروشور').props.onClick as (
        ...args: unknown[]
      ) => unknown
    )();
    expect(state.push).toHaveBeenCalledWith('/documents?document=doc-1');
    expect(state.update).not.toHaveBeenCalled();
    expect(state.values[7]).toBeNull();
  });
  it('blocks stale-version metadata edits and keeps the form error', async () => {
    seedLibrary();
    state.detail.mockResolvedValue({ data: { ...document, version: 4 } });
    (
      find(library(), 'aria-label', 'ویرایش بروشور').props.onClick as (
        ...args: unknown[]
      ) => unknown
    )();
    await (
      library().find((node) => node.type === 'form')!.props.onSubmit as (
        ...args: unknown[]
      ) => unknown
    )({ preventDefault() {} });
    await vi.waitFor(() => expect(state.values[10]).toContain('تغییر کرده'));
    expect(state.update).not.toHaveBeenCalled();
  });
});

describe('durable Marketing directories', () => {
  function directory(kind: 'SOURCE' | 'AUDIENCE') {
    state.index = 0;
    return nodes(MarketingDirectoryPanel({ kind, onNotice: notice }));
  }
  function seedDirectory() {
    state.values = [
      '',
      'all',
      1,
      { branchIds: ['branch-1'] },
      [],
      {
        data: [{ ...asset, kind: 'AUDIENCE', name: 'مخاطب ثبت شده' }],
        page: 1,
        total: 26,
      },
      false,
      '',
      false,
      '',
      'none',
      false,
      '',
      'command-key',
      null,
    ];
  }
  it('sends directory filters and page changes without loading unpaged assets', async () => {
    seedDirectory();
    const pageControls = directory('AUDIENCE').find(
      (node) => node.props.pagination,
    )!;
    (
      pageControls.props.pagination as { onPageChange(page: number): void }
    ).onPageChange(2);
    const reload = (tree: ReturnType<typeof nodes>) =>
      (
        tree.find((node) => typeof node.props.onRetry === 'function')!.props
          .onRetry as () => void
      )();
    reload(directory('AUDIENCE'));
    await vi.waitFor(() =>
      expect(state.directoryPage).toHaveBeenLastCalledWith({
        kind: 'AUDIENCE',
        page: 2,
        search: '',
      }),
    );
    const select = directory('AUDIENCE').find(
      (node) =>
        node.props.value === 'all' &&
        typeof node.props.onValueChange === 'function',
    )!;
    (select.props.onValueChange as (value: string) => void)('campaign-1');
    reload(directory('AUDIENCE'));
    await vi.waitFor(() =>
      expect(state.directoryPage).toHaveBeenLastCalledWith({
        kind: 'AUDIENCE',
        page: 1,
        search: '',
        campaignId: 'campaign-1',
      }),
    );
    expect(state.assets).not.toHaveBeenCalled();
  });
  it('saves a named entry source through the durable API without lead-count queries', async () => {
    seedDirectory();
    state.values[8] = true;
    state.values[9] = 'نمایشگاه';
    const button = directory('SOURCE').find(
      (node) => node.props.children === 'ذخیره',
    )!;
    await (button.props.onClick as () => Promise<void>)();
    expect(state.save).toHaveBeenCalledWith(
      {
        kind: 'SOURCE',
        name: 'نمایشگاه',
        status: 'ACTIVE',
        campaignId: null,
        payload: {},
      },
      { branchId: 'branch-1', key: 'command-key' },
    );
    expect(state.values[8]).toBe(false);
  });
  it('preserves view and versioned edit actions alongside audience deletion', async () => {
    seedDirectory();
    (
      find(directory('AUDIENCE'), 'aria-label', 'مشاهده مخاطب ثبت شده').props
        .onClick as () => void
    )();
    expect(
      directory('AUDIENCE').some((node) => node.props.children === 'ذخیره'),
    ).toBe(false);
    (
      find(directory('AUDIENCE'), 'aria-label', 'ویرایش مخاطب ثبت شده').props
        .onClick as () => void
    )();
    const button = directory('AUDIENCE').find(
      (node) => node.props.children === 'ذخیره',
    )!;
    await (button.props.onClick as () => Promise<void>)();
    expect(state.save).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'AUDIENCE',
        expectedVersion: asset.version,
      }),
      expect.objectContaining({ id: asset.id }),
    );
  });
  it('requires confirmation before deleting a campaign audience and sends its version', async () => {
    seedDirectory();
    (
      find(directory('AUDIENCE'), 'aria-label', 'حذف مخاطب ثبت شده').props
        .onClick as () => void
    )();
    expect(state.remove).not.toHaveBeenCalled();
    const button = directory('AUDIENCE').find(
      (node) => node.props.children === 'حذف',
    )!;
    await (button.props.onClick as () => Promise<void>)();
    expect(state.remove).toHaveBeenCalledWith(
      asset.id,
      asset.version,
      expect.any(String),
    );
    expect(state.values[14]).toBeNull();
  });
});

describe('Marketing document origin isolation', () => {
  it('requests only files uploaded from Marketing content, excluding profile origins', async () => {
    vi.useFakeTimers();
    state.values = [];
    state.index = 0;
    state.listDocuments.mockResolvedValue({
      data: [],
      meta: { totalPages: 0 },
    });
    MarketingContentLibrary({
      revision: 0,
      adding: false,
      onAdd() {},
      onNotice: notice,
    });
    const effect = vi.mocked(useEffect).mock.calls.at(-1)![0];
    const cleanup = effect();
    await vi.advanceTimersByTimeAsync(250);
    expect(state.listDocuments).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceModule: 'marketing',
        sourceEntityType: 'content-asset',
        archiveStatus: 'ACTIVE',
      }),
    );
    if (typeof cleanup === 'function') cleanup();
    vi.useRealTimers();
  });
});
