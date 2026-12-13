'use client';

import { useState, type ReactNode } from 'react';
import { CombinedHotelRateEditor } from './combined-hotel-rate-editor';

export function HotelRateMode({
  children,
  totalControl,
  disabled = false,
  onBusyChange,
}: {
  children: ReactNode;
  totalControl?: ReactNode;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [combined, setCombined] = useState(false);
  const [opened, setOpened] = useState(false);
  const [combinedBusy, setCombinedBusy] = useState(false);
  return (
    <div className="grid gap-4" dir="rtl">
      <label className="flex items-center gap-2 rounded-xl border bg-surface px-4 py-3 font-semibold">
        <input
          type="checkbox"
          checked={combined}
          disabled={disabled || combinedBusy}
          onChange={(event) => {
            setCombined(event.target.checked);
            if (event.target.checked) setOpened(true);
          }}
        />
        {totalControl ? 'بسته ترکیبی' : 'تور ترکیبی'}
      </label>
      {!combined && totalControl}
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
