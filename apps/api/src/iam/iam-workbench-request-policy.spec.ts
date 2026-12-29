import type { AuthenticatedActor } from '@nora/contracts';
import { describe, it, expect, vi } from 'vitest';
import { IamWorkbenchRequestDirectory } from './iam-workbench-request-directory';

function setup() {
  const member = (
    name: string,
    grade = 'کارشناس',
    unit = 'فروش',
    office = 'branch',
    managerId?: string,
  ) => ({
    id: name + '-file',
    name,
    userId: name,
    grade,
    unit,
    organizationBranchId: office,
    managerId,
  });
  const staff = [
    member('worker', 'کارشناس', 'فروش', 'branch', 'manager-file'),
    member('substitute'),
    member('foreign', 'کارشناس', 'فروش', 'other'),
    member('manager', 'مدیر'),
    member('other', 'مدیر'),
    member('HR', 'مدیر', 'منابع انسانی'),
    member('danial', 'مدیر ارشد', 'مدیریت'),
    member('different', 'کارشناس', 'رزرواسیون'),
    member('HR staff', 'کارشناس', 'منابع انسانی'),
  ];
  const directory = new IamWorkbenchRequestDirectory(
    {} as never,
    { members: async () => staff } as never,
  );
  vi.spyOn(directory, 'options').mockImplementation(async () => ({
    units: [...new Set(staff.map((p) => p.unit))].map((name) => ({
      id: name,
      name,
      users: staff
        .filter((p) => p.unit === name)
        .map((p) => ({
          id: p.userId,
          username: p.userId,
          displayName: p.name,
        })),
    })),
  }));
  const path = async (userId: string, substitute?: string) =>
    (
      await directory.workPolicyChain(
        { userId } as AuthenticatedActor,
        'branch',
        userId,
        substitute,
      )
    ).map((p) => p.stage + '-' + p.userId);
  return { staff, path };
}
describe('HR review chain with current staff links', () => {
  it('uses the direct manager among multiple same-unit managers and follows a later reassignment', async () => {
    const { staff, path } = setup();
    expect(await path('worker', 'substitute')).toEqual([
      'substitute-substitute',
      'manager-manager',
      'hr-HR',
    ]);
    staff[0]!.managerId = 'other-file';
    expect(await path('worker')).toEqual(['manager-other', 'hr-HR']);
    staff[0]!.managerId = undefined;
    await expect(path('worker')).rejects.toThrow('یکتا');
  });
  it('never sends a manager to a peer, a reviewer to self, or HR to a person selected by display name', async () => {
    const { staff, path } = setup();
    expect(await path('manager')).toEqual(['hr-HR']);
    expect(await path('HR staff')).toEqual(['hr-HR']);
    expect(await path('HR')).toEqual(['executive-danial']);
    await expect(path('danial')).rejects.toThrow();
    await expect(path('manager', 'substitute')).rejects.toThrow();
    staff.find((p) => p.userId === 'danial')!.userId = 'different-account';
    await expect(path('HR')).rejects.toThrow();
  });
  it('routes executive direct reports to HR even when unit managers and peers exist', async () => {
    const { staff, path } = setup();
    staff[0]!.managerId = 'danial-file';
    expect(await path('worker')).toEqual(['hr-HR']);
    await expect(path('worker', 'substitute')).rejects.toThrow();
    staff.find((p) => p.userId === 'different')!.managerId = 'danial-file';
    expect(await path('different')).toEqual(['hr-HR']);
    staff.find((p) => p.userId === 'danial')!.userId = 'unrelated';
    await expect(path('worker')).rejects.toThrow('یکتا');
    staff[0]!.managerId = 'manager-file';
    expect(await path('worker')).toEqual(['manager-manager', 'hr-HR']);
  });
  it('uses the active specialist grades, never an intern, assistant or supervisor', async () => {
    const { staff, path } = setup();
    const peer = staff.find((p) => p.userId === 'substitute')!;
    for (const grade of ['کارشناس', 'کارشناس ارشد', 'کارشناس خبره']) {
      peer.grade = grade;
      expect((await path('worker', 'substitute'))[0]).toBe(
        'substitute-substitute',
      );
    }
    for (const grade of ['کارآموز', 'دستیار', 'سرپرست', 'رئیس', 'معاون']) {
      peer.grade = grade;
      await expect(path('worker', 'substitute')).rejects.toThrow();
    }
  });
  it('rejects substitution by self, another unit, another office or a manager', async () => {
    const { path } = setup();
    for (const id of ['worker', 'foreign', 'different', 'other'])
      await expect(path('worker', id)).rejects.toThrow();
  });
});
