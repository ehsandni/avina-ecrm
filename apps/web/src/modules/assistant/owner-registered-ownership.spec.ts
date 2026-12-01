import { describe, expect, it } from 'vitest';
import { applyRegisteredContractOwners } from './owner-registered-ownership';

describe('registered contract ownership evidence', () => {
  const company = { id: 'issuer', name: 'شرکت ثبت‌شده' };
  it('resolves documented owners in a mixed legacy page and keeps explicit unassigned ownership distinct', () => {
    const rows = [
      { contractId: 'known', branch: 'west' },
      { contractId: 'without-issuer', branch: 'west' },
      { contractId: 'not-visible', branch: 'west' },
      { contractId: 'old-projection', branch: 'west' },
      { branch: 'west' },
      { contractId: null, branch: 'west' },
    ];
    const unresolved = applyRegisteredContractOwners(rows, [
      { id: 'known', branch: 'west', company },
      { id: 'without-issuer', branch: 'west', company: null },
      { id: 'old-projection', branch: 'west' },
    ]);
    expect(rows[0]).toHaveProperty('company', company);
    expect(rows[1]).toHaveProperty('company', null);
    expect([...unresolved]).toEqual(rows.slice(2));
    for (const row of unresolved) expect(row).not.toHaveProperty('company');
  });

  it('preserves direct registered ownership and never assigns a company from a different branch or the ticket type', () => {
    const direct = { branch: 'east', company, contractId: null };
    const mismatched = { branch: 'east', contractId: 'west-sale' };
    const floating = { branch: 'east', supplyType: 'FLOATING' };
    const charter = { branch: 'east', supplyType: 'CHARTER' };
    const unresolved = applyRegisteredContractOwners(
      [direct, mismatched, floating, charter],
      [{ id: 'west-sale', branch: 'west', company }],
    );
    expect([...unresolved]).toEqual([mismatched, floating, charter]);
    expect(direct.company).toEqual(company);
    for (const row of unresolved) expect(row).not.toHaveProperty('company');
  });
});
