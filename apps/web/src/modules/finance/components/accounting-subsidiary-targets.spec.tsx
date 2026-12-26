import { renderToStaticMarkup } from 'react-dom/server';
import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { AccountingSnapshotV1 } from '@nora/contracts';
import { TooltipProvider } from '@/components/ui/overlays';
import { AccountingSubsidiaryMapping } from './accounting-subsidiary-mapping';
import { accountingApi } from '../api/accounting-api';
vi.mock('@/modules/legal-entities/components/legal-entity-context', () => ({
  useLegalEntityContext: () => ({ context: { selection: 'CURRENT' } }),
}));
vi.mock('@/modules/iam/access-context', () => ({
  useAccessPermissions: () => ['finance.account.manage'],
  useRouteAccess: () => () => true,
  useTabAccess: () => () => true,
  useScreenAccess: () => () => true,
}));
describe('cross-company subsidiary selection', () => {
  it('renders the saved destination and refreshes it through the authorized directory instead of foreign snapshots', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: Infinity, staleTime: Infinity },
      },
    });
    const data = [
      {
        book: { id: 'target-book', title: 'Destination ledger' },
        accounts: [
          {
            id: 'target',
            bookId: 'target-book',
            code: '991001',
            title: 'QA target',
            level: 'SUBSIDIARY',
            active: true,
            attributes: {},
          },
        ],
        details: [],
      },
    ];
    const key = ['accounting', 'mapping-targets', 'source-book', 'CURRENT'];
    client.setQueryData(key, data);
    const directory = vi
      .spyOn(accountingApi, 'subsidiaryMappingTargets')
      .mockResolvedValue(data as never);
    const snapshot = vi.spyOn(accountingApi, 'snapshot');
    const book = {
      book: { id: 'source-book' },
      accounts: [
        {
          id: 'source',
          code: '991001',
          title: 'QA source',
          level: 'SUBSIDIARY',
          attributes: {},
          active: true,
        },
      ],
      details: [],
      subsidiaryMappings: [
        {
          id: 'mapping',
          version: 1,
          sourceAccountId: 'source',
          targetAccountId: 'target',
        },
      ],
    } as unknown as AccountingSnapshotV1;
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <AccountingSubsidiaryMapping book={book} busy={false} run={vi.fn()} />
        </TooltipProvider>
      </QueryClientProvider>,
    );
    expect(html).toContain('QA target (Destination ledger)');
    const query = client.getQueryCache().find({ queryKey: key })!;
    const stop = new QueryObserver(client, {
      ...query.options,
      queryKey: query.queryKey,
    }).subscribe(() => {});
    try {
      await client.invalidateQueries({ queryKey: ['accounting'] });
      expect(directory).toHaveBeenCalledWith('source-book');
      expect(snapshot).not.toHaveBeenCalled();
    } finally {
      stop();
      client.clear();
      vi.restoreAllMocks();
    }
  });
});
