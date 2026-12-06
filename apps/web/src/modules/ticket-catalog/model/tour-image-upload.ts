import type { DocumentOptionsResponseV1 } from '@nora/contracts';

export function tourImageForm(
  file: File,
  branchId: string,
  options: DocumentOptionsResponseV1['data'],
) {
  const type = options.documentTypes.find(
    (item) =>
      item.code === 'BRAND_ASSET_TEMPLATE' &&
      item.domain === 'BRAND' &&
      !item.requiresExpiry,
  );
  const category = options.categories.find(
    (item) => item.code === 'BRAND_ASSETS',
  );
  if (
    !type ||
    !category ||
    !options.branches.some((branch) => branch.id === branchId)
  )
    throw new Error('امکان بارگذاری تصویر در این شعبه وجود ندارد.');
  if (
    !['image/png', 'image/jpeg'].includes(file.type) ||
    !type.allowedMimeTypes.includes(file.type) ||
    !options.uploadPolicy.allowedMimeTypes.includes(file.type)
  )
    throw new Error('فقط تصویر PNG یا JPEG انتخاب کنید.');
  if (
    file.size < 1 ||
    file.size >
      Math.min(type.maxFileSizeBytes, options.uploadPolicy.maxFileSizeBytes)
  )
    throw new Error('حجم تصویر بیشتر از حد مجاز است.');
  const form = new FormData();
  form.set('file', file);
  form.set(
    'title',
    file.name.replace(/\.[^.]+$/, '').trim().length >= 2
      ? file.name
          .replace(/\.[^.]+$/, '')
          .trim()
          .slice(0, 150)
      : 'تصویر تور',
  );
  form.set('documentTypeId', type.id);
  form.set('categoryId', category.id);
  form.set('branchId', branchId);
  form.set('ownerUserId', options.currentUserId);
  form.set('confidentiality', 'PUBLIC');
  return form;
}
