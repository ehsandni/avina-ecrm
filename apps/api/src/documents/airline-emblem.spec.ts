import { Readable } from 'node:stream';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { airlineEmblem, renderEmblem } from './airline-emblem';

it('preserves new logos and their original metadata', async () => {
  const bytes = Buffer.from('new artwork');
  const file = {
    fileName: 'logo.png',
    mimeType: 'image/png',
    sizeBytes: bytes.length,
    stream: Readable.from(bytes),
  };
  const result = await airlineEmblem(file, 'unknown');
  expect(result.sizeBytes).toBe(bytes.length);
  expect(result.stream.read()).toEqual(bytes);
});
it('keeps native resolution and masks adjacent lettering', async () => {
  const input = await sharp({
    create: { width: 100, height: 90, channels: 4, background: 'red' },
  })
    .png()
    .toBuffer();
  const output = await renderEmblem(input, [
    100,
    90,
    10,
    5,
    80,
    65,
    [
      [10, 5],
      [80, 5],
      [10, 65],
    ],
  ]);
  const { data, info } = await sharp(output)
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect(info).toMatchObject({ width: 70, height: 60 });
  expect(data[3]).toBe(255);
  expect(data.at(-1)).toBe(0);
});
