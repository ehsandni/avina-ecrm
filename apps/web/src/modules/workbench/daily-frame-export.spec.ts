import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { it, expect, vi } from 'vitest';

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), 'utf8');
const host = read('src/modules/workbench/workbench-daily-packages.tsx');
const current = host.match(/package-generator\/index\.html\?v=([\w-]+)/)?.[1];
const source = read('public/package-generator/app.js');
const bridge =
  source.slice(
    source.indexOf('const dailyFrameVersion='),
    source.indexOf('function message('),
  ) + source.slice(source.indexOf('// A fresh same-origin frame'));

it.each([current, 'daily-cache-v1', 'daily-cache-v12'])(
  'delivers a single Blob to the workbench for %s',
  async (version) => {
    const origin = 'https://erp.example';
    const location = { origin, search: '?v=' + version };
    const parent = { postMessage: vi.fn() };
    const file = new Blob(['test']);
    const save = vi.fn<(...args: unknown[]) => Blob>(() => file);
    const listeners: Record<string, (event: unknown) => Promise<void>> = {};
    const window = {
      parent,
      location,
      addEventListener: (
        name: string,
        listener: (event: unknown) => Promise<void>,
      ) => {
        listeners[name] = listener;
      },
      PackagePricingBridge: { normalize: (data: unknown) => data },
    };
    runInNewContext(bridge, {
      window,
      location,
      URLSearchParams,
      CharterExport: { save },
    });
    const event = {
      source: parent,
      origin,
      data: { type: 'daily-output', kind: 'excel', data: { groups: [] } },
    };
    await listeners.message!({ ...event, origin: 'https://other.example' });
    await listeners.message!({ ...event, source: {} });
    expect(save).not.toHaveBeenCalled();
    await listeners.message!(event);
    await listeners.message!(event);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.at(-1)).toBe(true);
    expect(parent.postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: 'rubi-package-export', kind: 'charter', ok: true, blob: file },
      origin,
    );
  },
);
