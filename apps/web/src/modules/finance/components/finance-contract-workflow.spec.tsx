import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FinanceContractWorkflowView } from '@nora/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { FinanceContractWorkflowPanel } from './finance-contract-workflow';

vi.mock('@/modules/iam/access-context', () => ({
  useRouteAccess: () => () => true,
  useAccessPermissions: () => ['finance.read', 'finance.request.manage'],
}));
vi.mock('../finance-fiscal-context', () => ({
  useFinanceFiscalContext: () => ({ key: 'book', loading: false }),
}));

function panel(
  eligible: boolean,
  status: FinanceContractWorkflowView['guaranteeStatus'],
) {
  const client = new QueryClient();
  const view: FinanceContractWorkflowView = {
    version: 2,
    contractId: 'contract',
    branchId: 'branch',
    fingerprint: 'version',
    bookId: 'book',
    contractVersion: 1,
    canRegisterGuarantees: eligible,
    reservationAllowed: true,
    issueAllowed: false,
    releaseAllowed: false,
    cancellationAuthorized: false,
    guaranteeStatus: status,
    deadlineAt: null,
    originalsReceivedOnTime: false,
    balances: [],
    blockers: [],
    authorizations: [],
    checkSources: [],
    collectionAccounts: [],
    checks: [],
  };
  client.setQueryData(['finance-contract-workflow', 'book', 'contract'], {
    data: view,
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <FinanceContractWorkflowPanel contractId="contract" />
    </QueryClientProvider>,
  );
}

describe('finance contract guarantees', () => {
  it('lets Finance add a guarantee to an eligible agreement and separates issuance from reservation', () => {
    const html = panel(true, 'IMAGES_PENDING');
    expect(html).toMatch(/<button(?![^>]*\sdisabled=)[^>]*>افزودن چک<\/button>/);
    expect(html).toContain('رزرواسیون مجاز');
    expect(html).toContain('صدور مدارک در انتظار تأیید');
    expect(html).toContain('تحویل مدارک قفل');
  });
  it('shows a rejected guarantee as requiring correction and prevents opening another set', () => {
    const html = panel(false, 'CORRECTION_REQUIRED');
    expect(html).toContain('تضمین نیازمند اصلاح است');
    expect(html).toMatch(/<button[^>]*\sdisabled=[^>]*>افزودن چک<\/button>/);
  });
});
