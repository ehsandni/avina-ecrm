import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { SalesReferences } from '../api/reference-refresh';
import { emptySalesForm, type SalesFormState } from '../model/sales-form';
import { ContractJourneySummary } from './contract-journey-summary';

const references: SalesReferences = {
  countries: [],
  cities: [],
  hotels: [],
  roomTypes: [],
  visaServices: [],
  banks: [],
  currencies: [],
  airlines: [],
};
function render(state: SalesFormState, step = 0, busy = false) {
  return renderToStaticMarkup(
    <ContractJourneySummary
      state={state}
      references={references}
      step={step}
      onEdit={vi.fn()}
      busy={busy}
    />,
  );
}
it('does not present a stale travel date or invented amount before services are chosen', () => {
  const html = render({ ...emptySalesForm, departureDate: '2099-12-20' });
  expect(html).not.toContain('2099-12-20');
  expect(html).toContain('پس از انتخاب خدمات');
  expect(html).toContain('در مرحلهٔ قیمت و پرداخت تکمیل می‌شود.');
  expect(html).not.toContain('<bdi>0</bdi>');
  expect(html).not.toContain('<details open');
});
it('reflects actual selected services and extra roles without conflating them with tour', () => {
  const html = render({
    ...emptySalesForm,
    serviceKinds: ['VISA', 'HOTEL'],
    additionalServices: ['CITY_TOUR', 'TOUR_GUIDE'],
    passengerComposition: { adults: 2, children: 1, infants: 1 },
    hotel: { ...emptySalesForm.hotel, checkIn: '2099-12-20' },
  });
  expect(html).toContain('<li>ویزا</li>');
  expect(html).toContain('<li>هتل</li>');
  expect(html).toContain('<li>گشت شهری</li>');
  expect(html).toContain('<li>راهنما</li>');
  expect(html).not.toContain('<li>تور</li>');
  expect(html).toContain('۴ نفر');
  expect(html).toContain('2099-12-20');
});
it('displays each entered currency separately and never submits or requests data', () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  try {
    const html = render({
      ...emptySalesForm,
      contractPrices: [
        { amount: '1000000', currencyCode: 'IRR' },
        { amount: '125.50', currencyCode: 'USD' },
        { amount: '75', currencyCode: 'EUR' },
        { amount: '', currencyCode: 'IRR' },
      ],
    });
    expect(html).toContain('<bdi>1,000,000</bdi>');
    expect(html).toContain('title="IRR">﷼</span>');
    expect(html).toContain('title="USD">$</span>');
    expect(html.match(/>\+<\/span>/g)).toHaveLength(4);
    expect(html).toContain('<bdi>125.50</bdi>');
    expect(html).toContain('<bdi>75</bdi>');
    expect(html).not.toContain('200.5');
    expect(html).not.toContain('type="submit"');
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});
it('offers return to route editing only in later stages and disables it while busy', () => {
  expect(render(emptySalesForm)).not.toContain('ویرایش مسیر و خدمات');
  expect(render(emptySalesForm, 1)).toContain('ویرایش مسیر و خدمات');
  const busy = render(emptySalesForm, 2, true);
  expect(busy).toMatch(
    /<button[^>]*disabled=""[^>]*>[\s\S]*?ویرایش مسیر و خدمات/,
  );
  expect(busy).not.toContain('type="submit"');
});

it('uses the approved tour start date when its overnight flight leaves on the previous UTC day', () => {
  const state: SalesFormState = {
    ...emptySalesForm,
    serviceKinds: ['TOUR'],
    departureDate: '2026-12-19',
    tour: {
      startsOn: '2026-12-20',
      package: { name: 'Synthetic tour' },
    } as NonNullable<SalesFormState['tour']>,
  };
  const html = render(state);
  expect(html).toContain('<bdi>2026-12-20</bdi>');
  expect(html).not.toContain('2026-12-19');
});
