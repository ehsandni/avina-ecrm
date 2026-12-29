import { describe, it, expect } from 'vitest';
import type {
  PackageTourHotelPurchaseBatchV1 as Batch,
  TourDepartureV1,
  PackageTourDraftV1,
  PackageTourPublicationV1,
} from '@nora/contracts';
import {
  currentHotelDraft,
  currentHotelPublication,
  packageStayBatches,
} from './hotel-package-availability';

const tour = {
  id: 'departure',
  package: {},
  startsOn: '2027-01-04',
  endsOn: '2027-01-11',
  returning: { departureAt: '2027-01-11T04:05:00+03:30' },
} as TourDepartureV1;
function pack(start: string, end: string, hotel: string, amount = '182.00') {
  return {
    id: hotel,
    checkIn: start,
    checkOut: end,
    currencyCode: 'EUR',
    method: 'STAY',
    rows: [
      {
        id: hotel,
        batchId: hotel,
        basePerNight: '1',
        roomRates: [
          {
            factor: '1',
            occupancyRates: [
              {
                exactStay: true,
                amount,
                board: 'UALL',
                currencyCode: 'EUR',
                adults: 2,
                childAges: [],
                startsOn: start,
                endsOnExclusive: end,
              },
            ],
          },
        ],
      },
    ],
  } as unknown as Batch;
}
const short = pack('2027-01-04', '2027-01-07', 'closed');
const six = pack('2027-01-04', '2027-01-10', 'open');
const seven = pack('2027-01-04', '2027-01-11', 'seven');
describe('package hotel availability', () => {
  it('does not fill a closed six-night cell from three nights, a later arrival or a zero price', () => {
    expect(
      packageStayBatches(tour, [
        short,
        six,
        pack('2027-01-05', '2027-01-11', 'other'),
        pack('2027-01-04', '2027-01-10', 'empty', '0'),
      ]),
    ).toEqual([six]);
    expect(packageStayBatches(tour, [short])).toEqual([]);
    expect(
      packageStayBatches({ ...tour, endsOn: '2027-01-07' }, [short, six]),
    ).toEqual([short]);
  });
  it('prefers the exact column for the entire tour and never borrows from another length', () => {
    expect(packageStayBatches(tour, [six, seven, short])).toEqual([seven]);
    expect(
      packageStayBatches(
        {
          ...tour,
          returning: {
            ...tour.returning!,
            departureAt: '2027-01-11T14:00:00+03:30',
          },
        },
        [six],
      ),
    ).toEqual([]);
    expect(packageStayBatches(tour, [{ ...seven, rows: short.rows }])).toEqual(
      [],
    );
    expect(
      packageStayBatches(tour, [{ ...seven, tourDepartureId: 'other' }]),
    ).toEqual([]);
  });
  it('retains a free child with a priced adult, never a child alone', () => {
    const adult = six.rows[0]!.roomRates[0]!.occupancyRates![0]!;
    const child = {
      ...adult,
      adults: 0,
      childAges: [{ min: 6, maxExclusive: 12 }],
      amount: '0',
    };
    const room = six.rows[0]!.roomRates[0]!;
    const rows = [
      {
        ...six.rows[0]!,
        roomRates: [
          { ...room, occupancyRates: [child, adult] },
          { ...room, occupancyRates: [child] },
        ],
      },
    ];
    expect(
      packageStayBatches(tour, [{ ...six, rows }])[0]?.rows[0]?.roomRates,
    ).toEqual([rows[0]!.roomRates[0]]);
  });
  it('removes stale draft and banner references without rewriting the publication', () => {
    const selectedHotelRateIds = ['open', 'closed'];
    const stale = {
      selectedHotelRateIds,
      selectedRoomKeys: selectedHotelRateIds.map((id) =>
        JSON.stringify([id, 'dbl']),
      ),
      roomSaleOverrides: [{ hotelRateId: 'closed' }],
      adjustments: [{ hotelRateId: 'closed' }],
      hotelEvent: { hotelRateIds: selectedHotelRateIds },
    } as unknown as PackageTourDraftV1;
    expect(currentHotelDraft(stale, six)).toMatchObject({
      requiresHotelRateReview: true,
      selectedHotelRateIds: ['open'],
      selectedRoomKeys: [JSON.stringify(['open', 'dbl'])],
      roomSaleOverrides: [],
      adjustments: [],
      hotelEvent: { hotelRateIds: ['open'] },
    });
    const publication = {
      selectedHotelRateIds,
      roomPrices: selectedHotelRateIds.map((hotelRateId) => ({ hotelRateId })),
    } as unknown as PackageTourPublicationV1;
    expect(currentHotelPublication(publication, six).roomPrices).toEqual([
      { hotelRateId: 'open' },
    ]);
    expect(publication.roomPrices).toHaveLength(2);
  });
});
