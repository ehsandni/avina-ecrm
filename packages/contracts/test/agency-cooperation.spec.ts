import { describe, expect, it } from 'vitest';
import {
  agencyRateFor,
  agencyCommissionFor,
  agencyPackageBase,
  zeroAgencyAmounts,
  asAgencyToman,
  parseAgencyRials,
  type AgencyRule,
} from '../src/b2b-cooperation';
import { validateTourPriceFields } from '../src/package-pricing/price-fields';

const row: AgencyRule = {
  ...zeroAgencyAmounts(),
  adult: '2000000',
  childWithBed: '1000000',
  childNoBed: '700000',
  infant: '500000',
  id: 'a',
  grade: 'SILVER',
  version: 1,
  organizationId: null,
  enabled: true,
  validFrom: null,
  validTo: null,
  departureFrom: null,
  departureTo: null,
  destinationId: null,
  tourId: null,
};
const context = {
  organizationId: 'a1',
  grade: 'SILVER' as const,
  soldOn: '2026-12-29',
  departure: '2027-01-03',
  destinationId: 'antalya',
  tourId: 'tour',
};
const field = {
  kind: 'commission' as const,
  id: 'commission',
  title: 'کمیسیون',
  mode: 'fixed' as const,
  amount: '6000000',
  currencyCode: 'IRR',
};
describe('agency commissions', () => {
  it('uses the child-with-bed adult default until explicitly overridden, including zero', () => {
    expect(agencyPackageBase(field)).toEqual({
      adult: '6000000',
      childWithBed: '6000000',
      childNoBed: '0',
      infant: '0',
    });
    const [saved] = validateTourPriceFields([
      { ...field, agencyBase: { childWithBed: '0', infant: '2300' } },
    ]);
    expect(agencyPackageBase(saved)).toMatchObject({
      childWithBed: '0',
      infant: '2300',
    });
    expect(agencyPackageBase({ ...field, currencyCode: 'EUR' }).adult).toBe(
      '0',
    );
    expect(
      agencyPackageBase({ ...field, amount: '6000000.0000' }).childWithBed,
    ).toBe('6000000');
    expect(() =>
      validateTourPriceFields([{ ...field, agencyBase: { childNoBed: '-1' } }]),
    ).toThrow();
  });
  it('charges only one addition per priced person with a nonzero base across repeated services', () => {
    const p = {
      passengerIndex: 0,
      band: 'adult' as const,
      priced: true,
      base: '6000000',
    };
    const result = agencyCommissionFor(
      'a1',
      [
        p,
        p,
        p,
        { ...p, passengerIndex: 1, band: 'childWithBed' },
        { ...p, passengerIndex: 2, band: 'childNoBed', base: '0' },
        { ...p, passengerIndex: 3, band: 'infant', priced: false },
      ],
      row,
    );
    expect(result.total).toBe('15000000');
    expect(result.lines).toHaveLength(2);
    expect(agencyCommissionFor('a1', [p]).total).toBe('6000000');
    expect(() =>
      agencyCommissionFor('a1', [p, { ...p, base: '2' }], row),
    ).toThrow();
  });
  it('picks the applicable rule once and keeps custom rates isolated by agency', () => {
    const custom = { ...row, grade: 'CUSTOM' as const, organizationId: 'a2' };
    const rules = [
      row,
      custom,
      { ...row, id: 'b', destinationId: 'antalya' },
      { ...row, id: 'c', tourId: 'tour', departureTo: '2027-01-03' },
      { ...row, id: 'd', tourId: 'tour', validTo: '2026-12-28' },
    ];
    expect(agencyRateFor(rules, context)?.id).toBe('c');
    expect(
      agencyRateFor(rules, { ...context, departure: '2027-01-04' })?.id,
    ).toBe('b');
    expect(
      agencyRateFor(rules, { ...context, grade: 'NORMAL' }),
    ).toBeUndefined();
    expect(
      agencyRateFor(rules, { ...context, grade: 'CUSTOM' }),
    ).toBeUndefined();
    expect(
      agencyRateFor(rules, {
        ...context,
        grade: 'CUSTOM',
        organizationId: 'a2',
      }),
    ).toBe(custom);
  });
  it('never sends money through binary floats', () => {
    expect(parseAgencyRials('90071992547409932')).toBe(90071992547409932n);
    expect(asAgencyToman('12345671')).toBe('۱٬۲۳۴٬۵۶۷٫۱ تومان');
    expect(() => parseAgencyRials('1.5')).toThrow();
  });
});
