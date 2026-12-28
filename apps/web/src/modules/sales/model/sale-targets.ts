import { saleTargetKey, type TicketSalePriceTargetV1 } from '@nora/contracts';

export function groupSaleTargets(targets: readonly TicketSalePriceTargetV1[]) {
  const groups = new Map<
    string,
    {
      key: string;
      name: string;
      members: TicketSalePriceTargetV1[];
      byBranch: Map<string, TicketSalePriceTargetV1>;
    }
  >();
  for (const target of targets) {
    if (!target.isActive) continue;
    const key = saleTargetKey(target.name);
    const group = groups.get(key) ?? {
      key,
      name: target.name.trim(),
      members: [],
      byBranch: new Map<string, TicketSalePriceTargetV1>(),
    };
    group.members.push(target);
    if (!group.byBranch.has(target.branchId))
      group.byBranch.set(target.branchId, target);
    groups.set(key, group);
  }
  return groups;
}
