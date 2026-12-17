import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

function setup() {
  const decode = vi.fn(async () => {});
  const window = {} as {
    PackageAirlineLogo: {
      clearBackground: (image: {
        width: number;
        height: number;
        data: Uint8ClampedArray;
      }) => void;
      prepare: (
        data: Record<string, unknown>,
      ) => Promise<Record<string, unknown>>;
    };
  };
  runInNewContext(
    readFileSync(resolve('public/package-generator/airline-logo.js'), 'utf8'),
    {
      window,
      Image: class {
        naturalWidth = 1;
        naturalHeight = 1;
        decode = decode;
      },
      document: {
        createElement: () => ({
          getContext: () => ({
            drawImage() {},
            getImageData: () => ({
              width: 1,
              height: 1,
              data: new Uint8ClampedArray([10, 30, 70, 255]),
            }),
            putImageData() {},
          }),
          toDataURL: () => 'data:image/png;base64,prepared',
        }),
      },
    },
  );
  return { ...window.PackageAirlineLogo, decode };
}

describe('package airline marks', () => {
  it('removes only edge-connected white and preserves enclosed white details', () => {
    const { clearBackground } = setup();
    const data = new Uint8ClampedArray(5 * 5 * 4).fill(255);
    for (let y = 1; y <= 3; y++)
      for (let x = 1; x <= 3; x++)
        if (x !== 2 || y !== 2) {
          const index = (y * 5 + x) * 4;
          data.set([10, 30, 70, 255], index);
        }
    clearBackground({ width: 5, height: 5, data });
    expect(data[3]).toBe(0);
    expect([...data.slice(24, 28)]).toEqual([10, 30, 70, 255]);
    expect(data[(2 * 5 + 2) * 4 + 3]).toBe(255);
  });

  it('uses the verified Airtour reference when its ERP image is unavailable', async () => {
    const { prepare, decode } = setup();
    const data = { template: 'kuala-niyayesh', airline: 'ایران ایر تور' };
    expect((await prepare(data)).airlineLogo).toBe(
      'data:image/png;base64,prepared',
    );
    await prepare({ ...data, template: 'kuala-jahan' });
    expect(decode).toHaveBeenCalledTimes(1);
    expect(await prepare({ ...data, airline: 'ایران ایر' })).toEqual({
      ...data,
      airline: 'ایران ایر',
    });
  });

  it('retains the supplied logo if browser decoding fails', async () => {
    const { prepare, decode } = setup();
    decode.mockRejectedValueOnce(new Error('decode failed'));
    const data = {
      template: 'kuala-niyayesh',
      airline: 'Other airline',
      airlineLogo: 'data:image/png;base64,original',
    };
    expect(await prepare(data)).toEqual(data);
  });
});
