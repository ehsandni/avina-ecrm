'use client';

import { useState } from 'react';
import { ManifestExport } from '../components/manifest-export';
import { ConnectedIssuedTicketsWorkspace } from '@/modules/ticket-catalog/components/issued-tickets-workspace';
import { useLegalEntityContext } from '@/modules/legal-entities/components/legal-entity-context';
import { useAccessActor, useScreenAccess } from '@/modules/iam/access-context';

/** Report data and exports remain owned and authorized by Reservations. */
export function ReservationReportWorkspace() {
  const allowed = useScreenAccess();
  if (!allowed('ticket-catalog.tab.issued')) return null;
  return <ScopedReservationReport />;
}

function ScopedReservationReport() {
  const { context } = useLegalEntityContext();
  const actor = useAccessActor();
  const key = JSON.stringify([
    context?.selection,
    context?.version,
    actor?.userId,
    actor?.branchIds,
  ]);
  return <ReservationReportContent key={key} />;
}

function ReservationReportContent() {
  const [showFloating, setShowFloating] = useState(false);

  return (
    <div className="grid gap-4">
      <label className="flex items-center gap-2 rounded-xl border border-border p-3 text-sm font-medium">
        <input
          type="checkbox"
          checked={showFloating}
          onChange={(event) => setShowFloating(event.target.checked)}
        />
        نمایش گزارش پروازهای شناور
      </label>
      {showFloating && <ManifestExport flightSupplyType="FLOATING" />}
      <ConnectedIssuedTicketsWorkspace exposeReportContext />
    </div>
  );
}
