import { it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { IAM_PERMISSION_CODES } from '@nora/contracts';
import { planQuestion } from './question-plan';
import { ownerRecordRequest } from './owner-record-intent';
import { runOwnerRecordReport } from './owner-record-report';
const actor = { permissions: [...IAM_PERMISSION_CODES], branchIds: ['west'] };
const context = { selection: 'ALL' };
it.each([
  ['تعداد بلیت‌های صادرشده چنده؟', 'issuedTickets'],
  ['فهرست واچرهای هتل رو بده', 'hotelVouchers'],
  ['تعداد بلیت‌های باطل‌شده رو به تفکیک شعبه و در کل بده', 'voidedTickets'],
  ['فهرست تماس‌های ارجاعی به واحد ویزا رو بده', 'visaUnit'],
  ['تعداد قراردادهای دارای خدمت ویزا چنده؟', 'visaContracts'],
  ['فهرست کارهای باز رو بده', 'openWork'],
])('uses the specific registered report for %s', (q, subject) => {
  expect(planQuestion(q)).toEqual([{ kind: 'records', question: q }]);
  expect(ownerRecordRequest(q)?.subject).toBe(subject);
});

it.each(['تعداد بلیت‌های باطل‌شده چنده؟', 'تعداد وظایف واحد ویزا چنده؟'])(
  'explains an unrecorded event without counting unrelated rows for %s',
  async (q) => {
    const read = vi.fn();
    const part = await runOwnerRecordReport(
      q,
      ownerRecordRequest(q)!,
      actor,
      context,
      read,
    );
    expect(part.status).toBe('unavailable');
    expect(part.text).toContain('نورا');
    expect(read).not.toHaveBeenCalled();
  },
);
it('routes each role reporting scenario to a data reader and preserves its qualifications', () => {
  const corpus = readFileSync(
    new URL(
      '../../../../../docs/assistant/role-report-acceptance.jsonl',
      import.meta.url,
    ),
    'utf8',
  )
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { id: string; question: string });
  expect(new Set(corpus.map((row) => row.id)).size).toBe(220);
  const unrouted = corpus
    .filter((row) => {
      const plan = planQuestion(row.question);
      return (
        !plan.length ||
        plan.some((p) => p.kind === 'guide' || p.kind === 'unknown')
      );
    })
    .map((row) => row.id);
  expect(unrouted).toEqual([]);
});
it('uses the call-center branch inventory and carries the owner revision across pages', async () => {
  const q = 'فهرست تماس‌های نیازمند پیگیری رو بده';
  const read = vi
    .fn()
    .mockResolvedValueOnce({ data: [{ id: 'west' }] })
    .mockResolvedValueOnce({
      data: [{ call: { id: 'b', occurredAt: '2026-11-01T10:00:00Z' } }],
      meta: { total: 2, page: 1, revision: 'r1' },
    })
    .mockResolvedValueOnce({
      data: [{ call: { id: 'a', occurredAt: '2026-11-02T10:00:00Z' } }],
      meta: { total: 2, page: 2, revision: 'r1' },
    });
  const result = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    actor,
    context,
    read,
  );
  expect(result.status).toBe('answer');
  expect(result.text.indexOf('a —')).toBeLessThan(result.text.indexOf('b —'));
  expect(read).toHaveBeenLastCalledWith(
    '/customer-affairs/call-center/missed-callbacks',
    { page: 2, pageSize: 50, revision: 'r1' },
    'west',
  );
});
it('does not count a policy with an inaccessible contract as unassigned', async () => {
  const q = 'شرکت‌ها رو به ترتیب تعداد بیمه‌نامه‌های مسافرتی مرتب کن';
  const read = vi
    .fn()
    .mockResolvedValueOnce({
      page: 1,
      count: 1,
      data: [
        {
          id: 'p',
          branchId: 'west',
          contractId: 'hidden',
          contractNumber: 'H',
          policyNumber: null,
          status: 'ISSUED',
        },
      ],
    })
    .mockResolvedValueOnce({ data: [], meta: { page: 1, total: 0 } });
  const result = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    actor,
    context,
    read,
  );
  expect(result.status).toBe('partial');
  expect(result.text).not.toContain('بدون شرکت — ۱');
});
it('keeps the fiscal owner and journal status for an empty posted journal register', async () => {
  const q = 'الان تعداد سندهای قطعی حسابداری چنده؟';
  const read = vi.fn().mockResolvedValue({
    data: [],
    meta: { page: 1, total: 0, period: 'ALL' },
  });
  const result = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    actor,
    context,
    read,
  );
  expect(result.status).toBe('empty');
  expect(read).toHaveBeenCalledWith(
    '/finance/accounting/journal-register?status=POSTED&page=1',
  );
  expect(result.text).toContain('۰');
});
const sale = (id: string, company: string | null) => ({
  id,
  contractNumber: 'C' + id,
  branchId: 'west',
  settlementStatus: 'UNPAID',
  balances: [],
  issuerCompany: company ? { id: company, persianName: company } : null,
});
it.each([
  ['الان تعداد قراردادهای مشتری حقیقی چنده؟', 'personContracts', 'count'],
  [
    'فهرست مشتریان شخصی رو بده؛ اگه بیشتر از ده مورده ده مورد اول رو به ترتیب شناسه با تعداد کل نشون بده.',
    'customers',
    'list',
  ],
  [
    'شرکت‌ها رو به ترتیب تعداد قراردادهای آژانسی مرتب کن؛ تعداد هر شرکت رو هم بنویس.',
    'agencyContracts',
    'company',
  ],
  [
    'تعداد قراردادهای دارای خدمت هتل رو به تفکیک شعبه و در کل بده؛ موارد بدون شعبه چندتا هستن؟',
    'hotelContracts',
    'branch',
  ],
  [
    'کل بیمه‌نامه‌های مسافرتی ثبت‌شده چندتاست، چندتاش صادر شده و جمع مبلغ صادرشده‌ها چند ریاله؟',
    'insuranceSummary',
    'count',
  ],
])(
  'keeps the full subject and the requested shape: %s',
  (q, subject, shape) => {
    expect(ownerRecordRequest(q)).toMatchObject({ subject, shape });
    expect(planQuestion(q)).toEqual([{ kind: 'records', question: q }]);
  },
);
it.each([
  'الان تعداد قراردادهای مشتری حقیقی دیروز چنده؟',
  'چطور قرارداد مشتری حقیقی ثبت کنم؟',
  'فهرست بیمه‌نامه‌های ترکیه رو بده',
])('keeps additional qualifications in the general planner', (q) =>
  expect(ownerRecordRequest(q)).toBeNull(),
);
it('aggregates by issuer over every page, preserving a missing assignment', async () => {
  const q =
    'شرکت‌ها رو به ترتیب تعداد قراردادهای مشتری حقیقی مرتب کن؛ تعداد هر شرکت رو هم بنویس.';
  const read = vi
    .fn()
    .mockResolvedValueOnce({
      data: [sale('2', 'الف'), sale('3', null)],
      meta: { page: 1, total: 3 },
    })
    .mockResolvedValueOnce({
      data: [sale('1', 'الف')],
      meta: { page: 2, total: 3 },
    })
    .mockResolvedValueOnce({ data: [{ id: 'ب', persianName: 'ب' }] });
  const r = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    actor,
    context,
    read,
  );
  expect(read.mock.calls[0]?.[0]).toContain('customerType=IN_PERSON');
  expect(r.text).toContain('الف — ۲');
  expect(r.text).toContain('بدون شرکت — ۱');
});
it('refuses to report a total on an overlapping page', async () => {
  const q = 'الان تعداد قراردادهای فروش چنده؟';
  const read = vi
    .fn()
    .mockResolvedValueOnce({
      data: [sale('2', 'الف')],
      meta: { page: 1, total: 2 },
    })
    .mockResolvedValueOnce({
      data: [sale('2', 'الف')],
      meta: { page: 2, total: 2 },
    });
  await expect(
    runOwnerRecordReport(q, ownerRecordRequest(q)!, actor, context, read),
  ).rejects.toThrow('REPORT_LIST_CHANGED');
});
it('checks the authorized scope before reading', async () => {
  const q = 'الان تعداد حساب‌های کاربری فعال چنده؟';
  const read = vi.fn();
  const result = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    { ...actor, permissions: [] },
    context,
    read,
  );
  expect(result.status).toBe('denied');
  expect(read).not.toHaveBeenCalled();
});
it('lists the petty fund identifier separately from its branch', async () => {
  const question = 'فهرست حساب‌های تنخواه رو بده';
  const result = await runOwnerRecordReport(
    question,
    ownerRecordRequest(question)!,
    actor,
    context,
    vi.fn().mockResolvedValue({ id: 'fund-123', currencyCode: 'IRR' }),
  );
  expect(result.text).toContain('fund-123 —');
  expect(result.text).not.toContain('west —');
});
it('lists the receipt source identity from the connected finance queue', async () => {
  const question = 'فهرست دریافت‌های تأییدشده رو بده';
  const read = vi.fn().mockResolvedValue([
    {
      id: 'payment-1',
      contractId: 'contract-1',
      label: 'CNT-1',
      branch: 'west',
      confirmed: true,
    },
  ]);
  const answer = await runOwnerRecordReport(
    question,
    ownerRecordRequest(question)!,
    actor,
    context,
    read,
  );
  expect(answer.text).toContain('payment-1 —');
  expect(answer.text).not.toContain('sales:payment-1');
});

it.each([
  [
    'تعداد نقش‌های تعریف‌شده رو به تفکیک شعبه و در کل بده',
    { roles: [{ id: 'r', name: 'role' }] },
  ],
  [
    'شرکت‌ها رو به ترتیب تعداد آژانس‌های همکار مرتب کن',
    {
      data: [{ id: 'a', name: 'agency', code: 'A' }],
      meta: { page: 1, total: 1 },
    },
  ],
] as const)(
  'counts shared definitions once for %s',
  async (question, response) => {
    const read = vi.fn().mockResolvedValue(response);
    const result = await runOwnerRecordReport(
      question,
      ownerRecordRequest(question)!,
      actor,
      context,
      read,
    );
    expect(result.status).toBe('answer');
    expect(result.text).toContain('مشترک — ۱');
    expect(read).toHaveBeenCalledTimes(1);
  },
);

it('labels recorded roster ownership and keeps a shared employee in one bucket', async () => {
  const question = 'شرکت‌ها رو به ترتیب تعداد کارکنان فعال مرتب کن';
  const rows = [
    {
      id: '1',
      name: 'A',
      status: 'فعال',
      branchId: 'west',
      companyId: 'west',
      companyName: 'west',
    },
    {
      id: '2',
      name: 'B',
      status: 'فعال',
      branchId: 'west',
      companyId: 'ALL',
      companyName: 'all',
    },
  ];
  const read = vi
    .fn()
    .mockResolvedValueOnce({ data: rows, meta: { page: 1, total: 2 } })
    .mockResolvedValueOnce({ branches: [{ id: 'west', name: 'West' }] });
  const result = await runOwnerRecordReport(
    question,
    ownerRecordRequest(question)!,
    actor,
    context,
    read,
  );
  expect(result.text).toContain('مشترک — ۱');
  expect(result.text).toContain('West — ۱');
});

it('uses active flight definitions across all dates and counts each directed, visible priced pair once', async () => {
  const q =
    'تعداد جفت‌پروازهای قیمت‌گذاری‌شده رو به تفکیک شعبه و در کل بده؛ موارد بدون شعبه چندتا هستن؟';
  const read = vi
    .fn()
    .mockResolvedValueOnce({
      hasMore: false,
      data: [
        {
          id: 'out',
          branchId: 'west',
          serviceNumber: '12',
          roundTripSalePrices: [
            { returnOfferId: 'back' },
            { returnOfferId: 'inaccessible' },
          ],
        },
        {
          id: 'back',
          branchId: 'west',
          serviceNumber: '13',
          roundTripSalePrices: [],
        },
      ],
    })
    .mockResolvedValueOnce({ branches: [{ id: 'west', name: 'غرب' }] });
  const a = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    {
      permissions: [
        'ui.administrator',
        'legal-entity.aggregate.read',
        'iam.users.read',
        'ticket_catalog.manage',
      ],
      branchIds: ['west'],
    },
    context,
    read,
  );
  expect(a.status).toBe('answer');
  expect(a.text).toContain('غرب — ۱');
  expect(read.mock.calls[0]).toEqual([
    '/ticket-catalog/offers/management?includePast=true&page=1',
  ]);
});
it('uses purchase rate rows in the hotel rate history and detects overlapping pages', async () => {
  const q = 'الان تعداد نرخ‌های خرید هتل چنده؟';
  const page = { id: 'one', hotelName: 'هتل', batch: { branchId: 'west' } };
  const read = vi
    .fn()
    .mockResolvedValueOnce({ page: 1, total: 2, data: [page] })
    .mockResolvedValueOnce({ page: 2, total: 2, data: [page] });
  await expect(
    runOwnerRecordReport(
      q,
      ownerRecordRequest(q)!,
      {
        permissions: [
          'ui.administrator',
          'legal-entity.aggregate.read',
          'reservations.read',
        ],
        branchIds: ['west'],
      },
      context,
      read,
    ),
  ).rejects.toThrow('REPORT_LIST_CHANGED');
});

it('scans all authorized contract pages even when the first yields no website order', async () => {
  const q = 'الان تعداد سفارش‌های وب‌سایت چنده؟';
  const read = vi
    .fn()
    .mockResolvedValueOnce({
      contracts: { page: 1, pageSize: 50, total: 51 },
      scannedContractIds: Array.from({ length: 50 }, (_, i) => String(i)),
      data: [],
    })
    .mockResolvedValueOnce({
      contracts: { page: 2, pageSize: 50, total: 51 },
      scannedContractIds: ['50'],
      data: [{ id: 'order', branchId: 'west', number: 'C-51', company: null }],
    });
  const a = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    actor,
    context,
    read,
  );
  expect(a.status).toBe('answer');
  expect(a.text).toContain('۱');
  expect(read).toHaveBeenLastCalledWith('/sales/website-order-report?page=2');
});

it.each([
  'الان تعداد پرداخت‌های خرید چنده؟',
  'الان تعداد پرداخت‌های تأمین‌کنندگان چنده؟',
])('uses only actual supplier transactions for %s', async (q) => {
  const read = vi.fn().mockResolvedValue({
    data: [
      { id: 'tx-1', branchId: 'west' },
      { id: 'tx-2', branchId: 'west' },
    ],
    observedAt: '2026-11-29T06:00:00.000Z',
  });
  const result = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    actor,
    context,
    read,
  );
  expect(read).toHaveBeenCalledWith('/finance/reports/supplier-transactions');
  expect(result).toMatchObject({
    status: 'answer',
    source: 'finance/reports/supplier-transactions',
    observedAt: '2026-11-29T06:00:00.000Z',
  });
  expect(result.text).toContain('۲');
});
it('shows the allocation row identities rather than a service or contract identifier', async () => {
  const q =
    'فهرست تخصیص‌های مسافر به پرواز رو بده؛ اگه بیشتر از ده مورده ده مورد اول رو به ترتیب شناسه با تعداد کل نشون بده.';
  const read = vi.fn().mockResolvedValue({
    data: [
      {
        id: 'contract',
        contractNumber: 'example',
        branchId: 'west',
        settlementStatus: 'UNPAID',
        balances: [],
        allocationRows: [{ id: 'allocation-b' }, { id: 'allocation-a' }],
      },
    ],
    meta: { page: 1, total: 1 },
  });
  const result = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    actor,
    context,
    read,
  );
  expect(read.mock.calls[0]?.[0]).toContain(
    'reportProjection=FLIGHT_ALLOCATIONS',
  );
  expect(result.text).toContain('allocation-a — example');
  expect(result.text.indexOf('allocation-a')).toBeLessThan(
    result.text.indexOf('allocation-b'),
  );
});

it('keeps proven issuer totals visible without assigning inaccessible rows to a company', async () => {
  const q = 'شرکت‌ها رو به ترتیب تعداد بیمه‌نامه‌های مسافرتی مرتب کن';
  const insurance = (id: string, contractId: string) => ({
    id,
    contractId,
    branchId: 'west',
    contractNumber: 'Q',
    policyNumber: null,
    status: 'ISSUED',
  });
  const contract = (
    id: string,
    issuerCompany: { id: string; persianName: string } | null,
  ) => ({
    id,
    contractNumber: 'Q',
    branchId: 'west',
    settlementStatus: 'UNPAID',
    issuerCompany,
    balances: [],
  });
  const read = vi
    .fn()
    .mockResolvedValueOnce({
      page: 1,
      count: 3,
      data: [
        insurance('p1', 'visible'),
        insurance('p2', 'no-issuer'),
        insurance('p3', 'unavailable'),
      ],
    })
    .mockResolvedValueOnce({
      data: [
        contract('visible', { id: 'c', persianName: 'شرکت نمونه' }),
        contract('no-issuer', null),
      ],
      meta: { page: 1, total: 2 },
    });
  const result = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    actor,
    context,
    read,
  );
  expect(result.status).toBe('partial');
  for (const line of [
    'شرکت نمونه — ۱',
    'بدون شرکت — ۱',
    'مالکیت شرکت نامشخص در منبع — ۱',
  ])
    expect(result.text).toContain(line);
  expect(result.text).not.toContain('unavailable');
  expect(read).toHaveBeenCalledTimes(2);
});

it('reads distinct contract/hotel pairs through the native register and retains the observation cutoff', async () => {
  const question = 'الان تعداد رزروهای هتل چنده؟';
  const row = {
    id: 'contract',
    contractNumber: 'example',
    branchId: 'west',
    settlementStatus: 'UNPAID',
    balances: [],
    confirmedAt: '2026-01-01T00:00:00.000Z',
    bookedHotels: [
      { hotelId: 'a', hotelNameSnapshot: 'نمونه' },
      { hotelId: 'b', hotelNameSnapshot: 'نمونه' },
    ],
  };
  const read = vi.fn().mockResolvedValue({
    data: [
      row,
      { ...row, id: 'future', confirmedAt: '2999-01-01T00:00:00.000Z' },
    ],
    meta: { page: 1, total: 2 },
  });
  const req = ownerRecordRequest(question)!;
  expect(req.subject).toBe('hotelReservations');
  const result = await runOwnerRecordReport(
    question,
    req,
    actor,
    context,
    read,
  );
  expect(result.status).toBe('answer');
  expect(result.text).toContain('۲');
  expect(result.source).toBe('sales/contracts (finalized hotels)');
  const query = new URL(read.mock.calls[0]?.[0], 'https://example.invalid')
    .searchParams;
  expect(query.get('reportProjection')).toBe('FINALIZED_HOTELS');
  expect(query.get('recordSet')).toBe('REGISTERED');
  expect(query.get('createdTo')).toBe(result.observedAt);
  const noEvidence = vi.fn().mockResolvedValue({
    data: [{ ...row, bookedHotels: undefined }],
    meta: { page: 1, total: 1 },
  });
  await expect(
    runOwnerRecordReport(question, req, actor, context, noEvidence),
  ).rejects.toThrow('INCOMPLETE_HOTEL_BOOKINGS');
});
