import { renderToStaticMarkup } from 'react-dom/server';
import type * as ReactModule from 'react';
import { expect, it, vi } from 'vitest';
import type { AuthenticatedActor } from '@nora/contracts';
import { SiteManagement } from './components/site-management';
const h = vi.hoisted(() => ({ states: [] as unknown[], index: 0 }));
vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useEffect: vi.fn(),
  useState: (value: unknown) => {
    const i = h.index++;
    if (!(i in h.states))
      h.states[i] = typeof value === 'function' ? value() : value;
    return [h.states[i], vi.fn()];
  },
}));
it.each([undefined, 'nss'] as const)(
  'renders dated period controls for site scope %s',
  (site) => {
    h.states = [
      'tours',
      [{ id: 'b', name: 'Branch' }],
      'b',
      [],
      '',
      [],
      [
        {
          id: 'float',
          name: 'Floating Antalya',
          branchId: 'b',
          destinationId: 'city',
          destinationIds: ['city'],
          canPublish: true,
          periods: ['2026-08-01', '2026-08-08'].map((date) => ({
            key: `dated:${date}:7`,
            startsOn: date,
            endsOn: '2026-08-15',
            nights: 7,
            monthly: null,
          })),
        },
      ],
      [],
      '',
      false,
      0,
      '',
      { city: 'Antalya' },
      '',
      '',
      '',
      '',
      '',
    ];
    h.index = 0;
    const html = renderToStaticMarkup(
      <SiteManagement
        site={site}
        actor={
          {
            branchIds: ['b'],
            permissions: ['ticket_catalog.manage'],
          } as AuthenticatedActor
        }
      />,
    );
    expect(html).toContain('<summary');
    expect(html).toMatch(
      /<summary[^>]*>.*Floating Antalya.*<strong[^>]*text-base[^>]*>شناور<\/strong>.*<\/summary>/,
    );
    expect(html).toContain('2026-08-01 — 2026-08-15');
    expect(html).toContain('2026-08-08 — 2026-08-15');
    expect(html).toContain('aria-label="شهر مقصد تور"');
    expect(html).toContain('aria-label="تور از تاریخ"');
    expect(html).toContain('aria-label="تور تا تاریخ"');
    expect(html.match(/type="checkbox"/g)).toHaveLength(site ? 2 : 8);
    if (site) expect(html).not.toContain('جهان باستان');
  },
);

it('limits both ticket cards and bulk selection to three stores without changing tour scope', () => {
  h.states = [
    'tickets',
    [{ id: 'b', name: 'Branch' }],
    'b',
    [],
    '',
    [],
    [],
    [
      {
        id: 'outbound',
        branchId: 'b',
        status: 'ACTIVE',
        originId: 'A',
        destinationId: 'B',
        carrierName: 'Test Air',
        serviceNumber: '9760',
        cabinClassCode: 'ECONOMY',
        departureAt: '2027-01-04T00:05:00Z',
        arrivalAt: '2027-01-04T03:00:00Z',
        remainingCapacity: 40,
        totalCapacity: 40,
        baseStandaloneSalePrice: {
          amount: '100',
          currencyCode: 'IRR',
          revision: 1,
        },
      },
    ],
    '',
    false,
    0,
    '',
    { A: 'Origin', B: 'Destination' },
    {},
    '',
    '',
    '',
    '',
    '',
  ];
  h.index = 0;
  const html = renderToStaticMarkup(
    <SiteManagement
      actor={
        {
          branchIds: ['b'],
          permissions: ['ticket_catalog.manage'],
        } as AuthenticatedActor
      }
    />,
  );
  expect(html).not.toContain('جهان آکادمی');
  expect(html.match(/name="publication-site"/g)).toHaveLength(3);
  expect(html.match(/data-selected="false"/g)).toHaveLength(3);
});
