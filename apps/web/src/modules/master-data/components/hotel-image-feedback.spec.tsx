import { isValidElement, type ReactNode } from 'react';
import type * as React from 'react';
import { expect, it, vi } from 'vitest';
import { canonicalTestTree } from '@/i18n/test-tree';
import { subscribeToToasts } from '@/components/ui/toast';
import { HotelImageUpload } from './hotel-images';

const upload = vi.hoisted(() => vi.fn());
vi.mock('../api/client', () => ({
  masterDataApi: { uploadHotelImages: upload },
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof React>()),
  useState: (initial: unknown) => [initial, vi.fn()],
}));

type Picker = {
  multiple?: boolean;
  children?: ReactNode;
  onChange?: (event: { target: { files: File[]; value: string } }) => void;
};
function gallery(tree: ReactNode): Picker['onChange'] {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = gallery(child);
      if (found) return found;
    }
  }
  if (!isValidElement<Picker>(tree)) return;
  if (tree.props.multiple) return tree.props.onChange;
  return gallery(tree.props.children);
}

it.each([
  ['هتل', 'بارگذاری تصاویر هتل'],
  ['ویزا', 'بارگذاری تصاویر ویزا'],
  ['کشور', 'بارگذاری تصاویر مقصد'],
])(
  'announces one result for the full gallery operation in %s',
  async (subject, title) => {
    const onChange = vi.fn();
    const onBusy = vi.fn();
    const choose = gallery(
      canonicalTestTree(
        HotelImageUpload({
          main: '',
          gallery: '/old.webp',
          disabled: false,
          subject,
          onChange,
          onBusy,
        }),
      ),
    );
    expect(choose).toBeDefined();
    const listener = vi.fn();
    const unsubscribe = subscribeToToasts(listener);
    const select = (count: number) =>
      choose?.({
        target: {
          files: Array.from(
            { length: count },
            () => new File(['img'], 'example.jpg'),
          ),
          value: 'example.jpg',
        },
      });
    try {
      upload.mockReset();
      select(0);
      expect(listener).not.toHaveBeenCalled();
      select(6);
      expect(upload).not.toHaveBeenCalled();
      expect(listener).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ tone: 'warning', title }),
      );
      listener.mockClear();
      upload
        .mockResolvedValueOnce(['/1.webp', '/2.webp'])
        .mockRejectedValueOnce(new Error('private:123'));
      select(3);
      await vi.waitFor(() => expect(onBusy).toHaveBeenLastCalledWith(false));
      expect(onChange).not.toHaveBeenCalled();
      expect(listener).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ tone: 'warning', title }),
      );
      expect(JSON.stringify(listener.mock.calls)).not.toContain('private:123');
      listener.mockClear();
      upload
        .mockResolvedValueOnce(['/1.webp', '/2.webp'])
        .mockResolvedValueOnce(['/3.webp']);
      select(3);
      await vi.waitFor(() =>
        expect(onChange).toHaveBeenCalledExactlyOnceWith(
          'sourceGalleryImages',
          '/old.webp|/1.webp|/2.webp|/3.webp',
        ),
      );
      expect(listener).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ tone: 'success', title }),
      );
    } finally {
      unsubscribe();
    }
  },
);
