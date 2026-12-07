import { describe, expect, it } from 'vitest';
import { parsePassport } from './passport-mrz';

const names = 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<';
const data = 'L898902C36UTO7408122F1204159ZE184226B<<<<<10';
const read = (line: string) =>
  parsePassport(names + '\n' + line, new Date('2026-01-01T00:00:00Z'));

describe('passport quick entry', () => {
  it('reads the ICAO TD3 specimen and preserves both given names', () => {
    expect(read(data)).toEqual({
      passportFirstName: 'ANNA MARIA',
      passportLastName: 'ERIKSSON',
      passportNumber: 'L898902C3',
      nationalityCode: 'UTO',
      passportIssuingCountryCode: 'UTO',
      gender: 'female',
      birthDate: '1974-08-12',
      passportExpiryDate: '2012-04-15',
    });
  });
  it.each([
    data.replace('902', '992'),
    data.replace('740812', '740813'),
    data.replace('120415', '120416'),
    data.slice(0, -1),
    data.slice(0, -1) + '1',
  ])('rejects a damaged MRZ', (line) => {
    expect(read(line)).toBeNull();
  });
});
