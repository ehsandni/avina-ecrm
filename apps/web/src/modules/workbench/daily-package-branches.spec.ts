import { describe, expect, it } from 'vitest';
import { dailyPackageBranches } from './daily-package-branches';

describe('daily package selector', () => {
  const branch = (id: string, name: string) => ({ id, name });
  it('uses the requested order for display and the initial query without mutating the source', () => {
    const options = [
      branch('academy', 'جهان آکادمی'),
      branch('j', 'جهان باستان'),
      branch('h', 'دفتر مرکزی'),
      branch('g', 'قسطی‌رو'),
      branch('n', 'نيايش سير سحر'),
    ];
    expect(dailyPackageBranches(options).map((b) => b.id)).toEqual([
      'n',
      'j',
      'g',
      'h',
    ]);
    expect(options[0]?.id).toBe('academy');
  });
  it('retains the first permitted branch and never adds missing ones', () => {
    expect(
      dailyPackageBranches([
        branch('g', 'قسطی رو'),
        branch('h', 'دفتر مرکزی'),
      ]).map((b) => b.id),
    ).toEqual(['g', 'h']);
    expect(dailyPackageBranches([branch('a', 'جهان آکادمی')])).toEqual([]);
    expect(dailyPackageBranches([])).toEqual([]);
  });
});
