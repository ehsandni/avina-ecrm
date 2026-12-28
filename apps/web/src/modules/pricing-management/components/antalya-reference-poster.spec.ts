import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

type Box = [number, number, number, number];
type Card = { label: string; value: string; unit: string };
type Poster = {
  childBedHeader?: () => string;
  hotelArea: (h: { hotel: string; city: string }) => string;
  withCards: (cards: Record<string, Card>) => Poster;
  width: number;
  height: number;
  referenceColumns: string[];
  rows: number;
  minRows?: number;
  maxRows?: number;
  dynamicRows?: boolean;
  servicesFrame?: boolean;
  artworkLayers: (options: {
    title: boolean;
    edits: Box[];
    data?: boolean;
  }) => {
    crop: boolean;
    box: Box;
  }[];
  footer: (
    cards: Record<string, Card>,
    date: string,
    schedule: string,
  ) => string;
};
const window = { TEMPLATES: {} } as {
  TEMPLATES: Record<string, Poster>;
  AntalyaPosters: {
    templates: string[];
    cardMoney: (card: Pick<Card, 'value' | 'unit'>) => {
      value: string;
      unit: string;
    };
  };
};
runInNewContext(
  ['poster-artwork.js', 'antalya-niyayesh.js']
    .map((name) =>
      readFileSync(resolve('public/package-generator', name), 'utf8'),
    )
    .join('\n'),
  {
    window,
    latin: (value: string) => value,
    prettyFa: (value: string) => value,
    esc: (value: string) => value,
    unavailable: (value?: string) => !value,
    $: () => ({ value: 'آنتالیا' }),
    place: (name: string, [, top]: Box, html: string) =>
      `<div class="${name}" data-top="${top}">${html}</div>`,
  },
);

it('fills only missing Antalya areas and keeps supplied districts', () => {
  const { hotelArea } = window.TEMPLATES['antalya-jahan']!;
  for (const [hotel, expected] of [
    ['Cender Hotel', 'Işıklar'],
    ['Aydınbey Queen’s Palace & Spa', 'Belek'],
    ['IC Hotels Santai Family Resort', 'Belek'],
    ['The Land of Legends Kingdom', 'Belek'],
    ['Concorde De Luxe Resort', 'Lara'],
    ['Miracle Resort Hotel', 'Lara'],
    ['Nirvana Cosmopolitan', 'Lara'],
    ['Delphin Imperial', 'Lara'],
    ['Unknown', '—'],
  ] as const) {
    expect(hotelArea({ hotel, city: '—' })).toBe(expected);
    expect(hotelArea({ hotel, city: 'Side' })).toBe('Side');
  }
  for (const city of ['Kundu', 'KUNDU', ' kundu ', 'کوندو']) {
    expect(hotelArea({ hotel: 'TRENDY LARA', city })).toBe('Lara');
  }
});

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

it('positions the shared infant price within the Niayesh schedule and below the Jahan return flight', () => {
  const cards = { infant: { label: 'نوزاد', value: '459000000', unit: 'IRR' } };
  const date = '2026-12-11 — 2026-12-16';
  const schedule = '2026-12-11 00:05\n2026-12-16 04:20';
  const niyayesh = window.TEMPLATES['antalya-niyayesh']!.footer(
    cards,
    date,
    schedule,
  );
  expect(niyayesh).toMatch(
    /poster-schedule.*00:05.*04:20.*هزینه نوزاد.*45\.900\.000.*تومان/,
  );
  expect(niyayesh).toContain('@niyayeshseir.co');
  expect(niyayesh).toContain('viewBox="0 0 64 64"');
  expect(niyayesh).not.toContain('translate(-5 0)');
  expect(niyayesh).toContain('<circle cx="32" cy="33" r="24"');
  expect(niyayesh).toContain('poster-child-icon');
  expect(niyayesh).not.toContain('M32 9C20 9');
  expect(niyayesh).toContain('poster-child-card');
  expect(window.TEMPLATES['antalya-niyayesh']!.childBedHeader?.()).toContain(
    'poster-child-bed',
  );
  expect(niyayesh).toContain('poster-leg');
  expect(niyayesh).toContain('poster-instagram-icon');
  expect(niyayesh).not.toContain('54658');
  const jahan = window.TEMPLATES['antalya-jahan']!;
  expect(jahan.withCards(cards).height).toBe(1401);
  const zero = { infant: { ...cards.infant, value: '0' } };
  expect(jahan.withCards(zero).height).toBe(1353);
  expect(jahan.footer(zero, date, schedule)).not.toContain(
    'poster-infant-fare',
  );
  expect(jahan.footer({}, date, schedule)).not.toContain('niyayeshseir.co');
  expect(jahan.footer(cards, date, schedule)).toMatch(
    /poster-flight.*04:20.*poster-infant-fare.*هزینه نوزاد.*45\.900\.000.*تومان/,
  );
  expect(jahan.footer({}, date, schedule)).not.toContain('poster-infant-fare');
});

it.each([
  {
    key: 'antalya-niyayesh',
    size: [1000, 1500],
    columns: ['hotel', 'service', 'room', 'double', 'single', 'child'],
    retained: [
      [350, 151],
      [948, 216],
      [512, 1460],
    ],
    removed: [
      [565, 150],
      [688, 260],
      [885, 1370],
      [776, 1360],
      [555, 1354],
      [150, 1465],
    ],
  },
  {
    key: 'antalya-jahan',
    size: [1072, 1401],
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
    const layers = poster.artworkLayers({
      title: false,
      edits: [],
      data: true,
    });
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

it('uses adaptive table rows only for the Niayesh reference poster', () => {
  expect(window.TEMPLATES['antalya-niyayesh']).toMatchObject({
    rows: 32,
    minRows: 0,
    maxRows: 50,
    dynamicRows: true,
    servicesFrame: true,
  });
  expect(window.TEMPLATES['antalya-jahan']!.dynamicRows).toBeUndefined();
});
