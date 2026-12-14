import { describe, expect, it, vi } from 'vitest';
import type { TicketOfferV1 } from '@nora/contracts';
import {
  loadTourDepartureTickets,
  tourCalendarTicketDays,
} from './tour-departure-tickets';

const pack = {
  originId: 'tehran',
  destinationId: 'kish',
  branchId: 'niyayesh',
};
describe('dated tour inventory', () => {
  it('does not make an unbounded inventory request before dates are selected', async () => {
    const search = vi.fn().mockResolvedValue([]);
    expect(
      await loadTourDepartureTickets(
        pack,
        { start: '', end: '' },
        true,
        search,
      ),
    ).toEqual({ out: [], back: [] });
    expect(search).not.toHaveBeenCalled();
  });
  it('uses the selected outbound day and never queries a return for a one-way tour', async () => {
    const search = vi.fn().mockResolvedValue([]);
    await loadTourDepartureTickets(
      pack,
      { start: '2036-01-15', end: '2036-01-18' },
      false,
      search,
    );
    expect(search.mock.calls).toEqual([['tehran', 'kish', '2036-01-15']]);
  });
  it('uses the reverse route and selected return day, retaining only active tickets in the tour branch', async () => {
    const valid = {
      id: 'valid',
      supplyType: 'COMPANY',
      departureAt: '2099-01-15T10:00:00Z',
      branchId: 'niyayesh',
      status: 'ACTIVE',
    } as TicketOfferV1;
    const search = vi
      .fn()
      .mockResolvedValue([
        valid,
        { ...valid, id: 'paused', status: 'PAUSED' },
        { ...valid, id: 'floating', supplyType: 'FLOATING' },
        { ...valid, id: 'external', supplyType: 'API' },
        { ...valid, id: 'past', departureAt: '2000-01-01T10:00:00Z' },
        { ...valid, id: 'foreign', branchId: 'hq' },
      ]);
    expect(
      await loadTourDepartureTickets(
        pack,
        { start: '2036-01-15', end: '2036-01-18' },
        true,
        search,
      ),
    ).toEqual({ out: [valid], back: [valid] });
    expect(search.mock.calls).toEqual([
      ['tehran', 'kish', '2036-01-15'],
      ['kish', 'tehran', '2036-01-18'],
    ]);
  });
});

it('marks active tickets on the visible return calendar before a return day is selected', async () => {
  const valid = {
    branchId: 'niyayesh',
    status: 'ACTIVE',
    departureAt: '2099-01-09T22:00:00Z',
  } as TicketOfferV1;
  const search = vi
    .fn()
    .mockResolvedValue([
      valid,
      valid,
      { ...valid, status: 'PAUSED', departureAt: '2099-01-11T09:00:00Z' },
      { ...valid, branchId: 'hq', departureAt: '2099-01-12T09:00:00Z' },
      { ...valid, supplyType: 'FLOATING', departureAt: '2099-01-13T09:00:00Z' },
      { ...valid, supplyType: 'API', departureAt: '2099-01-14T09:00:00Z' },
    ]);
  const range = { start: '2098-12-30', end: '2099-02-09' };
  expect(await tourCalendarTicketDays(pack, 'back', range, search)).toEqual([
    '2099-01-10',
  ]);
  expect(search).toHaveBeenCalledWith('kish', 'tehran', range.start, range.end);
  await tourCalendarTicketDays(pack, 'out', range, search);
  expect(search).toHaveBeenLastCalledWith(
    'tehran',
    'kish',
    range.start,
    range.end,
  );
});
