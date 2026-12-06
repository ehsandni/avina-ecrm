import { expect, it } from 'vitest';
import type { DocumentOptionsResponseV1 } from '@nora/contracts';
import { tourImageForm } from './tour-image-upload';
const options = {
  currentUserId: 'owner',
  branches: [{ id: 'branch' }],
  documentTypes: [
    {
      id: 'type',
      code: 'BRAND_ASSET_TEMPLATE',
      domain: 'BRAND',
      requiresExpiry: false,
      allowedMimeTypes: ['image/png'],
      maxFileSizeBytes: 1000,
    },
  ],
  categories: [{ id: 'category', code: 'BRAND_ASSETS' }],
  uploadPolicy: { allowedMimeTypes: ['image/png'], maxFileSizeBytes: 1000 },
} as unknown as DocumentOptionsResponseV1['data'];
it('uploads a tour photo with automatic archive fields and the selected branch', () => {
  const file = new File(['pixels'], 'Antalya.png', { type: 'image/png' });
  const form = tourImageForm(file, 'branch', options);
  expect(form.get('title')).toBe('Antalya');
  expect(form.get('documentTypeId')).toBe('type');
  expect(form.get('categoryId')).toBe('category');
  expect(form.get('ownerUserId')).toBe('owner');
  expect(form.get('branchId')).toBe('branch');
  expect(form.get('confidentiality')).toBe('PUBLIC');
  expect(form.get('validUntil')).toBeNull();
});
it('rejects unauthorized branches and files outside the image policy', () => {
  expect(() =>
    tourImageForm(
      new File(['x'], 'x.png', { type: 'image/png' }),
      'other',
      options,
    ),
  ).toThrow('شعبه');
  expect(() =>
    tourImageForm(
      new File(['x'], 'x.svg', { type: 'image/svg+xml' }),
      'branch',
      options,
    ),
  ).toThrow('PNG');
  expect(() =>
    tourImageForm(
      new File(['x'.repeat(1001)], 'x.png', { type: 'image/png' }),
      'branch',
      options,
    ),
  ).toThrow('حجم');
});

it.each(['a.png', ' .png', '.png'])(
  'uses a valid automatic title for the file %s',
  (name) => {
    const form = tourImageForm(
      new File(['x'], name, { type: 'image/png' }),
      'branch',
      options,
    );
    expect(form.get('title')).toBe('تصویر تور');
  },
);
