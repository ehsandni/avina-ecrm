import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SeoWorker } from '../src/seo-worker';

type Task = { id: string };
const queue = vi.hoisted(() => ({
  add: vi.fn<
    (_name: string, _data: Task, _options: { jobId: string }) => Promise<void>
  >(),
  close: vi.fn(),
  workerClose: vi.fn(),
  run: undefined as undefined | ((job: { data: Task }) => Promise<unknown>),
}));
vi.mock('bullmq', () => ({
  Queue: class {
    readonly add = queue.add;
    readonly close = queue.close;
    on() {}
  },
  Worker: class {
    constructor(_name: string, run: (job: { data: Task }) => Promise<unknown>) {
      queue.run = run;
    }
    readonly close = queue.workerClose;
    on() {}
  },
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  queue.run = undefined;
});

describe('SEO worker transport', () => {
  it('recovers a failed sweep and hands each durable job ID to the authenticated processor', async () => {
    const token = randomUUID();
    const rows = [{ id: randomUUID() }, { id: randomUUID() }];
    const paths: string[] = [];
    let unavailable = true;
    const server = createServer((req, res) => {
      if (req.headers.authorization !== 'Bearer ' + token) {
        res.writeHead(401).end();
        return;
      }
      paths.push(req.method + ' ' + req.url);
      if (req.url === '/internal/seo-worker/pending' && unavailable) {
        unavailable = false;
        res.writeHead(503).end();
        return;
      }
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify(req.url?.endsWith('/pending') ? rows : { ok: true }),
      );
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const api = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    vi.stubEnv('SEO_WORKER_API_URL', api);
    vi.stubEnv('SEO_WORKER_TOKEN', token);
    vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:58471/0');
    const worker = new SeoWorker();
    const warning = vi
      .spyOn(Reflect.get(worker, 'log'), 'warn')
      .mockImplementation(() => {});
    try {
      worker.onModuleInit();
      await vi.waitFor(() => expect(warning).toHaveBeenCalled());
      expect(queue.add).not.toHaveBeenCalled();
      await worker.sweep();
      expect(queue.add.mock.calls).toEqual(
        rows.map((row) => ['process', row, { jobId: row.id }]),
      );
      for (const row of rows)
        expect(await queue.run!({ data: row })).toEqual({ ok: true });
      expect(paths).toEqual([
        'POST /internal/seo-worker/schedule',
        'GET /internal/seo-worker/pending',
        'GET /internal/seo-worker/pending',
        ...rows.map(
          (row) => 'POST /internal/seo-worker/' + row.id + '/process',
        ),
      ]);
    } finally {
      await worker.onModuleDestroy();
      warning.mockRestore();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
    expect(queue.close).toHaveBeenCalledOnce();
    expect(queue.workerClose).toHaveBeenCalledOnce();
  });
});
