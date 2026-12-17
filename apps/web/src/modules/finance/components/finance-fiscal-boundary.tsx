'use client';
import type { ReactNode } from 'react';
import { CompanyBalances } from './company-balances';
import { useAccessPermissions } from '@/modules/iam/access-context';
import { usePathname } from 'next/navigation';
import Link from '@/components/access-link';
import { useFinanceFiscalContext } from '../finance-fiscal-context';

export function financeRouteNeedsYear(path: string) {
  if (
    [
      '/finance',
      '/finance/accounting',
      '/finance/accounting/general-ledger',
    ].includes(path)
  )
    return false;
  if (
    path.startsWith('/finance/accounting/receipts-payments/online/') ||
    path.includes('/base-information') ||
    path.includes('/general-ledger/accounts')
  )
    return false;
  if (
    path === '/finance/accounting/taxpayer-system/settings' ||
    path === '/finance/accounting/tax-accounting/vat/quarterly-mappings' ||
    path ===
      '/finance/accounting/general-ledger/reports/legal-reports/mappings' ||
    path.includes('/taxpayer-system/seller')
  )
    return false;
  return path.startsWith('/finance/');
}
export function FinanceFiscalBoundary({ children }: { children: ReactNode }) {
  const fiscal = useFinanceFiscalContext();
  const path = usePathname();
  const permissions = useAccessPermissions();
  if (
    fiscal?.active &&
    !fiscal.loading &&
    fiscal.data?.isAggregate &&
    (path === '/finance' || path.startsWith('/finance/'))
  ) {
    const target = '/finance/accounting/general-ledger/reports/trial-balance';
    if (
      permissions?.includes('finance.journal.read') &&
      permissions.includes('legal-entity.aggregate.read')
    ) {
      if (
        [
          target,
          '/finance/accounting',
          '/finance/accounting/general-ledger',
          '/finance/accounting/general-ledger/reports/account-browser',
        ].includes(path)
      )
        return <CompanyBalances />;
      return (
        <section className="space-y-3 rounded-xl border bg-background p-5">
          <h2 className="font-bold">دفتر مرکزی · فقط مشاهده</h2>
          <Link className="text-primary underline" href={target}>
            مشاهدهٔ حساب‌های همهٔ شرکت‌ها
          </Link>
          <p className="text-sm">
            برای انجام عملیات مالی، شرکت صاحب عملیات را از بالای صفحه انتخاب
            کنید.
          </p>
        </section>
      );
    }
    return (
      <p role="status">
        برای مشاهدهٔ اطلاعات مالی، یک شرکت مجاز را از نوار بالا انتخاب کنید.
      </p>
    );
  }
  if (
    fiscal?.active &&
    !fiscal.loading &&
    (!fiscal.period || fiscal.data?.isAggregate) &&
    financeRouteNeedsYear(path)
  )
    return (
      <section role="status" className="space-y-3 rounded-lg border p-5">
        <p>
          {fiscal.data?.isAggregate
            ? 'برای مشاهدهٔ اطلاعات یک سال مالی، یک شرکت را از نوار بالا انتخاب کنید.'
            : 'سال مالی: تعریف نشده'}
        </p>
        <p className="text-sm text-muted-foreground">
          سال مالی را از نوار بالا انتخاب کنید یا سال مالی پیش‌فرض شرکت را مشخص
          کنید.
        </p>
        <Link
          className="text-primary underline"
          href="/finance/accounting/general-ledger/base-information/ledgers"
        >
          معرفی دفتر کل
        </Link>
      </section>
    );
  return children;
}
