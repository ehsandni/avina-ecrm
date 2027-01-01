import { BadRequestException, Logger } from '@nestjs/common';
import { dailyPackageHistoryStart, ticketCalendarDate } from '@nora/contracts';
import { createHash, randomUUID } from 'node:crypto';
import {
  mkdir,
  readFile,
  writeFile,
  rename,
  unlink,
  opendir,
  stat,
} from 'node:fs/promises';
import { join } from 'node:path';

export function outputType(kind: string, bytes: Buffer) {
  const zip = bytes.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4]));
  if (kind === 'excel' && zip)
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (kind !== 'excel') {
    if (zip) return 'application/zip';
    if (
      bytes
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    )
      return 'image/png';
  }
  throw new BadRequestException('نوع فایل خروجی معتبر نیست.');
}

// Browser-rendered bytes must never be served to a different account.
export class DailyOutputCache {
  private readonly log = new Logger(DailyOutputCache.name);
  private readonly folder: string;
  constructor(root = process.env.DOCUMENTS_STORAGE_ROOT || '.storage') {
    this.folder = join(root, 'daily-sales-outputs');
  }
  key(user: string, id: string, kind: string, departure: string) {
    if (!user || (departure && !/^\d{4}-\d{2}-\d{2}$/.test(departure)))
      throw new BadRequestException();
    const hash = createHash('sha256')
      .update(JSON.stringify(['daily-v1', user, id, kind]))
      .digest('hex');
    return join(this.folder, (departure || 'floating') + '_' + hash);
  }
  async save(path: string, bytes: Buffer) {
    await mkdir(this.folder, { recursive: true });
    const tmp = path + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(tmp, bytes, { flag: 'wx', mode: 0o600 });
      await rename(tmp, path);
    } finally {
      await unlink(tmp).catch(() => undefined);
    }
  }
  async read(path: string) {
    try {
      return await readFile(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return null;
    }
  }
  async clean(today = ticketCalendarDate(new Date())) {
    const cutoff = dailyPackageHistoryStart(today);
    try {
      const entries = await opendir(this.folder);
      for await (const entry of entries) {
        const match =
          /^(floating|\d{4}-\d{2}-\d{2})_[a-f0-9]{64}(\.[a-f0-9-]{36}\.tmp)?$/.exec(
            entry.name,
          );
        if (!entry.isFile() || !match) continue;
        const path = join(this.folder, entry.name);
        const date =
          match[2] || match[1] === 'floating'
            ? ticketCalendarDate((await stat(path)).mtime)
            : match[1]!;
        if (date < cutoff) await unlink(path);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        this.log.warn('Daily output cleanup failed');
    }
  }
}
