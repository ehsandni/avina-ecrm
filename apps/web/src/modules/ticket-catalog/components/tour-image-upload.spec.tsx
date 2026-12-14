import { isValidElement, type ReactNode } from 'react';
import type * as React from 'react';
import { expect, it, vi } from 'vitest';
import { canonicalTestTree } from '@/i18n/test-tree';
import { TourImageUpload } from './tour-image-upload';

const api = vi.hoisted(() => ({
  tourImageOptions: vi.fn(),
  uploadTourImage: vi.fn(),
  detail: vi.fn(),
}));
vi.mock('@/modules/documents/api/client', () => ({ documentsApi: api }));
vi.mock('../model/tour-image-upload', () => ({
  tourImageForm: () => new FormData(),
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof React>()),
  useState: (initial: unknown) => [initial, vi.fn()],
  useRef: (current: unknown) => ({ current }),
  useEffect: vi.fn(),
}));

function findPicker(tree: ReactNode):
  | React.ReactElement<{
      onChange: (event: { target: { files: File[]; value: string } }) => void;
    }>
  | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const picker = findPicker(child);
      if (picker) return picker;
    }
  }
  if (!isValidElement<Record<string, unknown>>(tree)) return undefined;
  if (tree.props.type === 'file') return tree as ReturnType<typeof findPicker>;
  return findPicker(tree.props.children as ReactNode);
}

it('attaches the image from the first upload response without polling Documents', async () => {
  const onChange = vi.fn();
  api.tourImageOptions.mockResolvedValue({ data: {} });
  api.uploadTourImage.mockResolvedValue({
    data: {
      id: 'new-image',
      branchId: 'branch',
      currentVersion: { scanStatus: 'CLEAN' },
      capabilities: { viewFile: true },
    },
  });
  const picker = findPicker(
    canonicalTestTree(
      TourImageUpload({
        branchId: 'branch',
        documentId: 'old-image',
        onChange,
      }),
    ),
  );
  expect(picker).toBeDefined();
  picker?.props.onChange({
    target: {
      files: [new File(['test'], 'tour.png', { type: 'image/png' })],
      value: 'tour.png',
    },
  });

  await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith('new-image'));
  expect(api.tourImageOptions).toHaveBeenCalledWith('branch');
  expect(api.uploadTourImage).toHaveBeenCalledTimes(1);
  expect(api.detail).not.toHaveBeenCalled();
});
