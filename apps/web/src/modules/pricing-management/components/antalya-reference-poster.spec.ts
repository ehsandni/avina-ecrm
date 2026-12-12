import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

type Box = [number, number, number, number];
type Poster = {
  width: number;
  height: number;
  referenceColumns: string[];
  artworkLayers: (options: { title: boolean; edits: Box[] }) => {
    crop: boolean;
    box: Box;
  }[];
};
const window = { TEMPLATES: {} } as {
  TEMPLATES: Record<string, Poster>;
  AntalyaPosters: {
    templates: string[];
    cardMoney: (card: { value: string; unit: string }) => {
      value: string;
      unit: string;
    };
  };
};
runInNewContext(
  readFileSync(resolve('public/package-generator/antalya-niyayesh.js'), 'utf8'),
  { window, latin: (value: string) => value },
);

it('converts rials to tomans exactly, including zero and large values', () => {
  const { cardMoney } = window.AntalyaPosters;
  expect(cardMoney({ value: '509000000', unit: '﷼' })).toEqual({
    value: '50.900.000',
    unit: 'تومان',
  });
  expect(cardMoney({ value: '0', unit: '﷼' })).toEqual({
    value: '0',
    unit: 'تومان',
  });
  expect(cardMoney({ value: '9007199254740993', unit: 'IRR' })).toEqual({
    value: '900.719.925.474.099٫3',
    unit: 'تومان',
  });
});

it.each([
  {
    key: 'antalya-niyayesh',
    size: [1000, 1500],
    columns: ['hotel', 'service', 'room', 'double', 'single', 'child'],
    retained: [
      [350, 151],
      [948, 216],
      [776, 1360],
      [512, 1460],
    ],
    removed: [
      [565, 150],
      [688, 260],
      [885, 1370],
      [555, 1354],
    ],
  },
  {
    key: 'antalya-jahan',
    size: [1072, 1467],
    columns: ['hotel', 'city', 'service', 'double', 'single', 'child'],
    retained: [
      [37, 500],
      [846, 80],
      [430, 953],
      [1001, 1158],
      [860, 1080],
    ],
    removed: [
      [260, 183],
      [721, 260],
      [900, 985],
      [705, 1216],
    ],
  },
])(
  'retains the $key reference icons and excludes variable artwork',
  ({ key, size, columns, retained, removed }) => {
    expect(window.AntalyaPosters.templates).toContain(key);
    const poster = window.TEMPLATES[key]!;
    expect([poster.width, poster.height]).toEqual(size);
    expect(poster.referenceColumns).toEqual(columns);
    const layers = poster.artworkLayers({ title: false, edits: [] });
    expect(layers.every(({ crop }) => crop)).toBe(true);
    const covered = ([px, py]: number[]) =>
      layers.some(
        ({ box: [x, y, w, h] }) =>
          x <= px! && px! < x + w && y <= py! && py! < y + h,
      );
    expect(retained.every(covered)).toBe(true);
    expect(removed.some(covered)).toBe(false);
  },
);
