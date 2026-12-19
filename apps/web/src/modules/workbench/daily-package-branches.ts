import type { WorkbenchDailyPackageOptionsV1 } from '@nora/contracts';

const dailyBranchNames = [
  ['نیایش سیر سحر', 'Niayesh Seir Sahar', 'Niayesh Seyr Sahar'],
  ['جهان باستان', 'Jahan Bastan', 'Jahan-e Bastan'],
  ['قسطی رو', 'قسطی روو', 'Ghesti Roo', 'Ghesti Ro'],
  ['دفتر مرکزی', 'Head office', 'Central office'],
] as const;

function key(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\s\u200c\u200f\u200e-]/g, '');
}

// Never synthesize branch IDs or change the organization directory.
export function dailyPackageBranches(
  branches: WorkbenchDailyPackageOptionsV1['data'],
) {
  return dailyBranchNames.flatMap((aliases) =>
    branches.filter((branch) =>
      aliases.some((alias) => key(alias) === key(branch.name)),
    ),
  );
}
