type RegisteredCompany = { id: string; name: string };
type OwnershipRecord = {
  branch?: string | null | undefined;
  company?: RegisteredCompany | null | undefined;
  contractId?: string | null | undefined;
};

/** Resolve only the issuers returned by the caller's authorized contract list. */
export function applyRegisteredContractOwners<Row extends OwnershipRecord>(
  rows: readonly Row[],
  visibleContracts: readonly (OwnershipRecord & { id: string })[],
): Set<Row> {
  const contracts = new Map(visibleContracts.map((row) => [row.id, row]));
  const unresolved = new Set<Row>();
  for (const row of rows) {
    if (row.company !== undefined) continue;
    const contract = row.contractId ? contracts.get(row.contractId) : undefined;
    if (
      contract?.company === undefined ||
      (row.branch && contract.branch && row.branch !== contract.branch)
    ) {
      unresolved.add(row);
    } else {
      row.company = contract.company;
    }
  }
  return unresolved;
}
