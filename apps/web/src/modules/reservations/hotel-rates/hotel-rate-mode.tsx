'use client';

import { useState, type ReactNode } from 'react';
import {
  HotelPackageTypeSelector,
  type HotelPackageType,
} from './hotel-package-type-selector';
import { CombinedHotelRateEditor } from './combined-hotel-rate-editor';

export function HotelRateMode({
  children,
  packageType,
  disabled = false,
  onBusyChange,
}: {
  children: ReactNode;
  packageType?: {
    value: HotelPackageType;
    onChange: (value: HotelPackageType) => void;
  };
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [legacyCombined, setLegacyCombined] = useState(false);
  const [opened, setOpened] = useState(false);
  const [combinedBusy, setCombinedBusy] = useState(false);
  const combined = packageType
    ? packageType.value === 'combined'
    : legacyCombined;
  return (
    <div className="grid gap-4" dir="rtl">
      {packageType ? (
        <HotelPackageTypeSelector
          value={packageType.value}
          disabled={disabled || combinedBusy}
          onChange={(value) => {
            if (value === 'combined') setOpened(true);
            packageType.onChange(value);
          }}
        />
      ) : (
        <label className="flex items-center gap-2 rounded-xl border bg-surface px-4 py-3 font-semibold">
          <input
            type="checkbox"
            checked={combined}
            disabled={disabled || combinedBusy}
            onChange={(event) => {
              setLegacyCombined(event.target.checked);
              if (event.target.checked) setOpened(true);
            }}
          />
          تور ترکیبی
        </label>
      )}
      <div hidden={combined}>{children}</div>
      {opened && (
        <div hidden={!combined}>
          <CombinedHotelRateEditor
            onBusyChange={onBusyChange ?? setCombinedBusy}
          />
        </div>
      )}
    </div>
  );
}
