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

it.each(['antalya', 'kuala', 'kuala-singapore', 'kuala-penang'])(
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
