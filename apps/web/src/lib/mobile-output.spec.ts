import { subscribeToToasts } from '@/components/ui/toast';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { presentMobileOutput, saveOutputFiles } from './mobile-output';

const files = ['first.pdf', 'second.pdf'].map((name) => ({
  name,
  blob: new Blob([name], { type: 'application/pdf' }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('device file output', () => {
  it('keeps partial files available without announcing a successful batch', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToToasts(listener);
    const open = vi.fn(() => true);
    vi.stubGlobal('window', {
      RubiMobileOutput: { available: () => true, open },
    });
    try {
      saveOutputFiles(files.slice(0, 1), { defer: true });
      expect(open).toHaveBeenCalledExactlyOnceWith([files[0]]);
      expect(listener).not.toHaveBeenCalled();
      saveOutputFiles(files, { action: 'دریافت بیمه‌نامه' });
      expect(listener).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ tone: 'info', title: 'دریافت بیمه‌نامه' }),
      );
    } finally {
      unsubscribe();
    }
  });
  it('does not render a second copy of the export on unsupported devices', () => {
    const getFiles = vi.fn(() => files);
    const open = vi.fn();
    vi.stubGlobal('window', {
      RubiMobileOutput: { available: () => false, open },
    });
    expect(presentMobileOutput(getFiles)).toBeFalsy();
    expect(getFiles).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('presents the entire batch once, without starting automatic downloads', () => {
    const open = vi.fn(() => true);
    vi.stubGlobal('window', {
      RubiMobileOutput: { available: () => true, open },
    });
    saveOutputFiles([]);
    saveOutputFiles(files);
    expect(open).toHaveBeenCalledExactlyOnceWith(files);
  });

  it('falls back to separate downloads and releases URLs when the device cannot open the dialog', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {
      RubiMobileOutput: { available: () => true, open: () => false },
    });
    const revokeObjectURL = vi.fn();
    const createObjectURL = vi
      .fn()
      .mockReturnValueOnce('blob:first')
      .mockReturnValueOnce('blob:second');
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const downloads: string[] = [];
    const remove = vi.fn();
    vi.stubGlobal('document', {
      body: { appendChild: vi.fn() },
      createElement: () => ({
        download: '',
        click() {
          downloads.push(this.download);
        },
        remove,
      }),
    });
    saveOutputFiles(files);
    expect(downloads).toEqual(['first.pdf', 'second.pdf']);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(revokeObjectURL.mock.calls).toEqual([
      ['blob:first'],
      ['blob:second'],
    ]);
  });
});
