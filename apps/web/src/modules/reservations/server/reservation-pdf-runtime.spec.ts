import { it, expect } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { defaultVoucherSettings } from '../model/voucher-settings';
import type { ReservationFormIntake } from '../model/reservation-form';
import {
  prepareReservationHtml,
  renderReservationPdf,
} from './reservation-pdf';

it.runIf(process.env.RESERVATION_PDF_RUNTIME_SMOKE === '1')(
  'renders six synthetic passengers on one actual A4 page without a configured font path',
  async () => {
    const ids = Array.from(
      { length: 6 },
      (_, index) => `passenger-${index + 1}`,
    );
    const intake = {
      id: '00000000-0000-4000-8000-000000000001',
      receivedAt: '2026-09-10T10:00:00Z',
      snapshot: {
        contractNumber: 'SYNTHETIC',
        passengerIds: ids,
        passengerAssignments: ids.map((customerId, index) => ({
          customerId,
          displayNameSnapshot: `SYNTHETIC PASSENGER ${index + 1}`,
          ageCategory: 'ADT',
          serviceClientKeys: [],
        })),
        serviceSelections: [],
        hotelSelection: null,
      },
      workflow: {
        version: 1,
        supplierStatus: 'NEW',
        roomOrder: ids,
        ageOverrides: {},
        branding: {
          kind: 'OWN',
          companyCode: 'NIYAYESH_SEIR_SAHAR',
          name: 'Synthetic',
        },
      },
    } as unknown as ReservationFormIntake;
    intake.workflow.supplierFormSettings = defaultVoucherSettings(intake, {});
    intake.workflow.supplierFormSettings.text.broker = 'Synthetic Supplier';
    intake.workflow.supplierFormSettings.text.remarks =
      'SYNTHETIC NOTICE PDF ONLY';
    const [logo, css] = await Promise.all([
      readFile(join(process.cwd(), 'public/brand/niyayesh.png')),
      readFile(
        join(
          process.cwd(),
          'src/modules/reservations/components/reservation-form-sheet.module.css',
        ),
        'utf8',
      ),
    ]);
    const previousFont = process.env.SALES_PDF_NAZANIN_PATH;
    delete process.env.SALES_PDF_NAZANIN_PATH;
    try {
      const pdf = await renderReservationPdf(
        intake,
        {},
        `data:image/png;base64,${logo.toString('base64')}`,
        css,
        false,
        'https://niyayehseir.com',
      );
      await writeFile(
        join(tmpdir(), 'reservation-single-form-footer.pdf'),
        pdf,
      );
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      const html = await prepareReservationHtml(
        intake,
        {},
        `data:image/png;base64,${logo.toString('base64')}`,
        css,
      );
      expect(html).toContain('SYNTHETIC NOTICE PDF ONLY');
      const info = spawnSync('pdfinfo', ['-'], {
        input: pdf,
        encoding: 'utf8',
      });
      expect(info.status).toBe(0);
      expect(info.stdout).toMatch(/^Pages:\s+1$/m);
      expect(info.stdout).toMatch(/^Page size:.*\(A4\)/m);
      const large = structuredClone(intake);
      large.snapshot.passengerIds = Array.from(
        { length: 80 },
        (_, i) => 'guest-' + i,
      );
      large.workflow.roomOrder = [...large.snapshot.passengerIds];
      large.snapshot.passengerAssignments = large.snapshot.passengerIds.map(
        (customerId, i) => ({
          customerId,
          displayNameSnapshot: `SYNTHETIC GUEST ${String(i + 1).padStart(3, '0')}`,
          ageCategory: 'ADT',
          serviceClientKeys: [],
        }),
      ) as never;
      large.workflow.supplierFormSettings = defaultVoucherSettings(large, {});
      const multi = await renderReservationPdf(
        large,
        {},
        `data:image/png;base64,${logo.toString('base64')}`,
        css,
        false,
        'https://example.test',
      );
      await writeFile(
        join(tmpdir(), 'reservation-multipage-footer.pdf'),
        multi,
      );
      const multiInfo = spawnSync('pdfinfo', ['-'], {
        input: multi,
        encoding: 'utf8',
      });
      expect(multiInfo.status).toBe(0);
      expect(
        Number(multiInfo.stdout.match(/^Pages:\s+(\d+)/m)?.[1]),
      ).toBeGreaterThan(1);
    } finally {
      if (previousFont === undefined) delete process.env.SALES_PDF_NAZANIN_PATH;
      else process.env.SALES_PDF_NAZANIN_PATH = previousFont;
    }
  },
  180_000,
);

it.each(['fa', 'en'] as const)(
  'keeps multiline supplier NOTICE verbatim while localizing the %s print template',
  async (language) => {
    const intake = {
      id: '00000000-0000-4000-8000-000000000001',
      receivedAt: '2026-09-10T10:00:00Z',
      snapshot: {
        contractNumber: 'SYNTHETIC',
        passengerIds: [],
        passengerAssignments: [],
        serviceSelections: [],
        hotelSelection: null,
      },
      workflow: {
        version: 5,
        supplierStatus: 'NEW',
        roomOrder: [],
        ageOverrides: {},
        note: 'STAFF ONLY',
        branding: {
          kind: 'OWN',
          companyCode: 'NIYAYESH_SEIR_SAHAR',
          name: 'Synthetic',
        },
      },
    } as unknown as ReservationFormIntake;
    const settings = defaultVoucherSettings(intake, {});
    settings.text.remarks =
      'یادداشت آزمایشی رزرواسیون\n  EXACT $& <script>alert(1)</script>\nسفر';
    intake.workflow.supplierFormSettings = settings;
    intake.workflow.sentSupplierFormSettings = structuredClone(settings);
    intake.workflow.sentSupplierFormSettings.text.remarks = 'OLD NOTICE';
    const html = await prepareReservationHtml(
      intake,
      {},
      'data:image/png;base64,c2FmZQ==',
      '',
      false,
      '',
      language,
    );
    expect(html).toContain('SPECIAL REQUESTS / REMARKS');
    expect(html).toContain(
      'یادداشت آزمایشی رزرواسیون\n  EXACT $&amp; &lt;script&gt;alert(1)&lt;/script&gt;\nسفر',
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('STAFF ONLY');
    expect(html).not.toContain('OLD NOTICE');
    expect(intake.workflow.sentSupplierFormSettings.text.remarks).toBe(
      'OLD NOTICE',
    );
  },
);
