import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const source = readFileSync(
  resolve('public/package-generator/column-editor.js'),
  'utf8',
);

function toolbar(prefix: string) {
  class Control extends EventTarget {
    disabled = false;
    value = '';
    options = [];
    querySelector = () => ({});
    querySelectorAll = (selector: string): Control[] =>
      selector.startsWith('input') ? [choice, font, reset] : [];
    replaceChildren = vi.fn();
  }
  const choice = new Control();
  const font = new Control();
  const reset = new Control();
  const controls = new Map([
    [prefix + 'columnChoice', choice],
    [prefix + 'columnFont', font],
    [prefix + 'columnReset', reset],
  ]);
  const editor = runInNewContext(
    source +
      '\n(prefix ? createColumnEditor(new Control(), prefix) : window.PackageColumns)',
    {
      Control,
      prefix,
      Option: class {},
      window: {},
      document: {
        getElementById: (id: string) => controls.get(id) ?? new Control(),
      },
    },
  ) as { sync: (source: object) => void };
  const update = vi.fn();
  const sync = (id: string) =>
    editor.sync({
      id,
      items: [
        { key: 'name', label: 'Hotel' },
        { key: 'price', label: 'Price' },
      ],
      update,
    });
  return { choice, font, reset, sync, update };
}

it.each(['', 'banner-'])(
  'formats only the chosen column and clears selection on template changes (%s)',
  (prefix) => {
    const { choice, font, reset, sync, update } = toolbar(prefix);
    sync('first');
    expect(choice.disabled).toBe(false);
    expect(font.disabled).toBe(true);
    choice.value = 'price';
    choice.dispatchEvent(new Event('change'));
    expect(font.disabled).toBe(false);
    font.value = 'Tahoma';
    font.dispatchEvent(new Event('change'));
    expect(update).toHaveBeenCalledWith('price', { font: 'Tahoma' });
    sync('first');
    expect(choice.value).toBe('price');
    reset.dispatchEvent(new Event('click'));
    expect(update).toHaveBeenLastCalledWith('price', null);
    sync('second');
    expect(choice.value).toBe('');
    expect(font.disabled).toBe(true);
  },
);
