import { describe, expect, it } from 'vitest';
import {
  financeCodingProfiles,
  financeCodingProfileForValue,
  financeCodingProfile,
} from '../src/finance-coding';

describe('finance coding rules', () => {
  it.each(financeCodingProfiles)(
    'validates the configured width and reserved serial for $title',
    (profile) => {
      expect(financeCodingProfile(profile.typeCode)).toBe(profile);
      expect(financeCodingProfileForValue(profile.firstCode)).toBe(profile);
      expect(
        financeCodingProfileForValue(
          profile.prefix + '9'.repeat(profile.firstCode.length - 1),
        ),
      ).toBe(profile);
      for (const bad of [
        profile.prefix + '0'.repeat(profile.firstCode.length - 1),
        profile.prefix + '1',
        profile.firstCode + '0',
        '9' + profile.firstCode.slice(1),
        ' ' + profile.firstCode,
      ])
        expect(financeCodingProfileForValue(bad)).toBeUndefined();
    },
  );
});
