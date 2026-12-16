import type * as React from 'react';
import type { TourDepartureV1 } from '@nora/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { SalesTourPicker } from './sales-tour-picker';
import { emptySalesForm } from '../model/sales-form';
const fixture = vi.hoisted(() => ({
  rows: [] as unknown[],
  index: 0,
  selectedPackage: '',
  pickers: new Map<
    string,
    { onValueChange: (id: string) => void; disabled?: boolean }
  >(),
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof React>()),
  useState: (initial: unknown) => {
    const index = fixture.index++;
    if (index === 0) return [fixture.rows, vi.fn()];
    if (index === 5)
      return [
        fixture.selectedPackage,
        (id: string) => {
          fixture.selectedPackage = id;
        },
      ];
    return [initial, vi.fn()];
  },
}));
vi.mock('@/components/ui/search-combobox', () => ({
  SearchCombobox: (props: {
    label: string;
    onValueChange: (id: string) => void;
    disabled?: boolean;
  }) => {
    fixture.pickers.set(props.label, props);
    return <span />;
  },
}));
it.each([false, true])(
  'starts fresh per-room tour entry while retaining the package outbound and return offers (grouped %s)',
  async (grouped) => {
    const outbound = {
      id: 'out',
      status: 'ACTIVE',
      departureAt: '2099-10-01T08:00:00Z',
      arrivalAt: '2099-10-01T12:00:00Z',
      serviceNumber: '100',
    };
    const returning = {
      ...outbound,
      id: 'back',
      departureAt: '2099-10-05T08:00:00Z',
      serviceNumber: '101',
    };
    fixture.rows = [
      {
        id: 'tour',
        ...(grouped ? { priceGroupId: 'earlier' } : {}),
        startsOn: '2099-10-01',
        endsOn: '2099-10-05',
        remainingCapacity: 50,
        outbound,
        returning,
        package: {
          id: 'package',
          name: 'Synthetic tour',
          hotelIds: grouped ? [] : ['hotel'],
          originId: 'origin',
          destinationId: 'destination',
        },
      },
    ];
    if (grouped)
      fixture.rows.push({
        ...(fixture.rows[0] as TourDepartureV1),
        id: 'earlier',
        startsOn: '2099-09-01',
        endsOn: '2099-09-05',
        outbound: { ...outbound, id: 'out-1' },
        returning: { ...returning, id: 'back-1' },
      });
    fixture.selectedPackage = '';
    const onChange = vi.fn();
    const render = () => {
      fixture.index = 0;
      renderToStaticMarkup(
        <SalesTourPicker
          state={{
            ...emptySalesForm,
            roomDrivenGuests: false,
            ticket: { ...emptySalesForm.ticket, amount: '9876' },
            hotelChildAssignments: { '1': ['child:0'] },
            hotel: {
              ...emptySalesForm.hotel,
              hotelId: 'old',
              roomTypeId: 'old-type',
              roomCount: 2,
              doubleRoomCount: 2,
              rooms: [
                {
                  ordinal: 1,
                  roomTypeId: 'old-type',
                  roomTypeNameSnapshot: 'Old Room',
                  adults: 2,
                  childAges: [4],
                },
              ],
            },
          }}
          countries={[]}
          cities={[]}
          hotels={[]}
          onChange={onChange}
        />,
      );
    };
    render();
    expect(fixture.pickers.get('انتخاب نوبت تور')?.disabled).toBe(true);
    fixture.pickers.get('جست‌وجو و انتخاب تور')!.onValueChange('package');
    render();
    expect(fixture.pickers.get('انتخاب نوبت تور')?.disabled).toBe(false);
    fixture.pickers.get('انتخاب نوبت تور')!.onValueChange('tour');
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledOnce());
    const next = onChange.mock.calls[0]![0];
    expect(next.roomDrivenGuests).toBe(true);
    if (grouped) {
      expect(next.serviceKinds).toContain('HOTEL');
      expect(next.ticket.amount).toBe('');
      expect(next.hotel.checkOut).toBe('2099-10-05');
    }
    expect(next.hotelChildAssignments).toEqual({});
    expect(next.hotel).toMatchObject({
      rooms: [],
      roomTypeId: '',
      roomCount: 0,
      doubleRoomCount: 0,
    });
    expect(next.outboundOffer).toEqual(outbound);
    expect(next.returnOffer).toEqual(returning);
    expect(next.ticket).toMatchObject({
      outboundOfferId: 'out',
      returnOfferId: 'back',
    });
    expect(next.tour).toEqual(fixture.rows[0] as TourDepartureV1);
  },
);
