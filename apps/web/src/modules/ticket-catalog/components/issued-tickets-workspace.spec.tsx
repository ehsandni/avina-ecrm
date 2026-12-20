import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { IssuedTicketReadModel } from '../model/issued-tickets';
import { IssuedTicketsWorkspace } from './issued-tickets-workspace';
describe('issued passenger ticket exports', () => {
  it('shows flight time and issued status without allocation or per-route badges', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-09T12:00:00Z'));
    try {
      const flight: IssuedTicketReadModel = {
        id: 'test',
        contractNumber: '001234',
        passengerDisplayName: 'Synthetic Passenger',
        ticketNumber: '0001',
        pnr: null,
        originCityId: 'a',
        origin: 'Origin',
        destinationCityId: 'b',
        destination: 'Destination',
        airlineId: 'airline',
        airline: 'Airline',
        issuedAt: '2026-11-09T10:00:00Z',
        departureAt: '2026-11-09T21:00:00Z',
        status: 'issued',
        serviceKind: 'FLIGHT',
        serviceTitle: 'T100',
        hotelId: 'hotel',
        hotelName: 'Synthetic Hotel',
        checkInDate: '2026-11-11',
        checkOutDate: '2026-11-15',
      };
      const html = renderToStaticMarkup(
        <IssuedTicketsWorkspace
          tickets={[
            flight,
            {
              ...flight,
              id: 'allocated',
              passengerDisplayName: 'Allocated Passenger',
              status: 'allocated',
              reportStatus: 'ALLOCATED',
            },
          ]}
        />,
      );
      expect(html).toContain('2026-11-10 00:30');
      expect(html).not.toContain('2026-11-11');
      expect(html).not.toContain('2026-11-15');
      expect(html).toContain('T100');
      expect(html).toContain('<table');
      expect(html).toContain('scope="col"');
      expect(html).toContain('0001');
      expect(html).toContain('Allocated Passenger');
      expect(html).toContain('>صادرشده</');
      expect(html).not.toContain('>تخصیص‌یافته</');
      expect(html).toContain('تعداد مسیرها');
      expect(html).not.toContain('جمع قطعه پرواز صادرشده در هر مسیر');
    } finally {
      vi.useRealTimers();
    }
  });
  it('offers both server exports and mandatory issuance dates', () => {
    const html = renderToStaticMarkup(<IssuedTicketsWorkspace tickets={[]} />);
    expect(html).toContain('دانلود اکسل');
    expect(html).toContain('دانلود PDF');
    const fields = Array.from(
      html.matchAll(/for="([^"]+)"/g),
      (match) => match[1],
    );
    expect(fields.slice(0, 4)).toEqual([
      'report-service',
      'issued-from',
      'issued-to',
      'report-hotel',
    ]);
    expect(html).toContain('صدور از تاریخ');
    expect(html).toContain('صدور تا تاریخ');
    expect(html).not.toContain('انتخاب بازه تاریخ صدور برای خروجی الزامی است');
  });
});
