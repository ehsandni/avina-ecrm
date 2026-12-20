import { expect, it } from 'vitest';
import { masterDataDisplayCode } from './master-data-display-code';
it('uses the shared detail rather than padding a legacy agency identifier', () => {
  const record = (agencyCode: string | null) =>
    ({
      code: 'ORG_TEST',
      attributes: {
        agencyCode,
        accountingCode: '3000209',
        roleCodes: 'AGENCY',
      },
    }) as never;
  expect(masterDataDisplayCode(record('30000001'))).toBe('30000001');
  expect(masterDataDisplayCode(record(null))).toBe('—');
  expect(
    masterDataDisplayCode({
      code: 'OTHER',
      attributes: { accountingCode: '3000209' },
    } as never),
  ).toBe('3000209');
});
