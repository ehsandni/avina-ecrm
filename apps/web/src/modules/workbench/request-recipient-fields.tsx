'use client';
import type { WorkbenchRequestOptionsV1 } from '@nora/contracts';
import { Building2, UserRound } from 'lucide-react';
import { WorkbenchSelect } from './workbench-select';

/** A leave route is usable only for the currently loaded branch/options. */
export function requestRecipientSelection(
  isLeave: boolean,
  optionsMatch: boolean,
  route: { unitId: string; recipientId: string } | undefined,
  manual: { unitId: string; recipientId: string },
) {
  if (!isLeave) return manual;
  return optionsMatch && route ? route : { unitId: '', recipientId: '' };
}

export function RequestRecipientFields({
  units,
  unitId,
  recipientId,
  disabled,
  onUnitChange,
  onRecipientChange,
}: {
  units: WorkbenchRequestOptionsV1['units'];
  unitId: string;
  recipientId: string;
  disabled: boolean;
  onUnitChange: (id: string) => void;
  onRecipientChange: (id: string) => void;
}) {
  const users = units.find((unit) => unit.id === unitId)?.users ?? [];
  return (
    <>
      <label className="space-y-2 text-sm font-semibold">
        <span className="flex items-center gap-2">
          <Building2 className="size-4 text-primary" aria-hidden="true" />
          واحد مقصد *
        </span>
        <WorkbenchSelect
          label="واحد مقصد"
          value={unitId}
          required
          disabled={disabled || !units.length}
          onValueChange={(id) => {
            onRecipientChange('');
            onUnitChange(id);
          }}
          options={units.map((unit) => ({ value: unit.id, label: unit.name }))}
        />
      </label>
      <label className="space-y-2 text-sm font-semibold">
        <span className="flex items-center gap-2">
          <UserRound className="size-4 text-primary" aria-hidden="true" />
          کاربر گیرنده *
        </span>
        <WorkbenchSelect
          label="کاربر گیرنده"
          value={recipientId}
          required
          disabled={disabled || !users.length}
          onValueChange={onRecipientChange}
          options={users.map((user) => ({
            value: user.id,
            label: `${user.displayName} · ${user.jobTitle || user.username}`,
          }))}
        />
        {unitId && !users.length ? (
          <p className="text-xs font-normal text-muted-foreground">
            کاربر فعالی برای این واحد در مدیریت سیستم تعریف نشده است.
          </p>
        ) : null}
      </label>
    </>
  );
}

export function automaticReviewerTitle(stage?: string, unit = '') {
  if (
    stage === 'executive' ||
    (!stage && /^(مدیریت|مدیریت ارشد)$/.test(unit.trim()))
  )
    return 'مدیر ارشد';
  if (stage === 'hr' || (!stage && /منابع انسانی|سرمایه انسانی/.test(unit)))
    return 'مدیر منابع انسانی';
  if (stage === 'substitute') return 'جانشین';
  return 'مدیر واحد';
}
