import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PassengerAgeField, passengerAgeOptions } from './passenger-age-field';
import { searchOptions } from '@/components/ui/search-combobox';

describe('themed passenger age field', () => {
  it('makes every child-age band available without searching', () => {
    const options = passengerAgeOptions(false);
    expect(
      searchOptions(options, '', options.length).map((option) => option.value),
    ).toEqual(options.map((option) => option.value));
    expect(searchOptions(options, '')).toEqual(options);
  });
  it('renders a larger shared themed combobox instead of a native select', () => {
    const html = renderToStaticMarkup(
      <PassengerAgeField label="سن کودک ۱" value={6} onChange={() => {}} />,
    );
    expect(html).toContain('role="combobox"');
    expect(html).toContain('data-search-select="true"');
    expect(html).toContain('h-12');
    expect(html).toContain('text-base');
    expect(html).toContain('bg-surface');
    expect(html).toContain('aria-label="سن کودک ۱"');
    expect(html).toContain('۶ تا کمتر از ۷ سال');
    expect(html).not.toContain('<select');
  });
  it('preserves missing age separately from infant zero', () => {
    const missing = renderToStaticMarkup(
      <PassengerAgeField label="سن کودک" value={null} onChange={() => {}} />,
    );
    const zero = renderToStaticMarkup(
      <PassengerAgeField
        label="سن نوزاد"
        infant
        value={0}
        onChange={() => {}}
      />,
    );
    expect(missing).toContain('value="انتخاب سن"');
    expect(zero).toContain('value="کمتر از ۱ سال"');
  });
  it('offers child ages 2..14 (under15) and infant ages 0..1 plus explicit clear', () => {
    expect(passengerAgeOptions(false).map((option) => option.value)).toEqual([
      '',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '13',
      '14',
    ]);
    expect(passengerAgeOptions(false).at(-1)?.label).toBe(
      '۱۴ تا کمتر از ۱۵ سال',
    );
    expect(passengerAgeOptions(true).map((option) => option.value)).toEqual([
      '',
      '0',
      '1',
    ]);
  });
});

it('uses the same dropdown for room children including an explicit infant age zero', () => {
  expect(passengerAgeOptions(false, true).map((o) => o.value)).toEqual([
    '',
    ...Array.from({ length: 15 }, (_, i) => String(i)),
  ]);
  const html = renderToStaticMarkup(
    <PassengerAgeField
      label="سن کودک اتاق"
      value={0}
      includeInfants
      onChange={() => {}}
    />,
  );
  expect(html).toContain('role="combobox"');
  expect(html).toContain('کمتر از ۱ سال');
  expect(html).not.toContain('type="number"');
});
