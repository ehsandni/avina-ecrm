import { useEffect, useState } from 'react';
import type { WorkbenchRequestItemV1 } from '@nora/contracts';
import { customerAffairsApi } from '@/modules/customer-affairs/api/customer-affairs-client';

type DirectoryUser = { id: string; displayName: string; jobTitle?: string };
type Directory = Record<string, DirectoryUser[]>;

export function useRequestPeople(
  rows: readonly WorkbenchRequestItemV1[] | undefined,
) {
  const branchIds = [
    ...new Set(
      rows?.flatMap((row) => (row.branchId ? [row.branchId] : [])) ?? [],
    ),
  ]
    .sort()
    .join(',');
  const [directory, setDirectory] = useState<Directory>({});
  useEffect(() => {
    let active = true;
    const branches = branchIds ? branchIds.split(',') : [];
    void Promise.all(
      branches.map(async (branchId) => {
        try {
          const { data } =
            await customerAffairsApi.workbenchRequestOptions(branchId);
          return [branchId, data.units.flatMap((unit) => unit.users)] as const;
        } catch {
          return [branchId, []] as const;
        }
      }),
    ).then((entries) => {
      if (active) setDirectory(Object.fromEntries(entries));
    });
    return () => {
      active = false;
    };
  }, [branchIds]);

  return (row: WorkbenchRequestItemV1, role: 'sender' | 'recipient') => {
    const name = role === 'sender' ? row.senderName : row.recipientName;
    if (!name)
      return role === 'sender'
        ? 'ثبت‌کننده'
        : row.destinationUnit || 'واحد مقصد';
    const matches = (directory[row.branchId ?? ''] ?? []).filter(
      (user) => user.displayName === name,
    );
    const identities = new Set(matches.map((user) => user.id));
    const titles = [
      ...new Set(matches.map((user) => user.jobTitle).filter(Boolean)),
    ];
    const title =
      identities.size === 1 && titles.length === 1 ? titles[0] : undefined;
    return title ? title + ' ' + name : name;
  };
}
