import { describe, it, expect } from 'vitest';
import { localClockParts } from './hr.validation';
import { nextRadanSyncAt } from './hr-radan-sync-schedule';

const local = (clock: string) => new Date('2026-12-24T' + clock + '+03:30');

describe('Tehran attendance schedule', () => {
  it.each([
    ['07:00:00', '08:00:00'],
    ['07:59:59.999', '08:00:00'],
    ['08:00:00', '08:05:00'],
    ['08:04:59.999', '08:05:00'],
    ['08:05:00', '08:10:00'],
    ['09:54:01.123', '09:55:00'],
    ['09:55:00', '10:00:00'],
    ['09:59:59.999', '10:00:00'],
    ['10:00:00', '10:30:00'],
    ['10:29:59.999', '10:30:00'],
    ['10:30:00', '11:00:00'],
    ['13:37:40.123', '14:00:00'],
    ['15:30:00', '16:00:00'],
    ['15:59:59.999', '16:00:00'],
    ['16:00:00', '16:05:00'],
    ['16:07:43.125', '16:10:00'],
    ['17:55:00', '18:00:00'],
    ['17:59:59.999', '18:00:00'],
    ['18:00:00', '19:00:00'],
    ['21:20:00', '22:00:00'],
    ['22:59:59.999', '23:00:00'],
    ['23:00:00', '23:50:00'],
    ['23:49:59.999', '23:50:00'],
  ])('moves from %s to %s', (now, next) => {
    expect(nextRadanSyncAt(local(now))).toEqual(local(next));
  });

  it('uses Tehran slots when the input timestamp is UTC', () => {
    expect(
      nextRadanSyncAt(new Date('2026-12-24T04:30:00Z')).toISOString(),
    ).toBe('2026-12-24T04:35:00.000Z');
  });

  it('rolls over at local midnight and year end', () => {
    expect(nextRadanSyncAt(new Date('2026-12-31T23:50:00+03:30'))).toEqual(
      new Date('2027-01-01T00:00:00+03:30'),
    );
    expect(nextRadanSyncAt(new Date('2026-12-31T23:59:59.999+03:30'))).toEqual(
      new Date('2027-01-01T00:00:00+03:30'),
    );
  });

  it('selects all 75 daily slots without catch-up bursts or repeated boundaries', () => {
    let cursor = new Date('2026-12-23T23:59:59.999+03:30');
    const end = new Date('2026-12-25T00:00:00+03:30');
    const slots: string[] = [];
    while (slots.length <= 75) {
      const next = nextRadanSyncAt(cursor);
      expect(next.getTime()).toBeGreaterThan(cursor.getTime());
      if (next >= end) break;
      slots.push(localClockParts(next).time);
      cursor = next;
    }
    expect(slots).toHaveLength(75);
    expect(new Set(slots).size).toBe(75);
    expect(slots[0]).toBe('00:00');
    expect(slots.at(-1)).toBe('23:50');
  });

  it('rejects invalid dates', () => {
    expect(() => nextRadanSyncAt(new Date('invalid'))).toThrow(
      'Invalid synchronization time',
    );
  });
});
