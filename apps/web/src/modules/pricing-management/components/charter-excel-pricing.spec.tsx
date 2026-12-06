import { renderToStaticMarkup } from 'react-dom/server';
import type * as ReactModule from 'react';
import type { ComponentProps } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { FloatingTourSaleRow } from '@nora/contracts';
import type { ExcelPackageBanner } from './excel-package-banner';
import { CharterExcelPricing } from './charter-excel-pricing';

const h = vi.hoisted(() => ({
  states: [] as unknown[],
  index: 0,
  banners: [] as ComponentProps<typeof ExcelPackageBanner>[],
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useEffect: vi.fn(),
  useState: (initial: unknown) => {
    const i = h.index++;
    return [i in h.states ? h.states[i] : initial, () => {}];
  },
}));
vi.mock('@/lib/environment', () => ({ getPublicApiBaseUrl: () => '/api/v1' }));
vi.mock('./excel-package-banner', () => ({
  ExcelPackageBanner: (props: ComponentProps<typeof ExcelPackageBanner>) => {
    h.banners.push(props);
    return <button>خروجی بنر</button>;
  },
}));
const row: FloatingTourSaleRow = {
  sourceRows: [2],
  startsOn: '2027-01-01',
  endsOn: '2027-01-08',
  nights: 7,
  stays: [
    {
      hotelId: 'hotel',
      hotelName: 'SAVED HOTEL',
      cityId: 'city',
      room: 'Standard',
      service: 'BB',
      location: '',
      nights: 7,
    },
  ],
  prices: { double: [{ currency: 'EUR', amount: '123.4567' }] },
  commission: [],
};
const props = {
  tour: {
    id: 'departure',
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    remainingCapacity: 5,
    outbound: { serviceNumber: '9702' },
    package: { id: 'tour', name: 'Charter tour' },
  },
  session: { user: { permissions: [] } },
} as unknown as ComponentProps<typeof CharterExcelPricing>;
beforeEach(() => {
  h.states = [];
  h.index = 0;
  h.banners = [];
});
it('sends preview and saved charter sale rows directly to the shared banner action', () => {
  const previewRows = [row];
  const publishedRows = [
    {
      ...row,
      prices: { double: [{ currency: 'EUR' as const, amount: '250' }] },
    },
  ];
  h.states = [
    true,
    undefined,
    {},
    { digest: 'preview-digest', rows: previewRows, hotelMatches: [] },
    { version: 4, rows: publishedRows },
    '',
    false,
  ];
  const html = renderToStaticMarkup(<CharterExcelPricing {...props} />);
  expect(html.match(/خروجی بنر/g)).toHaveLength(2);
  expect(h.banners.map((p) => p.sourceId)).toEqual([
    'departure:preview:preview-dige',
    'departure:charter:4',
  ]);
  expect(h.banners[0]?.rows).toBe(previewRows);
  expect(h.banners[1]?.rows).toBe(publishedRows);
  expect(h.banners.every((p) => p.tour === props.tour.package)).toBe(true);
});
it('keeps charter banner actions disabled while prices are being submitted', () => {
  h.states = [
    true,
    undefined,
    {},
    undefined,
    { version: 4, rows: [row] },
    '',
    true,
  ];
  renderToStaticMarkup(<CharterExcelPricing {...props} />);
  expect(h.banners[0]?.disabled).toBe(true);
});

it('asks for nights and each combined destination and downloads the matching template', () => {
  h.states = [
    true,
    undefined,
    {},
    undefined,
    undefined,
    '',
    false,
    { mode: 'DATED', nights: 7, combined: true, destinationNights: [2, 2, 3] },
  ];
  const html = renderToStaticMarkup(
    <CharterExcelPricing
      {...props}
      session={{
        ...props.session,
        user: {
          ...props.session.user,
          permissions: ['package_pricing.period.manage'],
        },
      }}
    />,
  );
  expect(html).toContain('تعداد شب اقامت');
  expect(html).toContain('تعداد شب مقصد 3');
  expect(html).toContain('destinationCount=3');
  expect(html).toContain('تور ترکیبی با قیمت مشترک اقامت‌ها');
});

it('opens saved prices directly and exposes their amount fields to pricing managers', () => {
  h.states = [false, undefined, {}, undefined, { version: 4, rows: [row] }];
  const html = renderToStaticMarkup(
    <CharterExcelPricing
      {...props}
      session={{
        ...props.session,
        user: {
          ...props.session.user,
          permissions: ['package_pricing.period.manage'],
        },
      }}
    />,
  );
  expect(html).toContain('قیمت فروش چارتر ثبت شد');
  expect(html).toContain('inputMode="decimal"');
  expect(html).toContain('value="123.4567"');
});
