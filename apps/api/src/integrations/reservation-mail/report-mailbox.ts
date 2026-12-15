import { connect } from 'node:tls';
import {
  deliveryFailure,
  reportHeader,
  type DeliveryFailure,
} from './delivery-report';
import type { MailConfiguration } from './smtp';

type Pending = { uid: string; report: DeliveryFailure };
type ReportAccount = Pick<
  MailConfiguration,
  'host' | 'user' | 'password' | 'from'
>;

// Dedicated mailbox on the same verified TLS host. No cleartext fallback, RETR,
// DELE, body download for ordinary mail, or forwarding the server's error text.
export async function collectDeliveryReports(
  account: ReportAccount,
  seen: Set<string>,
  signal: AbortSignal,
): Promise<Pending[]> {
  if (
    signal.aborted ||
    account.user.toLowerCase() !== account.from.toLowerCase() ||
    /[\r\n\0]/.test(account.user + account.password)
  )
    throw new Error('REPORT_CONFIGURATION');
  const socket = connect({
    host: account.host,
    servername: account.host,
    port: 995,
    minVersion: 'TLSv1.2',
    rejectUnauthorized: true,
  });
  const stop = () => {
    socket.destroy();
  };
  const timer = setTimeout(stop, 30000);
  signal.addEventListener('abort', stop, { once: true });
  try {
    const iterator = socket[Symbol.asyncIterator]();
    let buffer = '';
    async function line(): Promise<string> {
      for (;;) {
        const pos = buffer.indexOf('\r\n');
        if (pos > 16384 || (pos === -1 && buffer.length > 16384))
          throw new Error('REPORT_LINE_SIZE');
        if (pos !== -1) {
          const value = buffer.slice(0, pos);
          buffer = buffer.slice(pos + 2);
          return value;
        }
        const next = await iterator.next();
        if (next.done) throw new Error('REPORT_DISCONNECTED');
        buffer += (next.value as Buffer).toString('latin1');
      }
    }
    async function command(request?: string) {
      if (request) socket.write(request + '\r\n');
      if (!/^\+OK(?: |$)/.test(await line())) throw new Error('REPORT_COMMAND');
    }
    async function lines(request: string, maxBytes: number) {
      await command(request);
      let bytes = 0;
      const result: string[] = [];
      for (;;) {
        const value = await line();
        if (value === '.') return result;
        bytes += value.length + 2;
        if (bytes > maxBytes) throw new Error('REPORT_SIZE');
        result.push(value.startsWith('..') ? value.slice(1) : value);
      }
    }
    await command();
    await command('USER ' + account.user);
    await command('PASS ' + account.password);
    const ids = new Map<string, string>();
    for (const entry of await lines('UIDL', 2 * 1024 * 1024)) {
      const match = /^([1-9]\d{0,8}) ([!-~]{1,70})$/.exec(entry);
      if (!match || ids.size >= 50000 || ids.has(match[2]!))
        throw new Error('REPORT_INDEX');
      ids.set(match[2]!, match[1]!);
    }
    for (const id of seen) if (!ids.has(id)) seen.delete(id);
    const pending: Pending[] = [];
    const candidates = [...ids]
      .reverse()
      .filter(([uid]) => !seen.has(uid))
      .slice(0, 40);
    for (const [uid, num] of candidates) {
      const headers = (await lines('TOP ' + num + ' 0', 65536)).join('\n');
      if (reportHeader(headers, account)) {
        const part = (await lines('TOP ' + num + ' 100', 196608)).join('\n');
        const report = deliveryFailure(part, account);
        if (report) {
          pending.push({ uid, report });
          continue;
        }
      }
      seen.add(uid);
    }
    await command('QUIT');
    return pending;
  } finally {
    signal.removeEventListener('abort', stop);
    clearTimeout(timer);
    socket.destroy();
  }
}
