import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const componentSource = readFileSync(
  join(
    process.cwd(),
    'src',
    'modules',
    'finance',
    'components',
    'finance-workspace.tsx',
  ),
  'utf8',
);
const coreSource = readFileSync(
  join(
    process.cwd(),
    'src',
    'modules',
    'finance',
    'components',
    'finance-core-workspace.tsx',
  ),
  'utf8',
);
const coreModelSource = readFileSync(
  join(process.cwd(), 'src', 'modules', 'finance', 'model', 'finance-core.ts'),
  'utf8',
);
const liveInboxSource = readFileSync(
  join(
    process.cwd(),
    'src',
    'modules',
    'finance',
    'components',
    'finance-inbox-live-workspace.tsx',
  ),
  'utf8',
);
const deliveryPanelSource = readFileSync(
  join(
    process.cwd(),
    'src',
    'modules',
    'finance',
    'components',
    'finance-delivery-panel.tsx',
  ),
  'utf8',
);
const formSource = readFileSync(
  join(
    process.cwd(),
    'src',
    'modules',
    'finance',
    'components',
    'finance-preview-form.tsx',
  ),
  'utf8',
);
const pageSource = readFileSync(
  join(process.cwd(), 'src', 'app', '(crm)', 'finance', 'page.tsx'),
  'utf8',
);
const inboxPageSource = readFileSync(
  join(process.cwd(), 'src', 'app', '(crm)', 'finance', 'requests', 'page.tsx'),
  'utf8',
);
const accountingNavigationSource = readFileSync(
  join(
    process.cwd(),
    'src',
    'modules',
    'finance',
    'components',
    'accounting-navigation-workspace.tsx',
  ),
  'utf8',
);
const accountingRouteSource = readFileSync(
  join(
    process.cwd(),
    'src',
    'app',
    '(crm)',
    'finance',
    'accounting',
    '[...slug]',
    'page.tsx',
  ),
  'utf8',
);

describe('finance workspace component contract', () => {
  it('makes selection and details explicit without removing current financial actions', () => {
    expect(liveInboxSource).toContain('فهرست درخواست‌ها');
    expect(liveInboxSource).toContain('جزئیات درخواست انتخاب‌شده');
    expect(liveInboxSource).toContain(
      'aria-controls="finance-request-details"',
    );
    expect(liveInboxSource).toContain('aria-pressed={active}');
    expect(liveInboxSource).toContain('بررسی درخواست');
    expect(liveInboxSource).not.toContain('scrollIntoView');
    expect(liveInboxSource).toContain('فرم درخواست مالی');
    expect(liveInboxSource).toContain('className={styles.requestDialog}');
    expect(liveInboxSource).toContain('className={styles.actionDialog}');
    for (const action of ['payTicket', 'paySupplier', 'decideReceipt']) {
      expect(liveInboxSource).toContain(`financeInboxApi.${action}`);
    }
    expect(liveInboxSource).not.toContain('financeInboxApi.recordTicketCost');
    expect(liveInboxSource).toContain(
      'expectedVersion: actionItem.sourceVersion',
    );
  });
  it('routes the finance page to the dedicated workspace', () => {
    expect(pageSource).toContain('AccountingNavigationWorkspace');
    expect(inboxPageSource).toContain('FinanceRequestInboxWorkspace');
    expect(pageSource).not.toContain('ModuleOverview');
  });

  it('provides collapsible accounting navigation connected to the operational workspace', () => {
    for (const label of [
      'دفتر کل',
      'اطلاعات پایه',
      'حساب‌ها',
      'اسناد',
      'عملیات پایان سال',
      'گزارش‌ها',
      'دریافت و پرداخت',
      'سامانه مودیان',
      'حسابداری مالیاتی',
    ]) {
      expect(accountingNavigationSource).toContain(label);
    }
    expect(accountingNavigationSource).toContain('بازکردن منوی حسابداری');
    expect(accountingNavigationSource).not.toContain(
      'گزارش پرداخت و دریافت روبی',
    );
    expect(accountingNavigationSource).not.toContain(
      'الگوهای تخصیص داخلی روبی',
    );
    expect(accountingNavigationSource).toContain('جمع‌کردن منوی حسابداری');
    expect(accountingNavigationSource).toContain(
      'group.sections.map((section) =>',
    );
    expect(accountingNavigationSource).toContain(
      'closedSections.includes(sectionId)',
    );
    expect(accountingNavigationSource).not.toContain('if (group.href)');
    expect(accountingNavigationSource).toContain('<AccountingWorkspace');
    expect(accountingNavigationSource).not.toContain('در انتظار تعریف جزئیات');
    expect(accountingNavigationSource).toContain('usePageBreadcrumbs');
    expect(accountingNavigationSource).not.toMatch(
      /fetch\(|financeInboxPreview/,
    );
    expect(accountingRouteSource).toContain('AccountingNavigationWorkspace');
  });

  it('separates accounting and the request inbox into independent pages', () => {
    expect(coreSource).toContain('FinanceAccountingWorkspace');
    expect(coreSource).toContain('FinanceRequestInboxWorkspace');
    expect(coreSource).toContain('title="حسابداری"');
    expect(coreSource).toContain('کارتابل درخواست‌ها');
    expect(coreSource).not.toContain('role="tablist"');
    expect(coreSource).toContain('درخت کدینگ حساب‌ها');
    expect(coreSource).toContain('گروه ← کل ← معین ← تفصیلی');
    expect(coreSource).toContain('حساب بانکی یا صندوق مقصد');
    expect(coreSource).toContain('حساب بانکی یا صندوق مبدأ');
    expect(coreSource).toContain('نام قرارداد');
    expect(coreSource).toContain('مانده فعلی قرارداد');
    expect(coreSource).toContain('کارگزار / تأمین‌کننده');
    expect(coreSource).toContain('افزودن پرداخت جزئی');
    expect(coreSource).toContain('حذف پرداخت');
    expect(coreSource).toContain('روش پرداخت');
    expect(coreModelSource).toContain('حواله بانکی');
    expect(coreSource).toContain("part.method === 'CHECK'");
    expect(coreSource).toContain('نرخ روز هر ۱');
    expect(coreSource).toContain('معادل ریالی با نرخ روز');
    expect(coreSource).toContain('سابقه دریافت‌های قرارداد');
    expect(coreSource).toContain('payment.exchangeRateToIrr');
    expect(coreSource).toContain('توضیح مالی (اختیاری)');
    expect(coreSource).toContain('فیش‌ها و مدارک همراه درخواست');
    expect(coreSource).toContain('فیشی همراه این درخواست ثبت نشده است.');
    expect(coreSource).not.toContain('label="Idempotency Key"');
    expect(coreSource).not.toContain('label="Version"');
    expect(coreSource).toContain('هیچ درخواست عملیاتی ثبت نمی‌شود');
    expect(coreSource).toContain('<FinanceInboxLiveWorkspace />');
    expect(coreSource).not.toContain('<FinanceDeliveryPanel />');
    expect(coreSource).not.toContain('#finance-document-delivery');
    const deliveryPage = readFileSync(
      join(process.cwd(), 'src/app/(crm)/finance/delivery/page.tsx'),
      'utf8',
    );
    expect(deliveryPage).toContain('<FinanceDeliveryPanel />');
    expect(deliveryPage).toContain('<PageHeader title="تحویل مدارک" />');
    expect(componentSource).not.toContain('<FinanceDeliveryPanel />');
    expect(coreSource).not.toContain('<InboxSpace />');
    expect(liveInboxSource).not.toContain('کارتابل درخواست‌ها');
    expect(liveInboxSource).not.toContain('مرکز کنترل مالی');
    expect(liveInboxSource).not.toContain('جریان کارتابل بر اساس واحد');
    expect(liveInboxSource).toContain('اولویت‌های نزدیک');
    expect(liveInboxSource).toContain('حساب‌های قابل استفاده');
    expect(liveInboxSource).not.toContain('Live sources');
    expect(liveInboxSource).not.toContain('عملیات مالی پس از فعال‌سازی');
    expect(liveInboxSource).toContain('origin');
    expect(liveInboxSource).toContain('تأیید دریافت');
    expect(liveInboxSource).toContain('واریز به حساب');
    expect(liveInboxSource).toContain('انتخاب حساب مقصد');
    expect(liveInboxSource).toContain("accountId: actionKind === 'APPROVE'");
    expect(liveInboxSource.replace(/\s+/g, ' ')).toContain(
      'account.branchId === actionItem?.branchReference',
    );
    expect(liveInboxSource).toContain('درخواست اصلاح');
    expect(liveInboxSource).toContain('ثبت پرداخت کارگزار');
    expect(liveInboxSource).toContain('حساب پرداخت‌کننده');
    expect(liveInboxSource).toContain('نرخ روز ارز به ریال');
    expect(liveInboxSource).toContain('مانده فعلی');
    expect(liveInboxSource).not.toContain('financeInboxPreviewRequests');
    expect(coreSource).toContain('<FinanceWorkspace />');
  });

  it('keeps customer document delivery independent from supplier purchases', () => {
    expect(deliveryPanelSource).toContain('کنترل مالی قرارداد');
    expect(deliveryPanelSource).toContain('مجوز تحویل مدارک به مشتری');
    expect(deliveryPanelSource).toContain('AFTER_RECEIPT');
    expect(deliveryPanelSource).toContain('FULL_SETTLEMENT');
    expect(deliveryPanelSource).toContain('MANAGER_EXCEPTION');
    expect(deliveryPanelSource).toContain('بخشی یا همهٔ شماره');
    expect(deliveryPanelSource).toContain('canApproveReservationDelivery');
    expect(deliveryPanelSource).toContain('صدور مجوز تحویل مدارک');
    expect(deliveryPanelSource).not.toContain(
      'وضعیت پرداخت هر خدمت این قرارداد',
    );
    expect(deliveryPanelSource).not.toContain('savePayment');
  });
  it('covers dashboard, filters, internal navigation and all preview states', () => {
    expect(componentSource).toContain('جست‌وجوی سراسری مالی');
    expect(componentSource).toContain('گروه‌های داخلی مالی');
    expect(componentSource).toContain('مانده بانک');
    expect(componentSource).toContain('مانده صندوق');
    expect(componentSource).toContain('حساب‌های دریافتنی');
    expect(componentSource).toContain('حساب‌های پرداختنی');
    expect(componentSource).toContain('چک نزدیک سررسید');
    expect(componentSource).toContain('سود قراردادهای نمونه');
    for (const state of ['preview', 'loading', 'empty', 'error', 'forbidden']) {
      expect(componentSource).toContain(state);
    }
  });

  it('provides create, view and edit forms for primary foundation scenarios', () => {
    for (const kind of [
      'JOURNAL',
      'RECEIPT',
      'PAYMENT',
      'CHECK',
      'INVOICE',
      'RELEASE',
    ]) {
      expect(formSource).toContain(kind);
    }
    expect(formSource).toContain('expectedVersion');
    expect(formSource).toContain('Idempotency Key');
    expect(formSource).toContain('Maker/Checker');
    expect(formSource).toContain('بررسی بدون ذخیره');
  });

  it('defines export routes but does not create fake files', () => {
    expect(componentSource).toContain(
      'financePreviewEndpointRoutes.excelExport',
    );
    expect(componentSource).toContain('financePreviewEndpointRoutes.pdfExport');
    expect(componentSource).toContain('هیچ فایل جعلی ساخته نمی‌شود');
    expect(componentSource).not.toMatch(/Blob|createObjectURL|download\s*=/);
  });

  it('labels decision gates and synthetic preview data', () => {
    expect(componentSource).toContain('نمونه طراحی و ذخیره‌نشده');
    for (const decision of [
      'DEC-OPEN-001',
      'DEC-OPEN-004',
      'DEC-OPEN-005',
      'DEC-OPEN-016',
    ]) {
      expect(componentSource).toContain(decision);
    }
  });
});

it('keeps receipt summary and profit keys distinct during inbox refreshes', () => {
  const keys = [
    ...liveInboxSource.matchAll(
      /<(ContractFinancialSummary|ContractProfit|FinanceRequestReceipts)\s+key=\{`([^:]+):/g,
    ),
  ].map((match) => match[2]);
  expect(new Set(keys).size).toBe(3);
  expect(liveInboxSource.match(/<ContractFinancialSummary\s/g)).toHaveLength(1);
});
