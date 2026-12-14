import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import type * as ReactDom from 'react-dom';
import type * as Overlays from '@/components/ui/overlays';
import { afterEach, expect, it, vi } from 'vitest';
import { printFixture } from '@/modules/sales/model/contract-print.fixture';
import { amendmentFromContract } from './contract-amendment-model';
import { ReservationTickets } from './reservation-tickets';

// Render both portals inline to check that fitting the interactive ticket
// to the phone never resizes the printable copy.
vi.mock('react-dom', async (original) => ({
  ...(await original<typeof ReactDom>()),
  createPortal: (content: ReactNode) => content,
}));
vi.mock('@/components/ui/overlays', async (original) => {
  const passthrough = ({ children }: { children: ReactNode }) => children;
  return {
    ...(await original<typeof Overlays>()),
    Dialog: passthrough,
    DialogContent: passthrough,
    DialogTitle: 'h2',
    DialogDescription: 'p',
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('keeps all passenger choices and both downloads in the scrollable ticket view', () => {
  vi.stubGlobal('document', { body: {} });
  const { contract, generatedAt } = printFixture;
  const draft = amendmentFromContract(contract);
  const passengers = Array.from({ length: 8 }, (_, i) => ({
    ...contract.passengersDetail[0]!,
    customerId: 'demo-' + i,
    displayNameSnapshot: 'مسافر آزمایشی ' + i,
  }));
  const html = renderToStaticMarkup(
    <ReservationTickets
      onClose={() => undefined}
      request={{
        id: 'intake',
        requestId: 'request',
        contractId: contract.id,
        contractVersion: contract.version,
        branchId: 'branch',
        status: 'QUEUED',
        receivedAt: generatedAt,
        arrangement: null,
        snapshot: {
          version: 1,
          requestId: 'request',
          contractId: contract.id,
          contractNumber: contract.contractNumber,
          contractVersion: contract.version,
          createdAt: generatedAt,
          customerId: contract.customerId,
          passengerIds: passengers.map((p) => p.customerId),
          passengerAssignments: passengers,
          serviceSelections: draft.services,
          ticketSelections: draft.ticketSelections ?? [],
          selectedTicketOfferIds: draft.ticketSelections!.map((t) => t.offerId),
          hotelSelection: null,
        },
      }}
    />,
  );
  const [dialog, print] = html.split('<div data-reservation-ticket-print');
  expect(dialog).toContain('overflow-y-auto');
  expect(dialog?.match(/aria-pressed=/g)).toHaveLength(8);
  expect(dialog).toContain('دانلود PDF این مسافر');
  expect(dialog).toContain('دانلود PDF همهٔ مسافران');
  expect(dialog).toContain('data-document-preview');
  expect(print).toContain('<div data-reservation-ticket-page');
  expect(print).not.toContain('data-document-preview');
});
