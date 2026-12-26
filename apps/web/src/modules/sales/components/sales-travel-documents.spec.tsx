import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type {
  ReservationIntakeV1,
  TravelWorkflowStateV1,
} from '@nora/contracts';

vi.mock('@/modules/reservations/components/travel-document', () => ({
  TravelDocument: ({
    salesContractId,
    voucher,
    unbranded,
  }: {
    salesContractId: string;
    voucher: boolean;
    unbranded: boolean;
  }) => (
    <div
      data-contract={salesContractId}
      data-voucher={voucher}
      data-unbranded={unbranded}
    >
      Hotel voucher
    </div>
  ),
}));

vi.mock('@/components/ui/overlays', () => ({
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <>{children}</> : null,
  DialogContent: ({ children }: { children: ReactNode }) => (
    <section role="dialog">{children}</section>
  ),
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: ReactNode }) => (
    <p>{children}</p>
  ),
}));

import {
  SalesContractTermsDownload,
  SalesHotelVoucher,
  SalesTravelDocuments,
} from './sales-travel-documents';

describe('Sales contract terms download', () => {
  it('downloads the shared contract terms PDF with a clear filename', () => {
    const html = renderToStaticMarkup(<SalesContractTermsDownload />);

    expect(html).toContain('href="/contracts/terms.pdf"');
    expect(html).toContain('download="مفاد-قرارداد.pdf"');
    expect(html).toContain('aria-label="دانلود PDF مفاد قرارداد"');
    expect(html).toContain('دانلود مفاد قرارداد');
  });

  it('does not expose travel documents before the authorized server read succeeds', () => {
    const html = renderToStaticMarkup(
      <SalesTravelDocuments contractId="synthetic-contract" />,
    );

    expect(html).not.toContain('/contracts/terms.pdf');
    expect(html).toContain('مدارک مسافر · تأیید مالی');
  });
});

describe('Sales hotel voucher availability', () => {
  function renderVoucher({
    hotel = false,
    selected = false,
    issued = false,
    floating = false,
  } = {}) {
    const intake = {
      snapshot: {
        hotelSelection: selected ? { hotelId: 'synthetic-hotel' } : null,
        serviceSelections: [
          {
            kind: 'FLIGHT',
            metadata: floating ? { purchaseSupplyType: 'FLOATING' } : {},
          },
          ...(hotel ? [{ kind: 'HOTEL' }] : []),
        ],
      },
      workflow: { voucherIssued: issued },
    } as unknown as ReservationIntakeV1 & { workflow: TravelWorkflowStateV1 };
    return renderToStaticMarkup(
      <SalesHotelVoucher
        intake={intake}
        contractId="synthetic-contract"
        unbranded
      />,
    );
  }

  it.each([false, true])(
    'omits voucher output for ticket-only contracts even when issued=%s',
    (issued) => {
      expect(renderVoucher({ issued })).toBe('');
    },
  );
  it.each([{ hotel: true }, { selected: true }])(
    'keeps the pending notice for saved hotel facts %j',
    (facts) => {
      expect(renderVoucher(facts)).toContain('واچر هنوز صادر نشده است.');
    },
  );
  it('keeps issued hotel downloads and their contract/branding options', () => {
    const html = renderVoucher({ selected: true, issued: true });
    expect(html).toContain('Hotel voucher');
    expect(html).toContain('data-contract="synthetic-contract"');
    expect(html).toContain('data-voucher="true"');
    expect(html).toContain('data-unbranded="true"');
    expect(html).not.toContain('واچر هنوز');
  });
  it('preserves the floating-contract pending-notice exemption', () => {
    expect(renderVoucher({ selected: true, floating: true })).toBe('');
    expect(
      renderVoucher({ selected: true, floating: true, issued: true }),
    ).toContain('Hotel voucher');
  });
});

import { PassengerDocuments } from './sales-travel-documents';
import { downloadTicketPdf } from '@/modules/reservations/components/reservation-tickets';
import { saveOutputFiles } from '@/lib/mobile-output';
import { downloadInsurancePolicies } from '@/modules/reservations/components/reservation-insurance-documents';

vi.mock('@/lib/mobile-output', () => ({ saveOutputFiles: vi.fn() }));
vi.mock('@/lib/environment', () => ({ getPublicApiBaseUrl: () => '/api/v1' }));

describe('passenger delivery matrix', () => {
  const intake = (kinds: string[]) =>
    ({
      id: 'request',
      workflow: { branding: {} },
      snapshot: {
        contractNumber: 'S-1',
        passengerIds: ['a', 'b'],
        passengerAssignments: ['a', 'b'].map((customerId) => ({
          customerId,
          displayNameSnapshot: 'Passenger ' + customerId,
          serviceClientKeys: kinds,
          ageCategory: 'ADT',
        })),
        serviceSelections: kinds.map((kind) => ({ kind, clientKey: kind })),
        ticketSelections: [],
      },
    }) as unknown as ReservationIntakeV1 & { workflow: TravelWorkflowStateV1 };
  const render = (kinds: string[]) =>
    renderToStaticMarkup(
      <PassengerDocuments
        intake={intake(kinds)}
        contractId="contract"
        unbranded={false}
        setUnbranded={vi.fn()}
        preview={vi.fn()}
      />,
    );
  it('only shows contracted document categories', () => {
    const html = render(['INSURANCE']);
    expect(html).toContain('Passenger a');
    expect(html).toContain('دانلود همه بیمه‌نامه‌ها');
    expect(html).not.toContain('راهنمای اطلاعات لازم برای بیمه');
    expect(html).not.toContain('بلیط');
    expect(html).not.toContain('واچر');
    const flight = render(['FLIGHT']);
    expect(flight).toContain('دانلود همه بلیط‌ها');
    expect(flight).not.toContain('بیمه');
    const hotel = render(['HOTEL']);
    expect(hotel).toContain('واچر هتل');
    expect(hotel).not.toContain('<table');
    expect(hotel).toContain('مفاد قرارداد');
  });
  it('requests one scoped all-passenger PDF and saves two independent insurance PDFs', async () => {
    const fetcher = vi.fn(
      async () =>
        new Response('%PDF-test', {
          headers: { 'content-type': 'application/pdf' },
        }),
    );
    vi.stubGlobal('fetch', fetcher);
    try {
      await downloadTicketPdf(intake(['FLIGHT']), true, undefined, 'contract');
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(fetcher).toHaveBeenCalledWith(
        '/reservations/requests/request/tickets/pdf?unbranded=true&salesContractId=contract',
        expect.objectContaining({ credentials: 'include' }),
      );
      expect(saveOutputFiles).toHaveBeenCalledWith(
        [{ name: 'tickets-S-1-all.pdf', blob: expect.any(Blob) }],
        { action: 'دریافت بلیط' },
      );
      const save = vi.fn();
      await downloadInsurancePolicies(
        'sales/contracts/contract/insurance',
        [{ id: 'one' }, { id: 'two' }],
        save,
      );
      expect(save).toHaveBeenCalledTimes(2);
      expect(save.mock.calls[0]?.[1]).not.toBe(save.mock.calls[1]?.[1]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
