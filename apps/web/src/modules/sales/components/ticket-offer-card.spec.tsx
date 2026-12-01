import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { TicketOfferV1 } from '@nora/contracts';
import {
  TicketOfferCard,
  ticketDisplayTime,
  ticketDuration,
} from './ticket-offer-card';

const offer: TicketOfferV1 = {
  id: 'synthetic',
  version: 1,
  branchId: 'test',
  originId: 'origin',
  destinationId: 'destination',
  departureAt: '2026-09-10T20:00:00Z',
  arrivalAt: '2026-09-10T23:15:00Z',
  carrierName: 'Test Airline',
  serviceNumber: 'TEST-1',
  cabinClassCode: 'ECONOMY',
  totalCapacity: 20,
  remainingCapacity: 12,
  status: 'ACTIVE',
};
describe('readable sales ticket card', () => {
  it.each(['FLOATING', 'COMPANY', 'API'] as const)(
    'shows the registered supply type %s, including on selected cards',
    (supplyType) => {
      const label = { FLOATING: 'شناور', COMPANY: 'چارتر', API: 'سامانه‌ای' }[
        supplyType
      ];
      for (const selected of [false, true]) {
        const html = renderToStaticMarkup(
          <TicketOfferCard
            offer={{ ...offer, supplyType }}
            selected={selected}
            onSelect={vi.fn()}
          />,
        );
        expect(html).toContain(`>${label}</span>`);
        expect(html).toContain(`، ${label}،`);
      }
    },
  );
  it('allows an unpriced contract ticket while still enforcing seat capacity', () => {
    const render = (requiredSeats: number) =>
      renderToStaticMarkup(
        <TicketOfferCard
          offer={offer}
          requiredSeats={requiredSeats}
          selected={false}
          requireStandaloneFare={false}
          onSelect={vi.fn()}
        />,
      );
    expect(render(12)).not.toContain('disabled=""');
    expect(render(13)).toContain('disabled=""');
  });
  it.each([
    [2, 12],
    [12, 2],
  ])(
    'limits round trips by both remaining capacities (%s/%s)',
    (outboundSeats, returnSeats) => {
      const render = (requiredSeats: number) =>
        renderToStaticMarkup(
          <TicketOfferCard
            offer={{ ...offer, remainingCapacity: returnSeats }}
            roundTripOutbound={{ ...offer, remainingCapacity: outboundSeats }}
            selected={false}
            requiredSeats={requiredSeats}
            onSelect={vi.fn()}
          />,
        );
      expect(render(3)).toContain('disabled=""');
      expect(render(3)).not.toContain('قابل‌فروش رفت‌وبرگشت');
      expect(render(2)).not.toContain('disabled=""');
    },
  );
  it('keeps standalone fare validation and shows an available fare', () => {
    const render = (value: TicketOfferV1) =>
      renderToStaticMarkup(
        <TicketOfferCard
          offer={value}
          selected={false}
          requireStandaloneFare
          onSelect={vi.fn()}
        />,
      );
    expect(render(offer)).toContain('disabled=""');
    expect(render(offer)).toContain('قیمت فروش تکی ثبت نشده');
    const priced = render({
      ...offer,
      standaloneSalePrice: {
        amount: '2500000',
        currencyCode: 'IRR',
        revision: 1,
      },
    });
    expect(priced).not.toContain('disabled=""');
    expect(priced).toContain('2500000 ﷼');
  });
  it.each([true, false])(
    'shows both dates prominently while keeping times compact (selected=%s)',
    (selected) => {
      const html = renderToStaticMarkup(
        <TicketOfferCard
          offer={offer}
          selected={selected}
          onSelect={vi.fn()}
        />,
      );
      const dates = html.match(/<time[^>]*>/g) ?? [];
      expect(dates).toHaveLength(2);
      for (const date of dates) {
        expect(date).toContain('text-base font-bold leading-5 text-foreground');
        expect(date).toContain('break-words');
        expect(date).not.toContain('opacity');
        expect(date).not.toContain('truncate');
      }
      const times = html.match(/<strong dir="ltr"[^>]*>/g) ?? [];
      expect(times).toHaveLength(2);
      for (const time of times) {
        expect(time).toContain('text-sm font-semibold');
        expect(time).not.toContain('text-2xl');
      }
      expect(dates[0]).toContain(offer.departureAt);
      expect(dates[1]).toContain(offer.arrivalAt);
    },
  );
  it('separates departure and arrival with the actual route and selected state', () => {
    const html = renderToStaticMarkup(
      <TicketOfferCard
        offer={offer}
        selected
        onSelect={vi.fn()}
        originLabel="تهران"
        destinationLabel="آنتالیا"
      />,
    );
    for (const text of [
      'تهران',
      'آنتالیا',
      'حرکت',
      'رسیدن',
      'Test Airline',
      'TEST-1',
      'انتخاب‌شده',
      'aria-pressed="true"',
      'ring-primary/20',
    ])
      expect(html).toContain(text);
    expect(html).not.toContain('مانده');
    expect(html).not.toContain('ظرفیت کل');
    expect(html).not.toContain('قیمت');
  });
  it('uses fixed Tehran times without seconds and shows overnight arrival date', () => {
    expect(ticketDisplayTime(offer.departureAt).time).toBe('۲۳:۳۰');
    expect(ticketDisplayTime(offer.arrivalAt).time).toBe('۰۲:۴۵');
    expect(ticketDisplayTime(offer.departureAt).date).not.toBe(
      ticketDisplayTime(offer.arrivalAt).date,
    );
    expect(ticketDuration(offer)).toBe('۳ ساعت و ۱۵ دقیقه');
  });
  it('keeps an unselected offer keyboard selectable and real cabin unchanged', () => {
    const html = renderToStaticMarkup(
      <TicketOfferCard offer={offer} selected={false} onSelect={vi.fn()} />,
    );
    expect(html).toContain('type="button"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('اکونومی');
    expect(html).not.toContain('بیزینس');
  });
  it('disables an offer whose remaining seats are below the passenger count', () => {
    const html = renderToStaticMarkup(
      <TicketOfferCard
        offer={{ ...offer, remainingCapacity: 2 }}
        selected={false}
        requiredSeats={3}
        onSelect={vi.fn()}
      />,
    );
    expect(html).toContain('disabled=""');
    expect(html).toContain('برای ۳ صندلی کافی نیست');
  });
});

it('shows Gregorian dates on both ends of international flight cards, including an overnight arrival', () => {
  const html = renderToStaticMarkup(
    <TicketOfferCard
      offer={offer}
      selected
      onSelect={vi.fn()}
      calendarSystem="gregorian"
    />,
  );
  for (const value of [offer.departureAt, offer.arrivalAt]) {
    expect(html).toContain(ticketDisplayTime(value, 'gregorian').date);
    expect(html).not.toContain(ticketDisplayTime(value, 'persian').date);
    expect(ticketDisplayTime(value, 'gregorian').time).toBe(
      ticketDisplayTime(value, 'persian').time,
    );
  }
  expect(ticketDisplayTime(offer.departureAt, 'gregorian').date).not.toBe(
    ticketDisplayTime(offer.arrivalAt, 'gregorian').date,
  );
});
