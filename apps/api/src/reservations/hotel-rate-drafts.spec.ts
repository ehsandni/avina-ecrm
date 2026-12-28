import { describe, it, expect, vi } from 'vitest';
import {
  ConflictException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { HotelRateDrafts } from './hotel-rate-drafts';
const branchId = '62fcad28-b167-4499-b241-4e24181acc1a';
const cityId = 'f6771c9a-5333-4f69-be75-bcd480aeda34';
const hotelId = 'afba3265-eda8-4b54-b8f9-e34245208384';
const actor = { userId: 'owner', branchIds: [branchId] } as never;
const scope = {
  branchId,
  cityId,
  checkIn: '2026-12-14',
  checkOut: '2026-12-31',
  nights: 7,
  mode: 'flexible',
};
const input = {
  ...scope,
  hotelId,
  expectedVersion: 0,
  content: {
    broker: null,
    base: '1',
    currency: 'EUR',
    factors: { DBL: '' },
    roomRates: [
      {
        roomTypeId: '53bb7a98-055d-44d0-96ea-71c1235b299a',
        roomTypeName: 'LAND VIEW',
        occupancyRates: [
          { composition: 'DBL', amount: '124.50', amountBasis: 'PERSON_STAY' },
        ],
      },
    ],
  },
};
function setup() {
  const drafts = {
    create: vi.fn().mockResolvedValue({ hotelId, version: 1 }),
    updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    findMany: vi.fn().mockResolvedValue([]),
  };
  const db = {
    client: {
      masterHotel: { findFirst: vi.fn().mockResolvedValue({ id: hotelId }) },
      reservationHotelRateDraft: drafts,
    },
  };
  return { service: new HotelRateDrafts(db as never), drafts };
}
describe('hotel rate drafts', () => {
  it('stores a single hotel and looks it up by authenticated user and exact validity window', async () => {
    const { service, drafts } = setup();
    await expect(service.handle(actor, input, true)).resolves.toEqual({
      data: { hotelId, version: 1 },
    });
    expect(drafts.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { ...scope, hotelId, userId: 'owner', content: input.content },
      }),
    );
    await service.handle(actor, { ...scope, nights: '7' }, false);
    expect(drafts.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ...scope, userId: 'owner' } }),
    );
  });
  it('rejects inaccessible branches, invalid periods and stale edits', async () => {
    const { service, drafts } = setup();
    await expect(
      service.handle({ branchIds: [] } as never, input, true),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.handle(actor, { ...input, checkIn: '2026-12-30' }, true),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.handle(actor, { ...input, expectedVersion: 1 }, true),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(drafts.create).not.toHaveBeenCalled();
  });
});
