import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const script = (name: string) =>
  readFileSync(resolve('public/package-generator', name + '.js'), 'utf8');
const app = script('app');
const templates: Record<string, { style: string; pairedTemplates: string[] }> =
  {};
runInNewContext(
  ['poster-artwork', 'antalya-niyayesh', 'kuala-posters']
    .map(script)
    .join('\n'),
  { window: { TEMPLATES: templates } },
);

it.each([
  'antalya',
  'kuala',
  'kuala-singapore',
  'kuala-penang',
  'kuala-langkawi',
])(
  'previews both %s brands without exporting or replacing package edits',
  (route) => {
    let selected = route + '-niyayesh';
    const data = { sourceId: 'sample', airline: 'ایران ایر تور' };
    const state = { data, busy: false, reference: true };
    const render = vi.fn();
    const color = { value: '#456789' };
    const font = { value: '24' };
    const context = {
      state,
      render,
      document: {},
      drawCards: vi.fn(),
      profile: () => templates[selected],
      syncTemplateCountry: (id: string) => {
        selected = id;
      },
      $: (id: string) =>
        id === 'fontSize' ? font : id === 'tableColor' ? color : {},
    };
    const preview = runInNewContext(
      app.slice(
        app.indexOf('function previewBrand('),
        app.indexOf('function render(){'),
      ) + '\npreviewBrand',
      context,
    ) as (brand: string) => void;

    preview('jahan');
    expect(selected).toBe(route + '-jahan');
    expect(state.reference).toBe(false);
    state.busy = true;
    preview('niyayesh');
    expect(selected).toBe(route + '-jahan');
    state.busy = false;
    preview('niyayesh');
    expect(selected).toBe(route + '-niyayesh');
    expect(render).toHaveBeenCalledTimes(2);
    expect(state.data).toBe(data);
    expect(color.value).toBe('#456789');
    expect(font.value).toBe('24');
  },
);

it.each(['singapore', 'penang', 'langkawi'])(
  'keeps one priced row with two editable hotel names and ratings for Jahan %s',
  (city) => {
    const template = templates['kuala-' + city + '-jahan']!;
    const hotels = [
      { hotel: 'Kuala A & B', stars: '5*' },
      { hotel: 'Beach Hotel', stars: '4*' },
    ];
    const html = runInNewContext(
      [
        app.slice(app.indexOf('const esc='), app.indexOf('const fa=')),
        app.slice(
          app.indexOf('function columns()'),
          app.indexOf('function headerBox()'),
        ),
        app.slice(
          app.indexOf('function edit('),
          app.indexOf('function hotelLimit('),
        ),
        app.slice(
          app.indexOf('function rowsHTML('),
          app.indexOf('function thailandSchedule('),
        ),
        'rowsHTML([0], 1)',
      ].join('\n'),
      {
        profile: () => template,
        state: {
          data: {
            priceKeys: ['double', 'single'],
            groups: [{ hotels, prices: { double: 770, single: 1030 } }],
          },
        },
        priceText: (amount?: number) => amount ?? '—',
      },
    ) as string;
    expect(html.match(/<tr /g)).toHaveLength(1);
    expect(html.match(/data-key="hotel"/g)).toHaveLength(2);
    expect(html.match(/data-key="stars"/g)).toHaveLength(2);
    expect(html.replace(/<[^>]+>/g, '').replaceAll('&nbsp;', ' ')).toBe(
      'Kuala A &amp; B / Beach Hotel5*/4*7701030——',
    );
    expect(html.indexOf('data-price="double"')).toBeLessThan(
      html.indexOf('data-price="single"'),
    );
    expect(template).toMatchObject({
      columnFonts: { hotelPair: 19, starsPair: 21 },
      redrawHeader: true,
    });
  },
);

it('uses the embedded Airtour logo only for matching paired artwork', () => {
  const data = { sourceId: 'sample', airline: 'Iran Airtour Airlines' };
  const id = 'kuala-singapore-niyayesh';
  const box = [180, 4, 152, 145];
  const window = {};
  runInNewContext(script('airline-logo'), { window });
  const airlineBox = runInNewContext(
    app.slice(
      app.indexOf('function posterAirlineBox('),
      app.indexOf('function staticArt('),
    ) + '\nposterAirlineBox',
    { window, state: { data }, LAYER_GEOMETRY: { [id]: { airline: box } } },
  ) as (profile: object) => number[] | undefined;
  expect(airlineBox(templates[id]!)).toBeUndefined();
  data.airline = 'ایران ایر تور (B9)';
  expect(airlineBox(templates[id]!)).toBeUndefined();
  data.airline = 'Iran Air';
  expect(airlineBox(templates[id]!)).toEqual(box);
});
