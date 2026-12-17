import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import {
  dailyPackageEvent,
  dailyPackageMessage,
} from './daily-package-message';

const requestId = '11111111-1111-4111-8111-111111111111';
const payload = () => ({
  type: 'rubi-daily-package-publish',
  requestId,
  title: 'پکیج تست',
  blob: new Blob(['PNG fixture'], { type: 'image/png' }),
});

describe('package generator daily publish bridge', () => {
  it('requires the exact frame and same origin before accepting a PNG', () => {
    const frame = {} as Window;
    const event = {
      origin: 'https://crm.test',
      source: frame,
      data: payload(),
    };
    expect(dailyPackageEvent(event, event.origin, frame)).not.toBeNull();
    expect(
      dailyPackageEvent(
        { ...event, origin: 'https://evil.test' },
        event.origin,
        frame,
      ),
    ).toBeNull();
    expect(
      dailyPackageEvent(
        { ...event, source: {} as Window },
        event.origin,
        frame,
      ),
    ).toBeNull();
  });
  it.each([
    { title: '' },
    { title: 'x'.repeat(201) },
    { blob: new Blob([], { type: 'image/png' }) },
    { blob: new Blob(['html'], { type: 'text/html' }) },
    { requestId: 'invalid' },
  ])('rejects malformed output %j', (change) => {
    expect(dailyPackageMessage({ ...payload(), ...change })).toBeNull();
  });
  it.each(['secure', 'lan'] as const)(
    'sends the generated PNG on %s and waits for a matching host result',
    async (context) => {
      let listener: (event: unknown) => void = () => {};
      const postMessage = vi.fn();
      const parent = { postMessage };
      const window: {
        parent: typeof parent;
        location: { origin: string };
        addEventListener: (name: string, callback: typeof listener) => void;
        PackageDailyPublisher?: {
          publish: (blob: Blob, title: string) => Promise<void>;
        };
      } = {
        parent,
        location: { origin: 'https://crm.test' },
        addEventListener: (_name, callback) => {
          listener = callback;
        },
      };
      vm.runInNewContext(
        readFileSync(
          resolve(process.cwd(), 'public/package-generator/daily-packages.js'),
          'utf8',
        ),
        {
          window,
          Blob,
          crypto:
            context === 'secure'
              ? { randomUUID: () => requestId }
              : {
                  getRandomValues: (bytes: Uint8Array) => {
                    bytes.set([
                      17, 17, 17, 17, 17, 17, 65, 17, 129, 17, 17, 17, 17, 17,
                      17, 17,
                    ]);
                    return bytes;
                  },
                },
          setTimeout: () => 1,
          clearTimeout: vi.fn(),
        },
      );
      listener({
        origin: 'https://evil.test',
        source: parent,
        data: { type: 'rubi-daily-packages-enabled' },
      });
      await expect(
        window.PackageDailyPublisher!.publish(payload().blob, 'test'),
      ).rejects.toThrow();
      listener({
        origin: 'https://crm.test',
        source: parent,
        data: { type: 'rubi-daily-packages-enabled' },
      });
      let done = false;
      const result = window
        .PackageDailyPublisher!.publish(payload().blob, 'test')
        .then(() => {
          done = true;
        });
      expect(postMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          requestId,
          title: 'test',
          type: 'rubi-daily-package-publish',
        }),
        'https://crm.test',
      );
      listener({
        origin: 'https://crm.test',
        source: {},
        data: { type: 'rubi-daily-package-result', requestId, success: true },
      });
      await Promise.resolve();
      expect(done).toBe(false);
      listener({
        origin: 'https://crm.test',
        source: parent,
        data: { type: 'rubi-daily-package-result', requestId, success: true },
      });
      await result;
      expect(done).toBe(true);
    },
  );
});
