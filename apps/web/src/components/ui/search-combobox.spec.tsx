import { describe, it, expect, vi } from 'vitest';
import type * as ReactModule from 'react';
const opened = vi.hoisted(() => ({ current: false }));
vi.mock('react', async (original) => {
  const react = await original<typeof ReactModule>();
  return {
    ...react,
    useState: (initial: unknown) =>
      react.useState(opened.current && initial === false ? true : initial),
  };
});
import { renderToStaticMarkup } from 'react-dom/server';
import {
  SearchCombobox,
  dropdownBelowPosition,
  searchOptions,
} from './search-combobox';
import { NativeSearchSelect } from './native-search-select';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from './form-controls';
const options = Array.from({ length: 20 }, (_, i) => ({
  value: String(i),
  label: 'هتل ' + i,
  searchText: 'هتل ' + i + ' Hotel ' + i,
}));
describe('shared inline searchable selection', () => {
  it('keeps all supplied options and searches the entire list', () => {
    expect(searchOptions(options, '')).toEqual(options);
    expect(searchOptions(options, 'Hotel 19').map((o) => o.value)).toEqual([
      '19',
    ]);
    expect(searchOptions(options, 'هتل')).toEqual(options);
    expect(searchOptions(options, 'Hotel 15').map((o) => o.value)).toEqual([
      '15',
    ]);
  });
  it.each([false, true])(
    'renders all loaded choices in the scrollable menu (remote=%s)',
    (remote) => {
      opened.current = true;
      try {
        const html = renderToStaticMarkup(
          <SearchCombobox
            value=""
            options={options}
            optionLimit={5}
            remote={remote}
            onValueChange={() => {}}
          />,
        );
        expect(html.match(/role="option"/g)).toHaveLength(options.length);
        expect(html).toContain('هتل 19');
        expect(html).toContain('max-h-56');
        expect(html).toContain('overflow-y-auto');
      } finally {
        opened.current = false;
      }
    },
  );
  it('keeps the suggestion panel below the field at any viewport position', () => {
    expect(dropdownBelowPosition(200, 800)).toEqual({
      top: 204,
      maxHeight: 588,
    });
    expect(dropdownBelowPosition(760, 800)).toEqual({
      top: 764,
      maxHeight: 40,
    });
  });
  it('matches text inside the displayed name even when separate search aliases exist', () => {
    const records = [
      {
        value: 'royal',
        label: 'هتل رویال گاردن',
        searchText: 'RHG Royal Garden Resort',
      },
    ];
    expect(
      searchOptions(records, 'گاردن').map((option) => option.value),
    ).toEqual(['royal']);
    expect(
      searchOptions(records, 'arden').map((option) => option.value),
    ).toEqual(['royal']);
    expect(
      searchOptions(records, 'oyal').map((option) => option.value),
    ).toEqual(['royal']);
    expect(searchOptions(records, 'ناموجود')).toEqual([]);
  });
  it('matches the middle of codes and case-insensitive aliases beyond the initial six', () => {
    const records = [
      ...options,
      { value: 'airline', label: 'ایرلاین منتخب', searchText: 'AB-4512-XY' },
    ];
    expect(
      searchOptions(records, '4512').map((option) => option.value),
    ).toEqual(['airline']);
    expect(
      searchOptions(records, 'otel 19').map((option) => option.value),
    ).toEqual(['19']);
    expect(
      searchOptions(records, 'ab-451').map((option) => option.value),
    ).toEqual(['airline']);
  });
  it('normalizes Arabic/Persian letters and keeps canonical IDs', () => {
    expect(
      searchOptions([{ value: 'canonical', label: 'کیش' }], 'كيش')[0]?.value,
    ).toBe('canonical');
  });
  it('uses the primary input and retains selected labels outside the first five', () => {
    const html = renderToStaticMarkup(
      <SearchCombobox
        label="هتل"
        value="19"
        options={options}
        onValueChange={() => undefined}
      />,
    );
    expect(html).toMatch(/<input[^>]+role="combobox"/);
    expect(html).toContain('value="هتل 19"');
    expect(html).not.toContain('<button');
  });
  it('preserves native form submission and selected labels', () => {
    const html = renderToStaticMarkup(
      <NativeSearchSelect
        name="hotelId"
        value="hotel"
        onChange={() => undefined}
      >
        <option value="">انتخاب</option>
        <optgroup label="هتل‌ها">
          <option value="hotel">هتل منتخب</option>
        </optgroup>
      </NativeSearchSelect>,
    );
    expect(html).toContain('name="hotelId"');
    expect(html).toContain('value="هتل منتخب"');
    expect(html).toContain('hidden=""');
  });
  it('adapts shared primitive consumers without a second search field', () => {
    const html = renderToStaticMarkup(
      <Select value="hotel" name="hotel">
        <SelectTrigger aria-label="هتل">
          <SelectValue placeholder="انتخاب هتل" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="hotel">هتل منتخب</SelectItem>
        </SelectContent>
      </Select>,
    );
    expect(html).toMatch(/<input[^>]+role="combobox"/);
    expect(html).toContain('value="هتل منتخب"');
    expect(html).toContain('name="hotel"');
  });
  it('mirrors a wrapped room label without adding an accessible or submitted field', () => {
    const html = renderToStaticMarkup(
      <NativeSearchSelect name="room" value="2" onChange={() => undefined}>
        <option value="1">Standard</option>
        <option value="2">2 - DELUXE STANDARD ROOM SEA VIEW</option>
      </NativeSearchSelect>,
    );
    expect(html.match(/role="combobox"/g)).toHaveLength(1);
    expect(html.match(/name="room"/g)).toHaveLength(1);
    expect(html).toContain('data-wrapped-value=""');
    expect(html).toMatch(
      /<span[^>]*aria-hidden="true"[^>]*data-field-caption="2 - DELUXE STANDARD ROOM SEA VIEW"/,
    );
    expect(html).not.toContain('data-field-caption="Standard"');
  });
});
