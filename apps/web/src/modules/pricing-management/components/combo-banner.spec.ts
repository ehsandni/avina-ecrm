import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const base = resolve(process.cwd(), 'public/package-generator');
const layout = runInNewContext(
  readFileSync(resolve(base, 'combo-layout.js'), 'utf8') +
    '\nwindow.ComboLayout',
  { window: {} },
) as {
  geometry(count: number): {
    height: number;
    width: number;
    footer: number;
    body: number;
  };
  max: number;
  seed(): Array<{ price: string; first: string; second: string }>;
  defaultFields: Record<string, string>;
  draw(
    canvas: unknown,
    art: unknown,
    fields: Record<string, string>,
    rows: unknown[],
  ): void;
};

describe('combined hotel banner', () => {
  it('keeps the original five pairs and rejects counts outside 1–10', () => {
    expect(layout.seed().map((row) => row.price)).toEqual([
      '770',
      '840',
      '850',
      '890',
      '930',
    ]);
    expect(layout.geometry(5)).toMatchObject({ width: 1080, height: 1920 });
    expect(layout.max).toBe(10);
    for (const n of [0, 1.5, 11]) expect(() => layout.geometry(n)).toThrow();
  });

  it('renders each hotel pair and price once, in order, before the footer', () => {
    for (let count = 1; count <= layout.max; count++) {
      const rows = Array.from({ length: count }, (_, i) => ({
        ...layout.seed()[0],
        first: 'Hotel ' + i,
        second: 'Resort ' + i,
        price: String(900 + i),
      }));
      const { footer, height } = layout.geometry(count);
      const labels: string[] = [];
      const stack: number[] = [];
      let offset = 0;
      const context = new Proxy(
        {
          save() {
            stack.push(offset);
          },
          translate(_x: number, y: number) {
            offset = y;
          },
          restore() {
            offset = stack.pop() ?? 0;
          },
          fillText(value: string, _x: number, y: number) {
            labels.push(value);
            expect(y + offset).toBeGreaterThan(290);
            expect(y + offset).toBeLessThan(footer);
          },
          createLinearGradient: () => ({ addColorStop() {} }),
        },
        { get: (target, key) => Reflect.get(target, key) ?? (() => {}) },
      );
      const canvas = { getContext: () => context, height: 0 };
      layout.draw(canvas, {}, layout.defaultFields, rows);
      expect(canvas.height).toBe(height);
      expect(height).toBe(1920);
      expect(layout.geometry(count).width).toBe(1080);
      expect(labels.filter((v) => /^(Hotel|Resort|9\d\d)/.test(v))).toEqual(
        rows.flatMap((row) => [row.first + ' +', row.second, row.price]),
      );
    }
  });
});
