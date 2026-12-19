import { describe, expect, it } from 'vitest';
import type { TourDepartureV1 } from '@nora/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { searchOptions } from '@/components/ui/search-combobox';
import { salesTourOptions } from './sales-tour-picker';
import { ContractTableScroll } from './contract-table-scroll';
const tour = (id: string, status = 'ACTIVE', remainingCapacity = 5) =>
  ({
    id,
    package: { name: 'تور رویال آنتالیا ' + id },
    startsOn: '2099-10-01',
    endsOn: '2099-10-05',
    outbound: { status, carrierName: 'Air Tour' },
    remainingCapacity,
  }) as unknown as TourDepartureV1;
describe('contract tour suggestions', () => {
  it('filters by actual route destinations, including secondary combined cities but never unrelated tours', () => {
    const single = {
      ...tour('single'),
      package: {
        name: 'Antalya',
        originId: 'tehran',
        destinationId: 'antalya',
      },
    } as TourDepartureV1;
    const combined = {
      ...tour('combined'),
      package: {
        ...single.package,
        details: {
          version: 1,
          isCombined: true,
          destinations: [
            { cityId: 'antalya', nights: 4 },
            { cityId: 'izmir', nights: 3 },
          ],
        },
      },
    } as TourDepartureV1;
    expect(
      salesTourOptions([single, combined], 2, {
        originId: 'tehran',
        destinationId: 'izmir',
      }).map((o) => o.value),
    ).toEqual(['combined']);
    expect(
      salesTourOptions([single, combined], 2, { destinationId: 'other' }),
    ).toEqual([]);
    expect(
      salesTourOptions([single, combined], 2, {
        originId: 'other',
        destinationId: 'antalya',
      }),
    ).toEqual([]);
    expect(
      salesTourOptions([single, { ...combined, isActive: false }], 2, {
        destinationId: 'izmir',
      }),
    ).toEqual([]);
  });
  it('offers all active suggestions and finds middle text beyond the visible rows', () => {
    const options = salesTourOptions(
      Array.from({ length: 12 }, (_, i) => tour(String(i))),
      2,
    );
    expect(searchOptions(options, '')).toHaveLength(12);
    expect(searchOptions(options, 'نتالیا 11').map((o) => o.value)).toEqual([
      '11',
    ]);
    expect(searchOptions(options, 'ir To')).toHaveLength(12);
  });
  it('excludes paused outward or return flights and disables insufficient capacity', () => {
    const back = {
      ...tour('back'),
      returning: { status: 'PAUSED' },
    } as unknown as TourDepartureV1;
    const options = salesTourOptions(
      [
        tour('active'),
        tour('paused', 'PAUSED'),
        back,
        tour('full', 'ACTIVE', 1),
      ],
      2,
    );
    expect(options.map((o) => o.value)).toEqual(['active', 'full']);
    expect(options[1]?.disabled).toBe(true);
  });
  it('renders both accessible RTL scrolling surfaces around one table', () => {
    const html = renderToStaticMarkup(
      <ContractTableScroll>
        <table>
          <tbody>
            <tr>
              <td>Contract</td>
            </tr>
          </tbody>
        </table>
      </ContractTableScroll>,
    );
    expect(html).toContain('اسکرول افقی بالای جدول قراردادها');
    expect(html).toContain('جدول قراردادها و اسکرول افقی پایین');
    expect(html.match(/<table>/g)).toHaveLength(1);
    expect(html.match(/dir="rtl"/g)).toHaveLength(2);
  });
});

it('finds Antalya with an unaccented Persian alef', () => {
  const options = salesTourOptions([tour('antalya')], 1);
  expect(searchOptions(options, 'انتالیا').map((o) => o.value)).toEqual([
    'antalya',
  ]);
});

it('hides draft tours but retains legacy and explicitly published definitions', () => {
  const draft = {
    ...tour('draft'),
    package: { ...tour('draft').package, publicationStatus: 'DRAFT' },
  } as TourDepartureV1;
  const published = {
    ...tour('published'),
    package: { ...tour('published').package, publicationStatus: 'PUBLISHED' },
  } as TourDepartureV1;
  expect(
    salesTourOptions([tour('legacy'), draft, published], 1).map((o) => o.value),
  ).toEqual(['legacy', 'published']);
});
