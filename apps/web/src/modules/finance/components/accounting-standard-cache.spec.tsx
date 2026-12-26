import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/overlays';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountingStandardCodes } from './accounting-standard-mapping';
import { accountingApi } from '../api/accounting-api';

vi.mock('@/modules/iam/access-context', () => ({
  useAccessPermissions: () => ['finance.account.manage'],
  useRouteAccess: () => () => true,
  useTabAccess: () => () => true,
  useScreenAccess: () => () => true,
}));
afterEach(() => vi.restoreAllMocks());

describe('saved standard entity versions', () => {
  it('refreshes code and entity caches when the accounting workspace invalidates a saved standard', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
      },
    });
    const data = (version: number) => ({
      entities: [{ id: 'entity', rowId: 'metadata-row', title: 'QA', version }],
      entity: { id: 'entity', rowId: 'metadata-row', title: 'QA', version },
      codes: [],
      supported: true,
      mapped: [],
      unmapped: [],
    });
    const metadataKey = ['accounting', 'standard-entities', 'book', 'standard'];
    const codesKey = [
      'accounting',
      'standard-codes',
      'book',
      'standard',
      'entity',
    ];
    client.setQueryData(metadataKey, data(1));
    client.setQueryData(codesKey, data(1));
    client.setQueryData(['reporting', 'other'], { version: 1 });
    vi.spyOn(accountingApi, 'analytical').mockImplementation(
      async () => data(2) as never,
    );
    const wrap = (children: ReactNode) => (
      <QueryClientProvider client={client}>
        <TooltipProvider>{children}</TooltipProvider>
      </QueryClientProvider>
    );
    const html = renderToStaticMarkup(
      wrap(
        <AccountingStandardCodes
          bookId="book"
          standardId="standard"
          rowId="metadata-row"
          readonly={false}
          run={vi.fn()}
        />,
      ),
    );
    expect(html).not.toContain('ابتدا استاندارد را ذخیره');
    const active = client
      .getQueryCache()
      .getAll()
      .filter((q) => q.queryKey[0] === 'accounting');
    expect(active).toHaveLength(2);
    const unsubscribes = active.map((q) =>
      new QueryObserver(client, {
        ...q.options,
        queryKey: q.queryKey,
      }).subscribe(() => {}),
    );
    try {
      // The parent saves the metadata, so the persisted entity version advances.
      // Its existing invalidation must refresh both code and entity readers.
      await client.invalidateQueries({ queryKey: ['accounting'] });
      expect(client.getQueryData(codesKey)).toMatchObject({
        entity: { version: 2 },
      });
      expect(client.getQueryData(metadataKey)).toMatchObject({
        entities: [{ version: 2 }],
      });
      expect(client.getQueryState(['reporting', 'other'])?.isInvalidated).toBe(
        false,
      );
      expect(accountingApi.analytical).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribes.forEach((stop) => stop());
      client.clear();
    }
  });
});
