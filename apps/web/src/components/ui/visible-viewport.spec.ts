import { describe, expect, it } from 'vitest';
import { suggestionBounds } from './visible-viewport';

const field = { left: 180, right: 301, top: 248, bottom: 292, width: 121 };

describe('suggestions in the visible area', () => {
  it('flips above the field and respects the scrolled visual viewport with an iPhone keyboard', () => {
    const bounds = suggestionBounds(
      field,
      { left: 0, top: 70, width: 320, height: 245 },
      true,
    );
    expect(bounds).toEqual({
      left: 81,
      width: 220,
      top: 244,
      upward: true,
      maxHeight: 166,
    });
    expect(bounds.top - bounds.maxHeight).toBe(78);
  });
  it('preserves the requested side and clips a large option panel at both edges', () => {
    const view = { left: 42, top: 16, width: 320, height: 650 };
    expect(suggestionBounds(field, view, false, 800)).toEqual({
      left: 50,
      width: 304,
      top: 296,
      maxHeight: 362,
      upward: false,
    });
    expect(suggestionBounds(field, view, false).left).toBe(134);
  });
  it('keeps the existing desktop placement', () => {
    expect(
      suggestionBounds(
        field,
        { left: 0, top: 0, width: 1280, height: 800 },
        true,
      ),
    ).toEqual({
      left: 180,
      width: 121,
      top: 296,
      upward: false,
      maxHeight: 496,
    });
  });
  it.each([
    [320, 568],
    [375, 667],
    [390, 340],
    [844, 285],
    [932, 430],
  ])('keeps off-screen fields usable at %ix%i', (width, height) => {
    for (const top of [-150, 0, 100, height - 52, height + 87]) {
      const box = suggestionBounds(
        { ...field, top, bottom: top + 44 },
        { left: 0, top: 0, width, height },
        true,
      );
      const start = box.upward ? box.top - box.maxHeight : box.top;
      expect(start).toBeGreaterThanOrEqual(8);
      expect(start + box.maxHeight).toBeLessThanOrEqual(height - 8);
      expect(box.left).toBeGreaterThanOrEqual(8);
      expect(box.left + box.width).toBeLessThanOrEqual(width - 8);
    }
  });
});
