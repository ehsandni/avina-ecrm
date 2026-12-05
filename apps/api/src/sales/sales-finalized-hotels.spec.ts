import { describe, expect, it } from 'vitest';
import { finalizedHotels } from './sales-finalized-hotels';
const first = { hotelId: 'one', hotelNameSnapshot: 'الف' };
const second = { hotelId: 'two', hotelNameSnapshot: 'الف' };
const selection = {
  ...first,
  additionalStays: [second, { ...first, hotelNameSnapshot: 'نام تازه' }],
};
describe('the Sales dashboard contract/hotel measure', () => {
  it.each(['CONFIRMED', 'SENT_TO_RESERVATIONS', 'IN_PROGRESS', 'COMPLETED'])(
    'counts each distinct hotel ID once for %s',
    (status) => {
      expect(finalizedHotels(status, selection)).toEqual([first, second]);
    },
  );
  it.each(['DRAFT', 'PENDING_CONFIRMATION', 'CANCELLED'])(
    'excludes %s',
    (status) => expect(finalizedHotels(status, selection)).toEqual([]),
  );
  it('accepts legacy contracts without a hotel selection', () =>
    expect(finalizedHotels('CONFIRMED', null)).toEqual([]));
});
