import { blankAgreementTerms } from '../model/agreement-terms';
import { hasFormFeedback } from '@/lib/form-feedback';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MasterDataRecord } from '@nora/contracts';

import { masterDataApi } from '@/modules/master-data/api/client';
import { refreshAuthenticatedSession } from '@/lib/auth-session';
import { agencyClient, B2bApiError } from './agency-client';

vi.mock('@/lib/environment', () => ({
  getPublicApiBaseUrl: () => 'http://localhost:4999/api/v1',
}));
vi.mock('@/lib/auth-session', () => ({ refreshAuthenticatedSession: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

describe('agency public Master Data adapter', () => {
  it('defers only the two requests combined by the agreement editor', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({ id: 'contract' }));
    const input = {
      branchId: 'branch',
      role: 'AGENCY' as const,
      requestId: 'save',
      terms: blankAgreementTerms(),
    };
    const submit = {
      branchId: 'branch',
      role: 'AGENCY' as const,
      requestId: 'send',
      version: 2,
      reason: 'review',
    };
    await agencyClient.saveAgreementTerms('org', input, 'contract', 'defer');
    await agencyClient.agreementAction(
      'org',
      'contract',
      'submit',
      submit,
      'defer',
    );
    await agencyClient.agreementAction('org', 'contract', 'submit', submit);
    await agencyClient.saveAgreementTerms('org', input);
    expect(fetch.mock.calls.map(([, init]) => hasFormFeedback(init))).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(
      fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body))),
    ).toEqual([input, submit, submit, input]);
  });

  it('keeps challenge, verify and verified contact in the dedicated no-store B2B namespace', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ challengeId: 'challenge' }), {
          status: 200,
        }),
    );
    const context = {
      registrationId: 'registration',
      branchId: 'branch',
      role: 'AGENCY' as const,
      organizationId: 'organization',
      phone: '09121234567',
    };
    await agencyClient.requestPhoneChallenge(context);
    expect(fetch).toHaveBeenLastCalledWith(
      'http://localhost:4999/api/v1/b2b/cooperation/phone-verification/challenges',
      expect.objectContaining({ method: 'POST', cache: 'no-store' }),
    );
    await agencyClient.verifyPhoneChallenge('challenge / id', {
      ...context,
      code: '123456',
    });
    expect(fetch).toHaveBeenLastCalledWith(
      'http://localhost:4999/api/v1/b2b/cooperation/phone-verification/challenges/challenge%20%2F%20id/verify',
      expect.objectContaining({ method: 'POST', cache: 'no-store' }),
    );
    await agencyClient.saveVerifiedContact({
      ...context,
      grant: 'grant',
      fullName: 'Synthetic',
    });
    expect(fetch).toHaveBeenLastCalledWith(
      'http://localhost:4999/api/v1/b2b/cooperation/phone-verification/contacts',
      expect.objectContaining({ method: 'POST', cache: 'no-store' }),
    );
  });

  it('loads CRM connections through the backend B2B query endpoint', async () => {
    const payload = {
      version: 1,
      organizationId: 'organization-id',
      branchId: 'branch-id',
      customers: [],
      contracts: [],
      payments: [],
      reservations: [],
      financeExposure: {
        status: 'UNAVAILABLE',
        reason: 'NO_EXPOSURE_SNAPSHOT',
      },
      unavailableSources: {},
      observedAt: '2026-09-12T00:00:00.000Z',
    } as const;
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify(payload), { status: 200 }),
      );

    await expect(
      agencyClient.crmConnections('organization-id', 'branch-id'),
    ).resolves.toEqual(payload);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:4999/api/v1/b2b/agencies/organization-id/crm-connections',
      expect.objectContaining({
        cache: 'no-store',
        credentials: 'include',
        headers: expect.objectContaining({ 'x-branch-id': 'branch-id' }),
      }),
    );
  });

  it('loads payment metadata only through the branch-bound B2B relation endpoint', async () => {
    const payload = {
      version: 1,
      organizationId: 'organization-id',
      branchId: 'branch-id',
      contractId: 'contract-id',
      payments: [],
      observedAt: '2026-10-03T00:00:00.000Z',
    } as const;
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify(payload), { status: 200 }),
      );

    await expect(
      agencyClient.crmPaymentDocuments(
        'organization-id',
        'contract-id',
        'branch-id',
      ),
    ).resolves.toEqual(payload);
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:4999/api/v1/b2b/agencies/organization-id/crm-connections/contracts/contract-id/payment-documents',
      expect.objectContaining({
        cache: 'no-store',
        credentials: 'include',
        headers: expect.objectContaining({ 'x-branch-id': 'branch-id' }),
      }),
    );
  });

  it('pins new contacts to the selected canonical organization', async () => {
    const create = vi
      .spyOn(masterDataApi, 'create')
      .mockResolvedValue({ data: {} as MasterDataRecord });
    await agencyClient.saveContact('selected', {
      organizationId: 'other',
      fullName: 'Synthetic contact',
    });
    expect(create).toHaveBeenCalledWith('organization-contacts', {
      values: { organizationId: 'selected', fullName: 'Synthetic contact' },
    });
  });

  it('retains the contact version and rejects moving a contact from another organization', async () => {
    const update = vi
      .spyOn(masterDataApi, 'update')
      .mockResolvedValue({ data: {} as MasterDataRecord });
    const record = {
      id: 'contact',
      version: 7,
      attributes: { organizationId: 'selected' },
    } as unknown as MasterDataRecord;
    await agencyClient.saveContact(
      'selected',
      { fullName: 'Synthetic contact' },
      record,
    );
    expect(update).toHaveBeenCalledWith('organization-contacts', 'contact', {
      values: { fullName: 'Synthetic contact', organizationId: 'selected' },
      version: 7,
    });
    expect(() => agencyClient.saveContact('other', {}, record)).toThrow(
      'متعلق',
    );
    expect(update).toHaveBeenCalledTimes(1);
  });
  it('preserves stable conflict codes and never replays conflicting writes', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'B2B_RATE_OVERLAP', message: 'هم‌پوشانی نرخ' },
        }),
        { status: 409 },
      ),
    );
    const result = agencyClient.createAgreedRate('id', {
      branchId: 'branch',
      serviceReference: 'HOTEL',
      title: 'Rate',
      kind: 'DISCOUNT_PERCENT',
      value: '5',
      validFrom: '2026-09-08',
    });
    await expect(result).rejects.toMatchObject({
      status: 409,
      code: 'B2B_RATE_OVERLAP',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403])(
    'keeps HTTP %i distinct from empty data',
    async (status) => {
      vi.mocked(refreshAuthenticatedSession).mockResolvedValue(null);
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('{}', { status }),
      );
      await expect(agencyClient.workspace('id')).rejects.toBeInstanceOf(
        B2bApiError,
      );
      await expect(agencyClient.workspace('id')).rejects.toMatchObject({
        status,
      });
    },
  );
  it('keeps corporate role filtering and ordering on the server', async () => {
    const list = vi.spyOn(masterDataApi, 'list').mockResolvedValue({
      data: [],
      meta: { page: 3, pageSize: 20, total: 0 },
    });
    await agencyClient.list({
      search: '',
      status: 'all',
      page: 3,
      pageSize: 20,
      role: 'CORPORATE_CUSTOMER',
      sortBy: 'name',
      sortDirection: 'asc',
    });
    expect(list).toHaveBeenCalledWith('organizations', {
      search: '',
      status: 'all',
      page: 3,
      pageSize: 20,
      organizationRole: 'CORPORATE_CUSTOMER',
      sortBy: 'name',
      sortDirection: 'asc',
    });
  });
  it('lists only canonical Organizations carrying the AGENCY role', async () => {
    const list = vi.spyOn(masterDataApi, 'list').mockResolvedValue({
      data: [],
      meta: { page: 2, pageSize: 20, total: 0 },
    });

    await agencyClient.list({
      search: 'سپهر',
      status: 'active',
      page: 2,
      pageSize: 20,
    });

    expect(list).toHaveBeenCalledWith('organizations', {
      search: 'سپهر',
      status: 'active',
      page: 2,
      pageSize: 20,
      organizationRole: 'AGENCY',
      sortBy: 'updatedAt',
      sortDirection: 'desc',
    });
  });

  it('loads masked contacts through the public scoped contact resource', async () => {
    const list = vi.spyOn(masterDataApi, 'list').mockResolvedValue({
      data: [],
      meta: { page: 1, pageSize: 100, total: 0 },
    });

    await agencyClient.contacts('organization-id');

    expect(list).toHaveBeenCalledWith('organization-contacts', {
      search: '',
      status: 'all',
      sortBy: 'name',
      sortDirection: 'asc',
      page: 1,
      pageSize: 100,
      organizationId: 'organization-id',
    });
  });
});
