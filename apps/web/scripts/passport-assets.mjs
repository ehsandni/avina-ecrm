import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';

const resolve = createRequire(import.meta.url).resolve;
const resolveCore = createRequire(resolve('tesseract.js/package.json')).resolve;
const assets = [
  resolve('tesseract.js/dist/worker.min.js'),
  resolve('tesseract.js/dist/worker.min.js.LICENSE.txt'),
  resolve('tesseract.js/LICENSE.md'),
  resolveCore('tesseract.js-core/LICENSE'),
  resolveCore('tesseract.js-core/tesseract-core-lstm.wasm.js'),
];
const target = 'public/passport-ocr';
await mkdir(target, { recursive: true });
await Promise.all(
  assets.map((path) => copyFile(path, join(target, basename(path)))),
);
