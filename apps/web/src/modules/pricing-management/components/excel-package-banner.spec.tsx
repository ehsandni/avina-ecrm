import { renderToStaticMarkup } from 'react-dom/server';
import type * as ReactModule from 'react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { FloatingTourSaleRow } from '@nora/contracts';
import type * as UiModule from '@/components/ui';
import type { ExcelPackageGeneratorData } from '../model/excel-package-generator-data';
const state = vi.hoisted(() => ({
  open: false,
  selected: '0',
  data: undefined as ExcelPackageGeneratorData | undefined,
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useState: (value: unknown) => [
    typeof value === 'boolean' ? state.open : state.selected,
    () => {},
  ],
}));
vi.mock('./source-package-generator', () => ({
  SourcePackageGenerator: ({
    importData,
  }: {
    importData: ExcelPackageGeneratorData;
  }) => {
    state.data = importData;
    return <div data-generator />;
  },
}));
vi.mock('@/components/ui', async (original) => ({
  ...(await original<typeof UiModule>()),
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <>{children}</> : null,
  DialogContent: ({ children }: { children: ReactNode }) => (
    <section>{children}</section>
  ),
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: ReactNode }) => (
    <p>{children}</p>
  ),
}));
import { ExcelPackageBanner } from './excel-package-banner';
const row: FloatingTourSaleRow = {
  sourceRows: [1],
  startsOn: '2027-01-01',
  endsOn: '2027-01-08',
  nights: 7,
  stays: [
    {
      hotelId: 'h',
      hotelName: 'SAVED HOTEL',
      cityId: 'c',
      room: 'Standard',
      service: 'BB',
      location: '',
      nights: 7,
    },
  ],
  prices: { double: [{ currency: 'EUR', amount: '100' }] },
  commission: [],
};
const tour = { id: 'tour', name: 'Tour' };
beforeEach(() => {
  state.open = false;
  state.selected = '0';
  state.data = undefined;
});
it('only mounts the shared generator on demand with the selected period sale prices', () => {
  let html = renderToStaticMarkup(
    <ExcelPackageBanner tour={tour} rows={[row]} sourceId="saved:1" />,
  );
  expect(html).toContain('خروجی بنر');
  expect(state.data).toBeUndefined();
  state.open = true;
  state.selected = '1';
  html = renderToStaticMarkup(
    <ExcelPackageBanner
      tour={tour}
      rows={[
        row,
        {
          ...row,
          startsOn: '2027-02-01',
          endsOn: '2027-02-08',
          prices: { double: [{ currency: 'EUR', amount: '250' }] },
        },
      ]}
      sourceId="saved:1"
    />,
  );
  expect(html).toContain('انتخاب بازهٔ بنر');
  expect(state.data?.date).toBe('2027-02-01 — 2027-02-08');
  expect(state.data?.groups[0]?.prices.double?.parts[0]?.amount).toBe('250');
});
it('disables generation for stopped prices, empty catalogs and unsaved changes', () => {
  for (const props of [
    { rows: [] },
    { rows: [{ ...row, salesStopped: true }] },
    { rows: [row], disabled: true },
  ]) {
    expect(
      renderToStaticMarkup(
        <ExcelPackageBanner tour={tour} sourceId="saved" {...props} />,
      ),
    ).toContain('disabled=""');
  }
});
