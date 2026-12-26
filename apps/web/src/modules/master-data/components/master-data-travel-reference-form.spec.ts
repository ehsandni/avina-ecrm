import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MasterDataRecord } from '@nora/contracts';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./master-data-profile-dialog', () => ({
  MasterDataProfileDialog: ({ children }: { children: ReactNode }) => children,
}));
import { MasterDataTravelReferenceForm } from './master-data-travel-reference-form';

function render(
  resource: 'transfer-types' | 'visa-services',
  attributes: MasterDataRecord['attributes'] = {},
  editing = true,
) {
  const record: MasterDataRecord = {
    id: 'test-record',
    resource,
    code: 'TEST_REFERENCE',
    name: 'عنوان آزمون',
    status: 'inactive',
    version: 2,
    createdAt: '2026-08-31T00:00:00Z',
    updatedAt: '2026-08-31T00:00:00Z',
    attributes,
  };
  return renderToStaticMarkup(
    createElement(MasterDataTravelReferenceForm, {
      resource,
      ...(editing ? { record } : {}),
      onOpenChange: () => undefined,
      onPersist: async () => undefined,
    }),
  );
}
describe('travel reference form fields', () => {
  it('keeps cancellation separate from saving an edited travel reference', () => {
    const html = render('transfer-types');
    expect(html).toMatch(
      /<button[^>]*type="button"[^>]*>[^<]*انصراف[^<]*<\/button>/,
    );
    expect(html).toContain('type="submit"');
  });

  it.each([
    ['create', false],
    ['edit', true],
  ] as const)(
    'hides minimum capacity in the transfer %s form while retaining the maximum',
    (_, editing) => {
      const html = render(
        'transfer-types',
        {
          vehicleType: 'ون',
          serviceMode: 'PRIVATE',
          suggestedCapacityMin: 4,
          suggestedCapacity: 8,
        },
        editing,
      );
      for (const label of [
        'کد',
        'عنوان فارسی',
        'وسیله',
        'شیوه سرویس',
        'حداکثر ظرفیت پیشنهادی',
        'شرح',
        'استفاده',
        'وضعیت',
      ])
        expect(html).toContain(label);
      expect(html).not.toContain('حداقل ظرفیت پیشنهادی');
      expect(html).not.toContain('transfer-types-suggestedCapacityMin');
      expect(html).toMatch(/id="transfer-types-code"[^>]*readOnly=""/i);
      expect(html).toMatch(/id="transfer-usage"[^>]*readOnly=""/i);
      expect(html).toContain('در انتظار اتصال رزرو');
    },
  );
  it.each([
    ['create', false],
    ['edit', true],
  ] as const)(
    'hides validity mode in the visa %s form while retaining fixed days',
    (_, editing) => {
      const html = render(
        'visa-services',
        { referenceValidityMode: 'DAYS', referenceValidityDays: 90 },
        editing,
      );
      for (const label of [
        'کد',
        'عنوان فارسی',
        'کشور مقصد',
        'نوع ویزا',
        'مدت اعتبار مرجع',
        'مدارک مورد نیاز',
        'وضعیت',
      ])
        expect(html).toContain(label);
      expect(html).toContain('visa-services-referenceValidityDays');
      if (editing) expect(html).toContain('value="90"');
      expect(html).toContain('id="visa-services-requiredDocumentNames-help"');
      expect(html).toContain(
        'aria-describedby="visa-services-requiredDocumentNames-help"',
      );
      expect(html).toContain('افزودن مدرک');
      expect(html.match(/type="file"/g)).toHaveLength(2);
      expect(html).toContain('id="visa-services-sourceMainImage"');
      expect(html).toContain('id="visa-services-sourceGalleryImages" multiple');
      expect(html).not.toContain('passportNumber');
      expect(html).not.toContain('نوع اعتبار مرجع');
      expect(html).not.toContain('visa-services-referenceValidityMode');
    },
  );
  it('keeps fixed days hidden for a legacy passport-expiry record', () => {
    const html = render('visa-services', {
      referenceValidityMode: 'PASSPORT_EXPIRY',
      referenceValidityDays: null,
    });
    expect(html).not.toContain('id="visa-services-referenceValidityDays"');
    expect(html).toContain('aria-label="پاک‌کردن وضعیت"');
  });
  it('renders saved document names with accessible remove actions', () => {
    const html = render('visa-services', {
      requiredDocumentNames: '["پاسپورت","عکس"]',
    });
    expect(html).toContain('پاسپورت');
    expect(html).toContain('عکس');
    expect(html).toContain('aria-label="حذف پاسپورت"');
    expect(html).not.toContain('guidanceFileReference');
  });
});
