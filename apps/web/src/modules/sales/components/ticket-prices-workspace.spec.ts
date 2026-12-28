import { writeFileSync } from 'node:fs';
import { createElement } from 'react';
import type * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  values: null as unknown[] | null,
  index: 0,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const index = state.index++;
      return actual.useState(
        state.values && index < state.values.length
          ? state.values[index]
          : initial,
      );
    },
  };
});
vi.mock('@/modules/ticket-catalog/api/tours', () => ({ toursApi: {} }));
vi.mock('@/modules/ticket-catalog/api/references', () => ({
  listActiveCurrencyReferences: vi.fn(),
  listReferences: vi.fn(),
}));
import {
  TicketPricesWorkspace,
  TicketPriceRoute,
  clampTierSeatCount,
} from './ticket-prices-workspace';
describe('ticket price workspace', () => {
  it('renders shared filters and the pair editor before the separated lists', () => {
    state.values = null;
    state.index = 0;
    const html = renderToStaticMarkup(createElement(TicketPricesWorkspace));
    for (const text of [
      'قیمت گذاری پرواز',
      'مبدأ',
      'مقصد سفر',
      'نوع بلیت',
      'وضعیت قیمت پایه',
      'فهرست قیمت‌گذاری بلیت‌ها',
      'قیمت کل رفت‌وبرگشت',
      'نام مقصد فروش',
      'خلاصه قیمت‌گذاری بلیط‌ها',
    ])
      expect(html).toContain(text);
    expect(html.indexOf('round-trip-price-editor')).toBeLessThan(
      html.indexOf('فهرست قیمت‌گذاری بلیت‌ها'),
    );
    expect(html).not.toContain('قیمت‌های رفت‌وبرگشت ثبت‌شده');
  });
  it('renders both cabin prices and their own capacities below the same flight', () => {
    const base = {
      id: 'economy',
      branchId: 'branch',
      originId: 'a',
      destinationId: 'b',
      departureAt: '2099-01-01T10:00:00Z',
      arrivalAt: '2099-01-01T12:00:00Z',
      carrierName: 'Air',
      serviceNumber: '12',
      cabinClassCode: 'ECONOMY',
      totalCapacity: 20,
      remainingCapacity: 20,
      status: 'ACTIVE',
      version: 1,
      standaloneSalePrice: { amount: '100', currencyCode: 'IRR', revision: 1 },
    };
    const business = {
      ...base,
      id: 'business',
      cabinClassCode: 'BUSINESS',
      totalCapacity: 5,
      remainingCapacity: 5,
      standaloneSalePrice: { amount: '300', currencyCode: 'IRR', revision: 1 },
    };
    state.values = [
      [business, base],
      [],
      '',
      '',
      {},
      {},
      ['IRR'],
      { a: 'Origin', b: 'Destination' },
      '',
      '',
      '',
      'ALL',
      '',
      '',
      '',
      '',
      { amount: '', currencyCode: 'IRR' },
      false,
      false,
      '',
      '',
      '',
    ];
    state.index = 0;
    const html = renderToStaticMarkup(createElement(TicketPricesWorkspace));
    const articles = html.match(/<article[\s\S]*?<\/article>/g)!;
    expect(articles).toHaveLength(2);
    expect(articles[0]).toContain('اکونومی');
    expect(articles[0]).toContain('۲۰');
    expect(html).toContain('درصد مجموعه برای economy');
    expect(html).toContain('100 IRR');
    expect(articles[1]).toContain('بیزینس');
    expect(articles[1]).toContain('۵');
    expect(html).toContain('درصد مجموعه برای business');
    expect(html).toContain('300 IRR');
    state.values = null;
  });
  it('renders compact pair and single rows with a shared destination editor, persisted percentages and exact net prices', () => {
    const base = {
      version: 1,
      branchId: 'branch',
      originId: 'tehran',
      destinationId: 'antalya',
      departureAt: '2099-01-01T10:00:00Z',
      arrivalAt: '2099-01-01T13:00:00Z',
      carrierName: 'ایران ایرتور',
      serviceNumber: '4512',
      cabinClassCode: 'ECONOMY',
      totalCapacity: 50,
      remainingCapacity: 49,
      status: 'ACTIVE',
    };
    const offers = [
      {
        ...base,
        id: 'out',
        standaloneSalePrice: {
          amount: '10000000',
          currencyCode: 'IRR',
          revision: 1,
        },
        roundTripSalePrices: [
          {
            returnOfferId: 'back',
            amount: '25000000',
            baseAmount: '25000000',
            currencyCode: 'IRR',
            revision: 1,
          },
        ],
        saleCommissions: [
          {
            returnOfferId: null,
            salePriceTargetId: 'partner',
            revision: 1,
            percent: '3',
            amount: '9700000',
            currencyCode: 'IRR',
          },
          {
            returnOfferId: 'back',
            salePriceTargetId: 'partner',
            revision: 1,
            percent: '4',
            amount: '24000000',
            currencyCode: 'IRR',
          },
        ],
      },
      {
        ...base,
        id: 'back',
        totalCapacity: 45,
        originId: 'antalya',
        destinationId: 'tehran',
        departureAt: '2099-01-08T10:00:00Z',
        serviceNumber: '4513',
        roundTripSalePrices: [],
      },
    ];
    state.values = [
      offers,
      [
        {
          id: 'partner',
          branchId: 'branch',
          name: 'علی‌بابا',
          code: 'PARTNER',
          isActive: true,
          version: 1,
        },
        {
          id: 'another-branch',
          branchId: 'branch-2',
          name: 'علی بابا',
          code: 'PARTNER',
          isActive: true,
          version: 1,
        },
        {
          id: 'other-target',
          branchId: 'branch',
          name: 'جهان باستان',
          code: 'OTHER',
          isActive: true,
          version: 1,
        },
      ],
      '',
      '',
      {
        out: {
          amount: '10000000',
          currencyCode: 'IRR',
          tiers: [{ seatCount: 50, amount: '10000000' }],
        },
        'out:back': {
          amount: '25000000',
          currencyCode: 'IRR',
          tiers: [
            { seatCount: 15, amount: '25000000' },
            { seatCount: 30, amount: '26000000' },
          ],
        },
      },
      {},
      ['IRR', 'EUR'],
      { tehran: 'تهران', antalya: 'آنتالیا' },
      '',
      '',
      '',
      'ALL',
      '',
      '',
      '',
      '',
      { amount: '', currencyCode: 'IRR' },
      false,
      '',
      '',
      '',
    ];
    state.index = 0;
    state.values[3] = 'علیبابا';
    const html = renderToStaticMarkup(createElement(TicketPricesWorkspace));
    expect(html.match(/<article /g)).toHaveLength(3);
    expect(html.match(/data-route-end="origin"/g)).toHaveLength(3);
    expect(html).toContain('<bdi>تهران</bdi>');
    expect(html).toContain('<bdi>آنتالیا</bdi>');
    const roundTrips = html.match(
      /<section[^>]*aria-labelledby="ticket-prices-roundtrip"[\s\S]*?<\/section>/,
    )?.[0];
    const oneWays = html.match(
      /<section[^>]*aria-labelledby="ticket-prices-oneway"[\s\S]*?<\/section>/,
    )?.[0];
    expect(roundTrips).toContain('بلیت‌های رفت‌وبرگشت');
    expect(roundTrips?.match(/<article /g)).toHaveLength(1);
    expect(roundTrips).not.toContain('aria-label="یک‌طرفه ');
    expect(oneWays).toContain('بلیت‌های یک‌طرفه');
    expect(oneWays?.match(/<article /g)).toHaveLength(2);
    expect(oneWays).not.toContain('aria-label="رفت‌وبرگشت ');
    expect(html.match(/کپی درصد برای این مقصد/g)).toHaveLength(2);
    expect(html.match(/aria-label="قیمت مقصدهای فروش"/g)).toHaveLength(1);
    expect(roundTrips).not.toContain('ثبت درصد');
    expect(oneWays).not.toContain('ثبت درصد');
    expect(html).toContain('ثبت درصد علی‌بابا');
    expect(html).not.toContain('ثبت درصد جهان باستان');
    expect(html.match(/حذف مقصد علی‌بابا/g)).toHaveLength(1);
    expect(html).toContain('9,700,000 IRR');
    expect(html).toContain('24,000,000 IRR');
    expect(html.indexOf('aria-label="قیمت مقصدهای فروش"')).toBeLessThan(
      html.indexOf('ثبت قیمت پایه'),
    );
    expect(html).toContain('value="3"');
    expect(html).toContain('value="4"');
    expect(html).toContain('بلیط برگشت');
    expect(html).not.toContain('پس از ثبت قیمت پایه');
    expect(html).not.toContain('ارز هر سه گروه یکسان است');
    expect(html).toContain('پرواز بزرگسال');
    expect(html).toContain('پرواز کودک');
    expect(html).toContain('پرواز نوزاد');
    expect(html).toContain('max="15"');
    expect(html).toContain('max="30"');
    expect(html).toContain('ظرفیت تکمیل شده');
    expect(
      clampTierSeatCount(
        '46',
        [
          { seatCount: 15, amount: '1' },
          { seatCount: 30, amount: '2' },
        ],
        0,
        45,
      ),
    ).toBe(15);
    if (process.env.TICKET_PRICE_VISUAL_QA_PATH)
      writeFileSync(process.env.TICKET_PRICE_VISUAL_QA_PATH, html);
    const firstOffer = offers[0];
    if (firstOffer && 'saleCommissions' in firstOffer)
      firstOffer.saleCommissions.forEach((rule) => {
        rule.percent = '100';
        rule.amount = '0';
      });
    state.index = 0;
    const hiddenHtml = renderToStaticMarkup(
      createElement(TicketPricesWorkspace),
    );
    expect(hiddenHtml.match(/>عدم نمایش</g)).toHaveLength(2);
    expect(hiddenHtml).not.toContain('>0 IRR<');
    state.values[11] = 'ROUNDTRIP';
    state.index = 0;
    const pairsOnly = renderToStaticMarkup(
      createElement(TicketPricesWorkspace),
    );
    expect(pairsOnly.match(/<article /g)).toHaveLength(1);
    expect(pairsOnly).toContain('aria-labelledby="ticket-prices-roundtrip"');
    expect(pairsOnly).not.toContain('aria-labelledby="ticket-prices-oneway"');
    state.values[11] = 'ONEWAY';
    state.index = 0;
    const singlesOnly = renderToStaticMarkup(
      createElement(TicketPricesWorkspace),
    );
    expect(singlesOnly.match(/<article /g)).toHaveLength(2);
    expect(singlesOnly).not.toContain(
      'aria-labelledby="ticket-prices-roundtrip"',
    );
    expect(singlesOnly).toContain('aria-labelledby="ticket-prices-oneway"');
    state.values = null;
  }, 15_000);
});

it('isolates both route endpoints and labels origin/destination in canonical order for Persian and Latin names', () => {
  for (const [origin, destination] of [
    ['تهران', 'آنتالیا'],
    ['Tehran', 'Antalya'],
  ]) {
    const html = renderToStaticMarkup(
      createElement(TicketPriceRoute, {
        origin: origin!,
        destination: destination!,
      }),
    );
    expect(html).toContain('dir="rtl"');
    expect(html.indexOf('data-route-end="origin"')).toBeLessThan(
      html.indexOf('data-route-end="destination"'),
    );
    expect(html).toContain('<bdi>' + origin + '</bdi>');
    expect(html).toContain('<bdi>' + destination + '</bdi>');
    expect(html).toContain('مبدأ');
    expect(html).toContain('مقصد');
  }
});
