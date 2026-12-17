import type * as PublicDocumentModule from '@/modules/travel-documents/public/use-public-document-link';
const qrState = vi.hoisted(() => ({
  current: {
    status: 'ready',
    url: 'https://example.test/d/' + 'a'.repeat(32),
    html: '',
  } as { status: string; url: string; html: string } | undefined,
}));
vi.mock(
  '@/modules/travel-documents/public/use-public-document-link',
  async (importOriginal) => ({
    ...(await importOriginal<typeof PublicDocumentModule>()),
    usePublicDocumentLink: () => qrState.current,
  }),
);
beforeEach(() => {
  qrState.current = {
    status: 'ready',
    url: 'https://example.test/d/' + 'a'.repeat(32),
    html: '',
  };
});
import { defaultVoucherSettings } from '../model/voucher-settings';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  ReservationIntakeV1,
  TravelWorkflowStateV1,
} from '@nora/contracts';
import {
  TravelDocument,
  useTravelLogo,
  readTravelLogo,
} from './travel-document';
import { ReservationSettingsForm } from './reservation-settings';
const intake = {
  snapshot: {
    contractNumber: 'SYNTHETIC',
    passengerIds: [],
    serviceSelections: [],
    hotelSelection: null,
  },
  workflow: {
    version: 1,
    supplierStatus: 'NEW',
    voucherIssued: false,
    roomOrder: [],
    ageOverrides: {},
    branding: {
      kind: 'OWN',
      referenceId: 'company',
      name: 'Synthetic Company',
      logoFileId: null,
      companyCode: 'NIYAYESH_SEIR_SAHAR',
    },
  },
} as unknown as ReservationIntakeV1 & { workflow: TravelWorkflowStateV1 };
const supplier = defaultVoucherSettings(intake, {});
supplier.brokerId = 'broker';
supplier.text.broker = 'BROKER';
intake.workflow.supplierFormSettings = supplier;

describe('travel output branding and readiness', () => {
  it('previews an unbranded voucher even when barcode sharing and the agency logo are unavailable', () => {
    qrState.current = { status: 'failed', url: '', html: '' };
    const issued = {
      ...intake,
      workflow: { ...intake.workflow, voucherIssued: true },
    };
    const html = renderToStaticMarkup(
      <TravelDocument intake={issued} voucher unbranded />,
    );
    expect(html).toContain('HOTEL VOUCHER');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<footer');
    expect(html).not.toContain('data-reservation-footer');
    expect(html).not.toContain('Synthetic Company');
    expect(html).not.toContain('disabled=""');
  });
  it('preserves supplier price columns while hiding legacy totals and keeping customer vouchers price-free', () => {
    const settings = {
      ...supplier,
      hotelPurchasePrices: [{ amount: '123.50', currencyCode: 'EUR' }],
      supplierFormPrices: { pp: { amount: '45.25', currencyCode: 'EUR' } },
    };
    const priced = {
      ...intake,
      workflow: {
        ...intake.workflow,
        supplierFormSettings: settings,
        voucherSettings: settings,
      },
    };
    expect(
      defaultVoucherSettings(
        {
          ...priced,
          workflow: { ...priced.workflow, voucherSettings: settings },
        },
        {},
      ).hotelPurchasePrices,
    ).toEqual(settings.hotelPurchasePrices);
    expect(renderToStaticMarkup(<TravelDocument intake={priced} />)).toContain(
      '45.25 EUR',
    );
    expect(
      renderToStaticMarkup(<TravelDocument intake={priced} />),
    ).not.toContain('123.50');
    expect(
      renderToStaticMarkup(<TravelDocument intake={priced} voucher />),
    ).not.toContain('123.50 €');
    expect(
      renderToStaticMarkup(<TravelDocument intake={priced} voucher />),
    ).not.toContain('45.25');
  });
  it('places one supplier picker before the single reservation preview', () => {
    const html = renderToStaticMarkup(
      <ReservationSettingsForm
        intake={intake}
        refs={{}}
        showDocument
        onDirty={() => {}}
        onSaved={() => {}}
      />,
    );
    expect(html.match(/data-document-preview/g)).toHaveLength(1);
    expect(html.match(/data-reservation-form-page/g)).toHaveLength(1);
    expect(html).not.toContain('BOOKING SUMMARY');
    expect(html).not.toContain('Reservation details');
    expect(html.indexOf('role="combobox"')).toBeLessThan(
      html.indexOf('data-document-preview'),
    );
    expect(html).not.toMatch(
      /<label[^>]*>[^<]*<span[^>]*>[^<]*<\/span><div[^>]*[^]*?role="combobox"/,
    );
  });
  it('uses the registered own-company code for its real bundled logo', () => {
    const html = renderToStaticMarkup(<TravelDocument intake={intake} />);
    expect(html).toContain('/brand/niyayesh.png');
    expect(html).toContain('SYNTHETIC');
  });
  it('renders an issued hotel voucher with booking reference and stamp in the shared theme', () => {
    const settings = defaultVoucherSettings(intake, {});
    settings.text.broker = 'SYNTHETIC BROKER';
    settings.brokerId = 'broker';
    settings.leaderId = 'leader';
    settings.flags.hotel = true;
    const html = renderToStaticMarkup(
      <TravelDocument
        intake={{
          ...intake,
          workflow: {
            ...intake.workflow,
            voucherIssued: true,
            supplierStatus: 'CONFIRMED',
            supplierReference: 'SUPPLIER-TEST',
            voucherSettings: settings,
          },
        }}
        voucher
      />,
    );
    expect(html).toContain('HOTEL VOUCHER');
    expect(html).toContain('دانلود واچر');
    expect(html).toMatch(/SUPPLIER<\/span><b[^>]*>0<\/b>/);
    expect(html).not.toContain('SYNTHETIC BROKER');
    expect(html).toContain('STAMP');
    expect(html).not.toContain('DBL · DOUBLE');
    expect(html).not.toContain('subject to supplier confirmation');
  });
  it('does not render an unissued voucher', () => {
    const html = renderToStaticMarkup(
      <TravelDocument intake={intake} voucher />,
    );
    expect(html).not.toContain('SYNTHETIC');
    expect(html).toContain('disabled');
  });
  it('does not substitute the own logo for an agency with unavailable logo', () => {
    const html = renderToStaticMarkup(
      <TravelDocument
        intake={{
          ...intake,
          workflow: {
            ...intake.workflow,
            branding: {
              kind: 'AGENCY',
              referenceId: 'agency',
              name: 'Synthetic Agency',
              logoFileId: 'unavailable',
            },
          },
        }}
      />,
    );
    expect(html).not.toContain('/brand/niyayesh-seir-full.png');
    expect(html).toContain('disabled');
  });
});

it('applies an unsaved selected broker immediately without adding a manual supplier input', () => {
  const settings = defaultVoucherSettings(intake, {});
  settings.text.broker = 'SELECTED BROKER';
  settings.brokerId = 'broker';
  const html = renderToStaticMarkup(
    <TravelDocument intake={intake} previewSettings={settings} dirty />,
  );
  expect(html).toContain('SELECTED BROKER');
  expect(html).not.toContain('reservation-supplier-name');
  expect(html.match(/data-reservation-form-page/g)).toHaveLength(1);
  expect(html).toContain('erp@niyayeshseir.com');
});

it('renders brokerless reservation forms and leaderless issued vouchers for contracts without transfer', () => {
  const settings = defaultVoucherSettings(intake, {});
  delete settings.brokerId;
  delete settings.leaderId;
  settings.text.broker = '';
  const noTransfer = {
    ...intake,
    workflow: {
      ...intake.workflow,
      supplierFormSettings: settings,
      voucherSettings: settings,
      voucherIssued: true,
      supplierStatus: 'CONFIRMED' as const,
    },
  };
  expect(
    renderToStaticMarkup(<TravelDocument intake={noTransfer} />),
  ).toContain('data-document-preview');
  expect(
    renderToStaticMarkup(<TravelDocument intake={noTransfer} voucher />),
  ).toContain('data-document-preview');
});
it('hides the reservation preview without a selected broker when the contract has transfer', () => {
  const workflow = { ...intake.workflow };
  delete workflow.supplierFormSettings;
  const html = renderToStaticMarkup(
    <TravelDocument
      intake={{
        ...intake,
        snapshot: {
          ...intake.snapshot,
          serviceSelections: [{ kind: 'TRANSFER' }] as never,
        },
        workflow,
      }}
    />,
  );
  expect(html).not.toContain('data-document-preview');
  expect(html).toContain('disabled');
});
it('hides an issued voucher without a selected directory leader when the contract has transfer', () => {
  const settings = defaultVoucherSettings(intake, {});
  settings.brokerId = 'broker';
  const html = renderToStaticMarkup(
    <TravelDocument
      intake={{
        ...intake,
        snapshot: {
          ...intake.snapshot,
          serviceSelections: [{ kind: 'TRANSFER' }] as never,
        },
        workflow: {
          ...intake.workflow,
          voucherIssued: true,
          voucherSettings: settings,
        },
      }}
      voucher
    />,
  );
  expect(html).not.toContain('data-document-preview');
});

it.each([false, true])(
  'uses the supplied transparent Jahan logo for reservation/voucher=%s even with an old uploaded logo',
  (voucher) => {
    const companyIntake = structuredClone(intake);
    companyIntake.workflow.branding = {
      kind: 'OWN',
      companyCode: 'JAHAN_BASTAN',
      referenceId: 'company',
      name: 'نیایش سیر سحر',
      logoFileId: 'old-logo',
    };
    companyIntake.workflow.voucherIssued = true;
    const settings = defaultVoucherSettings(companyIntake, {});
    settings.brokerId = 'broker';
    settings.leaderId = 'leader';
    settings.text.broker = 'BROKER';
    companyIntake.workflow.voucherSettings = settings;
    const html = renderToStaticMarkup(
      <TravelDocument intake={companyIntake} voucher={voucher} />,
    );
    expect(html).toContain('/brand/jahan-bastan-transparent.png');
    expect(html).toContain('jahanLogo');
    expect(html).toContain('Jahan Bastan');
    expect(html).not.toContain('نیایش');
    expect(html).not.toContain('niyayeshseir.com');
  },
);

it('keeps direct download available on an issued reservation form', () => {
  const issued = {
    ...intake,
    workflow: {
      ...intake.workflow,
      supplierStatus: 'REQUESTED' as const,
      sentSupplierFormSettings: supplier,
      supplierFormSettings: supplier,
    },
  };
  const html = renderToStaticMarkup(<TravelDocument intake={issued} />);
  expect(html).toContain('دانلود مستقیم PDF فرم رزرواسیون');
  expect(html).not.toContain('چاپ / ذخیره PDF');
  expect(html).not.toContain('Save as PDF');
  expect(html).not.toContain('Special room:');
  expect(html).not.toContain('Country:');
  expect(html).not.toContain('subject to supplier confirmation');
});

it('waits for the canonical QR before making the saved form printable', () => {
  qrState.current = undefined;
  const html = renderToStaticMarkup(<TravelDocument intake={intake} />);
  expect(html).toContain('در حال آماده‌سازی بارکد مدرک…');
  expect(html).not.toContain('data-document-preview');
});
it('never prints a pending QR after publication fails', () => {
  qrState.current = { status: 'failed', url: '', html: '' };
  const html = renderToStaticMarkup(<TravelDocument intake={intake} />);
  expect(html).toContain('آماده‌سازی بارکد انجام نشد');
  expect(html).not.toContain('data-document-preview');
});
it('uses the ready document capability in the printed form', () => {
  const html = renderToStaticMarkup(<TravelDocument intake={intake} />);
  expect(html).toContain(qrState.current!.url);
  expect(html).toContain('data-document-preview');
});
it('preserves offline legacy preview only when hosting is explicitly disabled', () => {
  qrState.current = { status: 'disabled', url: '', html: '' };
  expect(renderToStaticMarkup(<TravelDocument intake={intake} />)).toContain(
    'data-document-preview',
  );
});

it('suppresses ticket logo lookup without changing normal voucher/supplier logo resolution', () => {
  function Probe({ ticket }: { ticket: boolean }) {
    const value = useTravelLogo(
      {
        ...intake.workflow.branding!,
        companyCode: 'JAHAN_BASTAN',
        ticketWithoutLogo: true,
        logoFileId: 'unavailable',
      },
      ticket,
    );
    return <div data-logo={value.logo} data-error={value.error} />;
  }
  const ticket = renderToStaticMarkup(<Probe ticket />);
  expect(ticket).toContain('data-logo=""');
  expect(ticket).toContain('data-error=""');
  expect(renderToStaticMarkup(<Probe ticket={false} />)).toContain(
    '/brand/jahan-bastan-transparent.png',
  );
});
it.each([false, true])(
  'uses the supplied original Ghestiroo logo for reservation/voucher=%s even with an old uploaded logo',
  (voucher) => {
    const companyIntake = structuredClone(intake);
    companyIntake.workflow.branding = {
      kind: 'OWN',
      companyCode: 'GHESATI_RO',
      referenceId: 'company',
      name: 'قسطی رو',
      logoFileId: 'old-logo',
    };
    companyIntake.workflow.voucherIssued = true;
    const settings = defaultVoucherSettings(companyIntake, {});
    settings.brokerId = 'broker';
    settings.leaderId = 'leader';
    settings.text.broker = 'BROKER';
    companyIntake.workflow.voucherSettings = settings;
    const html = renderToStaticMarkup(
      <TravelDocument intake={companyIntake} voucher={voucher} />,
    );
    expect(html).toContain('/brand/ghesati-ro.png');
    expect(html).toContain('ghesatiLogo');

    expect(html).not.toContain('نیایش');
    expect(html).not.toContain('niyayeshseir.com');
  },
);

it('loads Sales preview branding from the released contract instead of the generic archive', async () => {
  vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'http://api.test/api/v1');
  const fetcher = vi.fn().mockResolvedValue(
    new Response(new Uint8Array([1]), {
      headers: { 'Content-Type': 'image/png' },
    }),
  );
  vi.stubGlobal('fetch', fetcher);
  try {
    const result = await readTravelLogo('private-logo', 'contract');
    expect(result.blob?.size).toBe(1);
    expect(fetcher.mock.calls[0]?.[0]).toContain(
      '/sales/contracts/contract/travel-documents/branding-logo',
    );
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      credentials: 'include',
      cache: 'no-store',
    });
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it.each([403, 404])(
  'handles a Sales preview logo response %s without bypassing financial denial',
  async (status) => {
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'http://api.test/api/v1');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{}', { status })),
    );
    try {
      if (status === 404)
        await expect(readTravelLogo('missing', 'contract')).resolves.toEqual({
          blob: null,
        });
      else
        await expect(readTravelLogo('private', 'contract')).rejects.toThrow();
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  },
);

it('enables download and displays the saved broker only after persistence', () => {
  const settings = structuredClone(supplier);
  settings.text.broker = 'UNSAVED BROKER';
  const saved = structuredClone(supplier);
  saved.text.broker = '';
  const request = {
    ...intake,
    snapshot: {
      ...intake.snapshot,
      serviceSelections: [{ kind: 'TRANSFER' }] as never,
    },
    workflow: { ...intake.workflow, supplierFormSettings: saved },
  };

  const before = renderToStaticMarkup(
    <TravelDocument intake={request} previewSettings={settings} />,
  );
  expect(before).toContain('disabled=""');
  expect(before).not.toContain('UNSAVED BROKER');
  saved.text.broker = 'PERSISTED BROKER';
  const after = renderToStaticMarkup(
    <TravelDocument intake={request} previewSettings={settings} />,
  );
  expect(after).not.toContain('disabled=""');
  expect(after).toContain('PERSISTED BROKER');
});
