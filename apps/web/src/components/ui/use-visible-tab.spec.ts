import { describe, expect, it } from 'vitest';
import { tabScrollDelta } from './use-visible-tab';

describe('phone tab navigation', () => {
  const list = { left: 16, right: 304 };

  it.each([true, false])('does not move a visible tab (rtl=%s)', (rtl) => {
    expect(tabScrollDelta(list, { left: 20, right: 300 }, rtl)).toBe(0);
  });

  it('reveals tabs outside either edge without scrolling the document', () => {
    expect(tabScrollDelta(list, { left: -90, right: 30 }, true)).toBe(-110);
    expect(tabScrollDelta(list, { left: 285, right: 390 }, false)).toBe(90);
  });

  it('keeps the start of an oversized translation visible', () => {
    const tab = { left: -30, right: 390 };
    expect(tabScrollDelta(list, tab, true)).toBe(90);
    expect(tabScrollDelta(list, tab, false)).toBe(-50);
  });
});
