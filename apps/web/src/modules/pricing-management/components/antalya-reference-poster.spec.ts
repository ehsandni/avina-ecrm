import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

type Box = [number, number, number, number];
type Poster = {
  footerMoney: (card: { value: string; unit: string }) => {
    value: string;
    unit: string;
  };
  artworkLayers: (options: {
    data: boolean;
    title: boolean;
    header: boolean;
  }) => { key: string; box: Box }[];
};
const window: { TEMPLATES: Record<string, Poster> } = { TEMPLATES: {} };
runInNewContext(
  readFileSync(resolve('public/package-generator/antalya-niyayesh.js'), 'utf8'),
  { window, btoa: (value: string) => Buffer.from(value).toString('base64') },
);
const poster = window.TEMPLATES['antalya-niyayesh']!;

describe('Niayesh reference poster', () => {
  it('prints rial source values as exact tomans, including zero and large values', () => {
    expect(poster.footerMoney({ value: '509000000', unit: '﷼' })).toEqual({
      value: '50,900,000',
      unit: 'تومان',
    });
    expect(poster.footerMoney({ value: '0', unit: '﷼' })).toEqual({
      value: '0',
      unit: 'تومان',
    });
    expect(
      poster.footerMoney({ value: '9007199254740993', unit: 'IRR' }),
    ).toEqual({ value: '900,719,925,474,099.3', unit: 'تومان' });
    expect(poster.footerMoney({ value: '50900000', unit: 'تومان' })).toEqual({
      value: '50,900,000',
      unit: 'تومان',
    });
  });
  it('preserves the original frame, footer icons, header icons and static branding during an import', () => {
    const layers = poster.artworkLayers({
      data: true,
      title: false,
      header: false,
    });
    expect(layers[0]!.key).toBe('background');
    const protectedBoxes: Box[] = [
      [38, 1127, 781, 2],
      [38, 1200, 781, 2],
      [191, 1132, 2, 64],
      [398, 1139, 2, 54],
      [609, 1132, 2, 64],
      [45, 1149, 45, 43],
      [211, 1147, 48, 47],
      [429, 1146, 34, 41],
      [636, 1140, 52, 48],
      [325, 116, 24, 24],
      [48, 160, 755, 55],
      [35, 1208, 783, 61],
    ];
    const overlaps = (a: Box, b: Box) =>
      a[0] < b[0] + b[2] &&
      b[0] < a[0] + a[2] &&
      a[1] < b[1] + b[3] &&
      b[1] < a[1] + a[3];
    for (const layer of layers.slice(1))
      for (const box of protectedBoxes)
        expect(overlaps(layer.box, box)).toBe(false);
  });
});
