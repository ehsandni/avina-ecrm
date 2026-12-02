import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { parseRedisUrl } from '@nora/config';
import { Queue, Worker } from 'bullmq';
@Injectable()
export class SeoWorker implements OnModuleInit, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;
  private timer?: ReturnType<typeof setInterval>;
  private sweeping = false;
  private nextSchedule = 0;
  private readonly log = new Logger(SeoWorker.name);
  async request(path: string, method = 'GET') {
    const base = new URL(process.env.SEO_WORKER_API_URL!);
    if (
      base.protocol !== 'https:' &&
      !(
        base.protocol === 'http:' &&
        ['127.0.0.1', 'localhost'].includes(base.hostname)
      )
    )
      throw new Error('SEO worker requires TLS or loopback.');
    const url = base.href.replace(/\/$/, '') + '/internal/seo-worker/' + path;
    const r = await fetch(url, {
      method,
      headers: { authorization: 'Bearer ' + process.env.SEO_WORKER_TOKEN },
      redirect: 'error',
      signal: AbortSignal.timeout(720000),
    });
    if (!r.ok) throw new Error('SEO worker HTTP ' + r.status);
    return r.json();
  }
  onModuleInit() {
    if (
      !process.env.SEO_WORKER_API_URL ||
      (process.env.SEO_WORKER_TOKEN?.length ?? 0) < 32
    )
      return;
    const connection = parseRedisUrl(process.env.REDIS_URL!);
    const name = (process.env.WORKER_QUEUE_NAME || 'rubi') + '-seo-v1';
    this.queue = new Queue(name, {
      connection,
      defaultJobOptions: { removeOnComplete: true, removeOnFail: true },
    });
    this.worker = new Worker(
      name,
      (job) => this.request(job.data.id + '/process', 'POST'),
      { connection, concurrency: 2 },
    );
    this.queue.on('error', () => this.log.warn('SEO queue unavailable'));
    this.worker.on('error', () => this.log.warn('SEO worker unavailable'));
    this.timer = setInterval(() => void this.sweep(), 5000);
    void this.sweep();
  }
  async sweep() {
    if (this.sweeping || !this.queue) return;
    this.sweeping = true;
    try {
      if (Date.now() > this.nextSchedule) {
        this.nextSchedule = Date.now() + 60000;
        await this.request('schedule', 'POST').catch(() =>
          this.log.warn('SEO scheduling delayed.'),
        );
      }
      const pending = (await this.request('pending')) as { id: string }[];
      for (const row of pending)
        await this.queue.add('process', row, { jobId: row.id });
    } catch {
      this.log.warn('SEO sweep delayed; jobs remain in PostgreSQL.');
    } finally {
      this.sweeping = false;
    }
  }
  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.worker?.close();
    await this.queue?.close();
  }
}
